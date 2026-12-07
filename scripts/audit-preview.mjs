import { createServer } from 'node:http';
import { readFile, access } from 'node:fs/promises';
import { resolve, extname } from 'node:path';
import worker from '../team/worker.mjs';
import { createD1, seedD1 } from '../tests/helpers/d1.mjs';
import { createFixtureAI } from '../tests/helpers/ai-fixture.mjs';

const root = resolve(new URL('../dist/team/', import.meta.url).pathname);
const db = createD1();
await seedD1(db);
const types = {'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.txt':'text/plain; charset=utf-8','.xml':'application/xml','.svg':'image/svg+xml'};
const env = { TEAM_DB: db, AI: createFixtureAI(), WAO_LOCAL_FIXTURE: true, WAO_SIGNUP_MODE: 'open', ASSETS: {async fetch(request) {
  const url = new URL(request.url);
  let path = resolve(root, '.' + url.pathname);
  if (!path.startsWith(root + '/') && path !== root) return new Response('Not found', {status:404});
  if (url.pathname === '/') path = resolve(root,'index.html');
  try { await access(path); }
  catch { path = resolve(root, 'index.html'); } // Intentionally reproduces Pages SPA fallback; worker must reject it.
  try { return new Response(await readFile(path), {headers:{'Content-Type':types[extname(path)]??'application/octet-stream'}}); }
  catch { return new Response('Build the app first.',{status:503}); }
}}};
const port = Number(process.env.PORT || 8788);
const server = createServer(async (incoming, outgoing) => {
  try {
    const chunks=[];for await(const chunk of incoming)chunks.push(chunk);
    const request = new Request('http://127.0.0.1:'+port+incoming.url,{method:incoming.method,headers:incoming.headers,body:['GET','HEAD'].includes(incoming.method)?undefined:Buffer.concat(chunks)});
    const response = await worker.fetch(request,env);
    outgoing.writeHead(response.status,Object.fromEntries(response.headers));
    outgoing.end(Buffer.from(await response.arrayBuffer()));
  } catch(error) {console.error(error);outgoing.writeHead(500,{'Content-Type':'application/json'});outgoing.end(JSON.stringify({error:{code:'test_server_error',message:error.message}}));}
});
server.listen(port,'127.0.0.1',()=>console.log(`WAO isolated local preview listening on ${port}. SQLite is in-memory; AI is a fixture. No production writes or paid model calls.`));
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>server.close(()=>{db.close();process.exit(0);}));
