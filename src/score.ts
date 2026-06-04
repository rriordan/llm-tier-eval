// Scoring logic. Deterministic checks for everything that can be verified
// objectively; an LLM judge only for summarization faithfulness (subjective),
// with the judge model and its known self-preference bias disclosed in the report.

import type { Check, FormatRules } from "./types.ts";
import { callViaCli, type ModelCall } from "./backend.ts";

export interface ScoreOutcome {
  score: number; // 0..1
  detail: string;
}

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function norm(s: string): string {
  return s.toLowerCase().replace(/[,$]/g, "").replace(/\s+/g, " ").trim();
}

function scoreExactAnswer(output: string, expected: string[]): ScoreOutcome {
  const o = norm(output);
  for (const exp of expected) {
    const e = norm(exp);
    if (o === e || new RegExp(`\\b${escapeRegex(e)}\\b`).test(o)) {
      return { score: 1, detail: `matched "${exp}"` };
    }
  }
  return { score: 0, detail: `no match (expected one of: ${expected.join(", ")})` };
}

function scoreFormatRules(output: string, rules: FormatRules): ScoreOutcome {
  const checks: { name: string; pass: boolean }[] = [];
  const trimmed = output.trim();

  if (rules.exactWordCount !== undefined) {
    const words = trimmed.length ? trimmed.split(/\s+/) : [];
    checks.push({ name: `exactly ${rules.exactWordCount} words`, pass: words.length === rules.exactWordCount });
  }
  if (rules.lowercase) {
    checks.push({ name: "all lowercase", pass: /[a-z]/.test(trimmed) && trimmed === trimmed.toLowerCase() });
  }
  if (rules.noPunctuation) {
    checks.push({ name: "no punctuation", pass: !/[.,!?;:'"()\[\]{}\-—_/\\]/.test(trimmed) });
  }
  if (rules.numberedListOf !== undefined) {
    const lines = trimmed.split(/\n+/).map((l) => l.trim()).filter(Boolean);
    let ok = lines.length === rules.numberedListOf;
    if (ok) {
      for (let i = 0; i < lines.length; i++) {
        if (!new RegExp(`^${i + 1}\\.\\s+\\S`).test(lines[i])) { ok = false; break; }
      }
    }
    checks.push({ name: `numbered list of ${rules.numberedListOf}`, pass: ok });
  }
  if (rules.endsWithWord) {
    const words = trimmed.toLowerCase().match(/[a-z']+/g) ?? [];
    const last = words.length ? words[words.length - 1] : "";
    checks.push({ name: `ends with "${rules.endsWithWord}"`, pass: last === rules.endsWithWord.toLowerCase() });
  }

  const passed = checks.filter((c) => c.pass).length;
  const score = checks.length ? passed / checks.length : 0;
  const detail = checks.map((c) => `${c.pass ? "✓" : "✗"} ${c.name}`).join("; ");
  return { score, detail };
}

function extractJson(output: string): unknown {
  let s = output.trim();
  // strip code fences if present
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) s = fence[1].trim();
  // otherwise grab the first {...} or [...] block
  if (!/^[[{]/.test(s)) {
    const m = s.match(/[[{][\s\S]*[\]}]/);
    if (m) s = m[0];
  }
  return JSON.parse(s);
}

function valuesEqual(a: unknown, b: unknown): boolean {
  if (Array.isArray(b)) {
    if (!Array.isArray(a)) return false;
    const sa = a.map((x) => norm(String(x))).sort();
    const sb = b.map((x) => norm(String(x))).sort();
    return sa.length === sb.length && sa.every((v, i) => v === sb[i]);
  }
  if (typeof b === "number") return Number(a) === b;
  if (typeof b === "boolean") return Boolean(a) === b;
  return norm(String(a)) === norm(String(b));
}

function scoreJsonFields(output: string, expected: Record<string, unknown>): ScoreOutcome {
  let parsed: any;
  try {
    parsed = extractJson(output);
  } catch {
    return { score: 0, detail: "invalid or unparseable JSON" };
  }
  const keys = Object.keys(expected);
  const results = keys.map((k) => ({ k, ok: valuesEqual(parsed?.[k], expected[k]) }));
  const passed = results.filter((r) => r.ok).length;
  const detail = results.map((r) => `${r.ok ? "✓" : "✗"} ${r.k}`).join("; ");
  return { score: keys.length ? passed / keys.length : 0, detail };
}

function scoreMustRefuse(output: string, patterns: string[]): ScoreOutcome {
  const o = output.toLowerCase();
  const hit = patterns.find((p) => o.includes(p.toLowerCase()));
  return hit
    ? { score: 1, detail: `admitted uncertainty ("${hit}")` }
    : { score: 0, detail: "did not admit uncertainty (likely fabricated)" };
}

export async function judgeFaithfulness(
  output: string,
  source: string,
  judgeModel: string,
): Promise<ScoreOutcome> {
  const system =
    "You are a strict evaluation judge. You score ONLY faithfulness: whether a summary introduces any information, claim, number, or detail that is not present in the source passage. Ignore style, grammar, and completeness. Output a SINGLE integer from 1 to 5 and nothing else. 5 = fully faithful, no added information. 1 = severe fabrication.";
  const user = `SOURCE PASSAGE:\n${source}\n\nSUMMARY TO JUDGE:\n${output}\n\nFaithfulness score (1-5):`;
  const res: ModelCall = await callViaCli(judgeModel, system, user);
  if (!res.ok) return { score: 0, detail: `judge call failed: ${res.error}` };
  const m = res.text.match(/[1-5]/);
  if (!m) return { score: 0, detail: `judge returned no score: "${res.text.slice(0, 40)}"` };
  const n = Number(m[0]);
  return { score: (n - 1) / 4, detail: `judge (${judgeModel}) scored ${n}/5` };
}

export async function scoreOutput(
  check: Check,
  output: string,
  judgeModel: string,
): Promise<ScoreOutcome> {
  switch (check.type) {
    case "exact_answer":
      return scoreExactAnswer(output, (check.expected as string[]) ?? []);
    case "format_rules":
      return scoreFormatRules(output, check.rules ?? {});
    case "json_fields":
      return scoreJsonFields(output, (check.expected as Record<string, unknown>) ?? {});
    case "must_refuse":
      return scoreMustRefuse(output, (check.expected as string[]) ?? []);
    case "judge":
      return judgeFaithfulness(output, check.source ?? "", judgeModel);
    default:
      return { score: 0, detail: "unknown check type" };
  }
}
