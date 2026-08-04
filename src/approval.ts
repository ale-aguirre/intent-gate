import type { ApprovalDecision, ApprovalRequest } from './types.js';

/**
 * Where a human answer comes from. Telegram buttons, a Slack action, a CLI
 * prompt, a web dialog: the gate does not care, it just awaits a decision.
 */
export type ApprovalTransport = (request: ApprovalRequest) => Promise<ApprovalDecision>;

export interface ApprovalGateOptions {
  transport: ApprovalTransport;
  /** How long to wait before giving up. Default 10 minutes. */
  timeoutMs?: number;
  /** Injected so tests do not have to wait in real time. */
  now?: () => number;
}

/**
 * Holds an action until a human answers, or until the wait expires.
 *
 * A timeout resolves to 'timeout' rather than throwing, and 'timeout' is not
 * 'approved'. The default on silence is that nothing happens, which is the
 * only safe default for an action that needed a human in the first place.
 */
export class ApprovalGate {
  private readonly transport: ApprovalTransport;
  private readonly timeoutMs: number;
  private readonly pending = new Map<string, ApprovalRequest>();

  constructor(options: ApprovalGateOptions) {
    this.transport = options.transport;
    this.timeoutMs = options.timeoutMs ?? 10 * 60 * 1000;
  }

  /** Requests approval and waits. Never rejects; a failed transport is a denial. */
  async request(request: ApprovalRequest): Promise<ApprovalDecision> {
    this.pending.set(request.id, request);

    let timer: ReturnType<typeof setTimeout> | undefined;
    const expiry = new Promise<ApprovalDecision>(resolve => {
      timer = setTimeout(() => resolve('timeout'), this.timeoutMs);
      // Do not hold the process open just because a human is slow.
      timer.unref?.();
    });

    try {
      return await Promise.race([this.transport(request), expiry]);
    } catch {
      // A transport that throws means nobody was actually asked. Treat that as
      // a rejection: failing closed is the whole point of the gate.
      return 'rejected';
    } finally {
      if (timer) clearTimeout(timer);
      this.pending.delete(request.id);
    }
  }

  /** Everything currently waiting on a human, for display. */
  list(): ApprovalRequest[] {
    return [...this.pending.values()];
  }

  isPending(id: string): boolean {
    return this.pending.has(id);
  }
}
