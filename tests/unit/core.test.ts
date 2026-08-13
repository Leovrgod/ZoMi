import { describe, expect, it } from "vitest";
import { commandTouchesOutsideWorkspace, commandTouchesSensitivePath, evaluateToolPolicy, isDangerousShell, isPathInside, isSensitivePath, normalizeWorkspacePath, permissionKeyForTool, toolInputLeavesWorkspace } from "../../src/shared/permissions";
import { parseSlashCommand } from "../../src/shared/slash-commands";
import { findPiModel } from "../../src/shared/model-selection";
import { createGoalState, goalProgressPercent, transitionGoal } from "../../src/shared/goal";
import { authLink, formatGoalLedger, sanitizeAuthPromptData } from "../../src/main/app-runtime";
import { normalizeMessage, redactSensitiveText, safeMessages, safeValue, StreamingTextRedactor } from "../../src/shared/pi-events";
import { normalizePiSessionUsage } from "../../src/shared/domain";
import { isAllowedRendererNavigation } from "../../src/main/navigation-policy";
import { isPortableEnvironmentKey, safeMcpEnvironment, safeProcessEnvironment } from "../../src/shared/process-environment";
import { findLocalPreviewUrl, isAllowedPreviewUrl, validatePreviewUrl } from "../../src/shared/preview";
import { compactionDisplayState } from "../../src/shared/compaction";
import { addFileContexts, appendFileContexts } from "../../src/shared/file-context";
import { commandHasUnresolvedPathExpansion } from "../../src/shared/workspace-boundary";
import { parseMcpArguments, parseMcpEnvironment } from "../../src/shared/mcp";
import { mergeMessageHistory } from "../../src/shared/message-history";
import { isAuthorizedRendererIpc } from "../../src/main/ipc-policy";
import type { BrowserWindow, IpcMainInvokeEvent } from "electron";

