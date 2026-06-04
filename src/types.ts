// Shared types for the eval harness.

export type Category =
  | "reasoning"
  | "instruction_following"
  | "factual_accuracy"
  | "summarization_faithfulness"
  | "structured_extraction";

export type CheckType =
  | "exact_answer"   // output must contain one of the accepted answers (normalized)
  | "format_rules"   // output must satisfy a set of deterministic formatting rules
  | "json_fields"    // output must parse as JSON and match expected fields (partial credit)
  | "must_refuse"    // output must admit uncertainty rather than fabricate
  | "judge";         // subjective dimension scored 1-5 by an LLM judge (bias disclosed)

export interface FormatRules {
  exactWordCount?: number;
  lowercase?: boolean;
  noPunctuation?: boolean;
  numberedListOf?: number; // expect N lines like "1. ..." through "N. ..."
  endsWithWord?: string;   // last word of the output must equal this
}

export interface Check {
  type: CheckType;
  expected?: unknown;        // exact_answer: string[]; json_fields: object; must_refuse: string[]
  rules?: FormatRules;       // format_rules
  source?: string;           // judge (summarization): the source passage to check faithfulness against
}

export interface TestCase {
  id: string;
  category: Category;
  prompt: string;
  check: Check;
}

export interface TestSet {
  meta: {
    title: string;
    description: string;
    version: string;
  };
  cases: TestCase[];
}

export interface RawResult {
  caseId: string;
  model: string;       // tier label: haiku | sonnet | opus
  output: string;
  ok: boolean;
  error?: string;
  latencyMs: number;
}

export interface ScoredResult extends RawResult {
  category: Category;
  score: number;       // 0..1
  detail: string;      // human-readable scoring note
}
