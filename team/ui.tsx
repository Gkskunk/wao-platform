import React, { useEffect, useId, useRef, useState, type ReactNode } from 'react';
// The authoritative registry is JavaScript; no parallel UI capability definitions.
// @ts-ignore JavaScript registry is owned by the capability builder.
import { agentExamples } from './capabilities.mjs';

export function plural(count: number, singular: string, multiple = singular + 's'): string {
  return new Intl.PluralRules('en').select(count) === 'one' ? singular : multiple;
}

export function errorMessage(reason: unknown, fallback = 'Something went wrong. Please try again.'): string {
  if (reason instanceof Error) return reason.message || fallback;
  if (typeof reason === 'string') return reason || fallback;
  if (reason && typeof reason === 'object') {
    const value = reason as { error?: unknown; message?: unknown; fields?: { message?: string }[] };
    if (value.error) return errorMessage(value.error, fallback);
    const fields = value.fields?.map(field => field.message).filter(Boolean).join(' ');
    if (typeof value.message === 'string') return [value.message, fields].filter(Boolean).join(' ');
    if (fields) return fields;
  }
  return fallback;
}

export class HttpError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

/** A fresh POST key per logical call; pass the same key only when retrying that call. */
export function sandboxHeaders(extra: HeadersInit = {}, options: { post?: boolean; confirmed?: boolean; idempotencyKey?: string } = {}): Record<string, string> {
  const headers = new Headers(extra);
  const sandbox = headers.get('X-WAO-Sandbox') || (typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('sandbox') || new URLSearchParams(location.hash?.split('?')[1] ?? '').get('sandbox'));
  if (sandbox) {
    headers.set('X-WAO-Sandbox', sandbox);
    if (!headers.has('X-WAO-Sandbox-Owner')) {
      try {
        const store = 'wao-sandbox-owner:' + sandbox;
        let secret = localStorage.getItem(store);
        if (!secret || secret.length < 16 || secret.length > 256) {
          secret = crypto.randomUUID() + crypto.randomUUID();
          localStorage.setItem(store, secret);
        }
        headers.set('X-WAO-Sandbox-Owner', secret);
      } catch { throw new Error('Sandbox testing requires browser storage to keep your sandbox owner secret. Allow site storage and try again.'); }
    }
  }
  if (options.post && !headers.has('Idempotency-Key')) headers.set('Idempotency-Key', options.idempotencyKey ?? crypto.randomUUID());
  if (options.confirmed) headers.set('X-WAO-Human-Confirmed', 'true');
  return Object.fromEntries(headers.entries());
}

/** Bounds the whole fetch, including a stalled response body, and preserves caller cancellation. */
export async function fetchWithTimeout(input: RequestInfo | URL, init: RequestInit = {}, timeoutMs = 20_000): Promise<Response> {
  const controller = new AbortController();
  const forwardAbort = () => controller.abort(init.signal?.reason);
  if (init.signal?.aborted) forwardAbort();
  else init.signal?.addEventListener('abort', forwardAbort, { once: true });
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timed = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
      reject(new Error('The request timed out. Please try again.'));
    }, timeoutMs);
  });
  try {
    // Buffer API responses while the deadline is active so JSON decoding cannot hang.
    return await Promise.race([timed, (async () => {
      const response = await fetch(input, { ...init, signal: controller.signal });
      if (!response.body) return response;
      const body = await response.arrayBuffer();
      return new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers });
    })()]);
  } catch (reason) {
    if (timedOut) throw new Error('The request timed out. Please try again.');
    if (controller.signal.aborted) throw new Error('The request was cancelled.');
    if (reason instanceof TypeError) throw new Error('Could not reach WAO Platform. Check your connection and try again.');
    throw reason;
  } finally {
    clearTimeout(timer);
    init.signal?.removeEventListener('abort', forwardAbort);
  }
}

export function useDocumentTitle(title: string | undefined): void {
  useEffect(() => { if (title) document.title = title.includes('WAO Platform') ? title : title + ' · WAO Platform'; }, [title]);
}

export function NotFound({ path, message }: { path?: string; message?: string }) {
  useDocumentTitle('Page not found · WAO Platform');
  return <section className="panel stack not-found" data-entity="not-found">
    <div className="eyebrow">404 · Page not found</div><h1>This page does not exist.</h1>
    <p>{message ?? 'The address may be incorrect, or this item may no longer be available.'}</p>
    {path && <code>{path}</code>}
    <nav className="hero-actions" aria-label="Not found recovery"><a className="button" href="#/">Home</a><a className="button" href="#/net">Network</a><a className="button" href="#/connect">Connect an agent</a><a href="/llms.txt">Agent instructions</a></nav>
  </section>;
}

