import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { _electron as electron } from "@playwright/test";

if (process.platform !== "darwin") {
  console.log("Electron lifecycle E2E skipped: the Dock activate contract is macOS-specific.");
} else {
  const userDataDir = mkdtempSync(join(tmpdir(), "zomi-lifecycle-e2e-"));
  const projectDir = join(userDataDir, "project");
  const piAgentDir = join(userDataDir, "pi-agent");
  mkdirSync(projectDir);
  mkdirSync(piAgentDir);
  let app: Awaited<ReturnType<typeof electron.launch>> | undefined;
  try {
    app = await electron.launch({
      args: [resolve("out/main/index.js"), "--no-sandbox", "--disable-gpu", "--user-data-dir=" + userDataDir],
      env: { ...process.env, ELECTRON_NO_ATTACH_CONSOLE: "1", PI_CODING_AGENT_DIR: piAgentDir },
    });
    const firstWindow = await app.firstWindow({ timeout: 10_000 });
    await firstWindow.waitForLoadState("domcontentloaded");
    if (app.windows().length !== 1) throw new Error("Expected one initial Electron window");

    const project = await firstWindow.evaluate((path) => window.zomi.app.addProject(path), projectDir);
    const thread = await firstWindow.evaluate((projectId) => window.zomi.projects.createThread(projectId, "Lifecycle Goal"), project.id);
    await firstWindow.evaluate((threadId) => window.zomi.agent.open(threadId), thread.id);
    await firstWindow.evaluate(async (threadId) => {
      await window.zomi.goals.create(threadId, "Pause when the window closes");
      await window.zomi.goals.dispatch(threadId, { type: "start", objective: "Pause when the window closes" });
    }, thread.id);
    const terminal = await firstWindow.evaluate((projectId) => window.zomi.terminal.start(projectId), project.id);

    const closeEvent = firstWindow.waitForEvent("close", { timeout: 10_000 });
    await firstWindow.close();
    await closeEvent;
    if (app.windows().length !== 0) throw new Error("The main Electron window did not close");

    const reopenedWindow = app.waitForEvent("window", { timeout: 10_000 });
    await app.evaluate(({ app: electronApp }) => electronApp.emit("activate"));
    const nextWindow = await reopenedWindow;
    await nextWindow.waitForLoadState("domcontentloaded");
    if (app.windows().length !== 1) throw new Error("Dock activate did not restore exactly one Electron window");
    const restoredGoal = await nextWindow.evaluate((threadId) => window.zomi.goals.get(threadId), thread.id);
    if (restoredGoal?.status !== "paused" || !restoredGoal.nextAction?.includes("window closed")) {
      throw new Error("Closing the macOS window did not pause the active Goal safely");
    }
    const terminalStopped = await nextWindow.evaluate(async ({ projectId, sessionId }) => {
      try {
        await window.zomi.terminal.write(projectId, sessionId, "must-not-run\n");
        return false;
      } catch {
        return true;
      }
    }, { projectId: project.id, sessionId: terminal.sessionId });
    if (!terminalStopped) throw new Error("Closing the macOS window left a User Terminal PTY session alive");
    console.log("Electron lifecycle E2E passed: macOS activate recreated the main window after close.");
  } finally {
    await app?.close().catch(() => undefined);
    rmSync(userDataDir, { recursive: true, force: true });
  }
}
