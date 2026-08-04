/**
 * The contract between the model and the code.
 *
 * The model is asked for one thing only: which registered domain a message
 * belongs to. Everything downstream — which executor runs, whether a human has
 * to approve it, what the timeout is — comes from configuration the model
 * never sees and cannot influence.
 */

/** What the classifier is allowed to return. Nothing else is accepted. */
export interface ClassifiedIntent {
  /** Must be a key of the registry it was classified against. */
  domain: string;
  /** 0 to 1. Used for the escalation threshold, not by the model's choice. */
  confidence: number;
  /** Free text, for logs and debugging. Never used for control flow. */
  reasoning?: string;
}

/**
 * One entry of the registry: what actually happens for a domain.
 *
 * `handler` is a function reference, not a string. A model that returns a
 * handler name can send you looking for a file that does not exist; a model
 * that returns a registry key either matches or is rejected.
 */
export interface DomainRoute<TResult = unknown> {
  /** Shown to the classifier so it knows what this domain covers. */
  description: string;
  /** Runs when this domain is selected and any approval has passed. */
  handler: (input: string, intent: ClassifiedIntent) => Promise<TResult>;
  /** Authoritative. A model cannot mark an action safe. */
  requiresApproval?: boolean;
  /** Below this confidence the route escalates to approval. Default 0.6. */
  minConfidence?: number;
}

export type DomainRegistry<TResult = unknown> = Record<string, DomainRoute<TResult>>;

/** Injected so the library has no provider dependency and tests need no network. */
export type LlmFn = (system: string, user: string) => Promise<string>;

export type ApprovalDecision = 'approved' | 'rejected' | 'timeout';

/** Asked to approve; resolves with the human's answer, or 'timeout'. */
export type ApprovalRequest = {
  id: string;
  domain: string;
  input: string;
  intent: ClassifiedIntent;
  /** Why approval was required: config, or confidence below the threshold. */
  reason: 'configured' | 'low-confidence';
};

export interface DispatchResult<TResult = unknown> {
  status: 'executed' | 'rejected' | 'timeout' | 'unroutable';
  domain?: string;
  intent?: ClassifiedIntent;
  result?: TResult;
  /** Set when the classifier produced something the registry does not contain. */
  error?: string;
}