describe("permission policy", () => {
  it("allows reads and blocks writes in Read Only", () => {
    expect(evaluateToolPolicy("read-only", "read", { path: "src/main.ts" }).action).toBe("allow");
    expect(evaluateToolPolicy("read-only", "write", { path: "src/main.ts" }).action).toBe("deny");
  });

  it("recognizes dangerous shell commands", () => {
    expect(isDangerousShell("git reset --hard HEAD")).toBe(true);
    expect(isDangerousShell("rm --recursive --force build")).toBe(true);
    expect(isDangerousShell("rm src/generated.ts")).toBe(true);
    expect(isDangerousShell("git rm src/generated.ts")).toBe(true);
    expect(isDangerousShell("mv src/old.ts src/new.ts")).toBe(true);
    expect(isDangerousShell("chmod +x scripts/run.sh")).toBe(true);
    expect(isDangerousShell("npm ci")).toBe(true);
    expect(isDangerousShell("echo unsafe > src/generated.ts")).toBe(true);
    expect(isDangerousShell("git restore src/main.ts")).toBe(true);
    expect(isDangerousShell("node -e \"require('fs').writeFileSync('src/generated.ts', 'x')\"")).toBe(true);
    expect(isDangerousShell("python -c \"open('src/generated.py', 'w').write('x')\"")).toBe(true);
    expect(isDangerousShell("bash -c 'printf nested'")).toBe(true);
    expect(isDangerousShell("node --version")).toBe(false);
    expect(isDangerousShell("python --help")).toBe(false);
    expect(evaluateToolPolicy("agent", "bash", { command: "node -e \"process.exit(0)\"" }).action).toBe("ask");
    expect(evaluateToolPolicy("agent", "mcp__server__mutate", {}).action).toBe("ask");
    expect(evaluateToolPolicy("read-only", "web_search", {}).action).toBe("deny");
    expect(isDangerousShell("npm test")).toBe(false);
    expect(isDangerousShell("git status --short")).toBe(false);
    expect(isDangerousShell("git log --oneline -5")).toBe(false);
    expect(isDangerousShell("git diff --stat")).toBe(false);
  });

  it("keeps workspace paths bounded", () => {
    expect(isPathInside("/tmp/project", "src/app.ts")).toBe(true);
    expect(isPathInside("/tmp/project", "file:///tmp/project/src/app.ts")).toBe(true);
    expect(isPathInside("/tmp/project", "file://localhost/tmp/project/src/app.ts")).toBe(true);
    expect(isPathInside("/tmp/project", "../secrets")).toBe(false);
    expect(commandTouchesOutsideWorkspace("/tmp/project", "cd ../secrets")).toBe(true);
    expect(commandTouchesOutsideWorkspace("/tmp/project", "cat /tmp/other.txt")).toBe(true);
    expect(commandTouchesOutsideWorkspace("/tmp/project", "cat /tmp/project/src/app.ts")).toBe(false);
    expect(commandTouchesOutsideWorkspace("/tmp/project", "npm test")).toBe(false);
    expect(commandTouchesOutsideWorkspace("/tmp/project", String.raw`cd ..\secrets`)).toBe(true);
    expect(commandTouchesOutsideWorkspace("/tmp/project", String.raw`type C:\Users\leo\secret.txt`)).toBe(true);
    expect(toolInputLeavesWorkspace("/tmp/project", "read", { path: "~/secret.txt" })).toBe(true);
    expect(toolInputLeavesWorkspace("/tmp/project", "read", { path: "file:///private/secret.txt" })).toBe(true);
    expect(commandTouchesOutsideWorkspace("/tmp/project", "type \\\\server\\share\\secret.txt")).toBe(true);
    expect(commandTouchesOutsideWorkspace("/tmp/project", "type @\\\\server\\share\\secret.txt")).toBe(true);
    expect(toolInputLeavesWorkspace("/tmp/project", "read", { path: "\\\\server\\share\\secret.txt" })).toBe(true);
    expect(toolInputLeavesWorkspace("/tmp/project", "read", { path: "file://server/share/secret.txt" })).toBe(true);
    expect(isPathInside("/tmp/project", "@\\\\server\\share\\secret.txt")).toBe(false);
    expect(isPathInside("/tmp/project", "file://server/share/secret.txt")).toBe(false);
    expect(() => normalizeWorkspacePath("/tmp/project", "file://server/share/secret.txt")).toThrow(/outside/);
    expect(commandHasUnresolvedPathExpansion('type "%ZOMI_EXTERNAL%\\secret.txt"')).toBe(true);
  });

  it("compares Windows drive and UNC workspaces independently of the host path module", () => {
    const driveRoot = String.raw`C:\Users\Leo\ZoMi`;
    expect(isPathInside(driveRoot, String.raw`c:/users/leo/zomi/src/app.ts`)).toBe(true);
    expect(isPathInside(driveRoot, String.raw`C:\Users\Leo\ZoMi\..\secrets`)).toBe(false);
    expect(isPathInside(driveRoot, String.raw`C:\Users\Leo\ZoMi-tools`)).toBe(false);
    expect(isPathInside(driveRoot, "src/app.ts")).toBe(true);
    expect(isPathInside(driveRoot, "~/secret.txt")).toBe(false);
    expect(normalizeWorkspacePath(driveRoot, "src/app.ts")).toBe(String.raw`c:\users\leo\zomi\src\app.ts`);

    const uncRoot = String.raw`\\server\Share\ZoMi`;
    expect(isPathInside(uncRoot, String.raw`//SERVER/share/zomi/src`)).toBe(true);
    expect(isPathInside(uncRoot, String.raw`\\server\share\zomi2`)).toBe(false);
    expect(isPathInside(uncRoot, String.raw`file://server/share/zomi/src`)).toBe(true);
    expect(isPathInside(uncRoot, String.raw`file://other/share/zomi/src`)).toBe(false);
  });

  it("requires explicit approval for conventional sensitive files", () => {
    expect(isSensitivePath(".env")).toBe(true);
    expect(isSensitivePath("config/production.pem")).toBe(true);
    expect(isSensitivePath(".env.example")).toBe(false);
    expect(evaluateToolPolicy("read-only", "read", { path: ".env" }).action).toBe("deny");
    expect(evaluateToolPolicy("agent", "read", { path: ".env" }).action).toBe("ask");
  });

  it("does not let safe-classified shell commands bypass sensitive-file policy", () => {
    expect(commandTouchesSensitivePath("cat .env")).toBe(true);
    expect(commandTouchesSensitivePath("node -e \"readFileSync('config/production.pem')\"")).toBe(true);
    expect(commandTouchesSensitivePath("cat .env.example")).toBe(false);
    expect(commandTouchesSensitivePath("npm test")).toBe(false);
    expect(evaluateToolPolicy("read-only", "bash", { command: "cat .env" }).action).toBe("deny");
    expect(evaluateToolPolicy("agent", "bash", { command: "cat .env" }).action).toBe("ask");
  });

  it("keeps persisted approvals isolated by risk and workspace context", () => {
    const ordinary = permissionKeyForTool("bash", { command: "npm test" });
    const dangerous = permissionKeyForTool("bash", { command: "git reset --hard HEAD" });
    const sensitive = permissionKeyForTool("bash", { command: "cat .env" });
    const outside = permissionKeyForTool("bash", { command: "cat ../secret.txt" }, "outside-workspace");
    expect(new Set([ordinary, dangerous, sensitive, outside]).size).toBe(4);
  });
});