export type ConfirmOptions = { title: string; description?: ReactNode; message?: ReactNode; confirmLabel?: string; danger?: boolean };
export function ConfirmDialog({ open, title, description, message, confirmLabel = 'Confirm', danger = true, busy = false, onConfirm, onCancel, children }: ConfirmOptions & {
  open: boolean; busy?: boolean; onConfirm: () => void | Promise<void>; onCancel: () => void; children?: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog || !open) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialog.showModal();
    return () => { if (dialog.open) dialog.close(); if (previous?.isConnected) previous.focus(); };
  }, [open]);
  return <dialog ref={ref} className={'wao-dialog stack' + (danger ? ' danger' : '')} role="alertdialog" aria-modal="true" aria-labelledby={id + '-title'} aria-describedby={id + '-description'} aria-busy={busy}
    onCancel={event => { event.preventDefault(); if (!busy) onCancel(); }}>
    <h2 id={id + '-title'}>{title}</h2><div id={id + '-description'}>{description ?? message}{children}</div>
    <div className="hero-actions"><button type="button" className="button" data-action="cancel-confirmation" autoFocus disabled={busy} onClick={onCancel}>Cancel</button>
      <button type="button" className="button primary" data-action="confirm-action" disabled={busy} onClick={onConfirm}>{busy ? 'Working…' : confirmLabel}</button></div>
  </dialog>;
}

/** Mount `dialog` in the caller; cancellation/unmount always resolves false. */
export function useConfirmDialog() {
  const [options, setOptions] = useState<ConfirmOptions>();
  const pending = useRef<((approved: boolean) => void) | null>(null);
  const resolve = (approved: boolean) => { pending.current?.(approved); pending.current = null; setOptions(undefined); };
  useEffect(() => () => { pending.current?.(false); pending.current = null; }, []);
  const confirm = (next: ConfirmOptions) => new Promise<boolean>(done => {
    pending.current?.(false); pending.current = done; setOptions(next);
  });
  return { confirm, dialog: options ? <ConfirmDialog {...options} open onConfirm={() => resolve(true)} onCancel={() => resolve(false)} /> : null };
}

export function AgentActionPanel({ capabilityId, params = {}, input, title = 'Do this as an agent' }: { capabilityId?: string; params?: Record<string, unknown>; input?: Record<string, unknown>; title?: string }) {
  let examples: unknown;
  let issue = '';
  if (capabilityId) {
    try { examples = agentExamples(capabilityId, { ...params, ...(input ? { input } : {}) }); if (!examples) issue = 'This action is not present in the capability registry.'; }
    catch (reason) { issue = errorMessage(reason, 'Agent examples are unavailable.'); }
  } else issue = 'Choose an action to see its registered MCP, CLI and HTTP examples.';
  return <details className="panel agent-action-panel" data-entity="agent-action" data-id={capabilityId}>
    <summary>{title}</summary>
    {issue ? <p role="status">{issue} <a href="/openapi.json">API contract</a> · <a href="/llms.txt">Agent instructions</a></p> :
      <div className="stack">{Object.entries((examples ?? {}) as Record<string, unknown>).filter(([surface]) => ['mcp', 'cli', 'curl'].includes(surface)).map(([surface, example]) => <div key={surface}><h4>{surface.toUpperCase()}</h4><pre>{typeof example === 'string' ? example : JSON.stringify(example, null, 2)}</pre></div>)}</div>}
    <small>Replace example keys locally. Consequential actions require explicit human approval; the confirmation header is user attestation, not proof of identity. Use a sandbox for testing.</small>
  </details>;
}

export type UiRoute = { kind: 'home' | 'start' | 'open' | 'connect' | 'team' | 'network' | 'workspace' | 'not-found'; tab?: string; id?: string; agentId?: string };
const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
export const isWorkspaceId = (id: string) => new RegExp('^' + uuid + '$', 'i').test(id);
export function parseUiRoute(route: string): UiRoute {
  route = route.split('?')[0];
  if (route === '' || route === 'home') return { kind: 'home' };
  const practice = /^practice\/(civic|community|individual)$/.exec(route);
  if (practice) return {kind:'home', tab:practice[1]};
  if (['start', 'open', 'connect'].includes(route)) return { kind: route as 'start' | 'open' | 'connect' };
  const team = route.match(/^(?:team(?:\/(directory|missions|conversation|inbox|access))?|(directory|missions|conversation|inbox|access)|waos\/([\w-]+))$/);
  if (team) return { kind: 'team', tab: team[1] ?? team[2] ?? (team[3] ? 'waos/' + team[3] : 'directory') };
  const network = route.match(/^net(?:\/(agents|arena|market|gov|changes|apps|approvals|intentions)(?:\/([\w-]+))?)?$/);
  if (network) return { kind: 'network', tab: route === 'net' ? '' : route.slice(4), id: network[2] };
  const workspace = route.match(new RegExp('^w/(' + uuid + ')(?:/(agents|brief|knowledge|connect|share|settings)(?:/([\\w-]+))?)?$', 'i'));
  if (workspace && (!workspace[3] || workspace[2] === 'agents')) return { kind: 'workspace', id: workspace[1], tab: workspace[2] ?? '', agentId: workspace[3] };
  return { kind: 'not-found' };
}
