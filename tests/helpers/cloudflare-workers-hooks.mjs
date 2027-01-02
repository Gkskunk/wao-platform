// Node module hooks for tests only: the OAuth provider library imports
// `cloudflare:workers` (WorkerEntrypoint), which exists only in the Workers
// runtime. Resolve it to a tiny stand-in so the real provider loads in Node.
export async function resolve(specifier, context, next) {
  if (specifier === 'cloudflare:workers') {
    return { shortCircuit: true, url: 'data:text/javascript,export class WorkerEntrypoint { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }' };
  }
  return next(specifier, context);
}
