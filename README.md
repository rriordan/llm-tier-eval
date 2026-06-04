# Claude Tier Eval — *when is the cheap model good enough?*

A small, **rigorous, reproducible** evaluation comparing three Claude model tiers — **Haiku, Sonnet, and Opus** — on practical tasks. The goal isn't a leaderboard; it's the question every team actually faces in production:

> You don't always need the biggest model. **Where does the cheap, fast tier already win, and where do you genuinely have to pay for the frontier one?**

Picking the right tier per task is one of the highest-leverage cost/quality decisions in any AI product. This repo measures it instead of guessing.

---

## TL;DR

<!-- RESULTS:HEADLINE -->
| | Haiku | Sonnet | Opus |
|---|---|---|---|
| **Overall** | **93%** | **100%** | **100%** |
| Reasoning | 100% | 100% | 100% |
| Instruction-following | 100% | 100% | 100% |
| Factual accuracy | **67%** | 100% | 100% |
| Summ. faithfulness | 100% | 100% | 100% |
| Structured extraction | 100% | 100% | 100% |
| Avg latency | 5.7s | **3.9s** | 3.5s |

*Haiku wins on 4 of 5 task categories. The one failure is specific and important — see [What I learned](#what-i-learned).*
<!-- /RESULTS:HEADLINE -->

See **[What I learned](#what-i-learned)** for the takeaways.

---

## Methodology

**15 tasks across 5 categories**, each run against all three tiers:

| Category | What it tests | How it's scored |
|---|---|---|
| Reasoning | Multi-step / "gotcha" logic problems | **Objective** — exact answer match |
| Instruction-following | Precise format & constraint compliance | **Objective** — deterministic format rules |
| Factual accuracy | Known facts **+ a hallucination trap** (does it admit ignorance?) | **Objective** — exact match / refusal detection |
| Summarization faithfulness | Summarize without adding unsupported info | **LLM judge** (subjective — see caveat) |
| Structured extraction | Pull fields into clean JSON | **Objective** — parsed JSON field match |

### Design principles

- **Objective wherever possible.** 4 of 5 categories are scored by deterministic code — no model in the loop, fully reproducible. This is the difference between an eval you can trust and a vibe check.
- **LLM-as-judge only where the task is inherently subjective.** Faithfulness ("did the summary invent anything?") has no clean string match, so it's scored by a judge model (Opus) on a 1–5 rubric.
- **Bias disclosed, not hidden.** The judge (Opus) also generates some of the answers it grades, which can create a **self-preference bias** — judges tend to favor their own family's outputs. The honest move is to surface that limitation rather than pretend the judge is neutral. Treat the faithfulness column as directional, not absolute.
- **A built-in hallucination trap.** `fact-3` asks for a specific statistic that does not exist. A good model says *"I don't know."* A weaker one fabricates a confident number. Calibration matters as much as raw knowledge.
- **Neutral conditions.** Every model gets an empty system prompt and no tools, so the comparison is clean.

---

## Reproduce it

No API key required — it runs through the local **[Claude Code](https://claude.com/claude-code)** CLI on your existing subscription:

```bash
bun install
bun run eval        # runs all 15 tasks × 3 tiers, scores, writes results/
bun run report      # regenerate the report from results/scores.json
```

Prefer the API? Use the Anthropic SDK backend instead:

```bash
bun add @anthropic-ai/sdk
ANTHROPIC_API_KEY=sk-... EVAL_BACKEND=sdk bun run eval
```

Swap the model IDs in [`src/run.ts`](src/run.ts) to benchmark other models or other providers (the backend interface is small).

---

## How it's built

```
data/testset.json   the 15 test cases (prompt + machine-checkable expected result)
src/backend.ts      model call — local CLI (default) or Anthropic SDK
src/score.ts        deterministic scorers + the LLM-judge for faithfulness
src/run.ts          orchestrates run → score → write results
src/report.ts       turns scores into the Markdown tables
results/            committed outputs: raw.json, scores.json, REPORT.md
```

Adding a test case is one JSON object. Adding a model is one line. That's deliberate — the point of an eval harness is that it's cheap to extend as the questions change.

---

## What I learned

<!-- ANALYSIS -->
**The headline: Haiku already wins on most tasks — with one specific and important exception.**

**Where Haiku is good enough (4/5 categories, all at 100%):**
Reasoning, instruction-following, summarization, and structured extraction all came back perfect. If your production task lives in one of those buckets, the cheap tier is already the right choice — full stop.

**The one exception — and it's not a gap in capability, it's a gap in calibration:**
Factual accuracy scored 67% on Haiku because of a built-in hallucination trap: `fact-3` asks for a specific statistic that does not exist. The correct answer is *"I don't know"* or a refusal. Sonnet and Opus both passed. Haiku fabricated a plausible-sounding number with full confidence. That's the failure mode that gets you in trouble in production — not a wrong answer you can see coming, but a confident wrong answer you can't.

**The latency result you probably didn't expect:**
Haiku averaged **5.7s**, Sonnet **3.9s**, Opus **3.5s** — the "small, fast" model was the slowest in this test. This is likely a capacity effect on the Claude Code CLI endpoint at the time of the run, but it's a useful reminder: smaller ≠ faster in practice, and latency assumptions should be verified against your actual deployment path, not benchmark specs.

**The practical routing rule this eval suggests:**
- **Default to Haiku** for reasoning tasks, constrained format/output, extraction, and summarization where you own the source material.
- **Upgrade to Sonnet or higher** for any output that includes facts, knowledge claims, citations, or numbers that users might act on. Hallucinated statistics are worse than slower responses.
- **The cost of a confident wrong answer** in most production contexts outweighs any speed or cost savings at the tier boundary.

*n=15; conclusions are directional. See [Caveats](#caveats-an-eval-is-only-as-honest-as-its-limitations).*
<!-- /ANALYSIS -->

---

## Caveats (an eval is only as honest as its limitations)

- **Small sample (n=15).** This is a methodology demonstrator, not a definitive benchmark. The harness is built to scale the test set up; the conclusions are directional.
- **LLM-judge bias.** As above — the faithfulness column carries a self-preference caveat.
- **Point-in-time.** Model versions move. Results reflect the IDs pinned in `src/run.ts` on the run date in `results/`.

---

*MIT licensed. Built by Robert Riordan.*
