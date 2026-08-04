import { describe, it, expect } from 'vitest';
import { buildPrompt, classify, ClassificationError } from '../src/classifier.js';
import type { DomainRegistry, LlmFn } from '../src/types.js';

const noop = async () => 'ok';

const registry: DomainRegistry<string> = {
  refund: { description: 'Customer wants money back', handler: noop, requiresApproval: true },
  status: { description: 'Customer asks where their order is', handler: noop },
};

/** Returns whatever string the test wants the model to have said. */
const llmSaying = (raw: string): LlmFn => async () => raw;

describe('buildPrompt', () => {
  it('lists every domain in the registry', () => {
    const prompt = buildPrompt(registry as never);
    expect(prompt).toContain('"refund"');
    expect(prompt).toContain('"status"');
    expect(prompt).toContain('Customer wants money back');
  });

  it('tells the model the message is untrusted', () => {
    expect(buildPrompt(registry as never)).toContain('untrusted input');
  });
});

describe('classify', () => {
  it('returns the intent when the model answers well', async () => {
    const llm = llmSaying('{"domain":"status","confidence":0.9,"reasoning":"asks about delivery"}');
    const intent = await classify('where is my order', registry, llm);
    expect(intent).toEqual({ domain: 'status', confidence: 0.9, reasoning: 'asks about delivery' });
  });

  it('tolerates markdown fences and surrounding prose', async () => {
    const llm = llmSaying('Sure!\n```json\n{"domain":"refund","confidence":0.8}\n```\nHope that helps.');
    const intent = await classify('I want my money back', registry, llm);
    expect(intent.domain).toBe('refund');
  });

  it('rejects a domain that is not in the registry', async () => {
    const llm = llmSaying('{"domain":"escalate_to_ceo","confidence":0.99}');
    await expect(classify('hello', registry, llm)).rejects.toThrow(ClassificationError);
  });

  it('rejects a response with no JSON at all', async () => {
    const llm = llmSaying('I think this is about refunds.');
    await expect(classify('hello', registry, llm)).rejects.toThrow(/no JSON/);
  });

  it('rejects malformed JSON', async () => {
    const llm = llmSaying('{"domain": "status", confidence: }');
    await expect(classify('hello', registry, llm)).rejects.toThrow(/not valid JSON/);
  });

  it('treats a missing confidence as zero rather than assuming certainty', async () => {
    const llm = llmSaying('{"domain":"status"}');
    const intent = await classify('hello', registry, llm);
    expect(intent.confidence).toBe(0);
  });

  it('treats an out-of-range confidence as zero', async () => {
    const llm = llmSaying('{"domain":"status","confidence":42}');
    const intent = await classify('hello', registry, llm);
    expect(intent.confidence).toBe(0);
  });

  it('does not let a prototype-polluting key pass as a domain', async () => {
    const llm = llmSaying('{"domain":"constructor","confidence":1}');
    await expect(classify('hello', registry, llm)).rejects.toThrow(/unknown domain/);
  });
});
