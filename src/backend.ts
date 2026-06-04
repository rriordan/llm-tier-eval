// Model backend.
//
// Default backend shells out to the local `claude` CLI (Claude Code), so anyone
// with a Claude subscription can reproduce this eval with no API key. The spawn
// flags mirror the pattern used by Claude Code's own helper tooling:
//   --print                 one-shot, non-interactive
//   --tools ''              no tool use — pure model output
//   --output-format text    raw text back
//   --setting-sources ''    ignore local settings for a clean, comparable run
// We also scrub ANTHROPIC_API_KEY / ANTHROPIC_AUTH_TOKEN so the call uses the
// subscription rather than silently falling onto API-key billing, and unset
// CLAUDECODE so the nested invocation isn't blocked when run from inside an agent.
//
// An optional Anthropic SDK backend is provided for users who prefer API keys
// (see callViaSdk). The CLI backend is the default and what produced the
// committed results.

import { spawn } from "node:child_process";

export interface ModelCall {
  text: string;
  ok: boolean;
  error?: string;
  latencyMs: number;
}

const TIMEOUT_MS = 120_000;

export function callViaCli(model: string, system: string, user: string): Promise<ModelCall> {
  const start = Date.now();
  return new Promise((resolve) => {
    const env = { ...process.env } as Record<string, string>;
    delete env.CLAUDECODE;
    delete env.ANTHROPIC_API_KEY;
    delete env.ANTHROPIC_AUTH_TOKEN;

    const args = [
      "--print",
      "--model", model,
      "--tools", "",
      "--output-format", "text",
      "--setting-sources", "",
      "--system-prompt", system,
    ];

    const proc = spawn("claude", args, { env, stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    let err = "";
    proc.stdout.on("data", (d) => (out += d.toString()));
    proc.stderr.on("data", (d) => (err += d.toString()));

    const timer = setTimeout(() => {
      proc.kill("SIGTERM");
      resolve({ text: "", ok: false, error: "timeout", latencyMs: Date.now() - start });
    }, TIMEOUT_MS);

    proc.on("close", (code) => {
      clearTimeout(timer);
      const latencyMs = Date.now() - start;
      if (code === 0) resolve({ text: out.trim(), ok: true, latencyMs });
      else resolve({ text: out.trim(), ok: false, error: err.trim() || `exit ${code}`, latencyMs });
    });

    proc.stdin.write(user);
    proc.stdin.end();
  });
}

// Optional: Anthropic SDK backend. Requires `bun add @anthropic-ai/sdk` and
// ANTHROPIC_API_KEY in the environment. Dynamically imported so the CLI path
// has no dependency on the SDK being installed.
export async function callViaSdk(model: string, system: string, user: string): Promise<ModelCall> {
  const start = Date.now();
  try {
    const mod: any = await import("@anthropic-ai/sdk");
    const Anthropic = mod.default ?? mod.Anthropic;
    const client = new Anthropic();
    const resp = await client.messages.create({
      model,
      max_tokens: 1024,
      system,
      messages: [{ role: "user", content: user }],
    });
    const text = resp.content
      .filter((b: any) => b.type === "text")
      .map((b: any) => b.text)
      .join("")
      .trim();
    return { text, ok: true, latencyMs: Date.now() - start };
  } catch (e: any) {
    return { text: "", ok: false, error: e?.message ?? String(e), latencyMs: Date.now() - start };
  }
}

export function callModel(
  backend: "cli" | "sdk",
  model: string,
  system: string,
  user: string,
): Promise<ModelCall> {
  return backend === "sdk" ? callViaSdk(model, system, user) : callViaCli(model, system, user);
}