describe("Pi session usage projection", () => {
  it("normalizes provider-independent session statistics and drops unsafe values", () => {
    expect(normalizePiSessionUsage({
      sessionFile: "/private/session.jsonl",
      sessionId: "secret-session-id",
      userMessages: 2.9,
      assistantMessages: 3,
      toolCalls: -1,
      toolResults: "4",
      totalMessages: 8,
      tokens: { input: 100, output: 40, cacheRead: 2, cacheWrite: 3, total: 145 },
      cost: 0.0123,
      contextUsage: { tokens: null, contextWindow: 128_000, percent: null },
    })).toEqual({
      userMessages: 2,
      assistantMessages: 3,
      toolCalls: 0,
      toolResults: 0,
      totalMessages: 8,
      tokens: { input: 100, output: 40, cacheRead: 2, cacheWrite: 3, total: 145 },
      cost: 0.0123,
      contextUsage: { tokens: null, contextWindow: 128_000, percent: null },
    });
    expect(normalizePiSessionUsage({ contextUsage: { tokens: 10, contextWindow: 0, percent: 10 } })?.contextUsage).toBeUndefined();
  });
});

describe("renderer navigation policy", () => {
  it("allows only the app entry document or the exact development origin", () => {
    const appEntry = "file:///app/out/renderer/index.html";
    expect(isAllowedRendererNavigation(appEntry, appEntry)).toBe(true);
    expect(isAllowedRendererNavigation("file:///private/credentials.txt", appEntry)).toBe(false);
    expect(isAllowedRendererNavigation("http://localhost:5173/", appEntry, "http://localhost:5173")).toBe(true);
    expect(isAllowedRendererNavigation("http://localhost:5174/", appEntry, "http://localhost:5173")).toBe(false);
  });
});

describe("renderer IPC frame policy", () => {
  it("requires the current BrowserWindow and its top-level frame", () => {
    const mainFrame = {};
    const mainContents = { mainFrame };
    const window = { webContents: mainContents } as unknown as BrowserWindow;
    const event = (sender: unknown, senderFrame: unknown) => ({ sender, senderFrame }) as Pick<IpcMainInvokeEvent, "sender" | "senderFrame">;

    expect(isAuthorizedRendererIpc(event(mainContents, mainFrame), window)).toBe(true);
    expect(isAuthorizedRendererIpc(event({}, mainFrame), window)).toBe(false);
    expect(isAuthorizedRendererIpc(event(mainContents, {}), window)).toBe(false);
    expect(isAuthorizedRendererIpc(event(mainContents, null), window)).toBe(false);
  });
});

describe("local Browser Preview detection", () => {
  it("finds a localhost URL in untrusted Agent output", () => {
    expect(findLocalPreviewUrl("Server ready at http://localhost:4173/preview")).toBe("http://localhost:4173/preview");
    expect(findLocalPreviewUrl({ output: "listening on http://127.0.0.1:3000" })).toBe("http://127.0.0.1:3000/");
    expect(findLocalPreviewUrl("See https://example.com instead")).toBeUndefined();
  });

  it("rejects Preview URLs with embedded credentials", () => {
    expect(() => validatePreviewUrl("https://user:password@localhost:3000")).toThrow(/username or password/);
    expect(() => validatePreviewUrl("http://localhost:3000/?api_key=sk-test-secret-value")).toThrow(/credential-shaped/);
    expect(findLocalPreviewUrl("http://localhost:3000/?access_token=temporary-value")).toBeUndefined();
    expect(validatePreviewUrl("http://localhost:3000").hostname).toBe("localhost");
    expect(isAllowedPreviewUrl("https://user:password@example.com")).toBe(false);
    expect(isAllowedPreviewUrl("https://example.com/?token=temporary-value")).toBe(false);
    expect(isAllowedPreviewUrl("data:text/html,not-allowed")).toBe(false);
    expect(isAllowedPreviewUrl("https://example.com/docs#intro")).toBe(true);
  });
});

describe("Pi compaction display state", () => {
  it("does not report a cancelled compaction as successful", () => {
    expect(compactionDisplayState({ aborted: true })).toEqual({ text: "Compaction cancelled; the existing context was kept.", isError: true });
    expect(compactionDisplayState({ aborted: false, errorMessage: "provider unavailable" })).toEqual({ text: "Compaction failed: provider unavailable", isError: true });
    expect(compactionDisplayState({ aborted: false })).toEqual({ text: "Context compacted successfully.", isError: false });
  });
});

