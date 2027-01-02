import type { Store } from "./store.ts";

export type SpanAttrs = Record<string, string | number | boolean>;

export interface Tracer {
  span<T>(name: string, attrs: SpanAttrs, fn: (set: (more: SpanAttrs) => void) => Promise<T>): Promise<T>;
  shutdown(): Promise<void>;
}

interface OtelSpan {
  setAttributes(attrs: SpanAttrs): void;
  recordException(err: unknown): void;
  end(): void;
}
interface OtelTracer {
  startSpan(name: string): OtelSpan;
}
interface RemoteTracing {
  tracer: OtelTracer;
  shutdown: () => Promise<void>;
}

/**
 * Optional Future AGI tracing. Loads @traceai/fi-core only when FI_API_KEY and
 * FI_SECRET_KEY are set and the packages are installed (see README). Module
 * names are held in variables so the demo builds and runs without them.
 */
async function loadFutureAgi(): Promise<RemoteTracing | null> {
  if (!process.env.FI_API_KEY || !process.env.FI_SECRET_KEY) return null;
  const fiCore = "@traceai/fi-core";
  const otelApi = "@opentelemetry/api";
  try {
    const fi = (await import(fiCore)) as {
      register: (opts: Record<string, unknown>) => { shutdown?: () => Promise<void> };
      ProjectType: { EXPERIMENT: unknown };
    };
    const otel = (await import(otelApi)) as { trace: { getTracer: (name: string) => OtelTracer } };
    const provider = fi.register({
      projectName: process.env.FI_PROJECT_NAME ?? "chamber-clerk",
      projectType: fi.ProjectType.EXPERIMENT,
      projectVersionName: process.env.FI_PROJECT_VERSION ?? "v0.1.0",
    });
    return {
      tracer: otel.trace.getTracer("chamber-clerk"),
      shutdown: async () => {
        await provider.shutdown?.();
      },
    };
  } catch (err) {
    console.warn(`Future AGI tracing is off: ${(err as Error).message}`);
    return null;
  }
}

/** Writes every span to runs/trace.jsonl and, when configured, to Future AGI. */
export async function createTracer(store: Store, runId: string): Promise<Tracer> {
  const remote = await loadFutureAgi();
  let seq = 0;
  return {
    async span(name, attrs, fn) {
      const id = ++seq;
      const started = Date.now();
      const extra: SpanAttrs = {};
      const remoteSpan = remote?.tracer.startSpan(name);
      remoteSpan?.setAttributes({ "run.id": runId, ...attrs });
      try {
        const result = await fn((more) => Object.assign(extra, more));
        store.appendTrace({ runId, span: id, name, status: "ok", ms: Date.now() - started, ...attrs, ...extra });
        remoteSpan?.setAttributes(extra);
        return result;
      } catch (err) {
        store.appendTrace({ runId, span: id, name, status: "error", ms: Date.now() - started, error: String(err), ...attrs, ...extra });
        remoteSpan?.recordException(err);
        throw err;
      } finally {
        remoteSpan?.end();
      }
    },
    async shutdown() {
      await remote?.shutdown();
    },
  };
}
