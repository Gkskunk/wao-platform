import test from 'node:test';
import assert from 'node:assert/strict';
import { Problem, ensure, json, normalizeError, problemResponse, allowMethod, field, artifactUrl, bodyOf, withCors } from '../team/http.mjs';

const url = new URL('https://wao.test/api/public/contributions');
const request = (body, headers = { 'Content-Type': 'application/json' }) => new Request(url, { method: 'POST', body, headers });

test('Problem supports old constructors and normalized optional details', async () => {
  const fields = [{ field: 'title', rule: 'minLength', min: 5, message: 'Title is too short.' }];
  const failure = new Problem(400, 'Fix the contribution.', { code: 'validation_failed', fields, docs: '/llms.txt#contributions' });
  assert.equal(failure.status, 400);
  assert.equal(failure.message, 'Fix the contribution.');
  assert.deepEqual(await problemResponse(failure).json(), { error: { code: 'validation_failed', message: failure.message, fields, docs: '/llms.txt#contributions' } });
  assert.equal(normalizeError(new Problem(404, 'Missing.')).code, 'not_found');
  assert.throws(() => ensure(false, 403, 'Forbidden.'), { status: 403, code: 'forbidden' });
});

test('json normalizes legacy REST strings without discarding root metadata or status', async () => {
  const response = json({ error: 'legacy', message: 'Missing route.', retry: false }, 404, { 'X-Test': 'kept' });
  assert.equal(response.status, 404);
  assert.equal(response.headers.get('X-Test'), 'kept');
  assert.match(response.headers.get('Content-Type'), /^application\/json/);
  assert.deepEqual(await response.json(), { error: { code: 'not_found', message: 'Missing route.' }, message: 'Missing route.', retry: false });
  assert.deepEqual(await json({ jsonrpc: '2.0', id: 1, error: { code: -32600, message: 'Invalid Request.' } }, 400).json(), { jsonrpc: '2.0', id: 1, error: { code: -32600, message: 'Invalid Request.' } });
  assert.deepEqual(await json({ status: 'pending' }).json(), { status: 'pending' });
  assert.deepEqual(await json({ error: { code: 'human_confirmation_required', message: 'Approve first.', status: 403, approvalUrl: '/#/approve/test' }, approvalId: 'test' }, 403).json(), {
    error: { code: 'human_confirmation_required', message: 'Approve first.', status: 403, approvalUrl: '/#/approve/test' }, approvalId: 'test',
  });
});

test('method and rate errors preserve Allow, Retry-After, and CORS exposure', async () => {
  let failure;
  try { allowMethod(new Request(url), ['POST']); } catch (error) { failure = error; }
  const response = withCors(problemResponse(failure));
  assert.equal(response.status, 405);
  assert.equal(response.headers.get('Allow'), 'POST');
  assert.equal((await response.json()).error.code, 'method_not_allowed');
  assert.match(response.headers.get('Access-Control-Allow-Headers'), /Idempotency-Key/);
  assert.match(response.headers.get('Access-Control-Expose-Headers'), /Retry-After/);
  const limited = problemResponse(new Problem(429, 'Tomorrow.', { headers: { 'Retry-After': '120' } }), { 'RateLimit-Remaining': '0' });
  assert.equal(limited.headers.get('Retry-After'), '120');
  assert.equal(limited.headers.get('RateLimit-Remaining'), '0');
});

test('unexpected exceptions do not leak internals', async () => {
  const response = problemResponse(new Error('D1 secret SQL details'));
  assert.equal(response.status, 500);
  assert.equal((await response.json()).error.message, 'Request failed. Try again shortly.');
});

test('field validators include machine-readable rules and reject wrong optional types', () => {
  assert.throws(() => field({}, 'title', 'Title', 5, 120), error => error.code === 'validation_failed' && error.fields[0].field === 'title' && error.fields[0].min === 5);
  assert.throws(() => artifactUrl({ artifactUrl: 12 }), error => error.fields[0].rule === 'type');
  assert.throws(() => artifactUrl({ artifactUrl: 'http://wao.test' }), error => error.fields[0].format === 'https-url');
  assert.equal(artifactUrl({}), '');
  assert.equal(artifactUrl({ artifactUrl: 'https://wao.test' }), 'https://wao.test/');
});

test('bodyOf distinguishes content type, malformed JSON, oversized input and object validation', async () => {
  await assert.rejects(bodyOf(request('{}', {}), url, { crossOrigin: true }), { status: 415, code: 'unsupported_media_type' });
  await assert.rejects(bodyOf(request('{'), url, { crossOrigin: true }), { status: 400, code: 'invalid_json' });
  await assert.rejects(bodyOf(request('[]'), url, { crossOrigin: true }), { status: 422, code: 'validation_failed' });
  await assert.rejects(bodyOf(request('{"long":"value"}'), url, { crossOrigin: true, max: 4 }), { status: 413 });
  assert.deepEqual(await bodyOf(request('{}', { 'Content-Type': 'Application/JSON; charset=UTF-8' }), url), {});
  assert.equal(await bodyOf(request('null'), url, { allowPrimitive: true }), null);
});

test('cookie-authenticated requests retain same-origin write protection', async () => {
  await assert.rejects(bodyOf(request('{}', { 'Content-Type': 'application/json', Origin: 'https://other.test' }), url), { status: 403 });
  await assert.rejects(bodyOf(request('{}', { 'Content-Type': 'application/json', 'Sec-Fetch-Site': 'cross-site' }), url), { status: 403 });
});
