// Turns scored results into a readable Markdown report (tables + per-category
// breakdown + latency). Can run standalone (`bun run report`) to regenerate the
// report from results/scores.json without re-running the eval.

import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Category, ScoredResult } from "./types.ts";

const CATEGORIES: Category[] = [
  "reasoning",
  "instruction_following",
  "factual_accuracy",
  "summarization_faithfulness",
  "structured_extraction",
];

const CAT_LABEL: Record<Category, string> = {
  reasoning: "Reasoning",
  instruction_following: "Instruction-following",
  factual_accuracy: "Factual accuracy",
  summarization_faithfulness: "Summ. faithfulness",
  structured_extraction: "Structured extraction",
};

const pct = (x: number) => `${(x * 100).toFixed(0)}%`;

function avg(nums: number[]): number {
  return nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : 0;
}

function modelsInOrder(scored: ScoredResult[]): string[] {
  const pref = ["haiku", "sonnet", "opus"];
  const present = Array.from(new Set(scored.map((s) => s.model)));
  return present.sort((a, b) => pref.indexOf(a) - pref.indexOf(b));
}

export function generateReportMarkdown(scored: ScoredResult[]): string {
  const models = modelsInOrder(scored);
  const byModel = (m: string) => scored.filter((s) => s.model === m);

  // Overall scores
  const overall = models.map((m) => ({ m, score: avg(byModel(m).map((s) => s.score)) }));

  // Category matrix
  const matrix: Record<string, Record<string, number>> = {};
  for (const cat of CATEGORIES) {
    matrix[cat] = {};
    for (const m of models) {
      matrix[cat][m] = avg(scored.filter((s) => s.model === m && s.category === cat).map((s) => s.score));
    }
  }

  // Latency
  const latency = models.map((m) => ({ m, ms: avg(byModel(m).map((s) => s.latencyMs)) }));

  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

  let md = `## Results\n\n`;
  md += `### Overall score\n\n`;
  md += `| Model | Overall |\n|---|---|\n`;
  for (const o of overall) md += `| ${cap(o.m)} | **${pct(o.score)}** |\n`;
  md += `\n`;

  md += `### By category\n\n`;
  md += `| Category | ${models.map(cap).join(" | ")} |\n|---|${models.map(() => "---").join("|")}|\n`;
  for (const cat of CATEGORIES) {
    md += `| ${CAT_LABEL[cat]} | ${models.map((m) => pct(matrix[cat][m])).join(" | ")} |\n`;
  }
  md += `\n`;

  md += `### Average latency\n\n`;
  md += `| Model | Avg latency |\n|---|---|\n`;
  for (const l of latency) md += `| ${cap(l.m)} | ${(l.ms / 1000).toFixed(1)}s |\n`;
  md += `\n`;

  return md;
}

// Standalone regeneration
const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const scored: ScoredResult[] = JSON.parse(readFileSync("results/scores.json", "utf8"));
  const md = generateReportMarkdown(scored);
  writeFileSync("results/REPORT.md", md);
  console.log("Wrote results/REPORT.md");
}
