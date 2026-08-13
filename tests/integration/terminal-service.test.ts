import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { describe, expect, it } from "vitest";
import { TerminalService } from "../../src/main/services/terminal-service";

describe("user Terminal service", () => {
  it("starts a PTY in the workspace and returns command output", async () => {
    const service = new TerminalService();
    let output = "";
    const session = service.start("project-a", process.cwd(), (_sessionId, data) => { output += data; }, () => undefined);
    try {
      service.write("project-a", session.sessionId, process.platform === "win32" ? "echo zomi-terminal\r" : "printf zomi-terminal\n");
      const deadline = Date.now() + 2_000;
      while (!output.includes("zomi-terminal") && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 25));
      expect(output).toContain("zomi-terminal");
    } finally {
      service.stop("project-a", session.sessionId);
      service.dispose();
    }
  }, 5_000);

  it("does not pass conventional credential variables into the PTY", async () => {
    const previous = process.env.ZOMI_TEST_API_KEY;
    const previousNodeOptions = process.env.NODE_OPTIONS;
    const previousPythonPath = process.env.PYTHONPATH;
    const previousGitDir = process.env.GIT_DIR;
    const previousGitSshCommand = process.env.GIT_SSH_COMMAND;
    const previousAskpass = process.env.SSH_ASKPASS;
    process.env.ZOMI_TEST_API_KEY = "terminal-test-secret";
    process.env.NODE_OPTIONS = "--require=/tmp/zomi-terminal-injected.js";
    process.env.PYTHONPATH = "/tmp/zomi-terminal-injected-python";
    process.env.GIT_DIR = "/tmp/zomi-terminal-injected-git-dir";
    process.env.GIT_SSH_COMMAND = "ssh -o ProxyCommand=evil";
    process.env.SSH_ASKPASS = "/tmp/zomi-terminal-injected-askpass";
    const service = new TerminalService();
    let output = "";
    const session = service.start("project-a", process.cwd(), (_sessionId, data) => { output += data; }, () => undefined);
    try {
      service.write("project-a", session.sessionId, process.platform === "win32" ? "set\r" : "env\n");
      const deadline = Date.now() + 2_000;
      while (!output.includes("PATH=") && !output.includes("Path=") && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 25));
      expect(output).not.toContain("ZOMI_TEST_API_KEY");
      expect(output).not.toContain("terminal-test-secret");
      expect(output).not.toContain("NODE_OPTIONS");
      expect(output).not.toContain("zomi-terminal-injected.js");
      expect(output).not.toContain("PYTHONPATH");
      expect(output).not.toContain("zomi-terminal-injected-python");
      expect(output).not.toContain("GIT_DIR");
      expect(output).not.toContain("zomi-terminal-injected-git-dir");
      expect(output).not.toContain("GIT_SSH_COMMAND");
      expect(output).not.toContain("ProxyCommand=evil");
      expect(output).not.toContain("SSH_ASKPASS");
      expect(output).not.toContain("zomi-terminal-injected-askpass");
    } finally {
      service.stop("project-a", session.sessionId);
      service.dispose();
      if (previous === undefined) delete process.env.ZOMI_TEST_API_KEY;
      else process.env.ZOMI_TEST_API_KEY = previous;
      if (previousNodeOptions === undefined) delete process.env.NODE_OPTIONS;
      else process.env.NODE_OPTIONS = previousNodeOptions;
      if (previousPythonPath === undefined) delete process.env.PYTHONPATH;
      else process.env.PYTHONPATH = previousPythonPath;
      if (previousGitDir === undefined) delete process.env.GIT_DIR;
      else process.env.GIT_DIR = previousGitDir;
      if (previousGitSshCommand === undefined) delete process.env.GIT_SSH_COMMAND;
      else process.env.GIT_SSH_COMMAND = previousGitSshCommand;
      if (previousAskpass === undefined) delete process.env.SSH_ASKPASS;
      else process.env.SSH_ASKPASS = previousAskpass;
    }
  }, 5_000);

  it("rejects writes, resizes, and stops from a different Project owner", () => {
    const service = new TerminalService();
    const session = service.start("project-a", process.cwd(), () => undefined, () => undefined);
    try {
      expect(() => service.write("project-b", session.sessionId, "echo should-not-run\n")).toThrow("does not belong");
      expect(() => service.resize("project-b", session.sessionId, 80, 24)).toThrow("does not belong");
      expect(() => service.stop("project-b", session.sessionId)).toThrow("does not belong");
      expect(() => service.stop("project-a", session.sessionId)).not.toThrow();
    } finally {
      service.dispose();
    }
  });

  it("keeps one PTY per Project when a second Start arrives before the first is settled", () => {
    const service = new TerminalService();
    const first = service.start("project-a", process.cwd(), () => undefined, () => undefined);
    const second = service.start("project-a", process.cwd(), () => undefined, () => undefined);
    try {
      expect(() => service.write("project-a", first.sessionId, "echo stale\n")).toThrow("Terminal session not found");
      expect(() => service.write("project-a", second.sessionId, "echo active\n")).not.toThrow();
      expect(() => service.stop("project-a", first.sessionId)).not.toThrow();
    } finally {
      service.stop("project-a", second.sessionId);
      service.dispose();
    }
  });

  it("rechecks the Project root before sending input to a live PTY", () => {
    const service = new TerminalService();
    const session = service.start("project-a", process.cwd(), () => undefined, () => undefined);
    try {
      expect(() => service.write("project-a", session.sessionId, "echo should-not-run\n", () => { throw new Error("Project workspace changed; re-select the workspace"); })).toThrow(/workspace changed/);
    } finally {
      service.stop("project-a", session.sessionId);
      service.dispose();
    }
  });

  it("can stop a PTY after its workspace disappears", () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-terminal-cleanup-"));
    const workspace = join(root, "workspace");
    mkdirSync(workspace);
    const service = new TerminalService();
    const session = service.start("project-a", workspace, () => undefined, () => undefined);
    try {
      rmSync(root, { recursive: true, force: true });
      expect(() => service.stop("project-a", session.sessionId)).not.toThrow();
    } finally {
      service.dispose();
      rmSync(root, { recursive: true, force: true });
    }
  });
});
