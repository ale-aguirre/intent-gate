import { classify, ClassificationError } from './classifier.js';
import type { ApprovalGate } from './approval.js';
import type { ClassifiedIntent, DispatchResult, DomainRegistry, LlmFn } from './types.js';

export interface DispatcherOptions<T> {
  registry: DomainRegistry<T>;
  llm: LlmFn;
  /** Omit to run without a human in the loop. Routes needing approval then fail closed. */
  gate?: ApprovalGate;
  /** Default floor when a route does not set its own. */
  minConfidence?: number;
  /** Injected for deterministic ids in tests. */
  idFactory?: () => string;
}

const DEFAULT_MIN_CONFIDENCE = 0.6;

let counter = 0;
const defaultIdFactory = () => `req_${Date.now().toString(36)}_${(counter++).toString(36)}`;

/**
 * Classify, route, gate, execute.
 *
 * The order matters and the split matters. The model participates in exactly
 * one step, and its answer is a key that either exists in the registry or is
 * thrown away. Approval is decided by the registry and the confidence floor,
 * never by the model, so no phrasing of an incoming message can talk the
 * system out of asking a human.
 */
export class Dispatcher<T = unknown> {
  private readonly registry: DomainRegistry<T>;
  private readonly llm: LlmFn;
  private readonly gate?: ApprovalGate;
  private readonly minConfidence: number;
  private readonly newId: () => string;

  constructor(options: DispatcherOptions<T>) {
    this.registry = options.registry;
    this.llm = options.llm;
    this.gate = options.gate;
    this.minConfidence = options.minConfidence ?? DEFAULT_MIN_CONFIDENCE;
    this.newId = options.idFactory ?? defaultIdFactory;
  }

  async dispatch(input: string): Promise<DispatchResult<T>> {
    let intent: ClassifiedIntent;
    try {
      intent = await classify(input, this.registry, this.llm);
    } catch (err) {
      // An unroutable message is a normal outcome, not an exception to bubble.
      // Callers get a status they can branch on and the raw reason for logs.
      return {
        status: 'unroutable',
        error: err instanceof ClassificationError ? err.message : String(err),
      };
    }

    // classify() only returns keys that exist, so this is defensive rather than
    // expected. Kept as a guard because "the classifier promised" is not a
    // property the type system can hold us to.
    const route = this.registry[intent.domain];
    if (!route) {
      return { status: 'unroutable', intent, error: `no route for "${intent.domain}"` };
    }

    const floor = route.minConfidence ?? this.minConfidence;
    const lowConfidence = intent.confidence < floor;
    const needsApproval = route.requiresApproval === true || lowConfidence;

    if (needsApproval) {
      if (!this.gate) {
        // No gate configured but the route demands one. Refusing to run is the
        // only correct answer: silently proceeding would turn a safety
        // requirement into a no-op.
        return {
          status: 'rejected',
          domain: intent.domain,
          intent,
          error: 'route requires approval but no gate is configured',
        };
      }

      const decision = await this.gate.request({
        id: this.newId(),
        domain: intent.domain,
        input,
        intent,
        reason: route.requiresApproval === true ? 'configured' : 'low-confidence',
      });

      if (decision !== 'approved') {
        return { status: decision === 'timeout' ? 'timeout' : 'rejected', domain: intent.domain, intent };
      }
    }

    const result = await route.handler(input, intent);
    return { status: 'executed', domain: intent.domain, intent, result };
  }
}
