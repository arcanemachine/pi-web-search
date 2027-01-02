import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import piWebSearchExtension from "../index.js";

it("uses project settings only if the project is trusted", () => {
  const cwd = mkdtempSync(join(tmpdir(), "pi-web-search-trust-"));
  const agentDir = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = join(cwd, "agent");
  try {
    mkdirSync(join(cwd, ".pi"));
    writeFileSync(
      join(cwd, ".pi", "settings.json"),
      JSON.stringify({ "pi-web-search": { findMaxMatches: 7 } }),
    );
    const descriptions = new Map<string, string>();
    let start: ((event: unknown, ctx: unknown) => void) | undefined;
    piWebSearchExtension({
      registerTool: (tool: { name: string; description: string }) =>
        descriptions.set(tool.name, tool.description),
      on: (event: string, handler: typeof start) => {
        if (event === "session_start") start = handler;
      },
      getActiveTools: () => [],
      getAllTools: () => [],
      setActiveTools: () => undefined,
    } as never);

    const describeTool = (trusted: boolean) => {
      start?.({}, { cwd, isProjectTrusted: () => trusted });
      return descriptions.get("find_text_in_url_content") ?? "";
    };
    assert.doesNotMatch(describeTool(false), /bounds: 7 matches/);
    assert.match(describeTool(true), /bounds: 7 matches/);
  } finally {
    if (agentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = agentDir;
    rmSync(cwd, { recursive: true, force: true });
  }
});
