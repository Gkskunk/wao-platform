import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ApprovalRequest } from "./envelope.ts";
import type { RunState } from "./types.ts";

export interface OutboxMessage {
  key: string;
  invoiceId: string;
  to: string;
  replyTo: string;
  body: string;
  paymentLink: string;
  approvalId: string;
  sentAt: string;
  simulated: true;
}

/**
 * File-backed state. Every write goes to a temp file first and is then renamed,
 * so a stop at any moment leaves the last good copy on disk.
 */
export class Store {
  readonly dir: string;

  constructor(dir: string) {
    this.dir = dir;
    mkdirSync(dir, { recursive: true });
  }

  private path(name: string): string {
    return join(this.dir, name);
  }

  private readJson<T>(name: string, fallback: T): T {
    const p = this.path(name);
    if (!existsSync(p)) return fallback;
    return JSON.parse(readFileSync(p, "utf8")) as T;
  }

  private writeJson(name: string, value: unknown): void {
    const p = this.path(name);
    const tmp = `${p}.${process.pid}.tmp`;
    writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`);
    renameSync(tmp, p);
  }

  /**
   * One writer at a time: run, approve and reject take an exclusive lock on the
   * home folder, so two runs cannot send the same reminder and an approval
   * cannot be overwritten by a run in progress.
   */
  async withLock<T>(fn: () => Promise<T>): Promise<T> {
    const lock = this.path(".lock");
    let fd: number;
    try {
      fd = openSync(lock, "wx");
    } catch {
      throw new Error(`another run or approval is in progress (if not, delete ${lock})`);
    }
    try {
      writeFileSync(fd, String(process.pid));
      return await fn();
    } finally {
      closeSync(fd);
      rmSync(lock, { force: true });
    }
  }

  loadState(): RunState | null {
    return this.readJson<RunState | null>("state.json", null);
  }

  saveState(state: RunState): void {
    this.writeJson("state.json", state);
  }

  loadApprovals(): ApprovalRequest[] {
    return this.readJson<ApprovalRequest[]>("approvals.json", []);
  }

  saveApprovals(list: ApprovalRequest[]): void {
    this.writeJson("approvals.json", list);
  }

  outbox(): OutboxMessage[] {
    const p = this.path("outbox.jsonl");
    if (!existsSync(p)) return [];
    return readFileSync(p, "utf8")
      .split("\n")
      .filter((line) => line.trim().length > 0)
      .map((line) => JSON.parse(line) as OutboxMessage);
  }

  /** Simulated send. Idempotent by key, so a resume after a crash never sends twice. */
  send(message: OutboxMessage): "sent" | "already_sent" {
    if (this.outbox().some((m) => m.key === message.key)) return "already_sent";
    appendFileSync(this.path("outbox.jsonl"), `${JSON.stringify(message)}\n`);
    return "sent";
  }

  appendTrace(event: Record<string, unknown>): void {
    appendFileSync(this.path("trace.jsonl"), `${JSON.stringify(event)}\n`);
  }
}
