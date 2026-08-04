import { describe, it, expect, vi } from 'vitest';
import { ApprovalGate } from '../src/approval.js';
import type { ApprovalRequest } from '../src/types.js';

const request: ApprovalRequest = {
  id: 'req_1',
  domain: 'refund',
  input: 'money back please',
  intent: { domain: 'refund', confidence: 0.9 },
  reason: 'configured',
};

describe('ApprovalGate', () => {
  it('passes the decision through', async () => {
    const gate = new ApprovalGate({ transport: async () => 'approved' });
    await expect(gate.request(request)).resolves.toBe('approved');
  });

  it('resolves to timeout instead of hanging when nobody answers', async () => {
    vi.useFakeTimers();
    const gate = new ApprovalGate({
      transport: () => new Promise(() => {}), // never settles
      timeoutMs: 1000,
    });

    const pending = gate.request(request);
    await vi.advanceTimersByTimeAsync(1001);
    await expect(pending).resolves.toBe('timeout');
    vi.useRealTimers();
  });

  it('treats a transport failure as a rejection, not as approval', async () => {
    const gate = new ApprovalGate({
      transport: async () => {
        throw new Error('telegram is down');
      },
    });
    // Nobody was actually asked, so the safe answer is no.
    await expect(gate.request(request)).resolves.toBe('rejected');
  });

  it('reports what is waiting while it waits', async () => {
    let release: (d: 'approved') => void = () => {};
    const gate = new ApprovalGate({
      transport: () => new Promise(resolve => { release = resolve; }),
    });

    const pending = gate.request(request);
    expect(gate.isPending('req_1')).toBe(true);
    expect(gate.list()).toHaveLength(1);

    release('approved');
    await pending;
    expect(gate.isPending('req_1')).toBe(false);
    expect(gate.list()).toHaveLength(0);
  });

  it('clears the pending entry even when the transport throws', async () => {
    const gate = new ApprovalGate({
      transport: async () => { throw new Error('nope'); },
    });
    await gate.request(request);
    expect(gate.list()).toHaveLength(0);
  });
});
