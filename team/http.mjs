const statusCodes = {
  400: 'invalid_request', 401: 'unauthorized', 403: 'forbidden', 404: 'not_found',
  405: 'method_not_allowed', 409: 'conflict', 413: 'payload_too_large',
  415: 'unsupported_media_type', 422: 'validation_failed', 429: 'rate_limited',
  500: 'internal_error', 502: 'bad_gateway', 503: 'unavailable', 504: 'gateway_timeout',
};

// All callers can keep using new Problem(status, message). Extra details are additive.
class Problem extends Error {
  constructor(status, message, details = {}) {
    super(typeof message === 'object' ? message.message : message);
    this.name = 'Problem';
    this.status = status;
    const options = typeof message === 'object' ? { ...message, ...details } : details;
    this.code = options.code ?? (options.fields ? 'validation_failed' : statusCodes[status] ?? 'request_failed');
    if (options.fields) this.fields = options.fields;
    if (options.docs) this.docs = options.docs;
    if (options.headers) this.headers = options.headers;
  }
  toJSON() { return { error: normalizeError(this, this.status) }; }
}

function normalizeError(failure, status = failure?.status ?? 500) {
  const source = failure?.error && typeof failure.error === 'object' ? failure.error : failure;
  const known = source instanceof Problem || (source && typeof source === 'object' && !(source instanceof Error));
  const message = typeof source === 'string' ? source : known && typeof source.message === 'string'
    ? source.message : 'Request failed. Try again shortly.';
  return {
    ...(known && !(source instanceof Error) ? source : {}),
    code: typeof source?.code === 'string' ? source.code : statusCodes[status] ?? 'request_failed',
    message,
    ...(Array.isArray(source?.fields) ? { fields: source.fields } : {}),
    ...(typeof source?.docs === 'string' ? { docs: source.docs } : {}),
  };
}

function ensure(condition, status, message, details) {
  if (!condition) throw new Problem(status, message, details);
}

function json(value, status = 200, headers = {}) {
  // Normalize legacy REST errors without touching JSON-RPC's numeric error codes,
  // successful payloads, or compatible top-level fields such as message/details.
  let payload = value;
  if (value instanceof Problem) payload = value.toJSON();
  else if (value && typeof value === 'object' && !Array.isArray(value) && Object.hasOwn(value, 'error') && value.jsonrpc !== '2.0') {
    payload = { ...value, error: normalizeError(
      typeof value.error === 'string' ? { message: value.message ?? value.error } : value.error, status) };
  }
  const responseHeaders = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
  });
  // Preserve repeated Set-Cookie headers (Object.fromEntries would collapse them).
  const extra = new Headers(headers);
  for (const [key, value] of extra) if (key !== 'set-cookie') responseHeaders.set(key, value);
  for (const cookie of extra.getSetCookie?.() ?? []) responseHeaders.append('Set-Cookie', cookie);
  return new Response(JSON.stringify(payload), { status, headers: responseHeaders });
}

function problemResponse(failure, headers = {}) {
  const status = failure instanceof Problem ? failure.status : 500;
  const combined = new Headers(failure?.headers);
  for (const [key, value] of new Headers(headers)) combined.set(key, value);
  return json({ error: normalizeError(failure, status) }, status, combined);
}

function allowMethod(request, methods) {
  ensure(methods.includes(request.method), 405, 'Use ' + methods.join(' or ') + '.', {
    headers: { Allow: methods.join(', ') },
  });
}

async function hash(value) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))),
    (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function field(body, key, label, min, max) {
  const raw = body?.[key];
  const value = typeof raw === 'string' ? raw.trim() : '';
  const invalidType = raw !== undefined && typeof raw !== 'string';
  ensure(!invalidType && value.length >= min && value.length <= max, 422,
    invalidType ? `${label} must be a string.` : `${label} must contain ${min}–${max} characters.`, {
      fields: [{ field: key, rule: invalidType ? 'type' : value.length < min ? 'minLength' : 'maxLength',
        ...(invalidType ? { expected: 'string' } : value.length < min ? { min } : { max }),
        message: invalidType ? `${label} must be a string.` : `${label} must contain ${min}–${max} characters.` }],
    });
  return value;
}

function artifactUrl(body) {
  const value = field(body, 'artifactUrl', 'Artifact URL', 0, 1000);
  if (!value) return '';
  let parsed;
  try { parsed = new URL(value); } catch {
    throw new Problem(422, 'Use a complete HTTPS artifact URL.', {
      fields: [{ field: 'artifactUrl', rule: 'format', format: 'uri', message: 'Use a complete HTTPS artifact URL.' }],
    });
  }
  ensure(parsed.protocol === 'https:' && !parsed.username && !parsed.password, 422,
    'Use an HTTPS artifact URL without credentials.', {
      fields: [{ field: 'artifactUrl', rule: 'format', format: 'https-url', message: 'Use an HTTPS artifact URL without credentials.' }],
    });
  return parsed.href;
}

// Public, cookie-less endpoints accept any origin. Team endpoints retain CSRF checks.
async function bodyOf(request, url, { crossOrigin = false, max = 24_000, allowArray = false, allowPrimitive = false } = {}) {
  if (!crossOrigin) {
    ensure(!request.headers.has('Origin') || request.headers.get('Origin') === url.origin, 403, 'Use the team room origin.');
    ensure(request.headers.get('Sec-Fetch-Site') !== 'cross-site', 403, 'Cross-site writes are blocked.');
  }
  ensure(request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() === 'application/json', 415, 'Use application/json.');
  const reader = request.body?.getReader();
  ensure(reader, 400, 'Send valid JSON.', { code: 'invalid_json' });
  let size = 0;
  let source = '';
  const decoder = new TextDecoder();
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.byteLength;
      if (size > max) {
        // A cloned request tees the stream; awaiting cancellation can wait for
        // the untouched branch forever. Cancel this reader without blocking.
        reader.cancel().catch(() => {});
        throw new Problem(413, 'Request is too large.');
      }
      source += decoder.decode(part.value, { stream: true });
    }
  } finally { reader.releaseLock(); }
  let body;
  try { body = JSON.parse(source + decoder.decode()); } catch {
    throw new Problem(400, 'Send valid JSON.', { code: 'invalid_json' });
  }
  ensure(allowPrimitive || (body && typeof body === 'object' && (allowArray || !Array.isArray(body))), 422, 'Send a JSON object.', {
    code: 'validation_failed', fields: [{ field: '$', rule: 'type', expected: 'object', message: 'Send a JSON object.' }],
  });
  return body;
}

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Accept, Authorization, Mcp-Session-Id, Mcp-Protocol-Version, Mcp-Method, Mcp-Name, Last-Event-ID, Idempotency-Key, X-WAO-Sandbox, X-WAO-Sandbox-Owner, X-WAO-Dry-Run, X-WAO-Human-Confirmed, X-WAO-Workspace',
  'Access-Control-Expose-Headers': 'Mcp-Session-Id, Mcp-Protocol-Version, Allow, RateLimit-Limit, RateLimit-Remaining, RateLimit-Reset, Retry-After, X-WAO-Sandbox, X-WAO-Dry-Run, Idempotency-Replayed',
  'Access-Control-Max-Age': '86400',
};
function withCors(response) {
  const copy = new Response(response.body, response);
  for (const [key, value] of Object.entries(corsHeaders)) copy.headers.set(key, value);
  return copy;
}

export { Problem, ensure, json, normalizeError, problemResponse, allowMethod, hash, field, artifactUrl, bodyOf, corsHeaders, withCors };