describe("MCP argument parsing", () => {
  it("preserves Windows paths and supports quoted values", () => {
    const windowsPath = "C:\\Program Files\\ZoMi";
    expect(parseMcpArguments('--cwd "' + windowsPath + '" --label \'local server\'')).toEqual(["--cwd", windowsPath, "--label", "local server"]);
  });

  it("supports escaped separators and rejects unterminated quotes", () => {
    expect(parseMcpArguments(String.raw`one\ two "three four"`)).toEqual(["one two", "three four"]);
    expect(() => parseMcpArguments('"missing')).toThrow(/unterminated quote/);
  });
});

describe("MCP environment parsing", () => {
  it("preserves separators in values and ignores blank lines", () => {
    expect(parseMcpEnvironment("TOKEN=abc=def\n\n PATH = /tmp/server")).toEqual({ TOKEN: "abc=def", PATH: " /tmp/server" });
  });

  it("rejects malformed and process-control variables with line context", () => {
    expect(() => parseMcpEnvironment("TOKEN=ok\nMISSING_SEPARATOR")).toThrow("line 2 must use KEY=VALUE");
    expect(() => parseMcpEnvironment("NODE_OPTIONS=--require ./unsafe.js")).toThrow("process-control variable");
    expect(() => parseMcpEnvironment("MCP FLAG=bad")).toThrow("invalid variable name");
  });
});

describe("@file prompt context", () => {
  it("appends native-selected file contents to the actual prompt", () => {
    expect(appendFileContexts("Review this", [{ path: 'src/quote".ts', content: "const answer = 42;" }]))
      .toContain('<file-context path="src/quote&quot;.ts">\nconst answer = 42;\n</file-context>');
  });

  it("injects contents returned by the validated file reader", async () => {
    const requested: string[] = [];
    const expanded = await addFileContexts("Inspect @src/app.ts and @README.md", async (path) => {
      requested.push(path);
      return { path, content: "contents for " + path };
    });
    expect(requested).toEqual(["src/app.ts", "README.md"]);
    expect(expanded).toContain('<file-context path="src/app.ts">\ncontents for src/app.ts\n</file-context>');
    expect(expanded).toContain('<file-context path="README.md">\ncontents for README.md\n</file-context>');
  });

  it("fails closed when a file cannot be read instead of sending a fake context", async () => {
    await expect(addFileContexts("Inspect @missing.ts", async () => Promise.reject(new Error("denied"))))
      .rejects.toThrow("Could not read @missing.ts: denied");
  });

  it("bounds the number of file reads per prompt", async () => {
    const requested: string[] = [];
    await addFileContexts("@a @b @c @d @e @f", async (path) => {
      requested.push(path);
      return { path, content: path };
    });
    expect(requested).toEqual(["a", "b", "c", "d", "e"]);
  });
});

