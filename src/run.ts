// Orchestrator: run every (model × test case), score each result, write
// results/raw.json + results/scores.json + results/REPORT.md, and print a summary.
//
//   bun run eval              # uses the local `claude` CLI (no API key needed)
//   EVAL_BACKEND=sdk bun run eval   # uses @anthropic-ai/sdk + ANTHROPIC_API_KEY

import { readFileSync, writeFileSync } from "node:fs";
import type { RawResult, ScoredResult, TestSet } from "./types.ts";
import { callModel } from "./backend.ts";
import { scoreOutput } from "./score.ts";
import { generateReportMarkdown } from "./report.ts";

// Tier label -> model id. Swap ids here to benchmark other models.
const MODELS = [
  { label: "haiku", id: "claude-haiku-4-5" },
  { label: "sonnet", id: "claude-sonnet-4-6" },
  { label: "opus", id: "claude-opus-4-8" },
];

const JUDGE_MODEL = "claude-opus-4-8"; // strongest tier judges the subjective dimension
const GEN_SYSTEM = ""; // neutral: no system steering, so the comparison is clean
const CONCURRENCY = 4;
const BACKEND = (process.env.EVAL_BACKEND === "sdk" ? "sdk" : "cli") as "cli" | "sdk";

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T, i: number) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i], i);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

async function main() {
  const testset: TestSet = JSON.parse(readFileSync("data/testset.json", "utf8"));
  const jobs = MODELS.flatMap((m) => testset.cases.map((c) => ({ model: m, c })));

  console.log(`Running ${jobs.length} generations (${testset.cases.length} cases × ${MODELS.length} models) via ${BACKEND}...`);

  const raw: RawResult[] = await mapLimit(jobs, CONCURRENCY, async (job) => {
    const res = await callModel(BACKEND, job.model.id, GEN_SYSTEM, job.c.prompt);
    process.stdout.write(res.ok ? "." : "x");
    return {
      caseId: job.c.id,
      model: job.model.label,
      output: res.text,
      ok: res.ok,
      error: res.error,
      latencyMs: res.latencyMs,
    };
  });
  console.log("\nGeneration complete. Scoring...");

  const caseById = new Map(testset.cases.map((c) => [c.id, c]));
  const scored: ScoredResult[] = await mapLimit(raw, CONCURRENCY, async (r) => {
    const c = caseById.get(r.caseId)!;
    let score = 0;
    let detail = "model call failed";
    if (r.ok) {
      const outcome = await scoreOutput(c.check, r.output, JUDGE_MODEL);
      score = outcome.score;
      detail = outcome.detail;
    } else {
      detail = `model call failed: ${r.error}`;
    }
    return { ...r, category: c.category, score, detail };
  });

  writeFileSync("results/raw.json", JSON.stringify(raw, null, 2));
  writeFileSync("results/scores.json", JSON.stringify(scored, null, 2));
  writeFileSync("results/REPORT.md", generateReportMarkdown(scored));

  // Console summary
  const byModel = (m: string) => scored.filter((s) => s.model === m);
  console.log("\n=== Overall ===");
  for (const m of MODELS) {
    const items = byModel(m.label);
    const avg = items.reduce((a, b) => a + b.score, 0) / (items.length || 1);
    console.log(`${m.label.padEnd(8)} ${(avg * 100).toFixed(0)}%`);
  }
  console.log("\nWrote results/raw.json, results/scores.json, results/REPORT.md");
}

main().catch((e) => {
  console.error("FATAL:", e);
  process.exit(1);
});
