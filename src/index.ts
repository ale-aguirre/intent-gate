export { Dispatcher, type DispatcherOptions } from './dispatch.js';
export { ApprovalGate, type ApprovalGateOptions, type ApprovalTransport } from './approval.js';
export { classify, buildPrompt, ClassificationError } from './classifier.js';
export type {
  ApprovalDecision,
  ApprovalRequest,
  ClassifiedIntent,
  DispatchResult,
  DomainRegistry,
  DomainRoute,
  LlmFn,
} from './types.js';
