import { describe, expect, it } from "vitest";
import { defaultCommandItems, filterPaletteItems } from "../../src/shared/command-palette";
import { parseDiffLines, parseUnifiedDiff } from "../../src/shared/git-diff";
import { formatRelativeTime, formatWorkingElapsed, threadDateGroup } from "../../src/shared/relative-time";
import { forkTranscript } from "../../src/shared/session-fork";
import { visibleSettingsSections } from "../../src/shared/settings-nav";
import { humanToolLabel, isMutatingTool, toolChangedPaths } from "../../src/shared/tool-labels";
import { isManagedWorktreePath, plannedWorktreePath, worktreeBranchName } from "../../src/shared/worktree";

describe("tool labels", () => {
  it("renders human-readable coding tool cards", () => {
    expect(humanToolLabel("read", { path: "src/main.ts" })).toBe("Read src/main.ts");
    expect(humanToolLabel("edit", { path: "src/App.tsx" })).toBe("Edit src/App.tsx");
    expect(humanToolLabel("bash", { command: "pnpm test" })).toBe("Run pnpm test");
    expect(humanToolLabel("mcp__docs__search", {})).toContain("MCP");
    expect(isMutatingTool("write")).toBe(true);
    expect(toolChangedPaths([
      { role: "tool", toolName: "edit", toolArgs: { path: "a.ts" } },
      { role: "tool", toolName: "read", toolArgs: { path: "b.ts" } },
    ])).toEqual(["a.ts"]);
  });
});

describe("git review parser", () => {
  it("splits unified diffs into files and numbered lines", () => {
    const files = parseUnifiedDiff("diff --git a/src/a.ts b/src/a.ts\n--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1,1 +1,2 @@\n keep\n+added\n");
    expect(files).toHaveLength(1);
    expect(files[0]?.path).toBe("src/a.ts");
    const lines = parseDiffLines(files[0]?.patch ?? "");
    expect(lines.some((line) => line.type === "add" && line.text === "added")).toBe(true);
  });
});

describe("settings search and palette", () => {
  it("filters settings by keywords", () => {
    expect(visibleSettingsSections("theme").map((section) => section.id)).toContain("appearance");
    expect(visibleSettingsSections("mcp").map((section) => section.id)).toEqual(["mcp"]);
  });

  it("filters command palette items", () => {
    const items = defaultCommandItems(true, true);
    expect(filterPaletteItems(items, "worktree").some((item) => item.id === "new-worktree")).toBe(true);
    expect(filterPaletteItems(items, "zzz")).toHaveLength(0);
  });
});

describe("time and fork helpers", () => {
  it("formats relative and working times", () => {
    const now = Date.parse("2026-08-13T12:00:00.000Z");
    expect(formatRelativeTime("2026-08-13T11:50:00.000Z", now)).toBe("10m");
    expect(formatWorkingElapsed("2026-08-13T11:59:20.000Z", now)).toBe("Working 40s");
    expect(threadDateGroup("2026-08-13T11:00:00.000Z", new Date(now))).toBe("today");
  });

  it("builds a bounded fork transcript", () => {
    const text = forkTranscript([
      { id: "u1", role: "user", text: "Fix the bug", createdAt: "2026-08-13T00:00:00.000Z" },
      { id: "a1", role: "assistant", text: "I will inspect it", createdAt: "2026-08-13T00:00:01.000Z" },
      { id: "u2", role: "user", text: "later discarded", createdAt: "2026-08-13T00:00:02.000Z" },
    ], "u1");
    expect(text).toContain("Fix the bug");
    expect(text).not.toContain("later discarded");
  });
});

describe("worktree paths", () => {
  it("keeps managed worktrees inside user data", () => {
    const path = plannedWorktreePath("/tmp/zomi", "proj", "thread");
    expect(path.endsWith("worktrees/proj/thread")).toBe(true);
    expect(isManagedWorktreePath("/tmp/zomi", "proj", "thread", path)).toBe(true);
    expect(isManagedWorktreePath("/tmp/zomi", "proj", "thread", "/tmp/other")).toBe(false);
    expect(worktreeBranchName("abc-123-def")).toBe("zomi/abc-123-def");
  });
});
