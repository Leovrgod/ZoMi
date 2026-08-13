import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AppDatabase } from "../../src/main/persistence/database";
import { GoalService } from "../../src/main/services/goal-service";
import { ProjectService } from "../../src/main/services/project-service";
import { AppRuntime } from "../../src/main/app-runtime";
import type { PiAdapter } from "../../packages/pi-adapter";
import type { ModelRuntime } from "@earendil-works/pi-coding-agent";
import type { GoalCheckpoint, VerificationResult } from "../../src/shared/domain";
import { createGoalState } from "../../src/shared/goal";
import { ProviderApiKeyService } from "../../src/main/services/provider-api-key-service";
import { FileService } from "../../src/main/services/file-service";
import { SessionFileService } from "../../src/main/services/session-file-service";
import type { ZomiEvent } from "../../src/shared/domain";

const tempRoots: string[] = [];

afterEach(() => {
  for (const root of tempRoots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("local persistence and Goal Ledger", () => {
  it("rejects a Project root that is replaced by an external symlink", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-project-root-replacement-"));
    tempRoots.push(root);
    const workspace = join(root, "workspace");
    const outside = join(root, "outside");
    mkdirSync(workspace);
    mkdirSync(outside);

    const runtime = new AppRuntime(join(root, "zomi.sqlite"));
    const project = await runtime.addProject(workspace);
    rmSync(workspace, { recursive: true, force: true });
    symlinkSync(outside, workspace, process.platform === "win32" ? "junction" : "dir");

    try {
      expect(() => runtime.projectPath(project.id)).toThrow(/workspace changed.*re-select/i);
      expect(() => runtime.listMcp(project.id)).toThrow(/workspace changed.*re-select/i);
    } finally {
      await runtime.dispose();
    }
  });

  it("blocks an already-open Pi session after its Project root is replaced", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-active-session-root-replacement-"));
    tempRoots.push(root);
    const workspace = join(root, "workspace");
    const outside = join(root, "outside");
    mkdirSync(workspace);
    mkdirSync(outside);

    const runtime = new AppRuntime(join(root, "zomi.sqlite"));
    const project = await runtime.addProject(workspace);
    const thread = runtime.createThread(project.id, "Active root replacement");
    await runtime.openThread(thread.id);
    rmSync(workspace, { recursive: true, force: true });
    symlinkSync(outside, workspace, process.platform === "win32" ? "junction" : "dir");

    try {
      type ToolCallProbe = (threadId: string, event: { toolName: string; input: unknown }) => Promise<{ block?: boolean; reason?: string }>;
      const pi = (runtime as unknown as { pi: { handleToolCall: ToolCallProbe } }).pi;
      await expect(pi.handleToolCall(thread.id, { toolName: "read", input: { path: "notes.txt" } })).resolves.toMatchObject({
        block: true,
        reason: "Project workspace changed; re-select the workspace",
      });
    } finally {
      await runtime.dispose();
    }
  });

  it("restores Projects, Threads, Goals, and checkpoints after reopening SQLite", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-ledger-"));
    tempRoots.push(root);
    const workspace = join(root, "workspace");
    mkdirSync(workspace);
    const databasePath = join(root, "zomi.sqlite");
    const first = new AppDatabase(databasePath);
    const projects = new ProjectService(first);
    const goals = new GoalService(first);
    const project = await projects.addProject(workspace);
    const thread = projects.createThread(project.id, "Persistent Thread");
    goals.create(thread.id, "Ship the durable ledger");
    goals.dispatch(thread.id, { type: "start", objective: "Ship the durable ledger" });
    goals.dispatch(thread.id, { type: "begin_verification" });
    first.close();

    const reopened = new AppDatabase(databasePath);
    expect(reopened.listProjects()).toHaveLength(1);
    expect(reopened.getThread(thread.id)?.title).toBe("Persistent Thread");
    expect(reopened.getGoalByThread(thread.id)?.status).toBe("verifying");
    expect((reopened.db.prepare("SELECT COUNT(*) AS count FROM goal_checkpoints").get() as { count: number }).count).toBeGreaterThanOrEqual(2);
    reopened.close();
  });

  it("persists Goal decisions, constraints, and boundaries across SQLite reopen", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-ledger-notes-"));
    tempRoots.push(root);
    const databasePath = join(root, "zomi.sqlite");
    const database = new AppDatabase(databasePath);
    const projects = new ProjectService(database);
    const goals = new GoalService(database);
    const project = await projects.addProject(root);
    const thread = projects.createThread(project.id, "Ledger Notes");
    goals.create(thread.id, "Preserve durable context");
    goals.dispatch(thread.id, { type: "note", kind: "decision", text: "Use the local Pi session; api_key=ledger-secret-value", rationale: "No ZoMi backend is required" });
    goals.dispatch(thread.id, { type: "note", kind: "constraint", text: "Keep provider traffic direct" });
    goals.dispatch(thread.id, { type: "note", kind: "boundary", text: "Stay inside the active workspace" });
    database.close();

    const reopened = new AppDatabase(databasePath);
    const restored = reopened.getGoalByThread(thread.id);
    expect(restored?.decisions).toHaveLength(1);
    expect(restored?.decisions[0]?.decision).toContain("Use the local Pi session");
    expect(restored?.decisions[0]?.decision).not.toContain("ledger-secret-value");
    expect(restored?.constraints).toEqual(["Keep provider traffic direct"]);
    expect(restored?.boundaries).toEqual(["Stay inside the active workspace"]);
    expect((reopened.db.prepare("SELECT COUNT(*) AS count FROM goal_checkpoints WHERE goal_id = ?").get(restored?.id) as { count: number }).count).toBe(3);
    reopened.close();
  });

  it("restores an archived Thread without changing its persisted Pi session reference", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-thread-restore-"));
    tempRoots.push(root);
    const database = new AppDatabase(join(root, "zomi.sqlite"));
    const projects = new ProjectService(database);
    const project = await projects.addProject(root);
    const thread = projects.createThread(project.id, "Recoverable Thread");
    const persisted = projects.updateThread({ ...thread, piSessionFile: join(root, "sessions", "recoverable.jsonl") });
    expect(projects.archiveThread(persisted.id).status).toBe("archived");
    expect(projects.listThreads(project.id).find((candidate) => candidate.id === thread.id)?.status).toBe("archived");
    database.close();
    const reopened = new AppDatabase(join(root, "zomi.sqlite"));
    const restored = new ProjectService(reopened).unarchiveThread(thread.id);
    expect(restored.status).toBe("idle");
    expect(restored.piSessionFile).toBe(persisted.piSessionFile);
    reopened.close();
  });

  it("stops and closes an active Thread before archiving while preserving its Pi session reference", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-archive-active-"));
    tempRoots.push(root);
    const workspace = join(root, "workspace");
    mkdirSync(workspace);
    const runtime = new AppRuntime(join(root, "zomi.sqlite"));
    const project = await runtime.addProject(workspace);
    const thread = runtime.createThread(project.id, "Active archive");
    const opened = await runtime.openThread(thread.id);
    runtime.createGoal(thread.id, "Pause while archiving");
    await runtime.dispatchGoal(thread.id, { type: "start", objective: "Pause while archiving" });

    const archived = await runtime.archiveThread(thread.id);

    expect(archived.status).toBe("archived");
    expect(archived.piSessionFile).toBe(opened.sessionFile);
    expect(runtime.getGoal(thread.id)?.status).toBe("paused");
    expect((runtime as unknown as { pi: { hasSession: (id: string) => boolean } }).pi.hasSession(thread.id)).toBe(false);
    await runtime.dispose();
  });

  it("serializes concurrent Thread opens and closes the queued session during archive", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-thread-session-queue-"));
    tempRoots.push(root);
    const workspace = join(root, "workspace");
    mkdirSync(workspace);
    const runtime = new AppRuntime(join(root, "zomi.sqlite"));
    const project = await runtime.addProject(workspace);
    const thread = runtime.createThread(project.id, "Concurrent session lifecycle");
    const pi = (runtime as unknown as {
      pi: {
        openSession: (input: Parameters<PiAdapter["openSession"]>[0]) => ReturnType<PiAdapter["openSession"]>;
        hasSession: (threadId: string) => boolean;
        closeSession: (threadId: string) => Promise<void>;
      };
    }).pi;
    const originalOpenSession = pi.openSession;
    let openCount = 0;
    let releaseOpen: () => void = () => undefined;
    let releaseArchiveOpen: () => void = () => undefined;
    const openBarrier = new Promise<void>((resolve) => { releaseOpen = resolve; });
    let enteredOpen!: () => void;
    const openEntered = new Promise<void>((resolve) => { enteredOpen = resolve; });
    pi.openSession = async (input) => {
      openCount += 1;
      enteredOpen();
      await openBarrier;
      return originalOpenSession.call(pi, input);
    };
    try {
      const firstOpen = runtime.openThread(thread.id);
      await openEntered;
      const secondOpen = runtime.openThread(thread.id);
      releaseOpen();
      const [first, second] = await Promise.all([firstOpen, secondOpen]);
      expect(openCount).toBe(1);
      expect(second.sessionFile).toBe(first.sessionFile);
      expect(pi.hasSession(thread.id)).toBe(true);

      const originalOpenForArchive = pi.openSession;
      const archiveOpenBarrier = new Promise<void>((resolve) => { releaseArchiveOpen = resolve; });
      let archiveOpenEntered!: () => void;
      const archiveEntered = new Promise<void>((resolve) => { archiveOpenEntered = resolve; });
      pi.openSession = async (input) => {
        archiveOpenEntered();
        await archiveOpenBarrier;
        return originalOpenForArchive.call(pi, input);
      };
      await pi.closeSession(thread.id);
      const openingForArchive = runtime.openThread(thread.id);
      await archiveEntered;
      const archiving = runtime.archiveThread(thread.id);
      releaseArchiveOpen();
      const [openedForArchive, archived] = await Promise.all([openingForArchive, archiving]);
      expect(openedForArchive.sessionFile).toBe(first.sessionFile);
      expect(archived.status).toBe("archived");
      expect(pi.hasSession(thread.id)).toBe(false);
      pi.openSession = originalOpenForArchive;
    } finally {
      releaseOpen();
      releaseArchiveOpen?.();
      pi.openSession = originalOpenSession;
      await runtime.dispose();
    }
  });

  it("does not serialize streaming follow-up prompts behind the current Agent pass", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-thread-agent-queue-"));
    tempRoots.push(root);
    const workspace = join(root, "workspace");
    mkdirSync(workspace);
    const runtime = new AppRuntime(join(root, "zomi.sqlite"));
    const project = await runtime.addProject(workspace);
    const thread = runtime.createThread(project.id, "Streaming follow-up");
    await runtime.openThread(thread.id);
    const pi = (runtime as unknown as {
      pi: {
        prompt: PiAdapter["prompt"];
      };
    }).pi;
    let promptCount = 0;
    let releaseFirst: () => void = () => undefined;
    const firstBarrier = new Promise<void>((resolve) => { releaseFirst = resolve; });
    let firstEntered!: () => void;
    const firstEnteredPromise = new Promise<void>((resolve) => { firstEntered = resolve; });
    let secondCompleted = false;
    pi.prompt = async () => {
      promptCount += 1;
      if (promptCount === 1) {
        firstEntered();
        await firstBarrier;
      } else {
        secondCompleted = true;
      }
    };
    try {
      const first = runtime.prompt(thread.id, "start the current pass");
      await firstEnteredPromise;
      const second = runtime.prompt(thread.id, "queue this follow-up");
      await Promise.race([
        second.then(() => undefined),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error("follow-up prompt stayed serialized")), 1_000)),
      ]);
      expect(secondCompleted).toBe(true);
      releaseFirst();
      await Promise.allSettled([first, second]);
    } finally {
      releaseFirst();
      await runtime.dispose();
    }
  });

  it("does not revive an archived Thread when a late Pi status event arrives", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-archive-late-event-"));
    tempRoots.push(root);
    const workspace = join(root, "workspace");
    mkdirSync(workspace);
    const runtime = new AppRuntime(join(root, "zomi.sqlite"));
    const project = await runtime.addProject(workspace);
    const thread = runtime.createThread(project.id, "Late archive event");
    await runtime.openThread(thread.id);
    await runtime.archiveThread(thread.id);

    const events: ZomiEvent[] = [];
    const unsubscribe = runtime.subscribe((event) => events.push(event));
    const handleEvent = (runtime as unknown as { handleEvent: (event: ZomiEvent) => void }).handleEvent.bind(runtime);
    handleEvent({ type: "agent.status", threadId: thread.id, status: "running" });
    handleEvent({ type: "agent.message.delta", threadId: thread.id, messageId: "late-message", delta: "should be dropped" });

    expect(runtime.snapshot().threads.find((candidate) => candidate.id === thread.id)?.status).toBe("archived");
    expect(events).toEqual([]);
    unsubscribe();
    await runtime.dispose();
  });

  it("deletes a Thread and cascades its local Goal metadata", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-thread-delete-"));
    tempRoots.push(root);
    const workspace = join(root, "workspace");
    mkdirSync(workspace);
    const runtime = new AppRuntime(join(root, "zomi.sqlite"), new SessionFileService(async () => undefined));
    const project = await runtime.addProject(workspace);
    const thread = runtime.createThread(project.id, "Delete me");
    runtime.createGoal(thread.id, "Delete this Goal with the Thread");
    const deleted = await runtime.deleteThread(thread.id);
    expect(deleted.id).toBe(thread.id);
    expect(runtime.snapshot().threads.some((candidate) => candidate.id === thread.id)).toBe(false);
    expect(runtime.getGoal(thread.id)).toBeUndefined();
    await runtime.dispose();
  });

  it("drops Pi events while a Thread is being deleted before metadata removal", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-thread-delete-events-"));
    tempRoots.push(root);
    const workspace = join(root, "workspace");
    mkdirSync(workspace);
    const runtimeHolder: { current?: AppRuntime } = {};
    const lateEvents: ZomiEvent[] = [];
    const sessionFiles = new SessionFileService(async () => {
      const runtimeRef = runtimeHolder.current;
      if (!runtimeRef) throw new Error("Runtime was not initialized before the session callback");
      const handleEvent = (runtimeRef as unknown as { handleEvent: (event: ZomiEvent) => void }).handleEvent.bind(runtimeRef);
      handleEvent({ type: "agent.status", threadId: threadIdForTest, status: "running" });
      handleEvent({ type: "agent.message.delta", threadId: threadIdForTest, messageId: "late-delete-message", delta: "must be dropped" });
    });
    const runtime = new AppRuntime(join(root, "zomi.sqlite"), sessionFiles);
    runtimeHolder.current = runtime;
    const project = await runtime.addProject(workspace);
    const thread = runtime.createThread(project.id, "Delete late events");
    const threadIdForTest = thread.id;
    const sessionFile = join(runtime.locations().piSessionsDir, "delete-late-events.jsonl");
    mkdirSync(runtime.locations().piSessionsDir, { recursive: true });
    writeFileSync(sessionFile, "session\n");
    runtime.projects.updateThread({ ...thread, piSessionFile: sessionFile });
    const unsubscribe = runtime.subscribe((event) => lateEvents.push(event));
    try {
      await runtime.deleteThread(thread.id);
      expect(lateEvents).toEqual([]);
      expect(runtime.snapshot().threads.some((candidate) => candidate.id === thread.id)).toBe(false);
    } finally {
      unsubscribe();
      await runtime.dispose();
    }
  });

  it("retains Thread metadata when moving its Pi session to Trash fails", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-thread-delete-failure-"));
    tempRoots.push(root);
    const workspace = join(root, "workspace");
    const piAgentDir = join(root, "pi-agent");
    mkdirSync(workspace);
    mkdirSync(piAgentDir);
    const previousPiAgentDir = process.env.PI_CODING_AGENT_DIR;
    process.env.PI_CODING_AGENT_DIR = piAgentDir;
    const runtime = new AppRuntime(
      join(root, "zomi.sqlite"),
      new SessionFileService(async () => { throw new Error("system Trash unavailable"); }),
    );
    try {
      const project = await runtime.addProject(workspace);
      const thread = runtime.createThread(project.id, "Keep me on Trash failure");
      runtime.createGoal(thread.id, "Keep this Goal with its Thread");
      const sessionFile = join(runtime.locations().piSessionsDir, "keep-me.jsonl");
      mkdirSync(runtime.locations().piSessionsDir, { recursive: true });
      writeFileSync(sessionFile, "session\n");
      runtime.projects.updateThread({ ...thread, piSessionFile: sessionFile });

      await expect(runtime.deleteThread(thread.id)).rejects.toThrow(/system Trash unavailable/);
      expect(runtime.snapshot().threads.some((candidate) => candidate.id === thread.id)).toBe(true);
      expect(runtime.getGoal(thread.id)?.objective).toBe("Keep this Goal with its Thread");
      expect(statSync(sessionFile).isFile()).toBe(true);
    } finally {
      await runtime.dispose();
      if (previousPiAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
      else process.env.PI_CODING_AGENT_DIR = previousPiAgentDir;
    }
  });

  it("blocks repeated failed verification instead of spinning forever", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-goal-"));
    tempRoots.push(root);
    const databasePath = join(root, "zomi.sqlite");
    const database = new AppDatabase(databasePath);
    const projects = new ProjectService(database);
    const goals = new GoalService(database);
    const project = await projects.addProject(root);
    const thread = projects.createThread(project.id);
    goals.create(thread.id, "Repair the failing check");
    goals.dispatch(thread.id, { type: "start", objective: "Repair the failing check" });
    goals.dispatch(thread.id, { type: "begin_verification" });
    goals.dispatch(thread.id, { type: "verify", result: { id: "v1", description: "test run 1", status: "failed", output: "failure 1", createdAt: new Date().toISOString() } });
    goals.dispatch(thread.id, { type: "verify", result: { id: "v2", description: "test run 2", status: "failed", output: "failure 2", createdAt: new Date().toISOString() } });
    const blocked = goals.dispatch(thread.id, { type: "verify", result: { id: "v3", description: "test run 3", status: "failed", output: "failure 3", createdAt: new Date().toISOString() } });
    expect(blocked.status).toBe("blocked");
    expect(blocked.blockers[0]?.attemptedPaths).toEqual(["test run 1", "test run 2", "test run 3"]);
    expect(blocked.consecutiveNoProgress).toBe(3);
    expect(blocked.blockers[0]?.blocker).toContain("workspace progress");
    database.close();
  });

  it("resets the no-progress guard after verified workspace progress", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-goal-progress-guard-"));
    tempRoots.push(root);
    const database = new AppDatabase(join(root, "zomi.sqlite"));
    const projects = new ProjectService(database);
    const goals = new GoalService(database);
    const project = await projects.addProject(root);
    const thread = projects.createThread(project.id, "Progress guard");
    goals.create(thread.id, "Repair with progress");
    goals.dispatch(thread.id, { type: "start", objective: "Repair with progress" });
    goals.dispatch(thread.id, { type: "begin_verification" });
    goals.dispatch(thread.id, { type: "verify", result: { id: "f1", description: "failed before repair", status: "failed", createdAt: new Date().toISOString() } });
    goals.dispatch(thread.id, { type: "continue" });
    const progressed = goals.recordProgress(thread.id, { summary: "edit completed: src/fix.ts", filesTouched: ["src/fix.ts"] });
    expect(progressed.consecutiveNoProgress).toBe(0);
    goals.dispatch(thread.id, { type: "begin_verification" });
    const afterProgressFailure = goals.dispatch(thread.id, { type: "verify", result: { id: "f2", description: "passed after repair", status: "passed", createdAt: new Date().toISOString() } });
    expect(afterProgressFailure.status).toBe("verifying");
    expect(afterProgressFailure.consecutiveNoProgress).toBe(0);
    goals.dispatch(thread.id, { type: "continue" });
    goals.dispatch(thread.id, { type: "begin_verification" });
    const afterStagnation = goals.dispatch(thread.id, { type: "verify", result: { id: "f3", description: "failed without another repair", status: "failed", createdAt: new Date().toISOString() } });
    expect(afterStagnation.status).toBe("verifying");
    expect(afterStagnation.consecutiveNoProgress).toBe(1);
    database.close();
  });

  it("resets consecutive failed verification attempts after a passing check", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-goal-pass-reset-"));
    tempRoots.push(root);
    const database = new AppDatabase(join(root, "zomi.sqlite"));
    const projects = new ProjectService(database);
    const goals = new GoalService(database);
    const project = await projects.addProject(root);
    const thread = projects.createThread(project.id, "Passing verification reset");
    goals.create(thread.id, "Do not over-block a recoverable Goal");
    goals.dispatch(thread.id, { type: "start", objective: "Do not over-block a recoverable Goal" });
    goals.dispatch(thread.id, { type: "begin_verification" });
    goals.dispatch(thread.id, { type: "verify", result: { id: "r1", description: "failure one", status: "failed", createdAt: new Date().toISOString() } });
    goals.dispatch(thread.id, { type: "verify", result: { id: "r2", description: "failure two", status: "failed", createdAt: new Date().toISOString() } });
    const passed = goals.dispatch(thread.id, { type: "verify", result: { id: "r3", description: "recovered check", status: "passed", createdAt: new Date().toISOString() } });
    expect(passed.status).toBe("verifying");
    expect(passed.consecutiveNoProgress).toBe(0);
    goals.dispatch(thread.id, { type: "continue" });
    goals.dispatch(thread.id, { type: "begin_verification" });
    const afterLaterFailure = goals.dispatch(thread.id, { type: "verify", result: { id: "r4", description: "later failure", status: "failed", createdAt: new Date().toISOString() } });
    expect(afterLaterFailure.status).toBe("verifying");
    expect(afterLaterFailure.consecutiveNoProgress).toBe(1);
    database.close();
  });

  it("blocks repeated skipped verification attempts after permission denial", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-goal-skipped-"));
    tempRoots.push(root);
    const database = new AppDatabase(join(root, "zomi.sqlite"));
    const projects = new ProjectService(database);
    const goals = new GoalService(database);
    const project = await projects.addProject(root);
    const thread = projects.createThread(project.id);
    goals.create(thread.id, "Respect a denied verification");
    goals.dispatch(thread.id, { type: "start", objective: "Respect a denied verification" });
    goals.dispatch(thread.id, { type: "begin_verification" });
    goals.dispatch(thread.id, { type: "verify", result: { id: "s1", description: "verification skipped 1", status: "skipped", output: "permission denied", createdAt: new Date().toISOString() } });
    goals.dispatch(thread.id, { type: "verify", result: { id: "s2", description: "verification skipped 2", status: "skipped", output: "permission denied", createdAt: new Date().toISOString() } });
    const blocked = goals.dispatch(thread.id, { type: "verify", result: { id: "s3", description: "verification skipped 3", status: "skipped", output: "permission denied", createdAt: new Date().toISOString() } });
    expect(blocked.status).toBe("blocked");
    expect(blocked.blockers[0]?.blocker).toContain("failed or were skipped");
    database.close();
  });

  it("persists explicit Goal checkpoints as durable ledger history", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-checkpoint-"));
    tempRoots.push(root);
    const database = new AppDatabase(join(root, "zomi.sqlite"));
    const projects = new ProjectService(database);
    const goals = new GoalService(database);
    const project = await projects.addProject(root);
    const thread = projects.createThread(project.id, "Checkpoint Thread");
    const goal = goals.create(thread.id, "Keep checkpoint history");
    const checkpoint: GoalCheckpoint = {
      id: "checkpoint-1",
      goalId: goal.id,
      summary: "Inspection completed",
      status: goal.status,
      evidence: ["workspace inspected"],
      createdAt: new Date().toISOString(),
    };
    goals.dispatch(thread.id, { type: "checkpoint", checkpoint });
    expect((database.db.prepare("SELECT COUNT(*) AS count FROM goal_checkpoints WHERE id = ?").get(checkpoint.id) as { count: number }).count).toBe(1);
    expect(database.getGoalByThread(thread.id)?.checkpointSummary).toBe(checkpoint.summary);
    database.close();
  });

  it("redacts and bounds renderer-controlled Goal Ledger text", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-goal-ledger-boundary-"));
    tempRoots.push(root);
    const database = new AppDatabase(join(root, "zomi.sqlite"));
    const projects = new ProjectService(database);
    const goals = new GoalService(database);
    const project = await projects.addProject(root);
    const thread = projects.createThread(project.id, "Ledger text boundary");
    const secret = "sk-ledger-secret-value";

    const created = goals.create(thread.id, "Ship safely api_key=" + secret);
    expect(created.objective).toContain("api_key=[redacted]");
    expect(created.objective).not.toContain(secret);

    const started = goals.dispatch(thread.id, {
      type: "start",
      objective: "Ship safely token=" + secret,
      criteria: [{ id: "criterion", description: "Verify password=" + secret, required: true, status: "satisfied", evidence: ["secret=" + secret] }],
      tasks: [{ id: "task", description: "Run command", status: "completed", evidence: ["Bearer " + secret] }],
    });
    expect(started.objective).toContain("token=[redacted]");
    expect(started.acceptanceCriteria[0]).toMatchObject({ description: "Verify password=[redacted]", status: "pending", evidence: [] });
    expect(started.pendingTasks[0]).toMatchObject({ description: "Run command", status: "pending", evidence: [] });
    expect(JSON.stringify(started)).not.toContain(secret);

    goals.dispatch(thread.id, { type: "begin_verification" });
    const verified = goals.dispatch(thread.id, {
      type: "verify",
      result: { id: "verification", description: "Check secret=" + secret, status: "passed", output: "Bearer " + secret, criterionIds: ["criterion"], createdAt: new Date().toISOString() },
    });
    const checkpointed = goals.dispatch(thread.id, {
      type: "checkpoint",
      checkpoint: { id: "safe-checkpoint", goalId: verified.id, summary: "Checkpoint password=" + secret, status: verified.status, evidence: ["token=" + secret], createdAt: new Date().toISOString() },
    });
    const completed = goals.dispatch(thread.id, { type: "complete", evidence: "Completed with password=" + secret });

    expect(checkpointed.checkpointSummary).toContain("password=[redacted]");
    expect(completed.nextAction).toContain("password=[redacted]");
    expect(JSON.stringify(completed)).not.toContain(secret);
    const checkpoints = database.db.prepare("SELECT summary, evidence_json FROM goal_checkpoints WHERE goal_id = ?").all(completed.id) as Array<{ summary: string; evidence_json: string }>;
    expect(JSON.stringify(checkpoints)).not.toContain(secret);

    const blockerThread = projects.createThread(project.id, "Ledger blocker boundary");
    goals.create(blockerThread.id, "Block safely");
    goals.dispatch(blockerThread.id, { type: "start", objective: "Block safely" });
    const blocked = goals.dispatch(blockerThread.id, {
      type: "block",
      blocker: { id: "blocker", blocker: "Provider password=" + secret, attemptedPaths: ["command token=" + secret], evidence: ["Bearer " + secret], unlockAction: "Rotate secret=" + secret, createdAt: new Date().toISOString() },
    });
    expect(JSON.stringify(blocked)).not.toContain(secret);
    database.close();
  });

  it("persists safe Goal edits while rejecting forged criterion evidence", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-goal-edit-"));
    tempRoots.push(root);
    const databasePath = join(root, "zomi.sqlite");
    const database = new AppDatabase(databasePath);
    const projects = new ProjectService(database);
    const goals = new GoalService(database);
    const project = await projects.addProject(root);
    const thread = projects.createThread(project.id, "Safe Goal edit");
    const created = goals.create(thread.id, "Original objective");
    const criterion = created.acceptanceCriteria[0];
    const edited = goals.dispatch(thread.id, {
      type: "edit",
      objective: "Updated objective token=sk-goal-edit-secret",
      criteria: [{ ...criterion, description: "Updated acceptance check", status: "satisfied", evidence: ["forged secret=sk-goal-edit-secret"] }],
    });
    expect(edited.objective).toContain("token=[redacted]");
    expect(edited.acceptanceCriteria[0]).toMatchObject({ description: "Updated acceptance check", status: "pending", evidence: [] });
    expect(JSON.stringify(edited)).not.toContain("sk-goal-edit-secret");
    expect(() => goals.dispatch(thread.id, { type: "edit", criteria: [] })).toThrow(/at least one acceptance criterion/);
    const reopened = new AppDatabase(databasePath);
    expect(new GoalService(reopened).get(thread.id)?.objective).toContain("Updated objective");
    reopened.close();
    database.close();
  });

  it("redacts legacy Goal Ledger text when an older record is restored", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-goal-ledger-migration-"));
    tempRoots.push(root);
    const databasePath = join(root, "zomi.sqlite");
    const database = new AppDatabase(databasePath);
    const projects = new ProjectService(database);
    const project = await projects.addProject(root);
    const thread = projects.createThread(project.id, "Legacy Ledger");
    const secret = "sk-legacy-secret-value";
    const legacy = createGoalState(thread.id, "Old objective password=" + secret);
    legacy.acceptanceCriteria = [{ id: "legacy-criterion", description: "Old criterion token=" + secret, required: true, status: "pending", evidence: [secret] }];
    legacy.constraints = ["Keep secret=" + secret];
    legacy.boundaries = ["Boundary bearer=" + secret];
    legacy.decisions = [{ id: "legacy-decision", decision: "Decision=" + secret, rationale: "Rationale=" + secret, createdAt: legacy.createdAt }];
    legacy.blockers = [{ id: "legacy-blocker", blocker: "Blocker=" + secret, attemptedPaths: ["Path=" + secret], evidence: ["Evidence=" + secret], unlockAction: "Unlock=" + secret, createdAt: legacy.createdAt }];
    legacy.filesTouched = ["src/" + secret];
    legacy.verification = [{ id: "legacy-verification", description: "Verification=" + secret, output: "Output=" + secret, createdAt: legacy.createdAt, status: "failed" }];
    legacy.checkpointSummary = "Checkpoint=" + secret;
    legacy.nextAction = "Next=" + secret;
    database.upsertGoal(legacy);
    database.close();

    const reopened = new AppDatabase(databasePath);
    const restored = new GoalService(reopened).get(thread.id);
    expect(restored).toBeDefined();
    expect(JSON.stringify(restored)).not.toContain(secret);
    expect(reopened.getGoalByThread(thread.id) && JSON.stringify(reopened.getGoalByThread(thread.id))).not.toContain(secret);
    reopened.close();
  });

  it("repairs duplicate legacy criterion bindings before a Goal can claim completion", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-goal-criteria-repair-"));
    tempRoots.push(root);
    const databasePath = join(root, "zomi.sqlite");
    const database = new AppDatabase(databasePath);
    const projects = new ProjectService(database);
    const project = await projects.addProject(root);
    const thread = projects.createThread(project.id, "Legacy Criteria Repair");
    const secret = "sk-duplicate-criterion-secret";
    const legacy = createGoalState(thread.id, "Restore ambiguous criteria");
    legacy.status = "completed";
    legacy.acceptanceCriteria = [
      { id: "legacy-criterion", description: "First legacy check", required: true, status: "satisfied", evidence: ["passed " + secret] },
      { id: "legacy-criterion", description: "Second legacy check", required: true, status: "failed", evidence: ["failed " + secret] },
    ];
    legacy.verification = [{ id: "legacy-verification", description: "Ambiguous legacy verification", criterionIds: ["legacy-criterion"], status: "passed", output: secret, createdAt: legacy.createdAt }];
    database.upsertGoal(legacy);
    database.close();

    const reopened = new AppDatabase(databasePath);
    const goals = new GoalService(reopened);
    const restored = goals.get(thread.id);
    expect(restored?.status).toBe("verifying");
    expect(restored?.acceptanceCriteria).toHaveLength(2);
    expect(new Set(restored?.acceptanceCriteria.map((criterion) => criterion.id)).size).toBe(2);
    expect(restored?.acceptanceCriteria.every((criterion) => criterion.status === "pending" && criterion.evidence.length === 0)).toBe(true);
    expect(restored?.verification[0]?.criterionIds).toBeUndefined();
    expect(JSON.stringify(restored)).not.toContain(secret);
    expect((reopened.db.prepare("SELECT COUNT(*) AS count FROM goal_checkpoints WHERE goal_id = ?").get(legacy.id) as { count: number }).count).toBe(1);
    goals.get(thread.id);
    expect((reopened.db.prepare("SELECT COUNT(*) AS count FROM goal_checkpoints WHERE goal_id = ?").get(legacy.id) as { count: number }).count).toBe(1);
    reopened.close();
  });

  it("persists observable Goal file progress and touched paths across reopen", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-goal-progress-"));
    tempRoots.push(root);
    const databasePath = join(root, "zomi.sqlite");
    const database = new AppDatabase(databasePath);
    const projects = new ProjectService(database);
    const goals = new GoalService(database);
    const project = await projects.addProject(root);
    const thread = projects.createThread(project.id, "Progress Thread");
    goals.create(thread.id, "Track changed files");
    goals.dispatch(thread.id, { type: "start", objective: "Track changed files" });
    const progressed = goals.recordProgress(thread.id, {
      summary: "write completed: src/app.ts",
      filesTouched: ["src/app.ts"],
      evidence: ["Pi tool completed in the active workspace"],
    });
    expect(progressed.filesTouched).toContain("src/app.ts");
    expect(progressed.checkpointSummary).toContain("src/app.ts");
    expect((database.db.prepare("SELECT COUNT(*) AS count FROM goal_checkpoints WHERE goal_id = ?").get(progressed.id) as { count: number }).count).toBeGreaterThanOrEqual(2);
    database.close();

    const reopened = new AppDatabase(databasePath);
    expect(reopened.getGoalByThread(thread.id)?.filesTouched).toContain("src/app.ts");
    expect(reopened.getGoalByThread(thread.id)?.checkpointSummary).toContain("src/app.ts");
    expect(reopened.getGoalByThread(thread.id)?.progressRevision).toBe(1);
    reopened.close();
  });

  it("binds the real verification result to the default objective criterion", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-goal-criterion-"));
    tempRoots.push(root);
    const workspace = join(root, "workspace");
    mkdirSync(workspace);
    const runtime = new AppRuntime(join(root, "zomi.sqlite"));
    const project = await runtime.addProject(workspace);
    const thread = runtime.createThread(project.id, "Criterion Thread");
    runtime.createGoal(thread.id, "Ship the verified change");
    expect(runtime.getGoal(thread.id)?.acceptanceCriteria).toHaveLength(1);
    await runtime.dispatchGoal(thread.id, { type: "start", objective: "Ship the verified change" });
    await runtime.dispatchGoal(thread.id, { type: "begin_verification" });
    const result = await runtime.verifyGoal(thread.id, "printf verified");
    expect(result.criterionIds).toEqual([runtime.getGoal(thread.id)?.acceptanceCriteria[0]?.id]);
    expect(runtime.getGoal(thread.id)?.acceptanceCriteria[0]?.status).toBe("satisfied");
    expect(runtime.getGoal(thread.id)?.status).toBe("completed");
    await runtime.dispose();
  });

  it("durably blocks a Goal when verification loses the Project identity after the process ends", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-goal-workspace-changed-"));
    tempRoots.push(root);
    const workspace = join(root, "workspace");
    mkdirSync(workspace);
    const runtime = new AppRuntime(join(root, "zomi.sqlite"));
    const project = await runtime.addProject(workspace);
    const thread = runtime.createThread(project.id, "Workspace identity verification");
    runtime.createGoal(thread.id, "Keep verification evidence bound to the Project");
    await runtime.dispatchGoal(thread.id, { type: "start", objective: "Keep verification evidence bound to the Project" });
    await runtime.dispatchGoal(thread.id, { type: "begin_verification" });

    const verification = (runtime as unknown as {
      verification: {
        run: (cwd: string, command: string, timeoutMs?: number, validateRoot?: () => string) => Promise<VerificationResult>;
      };
    }).verification;
    const originalRun = verification.run;
    verification.run = async () => ({
      id: "workspace-changed-verification",
      command: "printf verified",
      description: "Verification result rejected because the Project workspace changed; re-select the workspace",
      failureReason: "workspace-changed",
      status: "failed",
      output: "Workspace validation failed after the verification process ended.",
      createdAt: new Date().toISOString(),
    });

    try {
      const result = await runtime.verifyGoal(thread.id, "printf verified");
      expect(result.failureReason).toBe("workspace-changed");
      const blocked = runtime.getGoal(thread.id);
      expect(blocked?.status).toBe("blocked");
      expect(blocked?.blockers[0]?.blocker).toContain("could not prove the active Project identity");
      expect(blocked?.blockers[0]?.unlockAction).toContain("Re-select the Project");
      expect(JSON.stringify(blocked)).not.toContain("stale");
    } finally {
      verification.run = originalRun;
      await runtime.dispose();
    }
  });

  it("drives a real Pi Goal pass from tool progress through verification to completion", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-goal-real-pi-pass-"));
    tempRoots.push(root);
    const workspace = join(root, "workspace");
    mkdirSync(workspace);
    const runtime = new AppRuntime(join(root, "zomi.sqlite"));
    const originalFetch = globalThis.fetch;
    const requests: Array<Record<string, unknown>> = [];
    globalThis.fetch = async (_input, init) => {
      const body = typeof init?.body === "string" ? JSON.parse(init.body) as Record<string, unknown> : {};
      requests.push(body);
      const responseId = "zomi-local-goal-real-pi-pass";
      const model = typeof body.model === "string" ? body.model : "zomi-goal-pass-model";
      const firstPass = requests.length === 1;
      const chunks = firstPass
        ? [
            { id: responseId, object: "chat.completion.chunk", created: 1, model, choices: [{ index: 0, delta: { role: "assistant", tool_calls: [{ index: 0, id: "call-goal-write", type: "function", function: { name: "write", arguments: JSON.stringify({ path: "goal-output.txt", content: "goal completed\n" }) } }] }, finish_reason: null }] },
            { id: responseId, object: "chat.completion.chunk", created: 1, model, choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }], usage: { prompt_tokens: 12, completion_tokens: 4, total_tokens: 16 } },
          ]
        : [
            { id: responseId, object: "chat.completion.chunk", created: 1, model, choices: [{ index: 0, delta: { role: "assistant" }, finish_reason: null }] },
            { id: responseId, object: "chat.completion.chunk", created: 1, model, choices: [{ index: 0, delta: { content: "Goal workspace change completed." }, finish_reason: null }] },
            { id: responseId, object: "chat.completion.chunk", created: 1, model, choices: [{ index: 0, delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: 32, completion_tokens: 6, total_tokens: 38 } },
          ];
      const sse = chunks.map((chunk) => `data: ${JSON.stringify(chunk)}`).join("\n\n") + "\n\ndata: [DONE]\n\n";
      return new Response(sse, { status: 200, headers: { "content-type": "text/event-stream" } });
    };

    try {
      const project = await runtime.addProject(workspace);
      const thread = runtime.createThread(project.id, "Real Pi Goal pass");
      runtime.createGoal(thread.id, "Write the Goal output and verify it");
      runtime.updateSettings({ ...runtime.snapshot().settings, defaultPermissionProfile: "full-access" });
      await runtime.dispatchGoal(thread.id, { type: "start", objective: "Write the Goal output and verify it" });

      const pi = (runtime as unknown as { pi: PiAdapter }).pi;
      await pi.listModels();
      const piRuntime = await ((pi as unknown as { runtimePromise?: Promise<ModelRuntime> }).runtimePromise
        ?? Promise.reject(new Error("Expected the real Pi runtime")));
      const providerId = "zomi-goal-real-pi-provider";
      const modelId = "zomi-goal-real-pi-model";
      piRuntime.registerProvider(providerId, {
        name: "ZoMi Goal real Pi provider",
        api: "openai-completions",
        baseUrl: "https://zomi.test.invalid/v1",
        authHeader: true,
        models: [{
          id: modelId,
          name: "ZoMi Goal real Pi model",
          api: "openai-completions",
          baseUrl: "https://zomi.test.invalid/v1",
          reasoning: false,
          input: ["text"],
          contextWindow: 20_000,
          maxTokens: 1_000,
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
        }],
      });
      await piRuntime.setRuntimeApiKey(providerId, "zomi-goal-real-pi-test-key");
      runtime.projects.updateThread({ ...thread, selectedProvider: providerId, selectedModel: modelId });

      await runtime.prompt(thread.id, "Implement the Goal by creating goal-output.txt, then report when it is ready.");

      expect(readFileSync(join(workspace, "goal-output.txt"), "utf8")).toBe("goal completed\n");
      expect(requests).toHaveLength(2);
      expect((requests[1]?.messages as Array<{ role?: string; tool_call_id?: string }>).some((message) => message.role === "tool" && message.tool_call_id === "call-goal-write")).toBe(true);
      const verifying = runtime.getGoal(thread.id);
      expect(verifying?.status).toBe("verifying");
      expect(verifying?.filesTouched).toContain("goal-output.txt");
      expect(verifying?.progressRevision).toBe(1);

      const verification = await runtime.verifyGoal(thread.id, "printf goal-verified");
      expect(verification.status).toBe("passed");
      expect(runtime.getGoal(thread.id)?.status).toBe("completed");
      expect(runtime.getGoal(thread.id)?.acceptanceCriteria[0]?.status).toBe("satisfied");
    } finally {
      await runtime.dispose();
      globalThis.fetch = originalFetch;
    }
  });

  it("requires and persists explicit criterion bindings for multi-criteria verification", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-goal-multi-criteria-"));
    tempRoots.push(root);
    const workspace = join(root, "workspace");
    mkdirSync(workspace);
    const runtime = new AppRuntime(join(root, "zomi.sqlite"));
    const project = await runtime.addProject(workspace);
    const thread = runtime.createThread(project.id, "Multi-criteria verification");
    try {
      runtime.createGoal(thread.id, "Ship the verified change");
      await expect(runtime.dispatchGoal(thread.id, {
        type: "start",
        objective: "Ship the verified change",
        criteria: [],
      })).rejects.toThrow(/at least one acceptance criterion/);
      await expect(runtime.dispatchGoal(thread.id, {
        type: "start",
        objective: "Ship the verified change",
        criteria: [
          { id: "build", description: "The build passes", required: true, status: "pending", evidence: [] },
          { id: "build", description: "The docs pass", required: true, status: "pending", evidence: [] },
        ],
      })).rejects.toThrow(/duplicate criterion IDs/);
      await runtime.dispatchGoal(thread.id, {
        type: "start",
        objective: "Ship the verified change",
        criteria: [
          { id: "build", description: "The build passes", required: true, status: "pending", evidence: [] },
          { id: "docs", description: "The documentation is updated", required: true, status: "pending", evidence: [] },
        ],
      });
      await runtime.dispatchGoal(thread.id, { type: "begin_verification" });

      await expect(runtime.verifyGoal(thread.id, "printf verified")).rejects.toThrow(/Select at least one acceptance criterion/);
      await expect(runtime.verifyGoal(thread.id, "printf verified", ["unknown"])).rejects.toThrow(/unknown acceptance criterion/);
      const result = await runtime.verifyGoal(thread.id, "printf verified", ["build", "docs"]);

      expect(result.criterionIds).toEqual(["build", "docs"]);
      expect(runtime.getGoal(thread.id)?.acceptanceCriteria).toEqual(expect.arrayContaining([
        expect.objectContaining({ id: "build", status: "satisfied", evidence: ["verified"] }),
        expect.objectContaining({ id: "docs", status: "satisfied", evidence: ["verified"] }),
      ]));
      expect(runtime.getGoal(thread.id)?.status).toBe("completed");
    } finally {
      await runtime.dispose();
    }
  });

  it("does not accept renderer completion actions", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-goal-renderer-completion-"));
    tempRoots.push(root);
    const workspace = join(root, "workspace");
    mkdirSync(workspace);
    const runtime = new AppRuntime(join(root, "zomi.sqlite"));
    const project = await runtime.addProject(workspace);
    const thread = runtime.createThread(project.id, "Renderer completion boundary");
    runtime.createGoal(thread.id, "Keep completion evidence main-owned");
    await expect(runtime.dispatchGoal(thread.id, { type: "complete", evidence: "fabricated" } as never)).rejects.toThrow();
    expect(runtime.getGoal(thread.id)?.status).toBe("planning");
    await runtime.dispose();
  });

  it("does not accept renderer-owned Goal checkpoints or blockers", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-goal-renderer-ledger-boundary-"));
    tempRoots.push(root);
    const workspace = join(root, "workspace");
    mkdirSync(workspace);
    const runtime = new AppRuntime(join(root, "zomi.sqlite"));
    const project = await runtime.addProject(workspace);
    const thread = runtime.createThread(project.id, "Renderer Ledger Boundary");
    runtime.createGoal(thread.id, "Keep ledger evidence main-owned");
    const checkpoint = {
      id: "forged-checkpoint",
      goalId: runtime.getGoal(thread.id)?.id ?? "missing",
      summary: "Forged renderer checkpoint",
      status: "planning" as const,
      evidence: ["forged"],
      createdAt: new Date().toISOString(),
    };
    const blocker = {
      id: "forged-blocker",
      blocker: "Forged renderer blocker",
      attemptedPaths: ["renderer"],
      evidence: ["forged"],
      unlockAction: "Ignore this forged state",
      createdAt: new Date().toISOString(),
    };
    await expect(runtime.dispatchGoal(thread.id, { type: "checkpoint", checkpoint } as never)).rejects.toThrow(/main-process-owned/);
    await expect(runtime.dispatchGoal(thread.id, { type: "block", blocker } as never)).rejects.toThrow(/main-process-owned/);
    expect(runtime.getGoal(thread.id)?.status).toBe("planning");
    expect(runtime.getGoal(thread.id)?.blockers).toHaveLength(0);
    await runtime.dispose();
  });

  it("blocks a permission-skipped Goal verification through the application evaluator", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-goal-verification-skipped-evaluator-"));
    tempRoots.push(root);
    const workspace = join(root, "workspace");
    mkdirSync(workspace);
    const runtime = new AppRuntime(join(root, "zomi.sqlite"));
    const project = await runtime.addProject(workspace);
    const thread = runtime.createThread(project.id, "Skipped evaluator");
    runtime.createGoal(thread.id, "Do not continue after denied verification");
    await runtime.dispatchGoal(thread.id, { type: "start", objective: "Do not continue after denied verification" });
    await runtime.dispatchGoal(thread.id, { type: "begin_verification" });
    const permissionRequests: string[] = [];
    const permissionOutcomes: string[] = [];
    const unsubscribe = runtime.subscribe((event) => {
      if (event.type === "permission.requested") {
        permissionRequests.push(event.reason);
        queueMicrotask(() => runtime.resolvePermission(event.requestId, false));
      }
      if (event.type === "permission.resolved") permissionOutcomes.push(event.outcome);
    });
    try {
      const result = await runtime.verifyGoal(thread.id, "rm -f protected.txt");
      expect(result.status).toBe("skipped");
      expect(permissionRequests).toHaveLength(1);
      expect(permissionOutcomes).toEqual(["denied"]);
      expect(runtime.getGoal(thread.id)?.status).toBe("blocked");
      expect(runtime.getGoal(thread.id)?.blockers[0]?.unlockAction).toContain("resume");
    } finally {
      unsubscribe();
      await runtime.dispose();
    }
  });

  it("records permission cancellation separately from an explicit denial", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-permission-cancelled-"));
    tempRoots.push(root);
    const workspace = join(root, "workspace");
    mkdirSync(workspace);
    const runtime = new AppRuntime(join(root, "zomi.sqlite"));
    const project = await runtime.addProject(workspace);
    const thread = runtime.createThread(project.id, "Cancelled permission");
    runtime.createGoal(thread.id, "Stop when approval is cancelled");
    await runtime.dispatchGoal(thread.id, { type: "start", objective: "Stop when approval is cancelled" });
    await runtime.dispatchGoal(thread.id, { type: "begin_verification" });
    const permissionOutcomes: string[] = [];
    const unsubscribe = runtime.subscribe((event) => {
      if (event.type === "permission.requested") queueMicrotask(() => runtime.cancelPermission(event.requestId));
      if (event.type === "permission.resolved") permissionOutcomes.push(event.outcome);
    });
    try {
      const result = await runtime.verifyGoal(thread.id, "rm -f protected.txt");
      expect(result.status).toBe("skipped");
      expect(permissionOutcomes).toEqual(["cancelled"]);
    } finally {
      unsubscribe();
      await runtime.dispose();
    }
  });

  it("registers a Pi auth prompt before notifying renderer listeners", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-auth-prompt-order-"));
    tempRoots.push(root);
    const runtime = new AppRuntime(join(root, "zomi.sqlite"));
    const resolvedOutcomes: string[] = [];
    const unsubscribe = runtime.subscribe((event) => {
      if (event.type === "auth.prompt.requested") runtime.respondAuthPrompt(event.requestId, "local-auth-answer");
      if (event.type === "auth.prompt.resolved") resolvedOutcomes.push(event.outcome);
    });
    try {
      const requestAuthPrompt = (runtime as unknown as {
        requestAuthPrompt: (providerId: string, prompt: { type: "text"; message: string }, flowId?: string) => Promise<string>;
      }).requestAuthPrompt.bind(runtime);
      await expect(requestAuthPrompt("test-provider", { type: "text", message: "Enter the local test value" })).resolves.toBe("local-auth-answer");
      expect(resolvedOutcomes).toEqual(["answered"]);
    } finally {
      unsubscribe();
      await runtime.dispose();
    }
  });

  it("resolves an expired Pi auth prompt so the renderer can close it", async () => {
    vi.useFakeTimers();
    const root = mkdtempSync(join(tmpdir(), "zomi-auth-prompt-expiry-"));
    tempRoots.push(root);
      const runtime = new AppRuntime(join(root, "zomi.sqlite"));
      const events: ZomiEvent[] = [];
      const unsubscribe = runtime.subscribe((event) => events.push(event));
      try {
      const handleAuthEvent = (runtime as unknown as {
        handleAuthEvent: (providerId: string, flowId: string, event: { type: "info"; message: string }) => void;
      }).handleAuthEvent.bind(runtime);
      handleAuthEvent("test-provider", "flow-one", { type: "info", message: "First flow status" });
      handleAuthEvent("test-provider", "flow-two", { type: "info", message: "Second flow status" });
      expect(events.filter((event): event is Extract<ZomiEvent, { type: "auth.info" }> => event.type === "auth.info").map((event) => event.flowId)).toEqual(["flow-one", "flow-two"]);

      const requestAuthPrompt = (runtime as unknown as {
        requestAuthPrompt: (providerId: string, prompt: { type: "text"; message: string }, flowId?: string) => Promise<string>;
      }).requestAuthPrompt.bind(runtime);
      const pending = requestAuthPrompt("test-provider", { type: "text", message: "This prompt expires" });
      const rejection = expect(pending).rejects.toThrow("Authentication prompt timed out");
      await vi.advanceTimersByTimeAsync(10 * 60_000);
      await rejection;
      expect(events).toEqual(expect.arrayContaining([
        expect.objectContaining({ type: "auth.prompt.requested" }),
        expect.objectContaining({ type: "auth.prompt.resolved", outcome: "expired" }),
      ]));
    } finally {
      unsubscribe();
      await runtime.dispose();
      vi.useRealTimers();
    }
  });

  it("resolves cancelled and shutdown Pi auth prompts", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-auth-prompt-close-"));
    tempRoots.push(root);
    const runtime = new AppRuntime(join(root, "zomi.sqlite"));
    const resolved: Array<{ requestId: string; outcome: string }> = [];
    let requested = 0;
    const unsubscribe = runtime.subscribe((event) => {
      if (event.type === "auth.prompt.requested" && requested++ === 0) runtime.respondAuthPrompt(event.requestId, null);
      if (event.type === "auth.prompt.resolved") resolved.push({ requestId: event.requestId, outcome: event.outcome });
    });
    try {
      const cancelled = (runtime as unknown as {
        requestAuthPrompt: (providerId: string, prompt: { type: "text"; message: string }, flowId?: string) => Promise<string>;
      }).requestAuthPrompt("test-provider", { type: "text", message: "Cancel this prompt" });
      await expect(cancelled).rejects.toThrow("Authentication was cancelled");
      const shutdown = (runtime as unknown as {
        requestAuthPrompt: (providerId: string, prompt: { type: "text"; message: string }, flowId?: string) => Promise<string>;
      }).requestAuthPrompt("test-provider", { type: "text", message: "Shutdown closes this prompt" });
      const shutdownRejection = expect(shutdown).rejects.toThrow("ZoMi is shutting down");
      await runtime.dispose();
      await shutdownRejection;
      expect(resolved.map((event) => event.outcome)).toEqual(["cancelled", "cancelled"]);
      expect(resolved.every((event) => event.requestId)).toBe(true);
    } finally {
      unsubscribe();
      await runtime.dispose();
    }
  });

  it("keeps auth lifecycle events associated with the originating flow", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-auth-flow-id-"));
    tempRoots.push(root);
    const runtime = new AppRuntime(join(root, "zomi.sqlite"));
    const events: ZomiEvent[] = [];
    const unsubscribe = runtime.subscribe((event) => events.push(event));
    try {
      const requestAuthPrompt = (runtime as unknown as {
        requestAuthPrompt: (providerId: string, prompt: { type: "text"; message: string }, flowId?: string) => Promise<string>;
      }).requestAuthPrompt.bind(runtime);
      const first = requestAuthPrompt("test-provider", { type: "text", message: "First flow" }, "flow-one");
      const firstRequested = events.find((event): event is Extract<ZomiEvent, { type: "auth.prompt.requested" }> => event.type === "auth.prompt.requested");
      expect(firstRequested?.flowId).toBe("flow-one");
      runtime.respondAuthPrompt(firstRequested!.requestId, "first-answer");
      await expect(first).resolves.toBe("first-answer");

      const second = requestAuthPrompt("test-provider", { type: "text", message: "Second flow" }, "flow-two");
      const secondRequested = events.filter((event): event is Extract<ZomiEvent, { type: "auth.prompt.requested" }> => event.type === "auth.prompt.requested")[1];
      expect(secondRequested?.flowId).toBe("flow-two");
      runtime.respondAuthPrompt(secondRequested!.requestId, null);
      await expect(second).rejects.toThrow("Authentication was cancelled");
      const resolved = events.filter((event): event is Extract<ZomiEvent, { type: "auth.prompt.resolved" }> => event.type === "auth.prompt.resolved");
      expect(resolved.map((event) => event.flowId)).toEqual(["flow-one", "flow-two"]);
    } finally {
      unsubscribe();
      await runtime.dispose();
    }
  });

  it("rejects concurrent Pi auth logins without poisoning the next login", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-auth-login-single-flight-"));
    tempRoots.push(root);
    const runtime = new AppRuntime(join(root, "zomi.sqlite"));
    const pi = (runtime as unknown as {
      pi: { login: (provider: string, type: "api_key" | "oauth", interaction: unknown) => Promise<void> };
    }).pi;
    const originalLogin = pi.login;
    let releaseFirst!: () => void;
    let enteredFirst!: () => void;
    const firstEntered = new Promise<void>((resolve) => { enteredFirst = resolve; });
    const firstGate = new Promise<void>((resolve) => { releaseFirst = resolve; });
    let calls = 0;
    pi.login = async () => {
      calls += 1;
      enteredFirst();
      await firstGate;
    };
    try {
      const first = runtime.login("test-provider", "oauth");
      await firstEntered;
      await expect(runtime.login("test-provider", "oauth")).rejects.toThrow("already in progress");
      releaseFirst();
      await first;
      await runtime.login("test-provider", "oauth");
      expect(calls).toBe(2);
    } finally {
      releaseFirst();
      pi.login = originalLogin;
      await runtime.dispose();
    }
  });

  it("serializes API-key and logout mutations with Pi authentication", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-auth-mutation-single-flight-"));
    tempRoots.push(root);
    const runtime = new AppRuntime(join(root, "zomi.sqlite"));
    const pi = (runtime as unknown as {
      pi: {
        login: (provider: string, type: "api_key" | "oauth", interaction: unknown) => Promise<void>;
        setApiKey: (provider: string, apiKey: string) => Promise<void>;
        removeAuth: (provider: string) => Promise<void>;
      };
    }).pi;
    const originalLogin = pi.login;
    const originalSetApiKey = pi.setApiKey;
    const originalRemoveAuth = pi.removeAuth;
    let releaseLogin!: () => void;
    let enteredLogin!: () => void;
    const loginGate = new Promise<void>((resolve) => { releaseLogin = resolve; });
    const loginEntered = new Promise<void>((resolve) => { enteredLogin = resolve; });
    let setApiKeyCalls = 0;
    let removeAuthCalls = 0;
    pi.login = async () => {
      enteredLogin();
      await loginGate;
    };
    pi.setApiKey = async () => {
      setApiKeyCalls += 1;
    };
    pi.removeAuth = async () => {
      removeAuthCalls += 1;
    };
    try {
      const login = runtime.login("test-provider", "oauth");
      await loginEntered;
      await expect(runtime.setApiKey("test-provider", "fixture-key")).rejects.toThrow("already in progress");
      await expect(runtime.removeAuth("test-provider")).rejects.toThrow("already in progress");
      releaseLogin();
      await login;
      await runtime.setApiKey("test-provider", "fixture-key");
      await runtime.removeAuth("test-provider");
      expect(setApiKeyCalls).toBe(1);
      expect(removeAuthCalls).toBe(1);
    } finally {
      releaseLogin();
      pi.login = originalLogin;
      pi.setApiKey = originalSetApiKey;
      pi.removeAuth = originalRemoveAuth;
      await runtime.dispose();
    }
  });

  it("cancels an in-flight Pi auth prompt before disposing the runtime", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-auth-dispose-race-"));
    tempRoots.push(root);
    const runtime = new AppRuntime(join(root, "zomi.sqlite"));
    const pi = (runtime as unknown as {
      pi: {
        login: (provider: string, type: "api_key" | "oauth", interaction: unknown) => Promise<void>;
      };
    }).pi;
    const originalLogin = pi.login;
    let requested!: () => void;
    const promptRequested = new Promise<void>((resolve) => { requested = resolve; });
    const unsubscribe = runtime.subscribe((event) => {
      if (event.type === "auth.prompt.requested") requested();
    });
    pi.login = async (_provider, _type, interaction) => {
      await (interaction as { prompt: (prompt: { type: "text"; message: string }) => Promise<string> }).prompt({
        type: "text",
        message: "Authenticate before shutdown",
      });
    };
    try {
      const login = runtime.login("test-provider", "oauth");
      await promptRequested;
      const disposing = runtime.dispose();
      await expect(login).rejects.toThrow("ZoMi is shutting down");
      await disposing;
    } finally {
      unsubscribe();
      pi.login = originalLogin;
      await runtime.dispose();
    }
  });

  it("does not enter Pi for an auth mutation queued after shutdown starts", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-auth-dispose-queued-"));
    tempRoots.push(root);
    const runtime = new AppRuntime(join(root, "zomi.sqlite"));
    const pi = (runtime as unknown as {
      pi: {
        login: (provider: string, type: "api_key" | "oauth", interaction: unknown) => Promise<void>;
      };
    }).pi;
    const originalLogin = pi.login;
    let calls = 0;
    pi.login = async () => {
      calls += 1;
    };
    try {
      const login = runtime.login("test-provider", "oauth");
      await runtime.dispose();
      await expect(login).rejects.toThrow("ZoMi runtime is shutting down");
      expect(calls).toBe(0);
    } finally {
      pi.login = originalLogin;
      await runtime.dispose();
    }
  });

  it("records an approved permission outcome after the real command runs", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-permission-approved-"));
    tempRoots.push(root);
    const workspace = join(root, "workspace");
    mkdirSync(workspace);
    const runtime = new AppRuntime(join(root, "zomi.sqlite"));
    const project = await runtime.addProject(workspace);
    const thread = runtime.createThread(project.id, "Approved permission");
    runtime.createGoal(thread.id, "Record an approved verification");
    await runtime.dispatchGoal(thread.id, { type: "start", objective: "Record an approved verification" });
    await runtime.dispatchGoal(thread.id, { type: "begin_verification" });
    const permissionOutcomes: string[] = [];
    const unsubscribe = runtime.subscribe((event) => {
      if (event.type === "permission.requested") queueMicrotask(() => runtime.resolvePermission(event.requestId, true));
      if (event.type === "permission.resolved") permissionOutcomes.push(event.outcome);
    });
    try {
      const command = process.platform === "win32" ? "echo approved > approved.txt" : "printf approved > approved.txt";
      const result = await runtime.verifyGoal(thread.id, command);
      expect(result.status).toBe("passed");
      expect(permissionOutcomes).toEqual(["approved"]);
      expect(readFileSync(join(workspace, "approved.txt"), "utf8")).toBe("approved");
    } finally {
      unsubscribe();
      await runtime.dispose();
    }
  });

  it("starts one bounded repair pass after a failed verification", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-goal-verification-repair-"));
    tempRoots.push(root);
    const workspace = join(root, "workspace");
    mkdirSync(workspace);
    const runtime = new AppRuntime(join(root, "zomi.sqlite"));
    const project = await runtime.addProject(workspace);
    const thread = runtime.createThread(project.id, "Repair evaluator");
    await runtime.openThread(thread.id);
    runtime.createGoal(thread.id, "Repair after a failed check");
    await runtime.dispatchGoal(thread.id, { type: "start", objective: "Repair after a failed check" });
    const pi = (runtime as unknown as { pi: { prompt: (threadId: string, text: string) => Promise<void> } }).pi;
    const prompts: string[] = [];
    const originalPrompt = pi.prompt;
    pi.prompt = async (threadId, text) => { prompts.push(threadId + ":" + text); };
    try {
      await runtime.dispatchGoal(thread.id, { type: "begin_verification" });
      const result = await runtime.verifyGoal(thread.id, process.platform === "win32" ? "exit /b 1" : "false");
      expect(result.status).toBe("failed");
      expect(runtime.getGoal(thread.id)?.status).toBe("executing");
    } finally {
      pi.prompt = originalPrompt;
      await runtime.dispose();
    }
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).toContain("application-managed repair pass");
  });

  it("rejects concurrent Goal verification runs for the same Thread", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-goal-verification-lock-"));
    tempRoots.push(root);
    const workspace = join(root, "workspace");
    mkdirSync(workspace);
    const runtime = new AppRuntime(join(root, "zomi.sqlite"));
    const project = await runtime.addProject(workspace);
    const thread = runtime.createThread(project.id, "Verification lock");
    runtime.createGoal(thread.id, "Run one check at a time");
    await runtime.dispatchGoal(thread.id, { type: "start", objective: "Run one check at a time" });
    await runtime.dispatchGoal(thread.id, { type: "begin_verification" });
    const first = runtime.verifyGoal(thread.id, process.platform === "win32" ? "ping -n 2 127.0.0.1 > nul" : "sleep 0.1");
    await expect(runtime.verifyGoal(thread.id, "printf second")).rejects.toThrow(/already running/);
    await first;
    await runtime.dispose();
  });

  it("approval-gates Goal verification that crosses a workspace symlink", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-goal-verification-boundary-"));
    tempRoots.push(root);
    const workspace = join(root, "workspace");
    const outside = join(root, "outside");
    mkdirSync(workspace);
    mkdirSync(outside);
    writeFileSync(join(outside, "secret.txt"), "external verification target\n");
    symlinkSync(outside, join(workspace, "linked"), process.platform === "win32" ? "junction" : "dir");

    const runtime = new AppRuntime(join(root, "zomi.sqlite"));
    const project = await runtime.addProject(workspace);
    const thread = runtime.createThread(project.id, "Verification Boundary");
    runtime.createGoal(thread.id, "Keep verification bounded");
    await runtime.dispatchGoal(thread.id, { type: "start", objective: "Keep verification bounded" });
    await runtime.dispatchGoal(thread.id, { type: "begin_verification" });

    const permissionRequests: string[] = [];
    const unsubscribe = runtime.subscribe((event) => {
      if (event.type !== "permission.requested") return;
      permissionRequests.push(event.reason);
      queueMicrotask(() => runtime.resolvePermission(event.requestId, false));
    });
    try {
      const result = await runtime.verifyGoal(thread.id, "cat linked/secret.txt");
      expect(result.status).toBe("skipped");
      expect(permissionRequests).toEqual(["This verification command references a path outside the active workspace"]);
      expect(result.output).toContain("Permission was denied");
    } finally {
      unsubscribe();
      await runtime.dispose();
    }
  });

  it("blocks mutating Goal verification commands while Plan Mode is active", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-goal-verification-plan-mode-"));
    tempRoots.push(root);
    const workspace = join(root, "workspace");
    mkdirSync(workspace);
    const protectedFile = join(workspace, "protected.txt");
    writeFileSync(protectedFile, "must remain\n");

    const runtime = new AppRuntime(join(root, "zomi.sqlite"));
    const project = await runtime.addProject(workspace);
    const thread = runtime.createThread(project.id, "Plan Mode Verification");
    runtime.createGoal(thread.id, "Keep Plan Mode read-only");
    await runtime.dispatchGoal(thread.id, { type: "start", objective: "Keep Plan Mode read-only" });
    await runtime.dispatchGoal(thread.id, { type: "begin_verification" });
    runtime.setPlanMode(thread.id, true);

    const permissionRequests: string[] = [];
    const unsubscribe = runtime.subscribe((event) => {
      if (event.type !== "permission.requested") return;
      permissionRequests.push(event.reason);
      queueMicrotask(() => runtime.resolvePermission(event.requestId, true));
    });
    try {
      const result = await runtime.verifyGoal(thread.id, "rm -f protected.txt");
      expect(result.status).toBe("skipped");
      expect(permissionRequests).toEqual([]);
      expect(() => statSync(protectedFile)).not.toThrow();
    } finally {
      unsubscribe();
      await runtime.dispose();
    }
  });

  it("migrates a legacy non-terminal Goal with no acceptance criteria on restore", () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-goal-migration-"));
    tempRoots.push(root);
    const database = new AppDatabase(join(root, "zomi.sqlite"));
    const projects = new ProjectService(database);
    const project = projects.addProject(root);
    return project.then((createdProject) => {
      const thread = projects.createThread(createdProject.id, "Legacy Goal");
      const legacy = createGoalState(thread.id, "Restore the old objective");
      database.upsertGoal(legacy);
      const goals = new GoalService(database);
      const restored = goals.get(thread.id);
      expect(restored?.acceptanceCriteria).toHaveLength(1);
      expect(restored?.acceptanceCriteria[0]?.description).toContain("Restore the old objective");
      expect((database.db.prepare("SELECT COUNT(*) AS count FROM goal_checkpoints WHERE goal_id = ?").get(legacy.id) as { count: number }).count).toBe(1);
      database.close();
    });
  });

  it("records successful Pi write/edit events only inside the active workspace", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-goal-tool-progress-"));
    tempRoots.push(root);
    const workspace = join(root, "workspace");
    mkdirSync(workspace);
    const runtime = new AppRuntime(join(root, "zomi.sqlite"));
    const project = await runtime.addProject(workspace);
    const thread = runtime.createThread(project.id, "Tool Progress");
    runtime.createGoal(thread.id, "Track Pi file changes");
    await runtime.dispatchGoal(thread.id, { type: "start", objective: "Track Pi file changes" });
    const handleEvent = (runtime as unknown as { handleEvent: (event: ZomiEvent) => void }).handleEvent.bind(runtime);
    handleEvent({ type: "agent.tool.completed", threadId: thread.id, toolCallId: "write-1", toolName: "write", args: { path: "src/app.ts" }, result: "ok", isError: false });
    expect(runtime.getGoal(thread.id)?.filesTouched).toContain("src/app.ts");
    handleEvent({ type: "agent.tool.completed", threadId: thread.id, toolCallId: "write-2", toolName: "write", args: { path: "../outside.txt" }, result: "ok", isError: false });
    const outside = join(root, "outside");
    mkdirSync(outside);
    symlinkSync(outside, join(workspace, "linked"), process.platform === "win32" ? "junction" : "dir");
    handleEvent({ type: "agent.tool.completed", threadId: thread.id, toolCallId: "write-3", toolName: "write", args: { path: "linked/secret.txt" }, result: "ok", isError: false });
    handleEvent({ type: "agent.tool.completed", threadId: thread.id, toolCallId: "write-4", toolName: "write", args: { path: "src/failed.ts" }, result: "failed", isError: true });
    expect(runtime.getGoal(thread.id)?.filesTouched).not.toContain("../outside.txt");
    expect(runtime.getGoal(thread.id)?.filesTouched).not.toContain("linked/secret.txt");
    expect(runtime.getGoal(thread.id)?.filesTouched).not.toContain("src/failed.ts");
    await runtime.dispose();
  });

  it("keeps the live Pi Goal context aligned with durable Ledger mutations", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-goal-context-sync-"));
    tempRoots.push(root);
    const workspace = join(root, "workspace");
    mkdirSync(workspace);
    const runtime = new AppRuntime(join(root, "zomi.sqlite"));
    const project = await runtime.addProject(workspace);
    const thread = runtime.createThread(project.id, "Goal context sync");
    const updates: Array<{ threadId: string; context?: string }> = [];
    const pi = (runtime as unknown as { pi: { setGoalContext: (threadId: string, context: string | undefined) => void } }).pi;
    pi.setGoalContext = (threadId, context) => updates.push({ threadId, context });

    runtime.createGoal(thread.id, "Keep Pi aware of the durable checkpoint");
    await runtime.dispatchGoal(thread.id, { type: "start", objective: "Keep Pi aware of the durable checkpoint" });
    await runtime.dispatchGoal(thread.id, { type: "note", kind: "decision", text: "Use the local Goal Ledger" });
    const handleEvent = (runtime as unknown as { handleEvent: (event: ZomiEvent) => void }).handleEvent.bind(runtime);
    handleEvent({ type: "agent.tool.completed", threadId: thread.id, toolCallId: "write-context", toolName: "write", args: { path: "checkpoint.txt" }, result: "ok", isError: false });

    expect(updates.length).toBeGreaterThanOrEqual(4);
    expect(updates.every((update) => update.threadId === thread.id && update.context)).toBe(true);
    expect(updates[0]?.context).toContain("Status: planning; phase: planning");
    expect(updates.some((update) => update.context?.includes("Status: executing; phase: execution"))).toBe(true);
    const latest = updates.at(-1)?.context ?? "";
    expect(latest).toContain("Use the local Goal Ledger");
    expect(latest).toContain("checkpoint.txt");
    expect(latest).toContain("Progress revision: 1;");
    await runtime.dispose();
  });

  it("refreshes the live Pi context when reading a legacy Goal triggers repair", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-goal-context-repair-sync-"));
    tempRoots.push(root);
    const workspace = join(root, "workspace");
    mkdirSync(workspace);
    const databasePath = join(root, "zomi.sqlite");
    const seed = new AppDatabase(databasePath);
    const projects = new ProjectService(seed);
    const project = await projects.addProject(workspace);
    const thread = projects.createThread(project.id, "Legacy context repair");
    const legacy = createGoalState(thread.id, "Restore a legacy Goal");
    legacy.acceptanceCriteria = [];
    seed.upsertGoal(legacy);
    seed.close();

    const runtime = new AppRuntime(databasePath);
    const updates: Array<{ threadId: string; context?: string }> = [];
    const pi = (runtime as unknown as { pi: { setGoalContext: (threadId: string, context: string | undefined) => void } }).pi;
    pi.setGoalContext = (threadId, context) => updates.push({ threadId, context });
    const restored = runtime.getGoal(thread.id);

    expect(restored?.acceptanceCriteria).toHaveLength(1);
    expect(updates).toHaveLength(1);
    expect(updates[0]?.threadId).toBe(thread.id);
    expect(updates[0]?.context).toContain("Objective evidence: Restore a legacy Goal");
    await runtime.dispose();
  });

  it("pauses an executing Goal when a new runtime restores its Thread", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-runtime-resume-"));
    tempRoots.push(root);
    const workspace = join(root, "workspace");
    mkdirSync(workspace);
    const databasePath = join(root, "zomi.sqlite");
    const first = new AppRuntime(databasePath);
    const project = await first.addProject(workspace);
    const thread = first.createThread(project.id, "Restart-safe Goal");
    first.createGoal(thread.id, "Resume safely after restart");
    await first.dispatchGoal(thread.id, { type: "start", objective: "Resume safely after restart" });
    await first.dispose();

    const restored = new AppRuntime(databasePath);
    const opened = await restored.openThread(thread.id);
    expect(opened.sessionFile).toBeTruthy();
    expect(opened.thinking.available).toContain(opened.thinking.current);
    expect(restored.snapshot().threads.find((candidate) => candidate.id === thread.id)?.thinkingLevel).toBe(opened.thinking.current);
    expect(restored.getGoal(thread.id)?.status).toBe("paused");
    expect(restored.getGoal(thread.id)?.nextAction).toContain("resume explicitly");
    await restored.dispose();
  });

  it("persists Pi usage/context state with the Thread and restores it after SQLite reopen", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-thread-usage-"));
    tempRoots.push(root);
    const workspace = join(root, "workspace");
    mkdirSync(workspace);
    const databasePath = join(root, "zomi.sqlite");
    const first = new AppRuntime(databasePath);
    const project = await first.addProject(workspace);
    const thread = first.createThread(project.id, "Usage state");
    const opened = await first.openThread(thread.id);
    const usage = {
      userMessages: 2,
      assistantMessages: 3,
      toolCalls: 1,
      toolResults: 1,
      totalMessages: 6,
      tokens: { input: 100, output: 40, cacheRead: 2, cacheWrite: 3, total: 145 },
      cost: 0.01,
      contextUsage: { tokens: 1_024, contextWindow: 20_000, percent: 5.12 },
    };
    const handleEvent = (first as unknown as { handleEvent: (event: ZomiEvent) => void }).handleEvent.bind(first);
    handleEvent({ type: "agent.usage.updated", threadId: thread.id, usage });
    expect(first.snapshot().threads.find((candidate) => candidate.id === thread.id)?.usage).toEqual(usage);
    await first.dispose();

    const reopened = new AppRuntime(databasePath);
    expect(reopened.snapshot().threads.find((candidate) => candidate.id === thread.id)?.usage).toEqual(usage);
    const reopenedSession = await reopened.openThread(thread.id);
    expect(reopenedSession.usage).toBeDefined();
    expect(reopened.snapshot().threads.find((candidate) => candidate.id === thread.id)?.usage).toEqual(reopenedSession.usage);
    expect(opened.sessionFile).toBe(reopenedSession.sessionFile);
    await reopened.dispose();
  });

  it("records Pi's model fallback when a Thread's saved catalog entry expires", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-runtime-model-fallback-"));
    tempRoots.push(root);
    const workspace = join(root, "workspace");
    mkdirSync(workspace);
    const runtime = new AppRuntime(join(root, "zomi.sqlite"));
    try {
      const project = await runtime.addProject(workspace);
      const thread = runtime.createThread(project.id, "Expired model selection");
      runtime.projects.updateThread({
        ...thread,
        selectedProvider: "provider-removed-from-pi",
        selectedModel: "model-removed-from-pi",
      });

      const pi = (runtime as unknown as { pi: PiAdapter }).pi;
      await pi.listModels();
      const piRuntime = await ((pi as unknown as { runtimePromise?: Promise<ModelRuntime> }).runtimePromise
        ?? Promise.reject(new Error("Expected the real Pi runtime")));
      piRuntime.registerProvider("zomi-fallback-provider", {
        name: "ZoMi fallback test provider",
        api: "openai-completions",
        baseUrl: "https://zomi.invalid/v1",
        apiKey: "zomi-fallback-test-key",
        authHeader: true,
        models: [{
          id: "zomi-fallback-model",
          name: "ZoMi fallback test model",
          api: "openai-completions",
          baseUrl: "https://zomi.invalid/v1",
          reasoning: false,
          input: ["text"],
          contextWindow: 20_000,
          maxTokens: 1_000,
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
        }],
      });
      await piRuntime.setRuntimeApiKey("zomi-fallback-provider", "zomi-fallback-test-key");

      const opened = await runtime.openThread(thread.id);
      expect(opened.context.modelFallbackMessage).toContain("provider-removed-from-pi/model-removed-from-pi");
      expect(opened.context.activeModel).toEqual({ provider: "zomi-fallback-provider", id: "zomi-fallback-model" });
      const persisted = runtime.snapshot().threads.find((candidate) => candidate.id === thread.id);
      expect(persisted?.selectedProvider).toBe(opened.context.activeModel?.provider);
      expect(persisted?.selectedModel).toBe(opened.context.activeModel?.id);
      expect(persisted?.selectedProvider).not.toBe("provider-removed-from-pi");

      await pi.closeSession(thread.id);
      const reopened = await runtime.openThread(thread.id);
      expect(reopened.context.activeModel).toEqual(opened.context.activeModel);
      expect(reopened.context.modelFallbackMessage).toBeUndefined();
    } finally {
      await runtime.dispose();
    }
  });

  it("reports local ZoMi and Pi data locations without reading secret contents", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-locations-"));
    tempRoots.push(root);
    const databasePath = join(root, "zomi.sqlite");
    const runtime = new AppRuntime(databasePath);
    expect(runtime.locations()).toMatchObject({ userDataDir: root, databasePath });
    expect(runtime.locations().piAgentDir).toBeTruthy();
    expect(runtime.locations().piSessionsDir).toContain("sessions");
    await runtime.dispose();
  });

  it("pauses and stops an executing Goal when the user controls the Pi pass", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-goal-controls-"));
    tempRoots.push(root);
    const workspace = join(root, "workspace");
    mkdirSync(workspace);
    const runtime = new AppRuntime(join(root, "zomi.sqlite"));
    const project = await runtime.addProject(workspace);
    const thread = runtime.createThread(project.id, "Goal controls");
    runtime.createGoal(thread.id, "Stop safely");
    await runtime.dispatchGoal(thread.id, { type: "start", objective: "Stop safely" });
    await runtime.openThread(thread.id);
    const paused = await runtime.dispatchGoal(thread.id, { type: "pause" });
    expect(paused.status).toBe("paused");
    const stopped = await runtime.dispatchGoal(thread.id, { type: "stop", reason: "Stopped by test" });
    expect(stopped.status).toBe("stopped");
    await runtime.dispose();
  });

  it("removes MCP tools from already-open Pi sessions", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-mcp-runtime-remove-"));
    tempRoots.push(root);
    const workspace = join(root, "workspace");
    mkdirSync(workspace);
    const runtime = new AppRuntime(join(root, "zomi.sqlite"));
    const project = await runtime.addProject(workspace);
    const server = runtime.saveMcp({
      name: "Runtime Echo Fixture",
      transport: "stdio",
      command: process.execPath,
      args: [join(process.cwd(), "tests/fixtures/mcp-echo-server.mjs")],
      enabled: true,
    });
    const thread = runtime.createThread(project.id, "MCP Removal Thread");
    await runtime.connectMcp(server.id, project.id);
    await runtime.openThread(thread.id);
    const pi = (runtime as unknown as { pi: PiAdapter }).pi;
    expect(pi.getActiveToolNames(thread.id)).toContain("mcp__" + server.id + "__echo");
    await runtime.removeMcp(server.id);
    expect(pi.getActiveToolNames(thread.id)).not.toContain("mcp__" + server.id + "__echo");
    expect(runtime.listMcp()).toHaveLength(0);
    await runtime.dispose();
  });

  it("keeps an open Pi session intact when MCP connection fails", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-mcp-runtime-connect-error-"));
    tempRoots.push(root);
    const workspace = join(root, "workspace");
    mkdirSync(workspace);
    const runtime = new AppRuntime(join(root, "zomi.sqlite"));
    const project = await runtime.addProject(workspace);
    const thread = runtime.createThread(project.id, "MCP Connection Error");
    await runtime.openThread(thread.id);
    const pi = (runtime as unknown as {
      pi: {
        closeSession: (threadId: string) => Promise<void>;
      };
    }).pi;
    const originalCloseSession = pi.closeSession;
    let closeCount = 0;
    pi.closeSession = async (threadId) => {
      closeCount += 1;
      return originalCloseSession.call(pi, threadId);
    };
    try {
      const server = runtime.saveMcp({
        name: "Missing MCP Process",
        transport: "stdio",
        command: "zomi-command-that-does-not-exist",
        enabled: true,
      });
      await expect(runtime.connectMcp(server.id, project.id)).resolves.toMatchObject({
        status: "error",
        error: expect.any(String),
      });
      expect(closeCount).toBe(0);
      expect(runtime.listMcp(project.id)[0]).toMatchObject({ status: "error" });
    } finally {
      pi.closeSession = originalCloseSession;
      await runtime.dispose();
    }
  });

  it("clears a failed session refresh from open-thread ownership so it can be retried", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-mcp-runtime-refresh-retry-"));
    tempRoots.push(root);
    const workspace = join(root, "workspace");
    mkdirSync(workspace);
    const runtime = new AppRuntime(join(root, "zomi.sqlite"));
    const project = await runtime.addProject(workspace);
    const server = runtime.saveMcp({
      name: "Refresh Retry Fixture",
      transport: "stdio",
      command: process.execPath,
      args: [join(process.cwd(), "tests/fixtures/mcp-echo-server.mjs")],
      enabled: true,
    });
    const firstThread = runtime.createThread(project.id, "First refresh thread");
    const secondThread = runtime.createThread(project.id, "Second refresh thread");
    await runtime.connectMcp(server.id, project.id);
    await runtime.openThread(firstThread.id);
    await runtime.openThread(secondThread.id);

    const pi = (runtime as unknown as {
      pi: {
        openSession: (input: Parameters<PiAdapter["openSession"]>[0]) => ReturnType<PiAdapter["openSession"]>;
        hasSession: (threadId: string) => boolean;
      };
      openThreads: Set<string>;
    }).pi;
    const originalOpenSession = pi.openSession;
    let refreshOpenCount = 0;
    pi.openSession = async (input) => {
      refreshOpenCount += 1;
      if (refreshOpenCount === 2) throw new Error("Injected refresh failure");
      return originalOpenSession.call(pi, input);
    };
    try {
      await expect(runtime.connectMcp(server.id, project.id)).rejects.toThrow("Injected refresh failure");
      expect(pi.hasSession(firstThread.id)).toBe(true);
      expect(pi.hasSession(secondThread.id)).toBe(false);
      expect((runtime as unknown as { openThreads: Set<string> }).openThreads.has(secondThread.id)).toBe(false);
    } finally {
      pi.openSession = originalOpenSession;
    }

    await expect(runtime.openThread(secondThread.id)).resolves.toMatchObject({ sessionFile: expect.any(String) });
    expect(pi.hasSession(secondThread.id)).toBe(true);
    await runtime.dispose();
  });

  it("serializes concurrent MCP session refreshes", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-mcp-runtime-refresh-serial-"));
    tempRoots.push(root);
    const workspace = join(root, "workspace");
    mkdirSync(workspace);
    const runtime = new AppRuntime(join(root, "zomi.sqlite"));
    const project = await runtime.addProject(workspace);
    const firstServer = runtime.saveMcp({
      name: "First concurrent MCP fixture",
      transport: "stdio",
      command: process.execPath,
      args: [join(process.cwd(), "tests/fixtures/mcp-echo-server.mjs")],
      enabled: true,
    });
    const secondServer = runtime.saveMcp({
      name: "Second concurrent MCP fixture",
      transport: "stdio",
      command: process.execPath,
      args: [join(process.cwd(), "tests/fixtures/mcp-echo-server.mjs")],
      enabled: true,
    });
    const thread = runtime.createThread(project.id, "Concurrent MCP refresh");
    await runtime.connectMcp(firstServer.id, project.id);
    await runtime.openThread(thread.id);

    const mcp = runtime.mcp;
    const originalConnect = mcp.connect;
    let connectCount = 0;
    let releaseFirstConnect!: () => void;
    const firstConnectBarrier = new Promise<void>((resolve) => { releaseFirstConnect = resolve; });
    const connectFallback = setTimeout(releaseFirstConnect, 250);
    mcp.connect = async (serverId, projectCwd) => {
      const summary = await originalConnect.call(mcp, serverId, projectCwd);
      connectCount += 1;
      if (connectCount === 2) releaseFirstConnect();
      if (connectCount === 1) await firstConnectBarrier;
      return summary;
    };

    const pi = (runtime as unknown as { pi: PiAdapter }).pi;
    const originalCloseSession = pi.closeSession;
    let activeCloses = 0;
    let maxConcurrentCloses = 0;
    let closeCount = 0;
    let releaseFirstClose!: () => void;
    const firstCloseBarrier = new Promise<void>((resolve) => { releaseFirstClose = resolve; });
    const closeFallback = setTimeout(releaseFirstClose, 500);
    pi.closeSession = async (threadId) => {
      closeCount += 1;
      activeCloses += 1;
      maxConcurrentCloses = Math.max(maxConcurrentCloses, activeCloses);
      try {
        if (closeCount === 1) await firstCloseBarrier;
        return await originalCloseSession.call(pi, threadId);
      } finally {
        activeCloses -= 1;
      }
    };

    try {
      await Promise.all([
        runtime.connectMcp(firstServer.id, project.id),
        runtime.connectMcp(secondServer.id, project.id),
      ]);
      expect(maxConcurrentCloses).toBe(1);
      expect(runtime.mcp.list(project.path).every((server) => server.status === "connected")).toBe(true);
      const activeTools = pi.getActiveToolNames(thread.id);
      expect(activeTools).toContain("mcp__" + firstServer.id + "__echo");
      expect(activeTools).toContain("mcp__" + secondServer.id + "__echo");
    } finally {
      clearTimeout(connectFallback);
      clearTimeout(closeFallback);
      releaseFirstConnect();
      releaseFirstClose();
      mcp.connect = originalConnect;
      pi.closeSession = originalCloseSession;
      await runtime.dispose();
    }
  });

  it("rejects new Thread Agent work while an integration refresh owns session rebuild", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-mcp-runtime-refresh-boundary-"));
    tempRoots.push(root);
    const workspace = join(root, "workspace");
    mkdirSync(workspace);
    const runtime = new AppRuntime(join(root, "zomi.sqlite"));
    const project = await runtime.addProject(workspace);
    const firstServer = runtime.saveMcp({
      name: "Refresh boundary first fixture",
      transport: "stdio",
      command: process.execPath,
      args: [join(process.cwd(), "tests/fixtures/mcp-echo-server.mjs")],
      enabled: true,
    });
    const secondServer = runtime.saveMcp({
      name: "Refresh boundary second fixture",
      transport: "stdio",
      command: process.execPath,
      args: [join(process.cwd(), "tests/fixtures/mcp-echo-server.mjs")],
      enabled: true,
    });
    const thread = runtime.createThread(project.id, "Refresh boundary Thread");
    await runtime.connectMcp(firstServer.id, project.id);
    await runtime.openThread(thread.id);
    const pi = (runtime as unknown as { pi: PiAdapter }).pi;
    const originalCloseSession = pi.closeSession;
    let releaseClose: () => void = () => undefined;
    const closeGate = new Promise<void>((resolve) => { releaseClose = resolve; });
    let enteredClose!: () => void;
    const closeEntered = new Promise<void>((resolve) => { enteredClose = resolve; });
    pi.closeSession = async (threadId) => {
      enteredClose();
      await closeGate;
      return originalCloseSession.call(pi, threadId);
    };
    const refresh = runtime.connectMcp(secondServer.id, project.id);
    try {
      await closeEntered;
      await expect(runtime.prompt(thread.id, "must wait for the integration rebuild")).rejects.toThrow(/being rebuilt/);
      releaseClose();
      await refresh;
    } finally {
      releaseClose();
      pi.closeSession = originalCloseSession;
      await runtime.dispose();
    }
  });

  it("waits for an in-flight MCP refresh before disposing Pi", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-mcp-runtime-dispose-refresh-"));
    tempRoots.push(root);
    const workspace = join(root, "workspace");
    mkdirSync(workspace);
    const runtime = new AppRuntime(join(root, "zomi.sqlite"));
    const project = await runtime.addProject(workspace);
    const server = runtime.saveMcp({
      name: "Dispose refresh fixture",
      transport: "stdio",
      command: process.execPath,
      args: [join(process.cwd(), "tests/fixtures/mcp-echo-server.mjs")],
      enabled: true,
    });
    const thread = runtime.createThread(project.id, "Dispose refresh thread");
    await runtime.connectMcp(server.id, project.id);
    await runtime.openThread(thread.id);

    const pi = (runtime as unknown as { pi: PiAdapter }).pi;
    const originalCloseSession = pi.closeSession;
    const originalDispose = pi.dispose;
    let releaseClose!: () => void;
    let enteredClose!: () => void;
    const closeGate = new Promise<void>((resolve) => { releaseClose = resolve; });
    const closeEntered = new Promise<void>((resolve) => { enteredClose = resolve; });
    let piDisposed = false;
    pi.closeSession = async (threadId) => {
      enteredClose();
      await closeGate;
      return originalCloseSession.call(pi, threadId);
    };
    pi.dispose = async () => {
      piDisposed = true;
      return originalDispose.call(pi);
    };

    const refresh = runtime.connectMcp(server.id, project.id);
    try {
      await closeEntered;
      const disposing = runtime.dispose();
      await Promise.resolve();
      expect(piDisposed).toBe(false);
      releaseClose();
      await expect(refresh).rejects.toThrow("ZoMi runtime is shutting down");
      await disposing;
      expect(piDisposed).toBe(true);
    } finally {
      releaseClose();
      pi.closeSession = originalCloseSession;
      pi.dispose = originalDispose;
      await runtime.dispose();
    }
  });

  it("keeps MCP tool execution bound to each open Project workspace", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-mcp-runtime-projects-"));
    tempRoots.push(root);
    const firstWorkspace = join(root, "first");
    const secondWorkspace = join(root, "second");
    mkdirSync(firstWorkspace);
    mkdirSync(secondWorkspace);
    const runtime = new AppRuntime(join(root, "zomi.sqlite"));
    try {
      const firstProject = await runtime.addProject(firstWorkspace);
      const secondProject = await runtime.addProject(secondWorkspace);
      const server = runtime.saveMcp({
        name: "Runtime CWD Fixture",
        transport: "stdio",
        command: process.execPath,
        args: [join(process.cwd(), "tests/fixtures/mcp-cwd-server.mjs")],
        enabled: true,
      });
      const firstThread = runtime.createThread(firstProject.id, "First MCP Project");
      const secondThread = runtime.createThread(secondProject.id, "Second MCP Project");
      await runtime.openThread(firstThread.id);
      await runtime.openThread(secondThread.id);
      const pi = (runtime as unknown as { pi: PiAdapter }).pi;
      expect(pi.getActiveToolNames(firstThread.id)).toContain("mcp__" + server.id + "__cwd");
      expect(pi.getActiveToolNames(secondThread.id)).toContain("mcp__" + server.id + "__cwd");

      const mcp = (runtime as unknown as { mcp: { callTool: (serverId: string, name: string, args: Record<string, unknown>, projectCwd?: string) => Promise<unknown>; piTools: (projectCwd?: string) => Array<{ name: string; execute: (...args: unknown[]) => Promise<unknown> }> } }).mcp;
      await expect(mcp.callTool(server.id, "cwd", {}, firstProject.path)).resolves.toMatchObject({ content: [{ text: firstProject.path }] });
      await expect(mcp.callTool(server.id, "cwd", {}, secondProject.path)).resolves.toMatchObject({ content: [{ text: secondProject.path }] });
      const firstTool = mcp.piTools(firstProject.path)[0];
      const secondTool = mcp.piTools(secondProject.path)[0];
      if (!firstTool || !secondTool) throw new Error("Expected Project-scoped runtime MCP tools");
      await expect(firstTool.execute("first-runtime", {}, undefined)).resolves.toMatchObject({ content: [{ text: firstProject.path }] });
      await expect(secondTool.execute("second-runtime", {}, undefined)).resolves.toMatchObject({ content: [{ text: secondProject.path }] });
    } finally {
      await runtime.dispose();
    }
  });

  it("does not refresh MCP or Web Search sessions while an Agent pass is active", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-integration-refresh-guard-"));
    tempRoots.push(root);
    const workspace = join(root, "workspace");
    mkdirSync(workspace);
    const runtime = new AppRuntime(join(root, "zomi.sqlite"));
    const project = await runtime.addProject(workspace);
    const thread = runtime.createThread(project.id, "Refresh Guard");
    await runtime.openThread(thread.id);
    const pi = (runtime as unknown as { pi: { hasSession: (threadId: string) => boolean; isStreaming: (threadId: string) => boolean } }).pi;
    const originalIsStreaming = pi.isStreaming;
    pi.isStreaming = () => true;
    try {
      await expect(runtime.saveWebSearch({ enabled: true, provider: "brave", apiKey: "should-not-persist" })).rejects.toThrow(/Stop the active Agent pass/);
      expect(runtime.getWebSearchConfig()).toEqual({ enabled: false, provider: undefined, configured: false });
    } finally {
      pi.isStreaming = originalIsStreaming;
      await runtime.dispose();
    }
  });

  it("pauses an executing Goal when the macOS window closes", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-window-close-goal-"));
    tempRoots.push(root);
    const workspace = join(root, "workspace");
    mkdirSync(workspace);
    const runtime = new AppRuntime(join(root, "zomi.sqlite"));
    const project = await runtime.addProject(workspace);
    const thread = runtime.createThread(project.id, "Window close Goal");
    await runtime.openThread(thread.id);
    runtime.createGoal(thread.id, "Pause when hidden");
    await runtime.dispatchGoal(thread.id, { type: "start", objective: "Pause when hidden" });
    await runtime.pauseExecutingGoalsForWindowClose();
    expect(runtime.getGoal(thread.id)?.status).toBe("paused");
    expect(runtime.getGoal(thread.id)?.nextAction).toContain("window closed");
    await runtime.dispose();
  });

  it("stops User Terminal PTYs when the macOS window closes", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-window-close-terminal-"));
    tempRoots.push(root);
    const workspace = join(root, "workspace");
    mkdirSync(workspace);
    const runtime = new AppRuntime(join(root, "zomi.sqlite"));
    const project = await runtime.addProject(workspace);
    const session = runtime.terminal.start(project.id, workspace, () => undefined, () => undefined);

    await runtime.pauseExecutingGoalsForWindowClose();

    expect(() => runtime.terminal.write(project.id, session.sessionId, "after-window-close\n")).toThrow("Terminal session not found");
    await runtime.dispose();
  });

  it("pauses every executing Goal before application shutdown, including unopened sessions", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-shutdown-goal-"));
    tempRoots.push(root);
    const workspace = join(root, "workspace");
    mkdirSync(workspace);
    const runtime = new AppRuntime(join(root, "zomi.sqlite"));
    const project = await runtime.addProject(workspace);
    const openedThread = runtime.createThread(project.id, "Opened Goal");
    const unopenedThread = runtime.createThread(project.id, "Unopened Goal");
    await runtime.openThread(openedThread.id);
    runtime.createGoal(openedThread.id, "Pause the opened Goal");
    runtime.createGoal(unopenedThread.id, "Pause the unopened Goal");
    await runtime.dispatchGoal(openedThread.id, { type: "start", objective: "Pause the opened Goal" });
    await runtime.dispatchGoal(unopenedThread.id, { type: "start", objective: "Pause the unopened Goal" });

    await runtime.pauseExecutingGoalsForShutdown();

    expect(runtime.getGoal(openedThread.id)?.status).toBe("paused");
    expect(runtime.getGoal(unopenedThread.id)?.status).toBe("paused");
    expect(runtime.getGoal(openedThread.id)?.nextAction).toContain("shutting down");
    expect(runtime.getGoal(unopenedThread.id)?.nextAction).toContain("shutting down");
    await runtime.dispose();
  });

  it("blocks an executing Goal on a settled Pi provider error with redacted evidence", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-goal-provider-error-"));
    tempRoots.push(root);
    const workspace = join(root, "workspace");
    mkdirSync(workspace);
    const runtime = new AppRuntime(join(root, "zomi.sqlite"));
    const project = await runtime.addProject(workspace);
    const thread = runtime.createThread(project.id, "Provider error Goal");
    runtime.createGoal(thread.id, "Recover from provider failure");
    await runtime.dispatchGoal(thread.id, { type: "start", objective: "Recover from provider failure" });
    const handleEvent = (runtime as unknown as { handleEvent: (event: ZomiEvent) => void }).handleEvent.bind(runtime);
    handleEvent({
      type: "agent.status",
      threadId: thread.id,
      status: "error",
      message: "Provider failed: token=sk-test-secret-value",
    });
    const blocked = runtime.getGoal(thread.id);
    expect(blocked?.status).toBe("blocked");
    expect(blocked?.blockers[0]?.blocker).toContain("Provider failed: token=[redacted]");
    expect(JSON.stringify(blocked)).not.toContain("sk-test-secret-value");
    await runtime.dispose();
  });

  it("blocks an executing Goal when Pi session startup rejects before emitting an error event", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-goal-startup-error-"));
    tempRoots.push(root);
    const workspace = join(root, "workspace");
    mkdirSync(workspace);
    const runtime = new AppRuntime(join(root, "zomi.sqlite"));
    const project = await runtime.addProject(workspace);
    const thread = runtime.createThread(project.id, "Startup error Goal");
    runtime.createGoal(thread.id, "Recover from session startup failure");
    await runtime.dispatchGoal(thread.id, { type: "start", objective: "Recover from session startup failure" });
    const pi = (runtime as unknown as { pi: PiAdapter }).pi;
    const originalOpenSession = pi.openSession;
    pi.openSession = async () => {
      throw new Error("Provider unavailable: token=sk-startup-secret-value");
    };
    try {
      await expect(runtime.prompt(thread.id, "begin the Goal pass")).rejects.toThrow("Provider unavailable");
      const blocked = runtime.getGoal(thread.id);
      expect(blocked?.status).toBe("blocked");
      expect(blocked?.blockers[0]?.blocker).toContain("Provider unavailable: token=[redacted]");
      expect(JSON.stringify(blocked)).not.toContain("sk-startup-secret-value");
    } finally {
      pi.openSession = originalOpenSession;
      await runtime.dispose();
    }
  });

  it("does not block a Goal for a late Steer after the Pi pass has settled", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-goal-steer-race-"));
    tempRoots.push(root);
    const workspace = join(root, "workspace");
    mkdirSync(workspace);
    const runtime = new AppRuntime(join(root, "zomi.sqlite"));
    const project = await runtime.addProject(workspace);
    const thread = runtime.createThread(project.id, "Late Steer Goal");
    runtime.createGoal(thread.id, "Keep a late follow-up safe");
    await runtime.dispatchGoal(thread.id, { type: "start", objective: "Keep a late follow-up safe" });
    await runtime.openThread(thread.id);
    try {
      await expect(runtime.steer(thread.id, "late follow-up")).rejects.toThrow("Steer is available only while the Agent is running");
      expect(runtime.getGoal(thread.id)?.status).toBe("paused");
      expect(runtime.getGoal(thread.id)?.blockers).toHaveLength(0);
    } finally {
      await runtime.dispose();
    }
  });

  it("persists scoped approval decisions without storing command arguments", () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-permissions-"));
    tempRoots.push(root);
    const databasePath = join(root, "zomi.sqlite");
    const database = new AppDatabase(databasePath);
    database.setPermissionDecision("workspace:" + root, "bash", "allow");
    expect(database.getPermissionDecision("workspace:" + root, "bash")).toBe("allow");
    expect(database.getPermissionDecision("workspace:" + root, "write")).toBeUndefined();
    database.close();

    const reopened = new AppDatabase(databasePath);
    expect(reopened.getPermissionDecision("workspace:" + root, "bash")).toBe("allow");
    reopened.close();
  });

  it("persists provider API keys only through the injected encrypted codec", () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-provider-key-"));
    tempRoots.push(root);
    const database = new AppDatabase(join(root, "zomi.sqlite"));
    const codec = {
      isAvailable: () => true,
      encrypt: (value: string) => Buffer.from(value, "utf8").toString("base64"),
      decrypt: (value: string) => Buffer.from(value, "base64").toString("utf8"),
    };
    const keys = new ProviderApiKeyService(database, codec);
    keys.save("deepseek", "local-test-value");
    expect(database.getJsonSetting("provider_api_keys")).not.toEqual({ deepseek: "local-test-value" });
    expect(keys.list()).toEqual([{ provider: "deepseek", apiKey: "local-test-value" }]);
    keys.remove("deepseek");
    expect(keys.list()).toEqual([]);
    database.close();
  });

  it("does not expose sensitive files through the renderer file-context service", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-file-context-"));
    tempRoots.push(root);
    mkdirSync(join(root, "src"));
    writeFileSync(join(root, "src", "app.ts"), "const answer: number = 42;\n");
    writeFileSync(join(root, ".env"), "API_KEY=should-not-cross-the-file-context-boundary\n");
    writeFileSync(join(root, ".env.example"), "API_KEY=replace-me\n");
    writeFileSync(join(root, "credentials.json"), "token=should-not-cross-the-file-context-boundary\n");
    const files = new FileService();
    await expect(files.read(root, ".env")).rejects.toThrow(/Sensitive files/);
    await expect(files.read(root, ".env.example")).resolves.toMatchObject({ content: "API_KEY=replace-me\n" });
    await expect(files.read(root, "src/app.ts")).resolves.toMatchObject({ path: "src/app.ts", language: "ts" });
    await expect(files.search(root, "answer")).resolves.toMatchObject([{ path: "src/app.ts", line: 1 }]);
    const tree = await files.tree(root);
    expect(tree.find((node) => node.relativePath === "src")?.children?.some((node) => node.relativePath === "src/app.ts")).toBe(true);
    expect(tree.some((node) => node.relativePath === "credentials.json")).toBe(false);
    await expect(files.search(root, "should-not-cross")).resolves.toEqual([]);
  });

  it("rechecks the Project root across an asynchronous file read", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-file-root-validator-"));
    tempRoots.push(root);
    writeFileSync(join(root, "README.md"), "workspace content\n");
    let calls = 0;
    const validateRoot = (): string => {
      calls += 1;
      if (calls > 1) throw new Error("Project workspace changed; re-select the workspace");
      return realpathSync(root);
    };
    await expect(new FileService().read(root, "README.md", validateRoot)).rejects.toThrow(/workspace changed/);
    expect(calls).toBeGreaterThan(1);
  });

  it("trashes only session files inside the Pi session directory", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-session-trash-"));
    tempRoots.push(root);
    const sessionsDir = join(root, "sessions");
    mkdirSync(sessionsDir);
    const sessionFile = join(sessionsDir, "thread.jsonl");
    const outsideFile = join(root, "outside.jsonl");
    writeFileSync(sessionFile, "session\n");
    writeFileSync(outsideFile, "outside\n");
    const trashed: string[] = [];
    const service = new SessionFileService(async (path) => {
      trashed.push(path);
      rmSync(path, { force: true });
    });
    await service.trashSessionFile(sessionFile, sessionsDir, []);
    expect(trashed).toEqual([sessionFile]);
    expect(() => statSync(sessionFile)).toThrow();
    await expect(service.trashSessionFile(outsideFile, sessionsDir, [])).rejects.toThrow(/outside ZoMi's local session directory/);
    writeFileSync(sessionFile, "session\n");
    await expect(service.trashSessionFile(sessionFile, sessionsDir, [sessionFile])).rejects.toThrow(/still referenced/);

    const externalDirectory = join(root, "external-sessions");
    mkdirSync(externalDirectory);
    const escapedDirectory = join(sessionsDir, "linked");
    symlinkSync(externalDirectory, escapedDirectory, process.platform === "win32" ? "junction" : "dir");
    const escapedSession = join(escapedDirectory, "escaped.jsonl");
    writeFileSync(escapedSession, "outside session\n");
    await expect(service.trashSessionFile(escapedSession, sessionsDir, [])).rejects.toThrow(/resolves outside/);
  });

  it("keeps native file attachments inside the canonical workspace", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-file-attachment-"));
    const outside = mkdtempSync(join(tmpdir(), "zomi-file-attachment-outside-"));
    tempRoots.push(root, outside);
    mkdirSync(join(root, "src"));
    writeFileSync(join(root, "src", "app.ts"), "export const attached = true;\n");
    writeFileSync(join(root, ".env"), "API_KEY=must-not-attach\n");
    writeFileSync(join(outside, "secret.txt"), "outside workspace\n");
    symlinkSync(outside, join(root, "linked"), process.platform === "win32" ? "junction" : "dir");

    const files = new FileService();
    await expect(files.readAbsolute(root, join(root, "src", "app.ts"))).resolves.toMatchObject({ path: "src/app.ts", content: "export const attached = true;\n" });
    await expect(files.resolve(root, join(root, "src", "app.ts"))).resolves.toBe(realpathSync(join(root, "src", "app.ts")));
    await expect(files.readAbsolute(root, join(root, ".env"))).rejects.toThrow(/Sensitive files/);
    await expect(files.resolve(root, join(root, ".env"))).rejects.toThrow(/Sensitive files/);
    await expect(files.readAbsolute(root, join(root, "linked", "secret.txt"))).rejects.toThrow(/outside the active workspace/);
    await expect(files.resolve(root, join(root, "linked", "secret.txt"))).rejects.toThrow(/outside the active workspace/);
  });

  it("surfaces non-race file search read failures instead of treating them as empty files", async () => {
    if (process.platform === "win32") return;
    const root = mkdtempSync(join(tmpdir(), "zomi-file-search-error-"));
    tempRoots.push(root);
    const unreadable = join(root, "unreadable.txt");
    writeFileSync(unreadable, "secret search content\n");
    chmodSync(unreadable, 0o000);
    try {
      await expect(new FileService().search(root, "secret")).rejects.toThrow(/File search could not read a workspace file \(EACCES\)/);
    } finally {
      chmodSync(unreadable, 0o600);
    }
  });

  it("normalizes missing workspace errors without exposing filesystem details", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-file-missing-workspace-"));
    const missing = join(root, "removed-workspace");
    tempRoots.push(root);
    await expect(new FileService().tree(missing)).rejects.toThrow("Could not access the workspace; the workspace changed while it was being read");
    await expect(new FileService().search(missing, "anything")).rejects.toThrow("Could not access the workspace; the workspace changed while it was being read");
  });
});