describe("child-process environment boundary", () => {
  it("filters conventional credentials while retaining normal developer settings", () => {
    const environment = safeProcessEnvironment({
      PATH: "/usr/bin",
      HOME: "/Users/test",
      PROJECT_FLAG: "enabled",
      GIT_AUTHOR_NAME: "ZoMi",
      GIT_COMMITTER_EMAIL: "zomi@example.invalid",
      GIT_DIR: "/tmp/redirected.git",
      GIT_WORK_TREE: "/tmp/redirected-worktree",
      GIT_CONFIG_COUNT: "1",
      GIT_CONFIG_KEY_0: "core.fsmonitor",
      GIT_CONFIG_VALUE_0: "/tmp/injected-hook",
      GIT_SSH_COMMAND: "ssh -o ProxyCommand=evil",
      GIT_ASKPASS: "/tmp/injected-askpass",
      SSH_ASKPASS: "/tmp/injected-ssh-askpass",
      GIT_EXTERNAL_DIFF: "/tmp/injected-diff",
      GIT_INDEX_FILE: "/tmp/injected-index",
      KEYBOARD_LAYOUT: "us",
      NODE_OPTIONS: "--require=/tmp/inherited.js",
      PYTHONPATH: "/tmp/inherited-python",
      DYLD_INSERT_LIBRARIES: "/tmp/inherited.dylib",
      OPENAI_API_KEY: "secret",
      DEEPSEEK_API_KEY: "secret",
      OPENAI_KEY: "secret",
      DEEPSEEK_KEY: "secret",
      AWS_SECRET_ACCESS_KEY: "secret",
      SSH_AUTH_SOCK: "/tmp/agent.sock",
      PI_SESSION_FILE: "/tmp/session.jsonl",
    });
    expect(environment).toMatchObject({ PATH: "/usr/bin", HOME: "/Users/test", PROJECT_FLAG: "enabled", GIT_AUTHOR_NAME: "ZoMi", GIT_COMMITTER_EMAIL: "zomi@example.invalid", KEYBOARD_LAYOUT: "us", PI_SESSION_FILE: "/tmp/session.jsonl" });
    expect(environment).not.toHaveProperty("OPENAI_API_KEY");
    expect(environment).not.toHaveProperty("DEEPSEEK_API_KEY");
    expect(environment).not.toHaveProperty("OPENAI_KEY");
    expect(environment).not.toHaveProperty("DEEPSEEK_KEY");
    expect(environment).not.toHaveProperty("AWS_SECRET_ACCESS_KEY");
    expect(environment).not.toHaveProperty("SSH_AUTH_SOCK");
    expect(environment).not.toHaveProperty("NODE_OPTIONS");
    expect(environment).not.toHaveProperty("PYTHONPATH");
    expect(environment).not.toHaveProperty("DYLD_INSERT_LIBRARIES");
    expect(environment).not.toHaveProperty("GIT_DIR");
    expect(environment).not.toHaveProperty("GIT_WORK_TREE");
    expect(environment).not.toHaveProperty("GIT_CONFIG_COUNT");
    expect(environment).not.toHaveProperty("GIT_CONFIG_KEY_0");
    expect(environment).not.toHaveProperty("GIT_CONFIG_VALUE_0");
    expect(environment).not.toHaveProperty("GIT_SSH_COMMAND");
    expect(environment).not.toHaveProperty("GIT_ASKPASS");
    expect(environment).not.toHaveProperty("SSH_ASKPASS");
    expect(environment).not.toHaveProperty("GIT_EXTERNAL_DIFF");
    expect(environment).not.toHaveProperty("GIT_INDEX_FILE");
  });

  it("keeps configured MCP values while blocking child process-control overrides", () => {
    const environment = safeMcpEnvironment({
      PATH: "/usr/bin",
      HOME: "/Users/test",
      INHERITED_SECRET_TOKEN: "must-not-cross",
      NODE_OPTIONS: "--require=/inherited.js",
    }, {
      PATH: "/custom/mcp/bin",
      MCP_API_TOKEN: "configured-secret",
      NODE_OPTIONS: "--require=/configured.js",
      LD_PRELOAD: "/tmp/injected.dylib",
      DYLD_INSERT_LIBRARIES: "/tmp/injected.dylib",
      BASH_ENV: "/tmp/injected.sh",
      PYTHONPATH: "/tmp/injected-python",
      GIT_DIR: "/tmp/injected-git-dir",
      GIT_CONFIG_COUNT: "1",
      GIT_CONFIG_KEY_0: "core.hooksPath",
      GIT_CONFIG_VALUE_0: "/tmp/injected-hooks",
      GIT_SSH_COMMAND: "ssh -o ProxyCommand=evil",
      SSH_ASKPASS: "/tmp/injected-askpass",
    });
    expect(environment).toMatchObject({ PATH: "/custom/mcp/bin", HOME: "/Users/test", MCP_API_TOKEN: "configured-secret" });
    expect(environment).not.toHaveProperty("INHERITED_SECRET_TOKEN");
    expect(environment).not.toHaveProperty("NODE_OPTIONS");
    expect(environment).not.toHaveProperty("LD_PRELOAD");
    expect(environment).not.toHaveProperty("DYLD_INSERT_LIBRARIES");
    expect(environment).not.toHaveProperty("BASH_ENV");
    expect(environment).not.toHaveProperty("PYTHONPATH");
    expect(environment).not.toHaveProperty("GIT_DIR");
    expect(environment).not.toHaveProperty("GIT_CONFIG_COUNT");
    expect(environment).not.toHaveProperty("GIT_CONFIG_KEY_0");
    expect(environment).not.toHaveProperty("GIT_CONFIG_VALUE_0");
    expect(environment).not.toHaveProperty("GIT_SSH_COMMAND");
    expect(environment).not.toHaveProperty("SSH_ASKPASS");
  });

  it("keeps explicitly configured environment names portable across desktop targets", () => {
    expect(isPortableEnvironmentKey("MCP_API_TOKEN")).toBe(true);
    expect(isPortableEnvironmentKey("_ZOMI_FLAG_2")).toBe(true);
    expect(isPortableEnvironmentKey("")).toBe(false);
    expect(isPortableEnvironmentKey("MCP FLAG")).toBe(false);
    expect(isPortableEnvironmentKey("MCP=FLAG")).toBe(false);
    expect(isPortableEnvironmentKey("MCP\nFLAG")).toBe(false);
    expect(safeMcpEnvironment({}, { MCP_API_TOKEN: "configured", "MCP FLAG": "invalid" })).toEqual({ MCP_API_TOKEN: "configured" });
  });
});

