// Phase 0 packaging experiment (a): JS Pages advanced-mode worker stays the front door and
// delegates selected routes to the workers-rs module when WAO_RUST_SPIKE === "on".
import js from './_worker_js_original.js';
import rust from './_rust/index.js';

function rustRoute(url) {
  const p = url.pathname;
  return p === '/llms.txt' || p.startsWith('/api/public/reputation/') || p === '/mcp' || p === '/mcp/' || p.startsWith('/__rust/');
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (env.WAO_RUST_SPIKE === 'on' && rustRoute(url)) {
      if (typeof rust === 'function') { const inst = new rust(ctx, env); return inst.fetch(request); }
      if (rust && typeof rust.fetch === 'function') return rust.fetch(request, env, ctx);
      return new Response('rust export shape: ' + typeof rust, { status: 500 });
    }
    return js.fetch(request, env, ctx);
  }
};
