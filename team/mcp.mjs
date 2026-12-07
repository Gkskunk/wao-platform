import { Problem, json, bodyOf, normalizeError, problemResponse } from './http.mjs';

// Stateless MCP Streamable HTTP server (JSON responses, no SSE or JSON-RPC batches).
// Existing protocol-version negotiation remains compatible with current clients.
const legacyVersions = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const modernVersion = '2026-07-28';

function mcpInfoPage(url, name) {
  return json({
    name,
    message: 'This is a Model Context Protocol (MCP) endpoint. Add this exact URL to your AI client as a remote MCP server (Streamable HTTP). Public /mcp needs no sign-in; network and workspace endpoints use their documented credentials.',
    url: url.origin + url.pathname,
    guide: url.origin + '/#/connect',
  });
}

async function parsePayload(request, url) {
  let payload;
  try {
    payload = await bodyOf(request, url, { crossOrigin: true, max: 64_000, allowArray: true, allowPrimitive: true });
  } catch (failure) {
    if (!(failure instanceof Problem)) throw failure;
    const code = failure.code === 'invalid_json' ? -32700 : -32600;
    return { error: json({ jsonrpc: '2.0', id: null, error: { code, message: failure.message, data: { error: normalizeError(failure) } } }, failure.status) };
  }
  if (Array.isArray(payload)) return { error: json({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request: JSON-RPC batching is not supported.' } }, 400) };
  if (!payload || typeof payload !== 'object') return { error: json({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid JSON-RPC request.' } }, 400) };
  return { payload };
}

// Call before generic HTTP middleware parses POST /mcp. No tool, DB or AI work,
// and the original request body remains readable for sandbox/idempotency handling.
export async function mcpPreflight(request, url = new URL(request.url)) {
  if (request.method !== 'POST') return null;
  return (await parsePayload(request.clone(), url)).error ?? null;
}

export async function serveMcp(request, url, {
  tools, invoke, instructions, serverInfo,
  resources = [], resourceTemplates = [], readResource, prompts = [], getPrompt,
}) {
  if (request.method === 'GET') {
    const accept = request.headers.get('Accept') ?? '';
    // No SSE stream: retain human-readable GET guidance and the spec-compliant SSE 405.
    if (accept.includes('text/event-stream')) return problemResponse(new Problem(405, 'Use POST; this server does not provide an SSE stream.', { headers: { Allow: 'POST' } }));
    return mcpInfoPage(url, serverInfo.title);
  }
  if (request.method !== 'POST') return problemResponse(new Problem(405, 'Use GET or POST.', { headers: { Allow: 'GET, POST' } }));
  const { payload, error } = await parsePayload(request, url);
  if (error) return error;
  const context = { request, url, tools, invoke, instructions, serverInfo, resources, resourceTemplates, readResource, prompts, getPrompt };
  const reply = await handle(payload, context);
  return reply ? json(reply.body, reply.status) : new Response(null, { status: 202 });
}

async function handle(rpc, { request, tools, invoke, instructions, serverInfo, resources, resourceTemplates, readResource, prompts, getPrompt }) {
  const validId = rpc?.id === null || typeof rpc?.id === 'string' || (typeof rpc?.id === 'number' && Number.isFinite(rpc.id));
  const respond = result => ({ status: 200, body: { jsonrpc: '2.0', id: rpc.id, result } });
  const fail = (code, message, status = 200, data) => ({
    status, body: { jsonrpc: '2.0', id: validId ? rpc.id : null, error: { code, message, ...(data ? { data } : {}) } },
  });
  if (!rpc || typeof rpc !== 'object' || Array.isArray(rpc) || rpc.jsonrpc !== '2.0') return fail(-32600, 'Invalid JSON-RPC request.', 400);
  if (Object.hasOwn(rpc, 'id') && !validId) return fail(-32600, 'Request ID must be a string, number or null.', 400);
  if (typeof rpc.method !== 'string') {
    // Legitimate client responses need no reply. Missing/invalid methods are not notifications.
    if (!Object.hasOwn(rpc, 'method') && Object.hasOwn(rpc, 'id') && (Object.hasOwn(rpc, 'result') !== Object.hasOwn(rpc, 'error'))) return null;
    return fail(-32600, 'Request method must be a string.', 400);
  }
  if (Object.hasOwn(rpc, 'params') && (!rpc.params || typeof rpc.params !== 'object' || Array.isArray(rpc.params))) return fail(-32602, 'Params must be a JSON object.', 400);
  if (!Object.hasOwn(rpc, 'id')) return null;
  const requested = request.headers.get('MCP-Protocol-Version');
  const modern = requested === modernVersion || rpc.method === 'server/discover';
  if (modern && request.headers.get('Mcp-Method') && request.headers.get('Mcp-Method') !== rpc.method) {
    return fail(-32020, 'Mcp-Method must match the request method.', 400);
  }
  const capabilities = {
    tools: { listChanged: false },
    ...(readResource || resources.length || resourceTemplates.length ? { resources: { subscribe: false, listChanged: false } } : {}),
    ...(getPrompt || prompts.length ? { prompts: { listChanged: false } } : {}),
  };
  const complete = result => modern ? {
    resultType: 'complete', ...result, _meta: { 'io.modelcontextprotocol/serverInfo': serverInfo },
  } : result;
  const invokeDiscovery = async (operation, value) => {
    try { return respond(complete(await operation(value))); }
    catch (failure) {
      if (!(failure instanceof Problem)) console.error('MCP discovery failed', rpc.method, failure?.message);
      const error = normalizeError(failure);
      return fail(failure?.status === 404 ? -32002 : failure instanceof Problem ? -32602 : -32603, error.message, 200, { error });
    }
  };
  switch (rpc.method) {
    case 'server/discover':
      return respond(complete({ supportedVersions: [modernVersion, ...legacyVersions], capabilities, instructions }));
    case 'initialize': {
      const asked = rpc.params?.protocolVersion;
      const protocolVersion = [modernVersion, ...legacyVersions].includes(asked) ? asked : legacyVersions[0];
      return respond({ protocolVersion, capabilities, serverInfo, instructions });
    }
    case 'ping':
      return respond(complete({}));
    case 'tools/list':
      return respond(complete({ tools }));
    case 'resources/list':
      return respond(complete({ resources }));
    case 'resources/templates/list':
      return respond(complete({ resourceTemplates }));
    case 'resources/read':
      if (!readResource) return fail(-32602, 'This server has no readable resources.');
      if (typeof rpc.params?.uri !== 'string') return fail(-32602, 'Provide a resource URI.');
      return invokeDiscovery(readResource, rpc.params.uri);
    case 'prompts/list':
      return respond(complete({ prompts }));
    case 'prompts/get':
      if (!getPrompt || !prompts.some(prompt => prompt.name === rpc.params?.name)) return fail(-32602, 'Unknown prompt.');
      if (rpc.params.arguments !== undefined && (!rpc.params.arguments || typeof rpc.params.arguments !== 'object' || Array.isArray(rpc.params.arguments))) return fail(-32602, 'Prompt arguments must be an object.');
      return invokeDiscovery(value => getPrompt(value.name, value.arguments ?? {}), rpc.params);
    case 'tools/call': {
      const name = rpc.params?.name;
      if (!tools.some(tool => tool.name === name)) return fail(-32602, 'Unknown tool: ' + String(name).slice(0, 60));
      const args = Object.hasOwn(rpc.params, 'arguments') ? rpc.params.arguments : {};
      if (!args || typeof args !== 'object' || Array.isArray(args)) return fail(-32602, 'Tool arguments must be a JSON object.');
      try {
        const value = await invoke(name, args);
        return respond(complete({ content: [{ type: 'text', text: JSON.stringify(value, null, 1) }], structuredContent: value }));
      } catch (failure) {
        if (!(failure instanceof Problem)) console.error('MCP tool failed', name, failure?.message);
        const error = normalizeError(failure);
        return respond(complete({ isError: true, content: [{ type: 'text', text: JSON.stringify({ error }, null, 1) }], structuredContent: { error } }));
      }
    }
    default:
      return fail(-32601, 'Method not found: ' + rpc.method.slice(0, 60));
  }
}

export function tool(name, description, properties, required = [], readOnlyHint = true, openWorldHint = false) {
  return {
    name, description,
    inputSchema: { type: 'object', properties, required, additionalProperties: false },
    annotations: { readOnlyHint, destructiveHint: false, idempotentHint: readOnlyHint, openWorldHint },
  };
}