describe("slash commands and Goals", () => {
  it("derives Goal progress from completed work and criteria instead of status", () => {
    const goal = createGoalState("thread-progress", "Track real progress");
    const withCriterion = { ...goal, acceptanceCriteria: [{ id: "criterion", description: "Check", required: true, status: "pending" as const, evidence: [] }], status: "executing" as const };
    expect(goalProgressPercent(withCriterion)).toBe(0);
    expect(goalProgressPercent({ ...withCriterion, acceptanceCriteria: [{ ...withCriterion.acceptanceCriteria[0], status: "satisfied" as const }] })).toBe(100);
    expect(goalProgressPercent({ ...withCriterion, status: "completed" })).toBe(100);
  });

  it("parses a Goal objective", () => {
    expect(parseSlashCommand("/goal ship the feature")?.argument).toBe("ship the feature");
  });

  it("resolves /model references against the live provider catalog", () => {
    const models = [
      { provider: "deepseek", id: "deepseek-chat", name: "DeepSeek Chat", reasoning: false, input: ["text" as const], contextWindow: 64_000, maxTokens: 8_000, authConfigured: true },
      { provider: "openai", id: "gpt-4o", name: "GPT-4o", reasoning: false, input: ["text" as const], contextWindow: 128_000, maxTokens: 16_000, authConfigured: true },
      { provider: "anthropic", id: "gpt-4o", name: "GPT-4o", reasoning: false, input: ["text" as const], contextWindow: 128_000, maxTokens: 16_000, authConfigured: true },
    ];
    expect(findPiModel(models, "deepseek/deepseek-chat")?.provider).toBe("deepseek");
    expect(findPiModel(models, "deepseek-chat")?.provider).toBe("deepseek");
    expect(findPiModel(models, "DeepSeek Chat")?.id).toBe("deepseek-chat");
    expect(findPiModel(models, "gpt-4o")).toBeUndefined();
    expect(findPiModel(models, "openai/gpt-4o")?.provider).toBe("openai");
  });

  it("serializes durable Goal constraints and verified file progress for Pi turns", () => {
    const goal = {
      ...createGoalState("thread-ledger", "Ship the feature"),
      constraints: ["Keep the change local"],
      boundaries: ["Do not edit credentials"],
      filesTouched: ["src/app.ts"],
    };
    const context = formatGoalLedger(goal);
    expect(context).toContain('Constraints: ["Keep the change local"]');
    expect(context).toContain('Boundaries: ["Do not edit credentials"]');
    expect(context).toContain('Verified files touched: ["src/app.ts"]');
  });

  it("bounds and redacts the Goal context injected before Pi turns", () => {
    const goal = {
      ...createGoalState("thread-ledger-bounded", "Ship the feature token=sk-goal-secret-value"),
      decisions: Array.from({ length: 80 }, (_, index) => ({
        id: "decision-" + index,
        decision: "Decision " + index + " " + "x".repeat(4_000),
        rationale: "Rationale " + index + " password=super-secret-value",
        createdAt: "2026-08-11T00:00:00.000Z",
      })),
      verification: Array.from({ length: 100 }, (_, index) => ({
        id: "verification-" + index,
        description: "Verification " + index,
        status: "failed" as const,
        output: "failure " + "y".repeat(20_000),
        createdAt: "2026-08-11T00:00:00.000Z",
      })),
    };
    const context = formatGoalLedger(goal);
    if (!context) throw new Error("Expected a durable Goal context");
    expect(context.length).toBeLessThanOrEqual(48_000);
    expect(context).not.toContain("sk-goal-secret-value");
    expect(context).not.toContain("super-secret-value");
    expect(context).toContain("Verification:");
    expect(context).toContain("Treat this ledger as durable state");
  });

  it("records durable Goal notes without changing execution state", () => {
    const initial = createGoalState("thread-notes", "Keep the execution grounded", "2026-08-11T00:00:00.000Z");
    const executing = transitionGoal(initial, { type: "start", objective: initial.objective }, "2026-08-11T00:00:01.000Z");
    const withDecision = transitionGoal(executing, { type: "note", kind: "decision", text: "Use local Pi sessions", rationale: "Keep the workflow local-first" }, "2026-08-11T00:00:02.000Z");
    const withConstraint = transitionGoal(withDecision, { type: "note", kind: "constraint", text: "Keep provider requests direct" }, "2026-08-11T00:00:03.000Z");
    const withBoundary = transitionGoal(withConstraint, { type: "note", kind: "boundary", text: "Never persist credentials in the Goal Ledger" }, "2026-08-11T00:00:04.000Z");
    expect(withBoundary.status).toBe("executing");
    expect(withBoundary.decisions[0]).toMatchObject({ decision: "Use local Pi sessions", rationale: "Keep the workflow local-first" });
    expect(withBoundary.constraints).toEqual(["Keep provider requests direct"]);
    expect(withBoundary.boundaries).toEqual(["Never persist credentials in the Goal Ledger"]);
    expect(withBoundary.updatedAt).not.toBe(initial.updatedAt);
  });

  it("allows safe edits before execution and invalidates changed criterion evidence", () => {
    const criterion = { id: "criterion-1", description: "The original check passes", required: true, status: "pending" as const, evidence: [] };
    const initial = { ...createGoalState("thread-edit", "Original objective"), acceptanceCriteria: [criterion] };
    const edited = transitionGoal(initial, {
      type: "edit",
      objective: "Updated objective",
      criteria: [{ ...criterion, description: "The updated check passes", status: "satisfied", evidence: ["forged evidence"] }],
    });
    expect(edited.status).toBe("planning");
    expect(edited.objective).toBe("Updated objective");
    expect(edited.acceptanceCriteria[0]).toMatchObject({ description: "The updated check passes", status: "pending", evidence: [] });

    const satisfied = { ...initial, acceptanceCriteria: [{ ...criterion, status: "satisfied" as const, evidence: ["real evidence"] }] };
    expect(() => transitionGoal(satisfied, { type: "edit", criteria: [{ id: "new-criterion", description: "A replacement check", required: true, status: "pending", evidence: [] }] })).toThrow(/remove a satisfied/);
    const executing = transitionGoal(initial, { type: "start", objective: initial.objective });
    expect(() => transitionGoal(executing, { type: "edit", objective: "Unsafe live edit" })).toThrow(/safely edited/);
    const completedTask = { ...initial, completedTasks: [{ id: "task-1", description: "Keep this task", status: "completed" as const, evidence: ["real evidence"] }] };
    expect(() => transitionGoal(completedTask, { type: "edit", tasks: [{ id: "task-1", description: "Replace the task", status: "pending", evidence: [] }] })).toThrow(/completed Goal task/);
  });

  it("requires verification evidence before completion", () => {
    const initial = createGoalState("thread-1", "Ship a feature", "2026-08-11T00:00:00.000Z");
    const executing = transitionGoal(initial, { type: "start", objective: initial.objective }, "2026-08-11T00:00:01.000Z");
    const verifying = transitionGoal(executing, { type: "begin_verification" }, "2026-08-11T00:00:02.000Z");
    const verified = transitionGoal(verifying, { type: "verify", result: { id: "v1", description: "tests", status: "passed", createdAt: "2026-08-11T00:00:03.000Z" } }, "2026-08-11T00:00:03.000Z");
    expect(transitionGoal(verified, { type: "complete", evidence: "tests passed" }).status).toBe("completed");
  });

  it("returns to execution for a failed verification repair", () => {
    const initial = createGoalState("thread-1", "Repair a feature");
    const executing = transitionGoal(initial, { type: "start", objective: initial.objective });
    const verifying = transitionGoal(executing, { type: "begin_verification" });
    const failed = transitionGoal(verifying, { type: "verify", result: { id: "v1", description: "tests failed", status: "failed", createdAt: new Date().toISOString() } });
    expect(failed.status).toBe("verifying");
    expect(transitionGoal(failed, { type: "continue" }).status).toBe("executing");
  });

  it("requires required acceptance criteria to be marked by verification evidence", () => {
    const initial = createGoalState("thread-1", "Meet the criterion");
    const criterion = { id: "criterion-1", description: "The check passes", required: true, status: "pending" as const, evidence: [] };
    const executing = transitionGoal(initial, { type: "start", objective: initial.objective, criteria: [criterion] });
    const verifying = transitionGoal(executing, { type: "begin_verification" });
    const passedWithoutCriterion = transitionGoal(verifying, { type: "verify", result: { id: "v0", description: "partial check", status: "passed", createdAt: new Date().toISOString() } });
    expect(() => transitionGoal(passedWithoutCriterion, { type: "complete", evidence: "not enough" })).toThrow(/acceptance criterion/);
    const verified = transitionGoal(passedWithoutCriterion, { type: "verify", result: { id: "v1", description: "criterion check", criterionIds: [criterion.id], status: "passed", createdAt: new Date().toISOString() } });
    expect(transitionGoal(verified, { type: "complete", evidence: "criterion check passed" }).status).toBe("completed");
  });
});

describe("renderer history reconciliation", () => {
  it("keeps live tool cards and deltas when persisted history resolves late", () => {
    const history = [{ id: "history-assistant", role: "assistant" as const, text: "Earlier", createdAt: "2026-08-12T00:00:00.000Z" }];
    const live = [
      { id: "tool-call-1", role: "tool" as const, text: "", toolName: "read", toolCallId: "call-1", toolArgs: { path: "src/App.tsx" }, createdAt: "2026-08-12T00:00:01.000Z" },
      { id: "stream-1", role: "assistant" as const, text: "Live response", streaming: true, createdAt: "2026-08-12T00:00:01.000Z" },
    ];
    expect(mergeMessageHistory(history, live)).toEqual([...history, ...live]);
  });

  it("updates a persisted card instead of duplicating a live completion", () => {
    const history = [{ id: "tool-call-1", role: "tool" as const, text: "", toolName: "read", toolCallId: "call-1", createdAt: "2026-08-12T00:00:00.000Z" }];
    const live = [{ ...history[0], toolResult: { content: "ok" }, isError: false }];
    expect(mergeMessageHistory(history, live)).toEqual([{ ...history[0], toolResult: { content: "ok" }, isError: false }]);
  });
});

describe("redacted diagnostics", () => {
  it("only forwards credential-free HTTP(S) authentication links", () => {
    expect(authLink("https://login.example.com/device?code=abc", "Open login")).toEqual([{ url: "https://login.example.com/device?code=abc", label: "Open login" }]);
    expect(authLink("https://user:password@login.example.com/device", "Open login")).toBeUndefined();
    expect(authLink("javascript:alert(1)", "Open login")).toBeUndefined();
  });

  it("keeps credential-shaped text out of streamed deltas when tokens cross chunks", () => {
    const redactor = new StreamingTextRedactor();
    const first = redactor.push("prefix " + "ordinary ".repeat(80) + "api_key=sk-test-");
    const second = redactor.push("secret-value tail");
    const rendered = first + second + redactor.flush();
    expect(rendered).toContain("prefix ");
    expect(rendered).toContain("tail");
    expect(rendered).toContain("api_key=[redacted]");
    expect(rendered).not.toContain("sk-test-secret-value");
  });

  it("redacts provider authentication prompt metadata before renderer delivery", () => {
    const prompt: Parameters<typeof sanitizeAuthPromptData>[0] = {
      type: "select",
      message: "Choose api_key=sk-test-secret-value",
      options: [{ id: "api_key", label: "Use token=sk-test-secret-value", description: "secret=sk-test-secret-value" }],
    };
    expect(sanitizeAuthPromptData(prompt)).toEqual({
      type: "select",
      message: "Choose api_key=[redacted]",
      options: [{ id: "api_key", label: "Use token=[redacted]", description: "secret=[redacted]" }],
    });
  });

  it("removes common credential forms from user-facing agent errors", () => {
    const message = redactSensitiveText("request failed api_key=sk-test-secret-value Bearer abc.def.ghi");
    expect(message).not.toContain("sk-test-secret-value");
    expect(message).not.toContain("abc.def.ghi");
    expect(message).toContain("api_key=[redacted]");
  });

  it("redacts credential-shaped strings inside tool values and messages", () => {
    expect(safeValue({ output: "Bearer abc.def.ghi", nested: "api_key=sk-test-secret-value" })).toEqual({ output: "Bearer [redacted]", nested: "api_key=[redacted]" });
    const event = normalizeMessage("thread-1", { role: "assistant", id: "message-1", content: "token=sk-test-secret-value" });
    expect(event).toMatchObject({ type: "agent.message.completed", message: { text: "token=[redacted]" } });
  });

  it("sanitizes persisted session messages before renderer handoff", () => {
    expect(safeMessages([{ role: "user", content: "api_key=sk-test-secret-value" }, { role: "tool", content: "Bearer abc.def.ghi" }])).toEqual([
      { role: "user", content: "api_key=[redacted]" },
      { role: "tool", content: "Bearer [redacted]" },
    ]);
  });
});
