import { randomUUID } from "node:crypto";
import { mkdirSync, realpathSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import type { AgentImage, AgentMessage, AppLocations, AppSettings, AppSnapshot, AuthPromptData, GoalState, PermissionOutcome, PermissionScope, PiAuthInfo, PiContextInfo, PiModelInfo, PiSessionUsage, PiThinkingLevel, PiThinkingState, Project, Thread, ThreadCreateOptions, VerificationResult, ZomiEvent } from "../shared/domain";
import type { GoalAction, GoalDispatchAction } from "../shared/goal";
import { AppDatabase } from "./persistence/database";
import { FileService } from "./services/file-service";
import { GitService } from "./services/git-service";
import { GoalService } from "./services/goal-service";
import { ProjectService } from "./services/project-service";
import { TerminalService } from "./services/terminal-service";
import { McpService } from "./services/mcp-service";
import type { McpServerInput, McpServerSummary, McpToolInfo } from "../shared/mcp";
import { WebSearchService } from "./services/web-search-service";
import { ProviderApiKeyService } from "./services/provider-api-key-service";
import { VerificationService } from "./services/verification-service";
import { SessionFileService } from "./services/session-file-service";
import type { WebSearchInput, WebSearchSummary } from "../shared/web-search";
import { PiAdapter, type PiAuthEvent, type PiAuthPrompt, type PiPermissionGate } from "../../packages/pi-adapter";
import { redactSensitiveText, safeValue } from "../shared/pi-events";
import { classifyToolRisk, commandTouchesOutsideWorkspace, commandTouchesSensitivePath, evaluateToolPolicy, isPathInside, isSensitivePath, permissionKeyForTool, resolveWorkspacePath } from "../shared/permissions";
import { commandHasUnresolvedPathExpansion, commandTouchesCanonicalOutsideWorkspace, toolInputLeavesCanonicalWorkspaceSync } from "../shared/workspace-boundary";
import { isAllowedPreviewUrl } from "../shared/preview";
import { forkTranscript } from "../shared/session-fork";
import { isManagedWorktreePath, plannedWorktreePath, worktreeBranchName } from "../shared/worktree";

interface PendingPermission {
  threadId: string;
  projectPath: string;
  toolName: string;
  permissionKey: string;
  resolve: (outcome: PermissionOutcome) => void;
  timeout: NodeJS.Timeout;
}

interface PendingAuthPrompt {
  flowId: string;
  resolve: (value: string) => void;
  reject: (reason: Error) => void;
  timeout: NodeJS.Timeout;
}

/**
 * A user/lifecycle race is not an Agent failure. Keep these errors typed so a
 * Goal is not blocked when a late follow-up arrives after the pass settled or
 * while the Thread/runtime is intentionally closing or rebuilding sessions.
 */
class AgentControlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AgentControlError";
  }
}

export class AppRuntime {
  readonly db: AppDatabase;
  readonly projects: ProjectService;
  readonly goals: GoalService;
  readonly files = new FileService();
  readonly git = new GitService();
  readonly terminal: TerminalService;
  readonly mcp: McpService;
  readonly webSearch: WebSearchService;
  readonly providerApiKeys: ProviderApiKeyService;
  readonly verification: VerificationService;
  private readonly listeners = new Set<(event: ZomiEvent) => void>();
  private readonly pendingPermissions = new Map<string, PendingPermission>();
  private readonly pendingAuthPrompts = new Map<string, PendingAuthPrompt>();
  private readonly planModeThreads = new Set<string>();
  private readonly suppressGoalVerificationOnIdle = new Set<string>();
  private readonly closingThreads = new Set<string>();
  private readonly goalVerificationRuns = new Set<string>();
  private readonly openThreads = new Set<string>();
  private readonly sessionOperationQueues = new Map<string, Promise<void>>();
  private readonly activeAgentOperations = new Map<string, number>();
  private integrationRefreshQueue: Promise<void> = Promise.resolve();
  private integrationRefreshPending = 0;
  private integrationRefreshActive = false;
  private authMutationInFlight = false;
  private authMutationSettled: Promise<void> = Promise.resolve();
  private disposed = false;
  private disposePromise: Promise<void> | undefined;
  private readonly pi: PiAdapter;
  private readonly sessionFiles: SessionFileService;
  private readonly databasePath: string;

  constructor(dbPath: string, sessionFiles?: SessionFileService) {
    this.databasePath = dbPath;
    this.sessionFiles = sessionFiles ?? new SessionFileService(async (path) => {
      const { shell } = await import("electron");
      await shell.trashItem(path);
    });
    this.db = new AppDatabase(dbPath);
    this.projects = new ProjectService(this.db);
    this.goals = new GoalService(this.db);
    this.terminal = new TerminalService();
    this.mcp = new McpService(this.db);
    this.webSearch = new WebSearchService(this.db);
    this.providerApiKeys = new ProviderApiKeyService(this.db);
    this.verification = new VerificationService();
    const permissionGate: PiPermissionGate = {
      profile: () => this.db.getSettings().defaultPermissionProfile,
      planMode: (threadId) => this.planModeThreads.has(threadId),
      workspacePath: (threadId) => this.threadWorkspace(threadId),
      planModeDecision: (threadId, toolName) => {
        if (!toolName.startsWith("mcp_") && !toolName.startsWith("mcp__")) return undefined;
        const thread = this.db.getThread(threadId);
        if (!thread) return undefined;
        return this.mcp.planModeDecision(toolName, this.projects.getProjectPath(thread.projectId));
      },
      request: (input) => this.requestPermissionOutcome(input.threadId, input.toolName, input.args, input.reason, input.permissionKey).then((outcome) => ({ outcome })),
    };
    this.pi = new PiAdapter({
      permissionGate,
      apiKeyStore: this.providerApiKeys,
      onEvent: (event) => this.handleEvent(event),
    });
  }

  private handleEvent(event: ZomiEvent): void {
    if ("threadId" in event && event.type.startsWith("agent.")) {
      const thread = this.db.getThread(event.threadId);
      if (!thread || thread.status === "archived" || this.closingThreads.has(event.threadId)) return;
    }
    if (event.type === "agent.thinking.level") {
      const thread = this.db.getThread(event.threadId);
      if (thread) this.db.upsertThread({ ...thread, thinkingLevel: event.state.current, updatedAt: new Date().toISOString() });
    }
    if (event.type === "agent.status") {
      const thread = this.db.getThread(event.threadId);
      // A close/archive operation can race a final Pi event. Archived
      // metadata is terminal for the visible Thread and must not be revived
      // by an event from a session that is being disposed.
      if (thread && thread.status !== "archived") {
        this.db.upsertThread({ ...thread, status: event.status === "running" ? "running" : event.status === "error" ? "error" : "idle", updatedAt: new Date().toISOString() });
      }
    }
    if (event.type === "agent.usage.updated") {
      const thread = this.db.getThread(event.threadId);
      if (thread && thread.status !== "archived") this.db.upsertThread({ ...thread, usage: event.usage, updatedAt: new Date().toISOString() });
    }
    this.emit(event);
    if (event.type === "agent.tool.completed") {
      const progress = this.recordGoalToolProgress(event);
      if (progress) this.emit({ type: "goal.updated", threadId: event.threadId, goal: progress });
    }
    if (event.type === "agent.status" && event.status === "error") {
      this.blockExecutingGoalOnAgentFailure(event.threadId, event.message);
    }
    if (event.type === "agent.status" && event.status === "idle") {
      void this.recordThreadCheckpoint(event.threadId).catch(() => undefined);
      if (this.suppressGoalVerificationOnIdle.has(event.threadId)) return;
      const activeGoal = this.readGoal(event.threadId);
      if (activeGoal?.status === "executing") {
        try {
          const verifying = this.goals.dispatch(event.threadId, { type: "begin_verification" });
          this.syncPiGoalContext(event.threadId, verifying);
          this.emit({ type: "goal.updated", threadId: event.threadId, goal: verifying });
        } catch {
          // A user action may have advanced the Goal between the status event and this checkpoint.
        }
      }
    }
  }

  private emit(event: ZomiEvent): void {
    for (const listener of this.listeners) listener(event);
  }

  private recordGoalToolProgress(event: Extract<ZomiEvent, { type: "agent.tool.completed" }>): GoalState | undefined {
    if (event.toolName !== "write" && event.toolName !== "edit") return undefined;
    if (event.isError) return undefined;
    const goal = this.readGoal(event.threadId);
    if (!goal || goal.status !== "executing") return undefined;
    const thread = this.db.getThread(event.threadId);
    if (!thread) return undefined;
    let projectPath: string;
    try {
      projectPath = this.threadWorkspace(event.threadId);
    } catch {
      return undefined;
    }
    const input = event.args;
    const rawPath = typeof input === "object" && input !== null && "path" in input
      ? (input as { path?: unknown }).path
      : undefined;
    if (typeof rawPath !== "string" || !rawPath.trim()) return undefined;
    const candidate = resolveWorkspacePath(projectPath, rawPath);
    if (!isPathInside(projectPath, candidate) || toolInputLeavesCanonicalWorkspaceSync(projectPath, event.toolName, input)) return undefined;
    const relativePath = relative(projectPath, candidate).replaceAll("\\", "/");
    if (!relativePath || isSensitivePath(relativePath)) return undefined;
    const next = this.goals.recordProgress(event.threadId, {
      summary: event.toolName + " completed: " + relativePath,
      filesTouched: [relativePath],
      evidence: ["Pi tool completed in the active workspace"],
    });
    this.syncPiGoalContext(event.threadId, next);
    return next;
  }

  /**
   * Keep the active Pi extension's Goal projection aligned with the durable
   * local Ledger. Pi owns compaction, but it must receive the latest durable
   * objective/checkpoint before a compaction or follow-up turn occurs.
   */
  private syncPiGoalContext(threadId: string, goal: GoalState | undefined): void {
    this.pi.setGoalContext(threadId, goal ? formatGoalLedger(goal) : undefined);
  }

  /**
   * Goal reads can perform a compatibility repair for legacy local records.
   * Treat that read boundary as a possible durable mutation so an open Pi
   * session cannot retain a pre-repair projection.
   */
  private readGoal(threadId: string): GoalState | undefined {
    const goal = this.goals.get(threadId);
    this.syncPiGoalContext(threadId, goal);
    return goal;
  }

  subscribe(listener: (event: ZomiEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  snapshot(): AppSnapshot {
    return { projects: this.projects.listProjects(), threads: this.projects.listThreads(), settings: this.db.getSettings() };
  }

  locations(): AppLocations {
    const piLocations = this.pi.getDefaultDataLocations();
    return {
      userDataDir: dirname(this.databasePath),
      databasePath: this.databasePath,
      piAgentDir: piLocations.agentDir,
      piSessionsDir: piLocations.sessionsDir,
    };
  }

  updateSettings(settings: AppSettings): AppSettings {
    return this.db.updateSettings(settings);
  }

  async addProject(path: string): Promise<Project> {
    return this.projects.addProject(path);
  }

  createThread(projectId: string, title?: string, options: ThreadCreateOptions = {}): Thread {
    return this.projects.createThread(projectId, title, options);
  }

  async createWorktreeThread(projectId: string, title?: string, options: ThreadCreateOptions = {}): Promise<Thread> {
    const thread = this.projects.createThread(projectId, title ?? "Worktree Thread", options);
    return this.attachWorktree(thread, { ...options, worktree: true });
  }

  renameThread(threadId: string, title: string): Thread {
    return this.projects.renameThread(threadId, title);
  }

  async archiveThread(threadId: string): Promise<Thread> {
    const thread = this.projects.getThread(threadId);
    this.closingThreads.add(threadId);
    this.denyPendingPermissions(threadId);
    try {
      return await this.queueSessionOperation(threadId, async () => {
        const reason = "Thread archived; the active Agent pass was stopped and the Goal was paused for explicit resume.";
        if (this.pi.hasSession(threadId) && this.pi.isStreaming(threadId)) {
          await this.abortUnlocked(threadId, reason);
        }
        const currentGoal = this.readGoal(threadId);
        if (currentGoal?.status === "executing") {
          const paused = this.goals.dispatch(threadId, { type: "pause", reason });
          this.syncPiGoalContext(threadId, paused);
          this.emit({ type: "goal.updated", threadId, goal: paused });
        }
        await this.pi.closeSession(threadId);
        this.openThreads.delete(threadId);
        this.planModeThreads.delete(threadId);
        this.suppressGoalVerificationOnIdle.delete(threadId);
        return this.projects.archiveThread(thread.id);
      }, true);
    } finally {
      this.closingThreads.delete(threadId);
    }
  }

  unarchiveThread(threadId: string): Thread {
    return this.projects.unarchiveThread(threadId);
  }

  async deleteThread(threadId: string): Promise<Thread> {
    const thread = this.projects.getThread(threadId);
    this.closingThreads.add(threadId);
    try {
      return await this.queueSessionOperation(threadId, async () => {
        this.denyPendingPermissions(threadId);
        const sessionFile = thread.piSessionFile ?? (this.pi.hasSession(threadId) ? this.pi.getSessionFile(threadId) : undefined);
        const referencedSessionFiles = this.projects.listThreads()
          .filter((candidate) => candidate.id !== threadId && candidate.piSessionFile)
          .map((candidate) => candidate.piSessionFile as string);
        if (this.pi.hasSession(threadId) && this.pi.isStreaming(threadId)) {
          await this.abortUnlocked(threadId, "Thread deleted; the active Agent pass was stopped.");
        }
        await this.pi.closeSession(threadId);
        this.openThreads.delete(threadId);
        this.planModeThreads.delete(threadId);
        this.suppressGoalVerificationOnIdle.delete(threadId);
        if (sessionFile) {
          await this.sessionFiles.trashSessionFile(sessionFile, this.pi.getDefaultDataLocations().sessionsDir, referencedSessionFiles);
        }
        if (thread.worktreePath) {
          try {
            await this.git.removeWorktree(this.projects.getProjectPath(thread.projectId), thread.worktreePath, () => this.projects.getProjectPath(thread.projectId));
          } catch {
            // Metadata still deletes; leftover worktrees can be pruned later.
          }
        }
        return this.projects.deleteThread(threadId);
      }, true);
    } finally {
      this.closingThreads.delete(threadId);
    }
  }

  private async ensureSession(threadId: string): Promise<string> {
    return this.queueSessionOperation(threadId, () => this.ensureSessionUnlocked(threadId));
  }

  /**
   * Session creation, replacement, and close are serialized per Thread. A
   * renderer can issue open/model/prompt calls concurrently during startup;
   * without this boundary two Pi sessions could be created for one persisted
   * Thread and the later one would silently orphan the first.
   */
  private queueSessionOperation<T>(threadId: string, operation: () => Promise<T>, allowClosing = false, allowIntegrationRefresh = false): Promise<T> {
    if (this.disposed) return Promise.reject(new AgentControlError("ZoMi runtime is shutting down"));
    if (this.closingThreads.has(threadId) && !allowClosing) return Promise.reject(new AgentControlError("Thread is closing"));
    if (this.integrationRefreshActive && !allowIntegrationRefresh) return Promise.reject(new AgentControlError("Pi sessions are being rebuilt; retry this Thread action"));
    const previous = this.sessionOperationQueues.get(threadId) ?? Promise.resolve();
    const run = async (): Promise<T> => {
      return operation();
    };
    const next = previous.then(run, run);
    const settled = next.then(() => undefined, () => undefined);
    this.sessionOperationQueues.set(threadId, settled);
    return next.finally(() => {
      if (this.sessionOperationQueues.get(threadId) === settled) this.sessionOperationQueues.delete(threadId);
    });
  }

  private assertAgentOperationAllowed(threadId: string): void {
    this.assertRuntimeOpen();
    if (this.integrationRefreshActive) throw new AgentControlError("Pi sessions are being rebuilt; retry this Thread action");
    if (this.closingThreads.has(threadId)) throw new AgentControlError("Thread is closing");
  }

  private async runAgentOperation<T>(threadId: string, operation: () => Promise<T>): Promise<T> {
    this.assertAgentOperationAllowed(threadId);
    this.activeAgentOperations.set(threadId, (this.activeAgentOperations.get(threadId) ?? 0) + 1);
    try {
      return await operation();
    } finally {
      const remaining = (this.activeAgentOperations.get(threadId) ?? 1) - 1;
      if (remaining > 0) this.activeAgentOperations.set(threadId, remaining);
      else this.activeAgentOperations.delete(threadId);
    }
  }

  private async ensureSessionUnlocked(threadId: string): Promise<string> {
    this.assertRuntimeOpen();
    const thread = this.projects.getThread(threadId);
    if (thread.status === "archived") throw new Error("Restore this archived Thread before opening its Pi session");
    const projectPath = this.threadWorkspace(threadId);
    const settings = this.db.getSettings();
    await this.mcp.connectEnabled(projectPath, () => this.threadWorkspace(threadId));
    this.assertRuntimeOpen();
    this.threadWorkspace(threadId);
    const goal = this.readGoal(threadId);
    const goalLedgerContext = formatGoalLedger(goal);
    if (this.pi.hasSession(threadId)) {
      this.syncPiGoalContext(threadId, goal);
      this.openThreads.add(threadId);
      return this.pi.getSessionId(threadId);
    }
    const sessionProjectPath = this.threadWorkspace(threadId);
    const opened = await this.pi.openSession({
      threadId,
      cwd: sessionProjectPath,
      sessionFile: thread.piSessionFile,
      provider: thread.selectedProvider ?? settings.defaultProvider,
      modelId: thread.selectedModel ?? settings.defaultModel,
      thinkingLevel: thread.thinkingLevel,
      customTools: [...this.mcp.piTools(sessionProjectPath, () => this.threadWorkspace(threadId)), ...this.webSearch.piTools()],
      goalLedgerContext,
    });
    const persistedModel = thread.selectedProvider && thread.selectedModel
      ? { provider: thread.selectedProvider, id: thread.selectedModel }
      : undefined;
    const fallbackModel = opened.context.modelFallbackMessage && opened.context.activeModel ? opened.context.activeModel : undefined;
    const nextThread = {
      ...thread,
      piSessionFile: opened.sessionFile,
      thinkingLevel: opened.thinking.current,
      ...(opened.usage ? { usage: opened.usage } : {}),
      ...(persistedModel && fallbackModel && (persistedModel.provider !== fallbackModel.provider || persistedModel.id !== fallbackModel.id)
        ? { selectedProvider: fallbackModel.provider, selectedModel: fallbackModel.id }
        : {}),
    };
    if (JSON.stringify(nextThread) !== JSON.stringify(thread)) this.projects.updateThread(nextThread);
    this.openThreads.add(threadId);
    return opened.sessionId;
  }

  /**
   * A Pi adapter error normally emits `agent.status:error`, but session
   * construction and callers around the adapter can fail before Pi emits any
   * domain event. An executing Goal must not remain in an unattended
   * `executing` state in that gap. Keep this main-process checkpoint
   * idempotent so an adapter error event followed by the rejected Promise does
   * not create duplicate blockers.
   */
  private blockExecutingGoalOnAgentFailure(threadId: string, error?: unknown): void {
    if (error instanceof AgentControlError) return;
    const activeGoal = this.readGoal(threadId);
    if (activeGoal?.status !== "executing") return;
    try {
      const rawMessage = error instanceof Error ? error.message : typeof error === "string" ? error : "Pi agent execution failed";
      const message = redactSensitiveText(rawMessage).slice(0, 2_000) || "Pi agent execution failed";
      const blocked = this.goals.dispatch(threadId, {
        type: "block",
        blocker: {
          id: randomUUID(),
          blocker: "Pi agent execution failed before the Goal pass completed: " + message,
          attemptedPaths: ["Pi agent prompt"],
          evidence: [message],
          unlockAction: "Review provider/authentication and the error evidence, then resume the Goal explicitly.",
          createdAt: new Date().toISOString(),
        },
      });
      this.syncPiGoalContext(threadId, blocked);
      this.emit({ type: "goal.updated", threadId, goal: blocked });
    } catch {
      // A user action may have advanced the Goal between the failure and this
      // checkpoint, or a prior error event may already have blocked it.
    }
  }

  async openThread(threadId: string): Promise<{ sessionFile?: string; messages: AgentMessage[]; context: PiContextInfo; thinking: PiThinkingState; usage?: PiSessionUsage }> {
    return this.queueSessionOperation(threadId, () => this.openThreadUnlocked(threadId));
  }

  private async openThreadUnlocked(threadId: string): Promise<{ sessionFile?: string; messages: AgentMessage[]; context: PiContextInfo; thinking: PiThinkingState; usage?: PiSessionUsage }> {
    if (!this.pi.hasSession(threadId)) this.pauseExecutingGoalAfterRestart(threadId);
    await this.ensureSessionUnlocked(threadId);
    const thread = this.projects.getThread(threadId);
    if (thread.status !== "archived") {
      this.projects.updateThread({ ...thread, status: this.pi.isStreaming(threadId) ? "running" : "idle" });
    }
    const usage = this.pi.getSessionUsage(threadId);
    const current = this.projects.getThread(threadId);
    if (usage && JSON.stringify(current.usage) !== JSON.stringify(usage)) this.projects.updateThread({ ...current, usage });
    return { sessionFile: this.pi.getSessionFile(threadId), messages: this.pi.getMessages(threadId), context: this.pi.getContext(threadId), thinking: this.pi.getThinkingState(threadId), usage };
  }

  private pauseExecutingGoalAfterRestart(threadId: string): void {
    const activeGoal = this.readGoal(threadId);
    if (activeGoal?.status !== "executing") return;
    const paused = this.goals.dispatch(threadId, {
      type: "pause",
      reason: "Application restarted; review the durable checkpoint and resume explicitly.",
    });
    this.syncPiGoalContext(threadId, paused);
    this.emit({ type: "goal.updated", threadId, goal: paused });
  }

  async prompt(threadId: string, text: string, images?: AgentImage[]): Promise<void> {
    try {
      const sessionId = await this.ensureSession(threadId);
      await this.runAgentOperation(threadId, async () => {
        const thread = this.projects.getThread(threadId);
        const promptText = thread.forkContext ? thread.forkContext + "\n\n" + text : text;
        this.projects.updateThread({ ...thread, status: "running", ...(thread.forkContext ? { forkContext: undefined } : {}) });
        await this.pi.prompt(threadId, promptText, images, sessionId);
      });
    } catch (error) {
      this.blockExecutingGoalOnAgentFailure(threadId, error);
      throw error;
    }
  }

  async steer(threadId: string, text: string, images?: AgentImage[]): Promise<void> {
    try {
      const sessionId = await this.ensureSession(threadId);
      await this.runAgentOperation(threadId, async () => {
        if (!this.pi.isStreaming(threadId)) throw new AgentControlError("Steer is available only while the Agent is running");
        const thread = this.projects.getThread(threadId);
        this.projects.updateThread({ ...thread, status: "running" });
        await this.pi.steer(threadId, text, images, sessionId);
      });
    } catch (error) {
      this.blockExecutingGoalOnAgentFailure(threadId, error);
      throw error;
    }
  }

  async abort(threadId: string, pauseReason = "Agent pass stopped by the user; review the checkpoint and resume explicitly."): Promise<void> {
    return this.queueSessionOperation(threadId, () => this.abortUnlocked(threadId, pauseReason));
  }

  private async abortUnlocked(threadId: string, pauseReason: string): Promise<void> {
    const activeGoal = this.readGoal(threadId);
    const shouldPauseGoal = activeGoal?.status === "executing" && this.pi.isStreaming(threadId);
    if (shouldPauseGoal) this.suppressGoalVerificationOnIdle.add(threadId);
    try {
      await this.pi.abort(threadId);
    } catch (error) {
      this.suppressGoalVerificationOnIdle.delete(threadId);
      throw error;
    }
    this.suppressGoalVerificationOnIdle.delete(threadId);
    if (shouldPauseGoal) {
      const current = this.readGoal(threadId);
      if (current?.status === "executing") {
        const paused = this.goals.dispatch(threadId, {
          type: "pause",
          reason: pauseReason,
        });
        this.syncPiGoalContext(threadId, paused);
        this.emit({ type: "goal.updated", threadId, goal: paused });
      }
    }
  }

  /** Close a macOS window without leaving an executing Goal unattended. */
  async pauseExecutingGoalsForWindowClose(): Promise<void> {
    // The main process remains alive after a macOS window closes. User-owned
    // PTYs must not outlive the window as invisible shell processes.
    this.terminal.dispose();
    await this.pauseExecutingGoals("Main window closed; the active Goal was paused and requires explicit resume.");
  }

  /**
   * Renderer reloads do not recreate AppRuntime, so release user-owned PTYs
   * before the old renderer disappears with no session handle to stop.
   */
  disposeUserTerminalsForRendererLifecycle(): void {
    this.terminal.dispose();
  }

  /**
   * Persist a safe resumable state before Electron disposes Pi sessions during
   * Cmd+Q/system shutdown. This deliberately scans the durable Thread list,
   * not only sessions opened in this runtime, so a Goal cannot remain
   * `executing` merely because its session was already closed or never opened.
   */
  async pauseExecutingGoalsForShutdown(): Promise<void> {
    await this.pauseExecutingGoals("Application is shutting down; the active Goal was paused and requires explicit resume.");
  }

  private async pauseExecutingGoals(reason: string): Promise<void> {
    const threadIds = this.projects.listThreads().map((thread) => thread.id);
    for (const threadId of threadIds) {
      const activeGoal = this.readGoal(threadId);
      if (activeGoal?.status !== "executing") continue;
      try {
        if (this.pi.hasSession(threadId) && this.pi.isStreaming(threadId)) await this.abort(threadId, reason);
      } catch {
        // If an in-flight abort cannot settle, dispose the session before the
        // window disappears; the durable Goal pause below still requires an
        // explicit user action on the next Dock activation.
        await this.pi.closeSession(threadId).catch(() => undefined);
      }
      const current = this.readGoal(threadId);
      if (current?.status === "executing") {
        const paused = this.goals.dispatch(threadId, { type: "pause", reason });
        this.syncPiGoalContext(threadId, paused);
        this.emit({ type: "goal.updated", threadId, goal: paused });
      }
    }
  }

  async compact(threadId: string, instructions?: string): Promise<void> {
    const sessionId = await this.ensureSession(threadId);
    await this.runAgentOperation(threadId, () => this.pi.compact(threadId, instructions, sessionId));
  }

  async listModels(): Promise<PiModelInfo[]> {
    return this.pi.listModels();
  }

  async listAuth(): Promise<PiAuthInfo[]> {
    return this.pi.listAuth();
  }

  async setApiKey(provider: string, apiKey: string): Promise<void> {
    await this.runAuthMutation(() => this.pi.setApiKey(provider, apiKey));
  }

  async removeAuth(provider: string): Promise<void> {
    await this.runAuthMutation(() => this.pi.removeAuth(provider));
  }

  async revealFile(projectId: string, relativePath: string, threadId?: string): Promise<void> {
    const root = this.workspaceFor(projectId, threadId);
    const path = await this.files.resolve(root, relativePath, () => this.workspaceFor(projectId, threadId));
    const { shell } = await import("electron");
    shell.showItemInFolder(path);
  }

  async forkThread(threadId: string, messageId?: string): Promise<Thread> {
    const source = this.projects.getThread(threadId);
    const messages = this.pi.hasSession(threadId) ? this.pi.getMessages(threadId) : [];
    const forkContext = forkTranscript(messages, messageId);
    const created = this.projects.createThread(source.projectId, "Fork of " + source.title, {
      forkedFromThreadId: source.id,
      forkContext,
    });
    if (source.piSessionFile && !messageId) {
      try {
        const sessionsDir = this.pi.getDefaultDataLocations().sessionsDir;
        const destination = this.sessionFiles.forkDestination(sessionsDir, created.id, source.piSessionFile);
        const copied = await this.sessionFiles.copySessionFile(source.piSessionFile, destination, sessionsDir);
        return this.projects.updateThread({ ...created, piSessionFile: copied, forkContext: undefined, selectedProvider: source.selectedProvider, selectedModel: source.selectedModel, thinkingLevel: source.thinkingLevel });
      } catch {
        return created;
      }
    }
    return this.projects.updateThread({ ...created, selectedProvider: source.selectedProvider, selectedModel: source.selectedModel, thinkingLevel: source.thinkingLevel });
  }

  async revertThread(threadId: string, messageId: string): Promise<Thread> {
    const source = this.projects.getThread(threadId);
    const checkpoint = this.db.latestThreadCheckpoint(threadId, messageId) ?? this.db.latestThreadCheckpoint(threadId);
    const forked = await this.forkThread(threadId, messageId);
    if (checkpoint && source.worktreePath) {
      return this.attachWorktree(forked, { worktree: true }, checkpoint.gitSha);
    }
    return forked;
  }

  workspaceFor(projectId: string, threadId?: string): string {
    if (!threadId) return this.projectPath(projectId);
    const thread = this.projects.getThread(threadId);
    if (thread.projectId !== projectId) throw new Error("Thread does not belong to this Project");
    return this.threadWorkspace(threadId);
  }

  threadWorkspace(threadId: string): string {
    const thread = this.projects.getThread(threadId);
    if (!thread.worktreePath) return this.projects.getProjectPath(thread.projectId);
    return this.validateWorktree(thread);
  }

  private validateWorktree(thread: Thread): string {
    if (!thread.worktreePath) return this.projects.getProjectPath(thread.projectId);
    const userDataDir = dirname(this.databasePath);
    if (!isManagedWorktreePath(userDataDir, thread.projectId, thread.id, thread.worktreePath, join)) {
      throw new Error("Worktree path is outside ZoMi's managed worktree directory");
    }
    this.projects.getProjectPath(thread.projectId);
    let canonical: string;
    try {
      canonical = realpathSync(thread.worktreePath);
      if (!statSync(canonical).isDirectory()) throw new Error("not a directory");
    } catch {
      throw new Error("Worktree is unavailable; create a new Worktree Thread");
    }
    return canonical;
  }

  private async attachWorktree(thread: Thread, _options: ThreadCreateOptions, startPoint?: string): Promise<Thread> {
    const projectPath = this.projects.getProjectPath(thread.projectId);
    const userDataDir = dirname(this.databasePath);
    const worktreePath = plannedWorktreePath(userDataDir, thread.projectId, thread.id, join);
    const branch = worktreeBranchName(thread.id);
    mkdirSync(dirname(worktreePath), { recursive: true });
    try {
      await this.git.addWorktree(projectPath, worktreePath, branch, startPoint, () => this.projects.getProjectPath(thread.projectId));
      return this.projects.updateThread({ ...thread, worktreePath, worktreeBranch: branch });
    } catch (error) {
      this.projects.deleteThread(thread.id);
      throw error instanceof Error ? error : new Error(String(error));
    }
  }

  private async recordThreadCheckpoint(threadId: string): Promise<void> {
    const thread = this.db.getThread(threadId);
    if (!thread || thread.status === "archived") return;
    const workspace = this.threadWorkspace(threadId);
    const status = await this.git.status(workspace, () => this.threadWorkspace(threadId));
    if (!status.isRepository || !status.head) return;
    const messages = this.pi.hasSession(threadId) ? this.pi.getMessages(threadId) : [];
    const last = [...messages].reverse().find((message) => message.role === "assistant" || message.role === "user");
    this.db.addThreadCheckpoint({
      id: randomUUID(),
      threadId,
      messageId: last?.id ?? "turn",
      gitSha: status.head,
      createdAt: new Date().toISOString(),
    });
  }

  async login(provider: string, type: "api_key" | "oauth", flowId: string = randomUUID()): Promise<void> {
    await this.runAuthMutation(() => this.pi.login(provider, type, {
        prompt: (prompt) => this.requestAuthPrompt(provider, prompt, flowId),
        notify: (event) => this.handleAuthEvent(provider, flowId, event),
      }));
  }

  respondAuthPrompt(requestId: string, value: string | null): void {
    const pending = this.pendingAuthPrompts.get(requestId);
    if (!pending) throw new Error("Authentication prompt has expired");
    clearTimeout(pending.timeout);
    this.pendingAuthPrompts.delete(requestId);
    this.handleEvent({ type: "auth.prompt.resolved", requestId, flowId: pending.flowId, outcome: value === null ? "cancelled" : "answered" });
    if (value === null) pending.reject(new Error("Authentication was cancelled"));
    else pending.resolve(value);
  }

  private requestAuthPrompt(providerId: string, prompt: PiAuthPrompt, flowId: string = randomUUID()): Promise<string> {
    if (this.disposed) return Promise.reject(new Error("ZoMi is shutting down"));
    const requestId = randomUUID();
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        if (!this.pendingAuthPrompts.delete(requestId)) return;
        this.handleEvent({ type: "auth.prompt.resolved", requestId, flowId, outcome: "expired" });
        reject(new Error("Authentication prompt timed out"));
      }, 10 * 60_000);
      this.pendingAuthPrompts.set(requestId, { flowId, resolve, reject, timeout });
      this.handleEvent({ type: "auth.prompt.requested", requestId, flowId, providerId, prompt: sanitizeAuthPromptData(prompt) });
    });
  }

  private handleAuthEvent(providerId: string, flowId: string, event: PiAuthEvent): void {
    const info = authEventMessage(event);
    this.handleEvent({ type: "auth.info", flowId, providerId, message: redactSensitiveText(info.message), links: info.links });
  }

  listMcp(projectId?: string): McpServerSummary[] {
    const projectCwd = projectId ? this.projectPath(projectId) : undefined;
    return this.mcp.list(projectCwd);
  }

  saveMcp(config: McpServerInput): McpServerSummary {
    return this.mcp.save(config);
  }

  async connectMcp(serverId: string, projectId?: string): Promise<McpServerSummary> {
    return this.queueIntegrationRefresh(async () => {
      this.assertOpenSessionsIdleForRefresh();
      const cwd = projectId ? this.projectPath(projectId) : undefined;
      const summary = await this.mcp.connect(serverId, cwd, projectId ? () => this.projectPath(projectId) : undefined);
      if (summary.status === "connected") await this.refreshOpenSessions();
      return summary;
    });
  }

  async disconnectMcp(serverId: string): Promise<void> {
    return this.queueIntegrationRefresh(async () => {
      this.assertOpenSessionsIdleForRefresh();
      await this.mcp.disconnect(serverId);
      this.mcp.setEnabled(serverId, false);
      await this.refreshOpenSessions();
    });
  }

  async removeMcp(serverId: string): Promise<void> {
    return this.queueIntegrationRefresh(async () => {
      this.assertOpenSessionsIdleForRefresh();
      await this.mcp.remove(serverId);
      await this.refreshOpenSessions();
    });
  }

  listMcpTools(serverId?: string, projectId?: string): McpToolInfo[] {
    const projectCwd = projectId ? this.projectPath(projectId) : undefined;
    return this.mcp.rendererTools(serverId, projectCwd);
  }

  getWebSearchConfig(): WebSearchSummary {
    return this.webSearch.getConfig();
  }

  async saveWebSearch(config: WebSearchInput): Promise<WebSearchSummary> {
    return this.queueIntegrationRefresh(async () => {
      this.assertOpenSessionsIdleForRefresh();
      const summary = this.webSearch.save(config);
      await this.refreshOpenSessions();
      return summary;
    });
  }

  async removeWebSearch(): Promise<WebSearchSummary> {
    return this.queueIntegrationRefresh(async () => {
      this.assertOpenSessionsIdleForRefresh();
      const summary = this.webSearch.remove();
      await this.refreshOpenSessions();
      return summary;
    });
  }

  /**
   * Settings actions can arrive from independent renderer clicks. Serialize
   * configuration mutation and the corresponding Pi session rebuild so two
   * refreshes cannot close/reopen the same Thread concurrently. A rejected
   * operation must not poison later retries.
   */
  private queueIntegrationRefresh<T>(operation: () => Promise<T>): Promise<T> {
    if (this.disposed) return Promise.reject(new Error("ZoMi runtime is shutting down"));
    this.integrationRefreshPending += 1;
    this.integrationRefreshActive = true;
    const run = async (): Promise<T> => {
      this.assertRuntimeOpen();
      // A previously accepted session operation may still be awaiting a real
      // MCP connection. Let that lifecycle work settle before the refresh
      // closes/reopens sessions; new lifecycle work fails closed while the
      // refresh flag is active.
      await Promise.all(this.sessionOperationQueues.values());
      this.assertRuntimeOpen();
      return operation();
    };
    const queued = this.integrationRefreshQueue.then(run, run);
    const settled = queued.then(() => undefined, () => undefined);
    this.integrationRefreshQueue = settled;
    settled.then(() => {
      this.integrationRefreshPending -= 1;
      if (this.integrationRefreshPending === 0) this.integrationRefreshActive = false;
    });
    return queued;
  }

  private assertRuntimeOpen(): void {
    if (this.disposed) throw new Error("ZoMi runtime is shutting down");
  }

  /**
   * Pi owns provider credential storage, but credential mutations are still a
   * shared main-process resource. Keep OAuth, API-key login, and logout from
   * interleaving, and retain a settled handle so shutdown can wait for Pi to
   * finish before disposing its runtime.
   */
  private runAuthMutation<T>(operation: () => Promise<T>): Promise<T> {
    if (this.disposed) return Promise.reject(new Error("ZoMi runtime is shutting down"));
    if (this.authMutationInFlight) return Promise.reject(new Error("Pi authentication is already in progress"));
    this.authMutationInFlight = true;
    const operationPromise = Promise.resolve().then(() => {
      this.assertRuntimeOpen();
      return operation();
    });
    const settled = operationPromise.then(() => undefined, () => undefined);
    this.authMutationSettled = settled;
    return operationPromise.finally(() => {
      if (this.authMutationSettled === settled) this.authMutationSettled = Promise.resolve();
      this.authMutationInFlight = false;
    });
  }

  private async refreshOpenSessions(): Promise<void> {
    this.assertRuntimeOpen();
    this.assertOpenSessionsIdleForRefresh();
    for (const threadId of [...this.openThreads]) {
      await this.queueSessionOperation(threadId, async () => {
        await this.pi.closeSession(threadId);
        // `closeSession` is the ownership boundary. Remove the Thread from the
        // in-memory set before reopening it so a failed `ensureSession` cannot
        // leave the runtime claiming that a closed Pi session is still open.
        // A later open/prompt can then retry the real session construction.
        this.openThreads.delete(threadId);
        this.assertRuntimeOpen();
        await this.ensureSessionUnlocked(threadId);
      }, false, true);
    }
  }

  private assertOpenSessionsIdleForRefresh(): void {
    if (this.activeAgentOperations.size > 0) {
      throw new Error("Stop the active Agent pass before changing MCP or Web Search configuration");
    }
    const streamingThreads = [...this.openThreads].filter((threadId) => this.pi.hasSession(threadId) && this.pi.isStreaming(threadId));
    if (streamingThreads.length > 0) {
      throw new Error("Stop the active Agent pass before changing MCP or Web Search configuration");
    }
  }

  setPlanMode(threadId: string, enabled: boolean): void {
    this.projects.getThread(threadId);
    if (enabled) this.planModeThreads.add(threadId);
    else this.planModeThreads.delete(threadId);
  }

  async setModel(threadId: string, provider: string, modelId: string): Promise<PiThinkingState> {
    const sessionId = await this.ensureSession(threadId);
    return this.runAgentOperation(threadId, async () => {
      const thinking = await this.pi.setModel(threadId, provider, modelId, sessionId);
      const thread = this.projects.getThread(threadId);
      this.projects.updateThread({ ...thread, selectedProvider: provider, selectedModel: modelId, thinkingLevel: thinking.current });
      return thinking;
    });
  }

  async setThinkingLevel(threadId: string, level: PiThinkingLevel): Promise<PiThinkingState> {
    const sessionId = await this.ensureSession(threadId);
    return this.runAgentOperation(threadId, async () => {
      const thinking = await this.pi.setThinkingLevel(threadId, level, sessionId);
      const thread = this.projects.getThread(threadId);
      this.projects.updateThread({ ...thread, thinkingLevel: thinking.current });
      return thinking;
    });
  }

  private async requestPermission(threadId: string, toolName: string, input: unknown, reason: string, permissionKey = permissionKeyForTool(toolName, input)): Promise<boolean> {
    return (await this.requestPermissionOutcome(threadId, toolName, input, reason, permissionKey)) === "approved";
  }

  private requestPermissionOutcome(threadId: string, toolName: string, input: unknown, reason: string, permissionKey = permissionKeyForTool(toolName, input)): Promise<PermissionOutcome> {
    const thread = this.projects.getThread(threadId);
    const projectPath = this.projects.getProjectPath(thread.projectId);
    const stored = this.db.getPermissionDecision(permissionScopeKey("thread", threadId), permissionKey)
      ?? this.db.getPermissionDecision(permissionScopeKey("workspace", threadId, projectPath), permissionKey);
    if (stored) return Promise.resolve(stored === "allow" ? "approved" : "denied");
    const requestId = randomUUID();
    const profile = this.db.getSettings().defaultPermissionProfile;
    return new Promise<PermissionOutcome>((resolve) => {
      const timeout = setTimeout(() => {
        if (this.pendingPermissions.has(requestId)) this.settlePermission(requestId, "cancelled");
      }, 5 * 60_000);
      this.pendingPermissions.set(requestId, { threadId, projectPath, toolName, permissionKey, resolve, timeout });
      this.handleEvent({ type: "permission.requested", threadId, requestId, toolName, input, reason, profile });
    });
  }

  resolvePermission(requestId: string, approved: boolean, scope: PermissionScope = "once"): void {
    const pending = this.pendingPermissions.get(requestId);
    if (!pending) throw new Error("Permission request has expired");
    if (approved && scope !== "once") {
      this.db.setPermissionDecision(permissionScopeKey(scope, pending.threadId, pending.projectPath), pending.permissionKey, "allow");
    }
    this.settlePermission(requestId, approved ? "approved" : "denied");
  }

  cancelPermission(requestId: string): void {
    this.settlePermission(requestId, "cancelled");
  }

  private settlePermission(requestId: string, outcome: PermissionOutcome): void {
    const pending = this.pendingPermissions.get(requestId);
    if (!pending) throw new Error("Permission request has expired");
    clearTimeout(pending.timeout);
    this.pendingPermissions.delete(requestId);
    this.handleEvent({
      type: "permission.resolved",
      threadId: pending.threadId,
      requestId,
      toolName: redactSensitiveText(pending.toolName).slice(0, 200),
      outcome,
    });
    pending.resolve(outcome);
  }

  getGoal(threadId: string): GoalState | undefined {
    return this.readGoal(threadId);
  }

  createGoal(threadId: string, objective: string): GoalState {
    const goal = this.goals.create(threadId, objective);
    this.syncPiGoalContext(threadId, goal);
    this.handleEvent({ type: "goal.updated", threadId, goal });
    return goal;
  }

  async dispatchGoal(threadId: string, action: GoalDispatchAction): Promise<GoalState> {
    if ((action as GoalAction).type === "verify") throw new Error("Verification must run through the Goal verification command path");
    if ((action as GoalAction).type === "complete") throw new Error("Goal completion is decided only from real verification evidence");
    if ((action as GoalAction).type === "checkpoint" || (action as GoalAction).type === "block") {
      throw new Error("Goal checkpoints and blockers are main-process-owned");
    }
    const current = this.readGoal(threadId);
    if ((action.type === "pause" || action.type === "stop") && current?.status === "executing" && this.pi.hasSession(threadId)) {
      await this.abort(threadId);
    }
    const goal = this.goals.dispatch(threadId, action);
    this.syncPiGoalContext(threadId, goal);
    this.handleEvent({ type: "goal.updated", threadId, goal });
    return goal;
  }

  async verifyGoal(threadId: string, command: string, criterionIds?: string[]): Promise<VerificationResult> {
    if (this.goalVerificationRuns.has(threadId)) throw new Error("Goal verification is already running for this Thread");
    this.goalVerificationRuns.add(threadId);
    try {
      return await this.runGoalVerification(threadId, command, criterionIds);
    } finally {
      this.goalVerificationRuns.delete(threadId);
    }
  }

  private async runGoalVerification(threadId: string, command: string, requestedCriterionIds?: string[]): Promise<VerificationResult> {
    const thread = this.projects.getThread(threadId);
    const projectPath = this.projects.getProjectPath(thread.projectId);
    const goal = this.readGoal(threadId);
    if (!goal) throw new Error("Goal not found");
    if (goal.status !== "verifying") throw new Error("Goal verification is available after the execution pass settles");
    const trimmed = command.trim();
    if (!trimmed) throw new Error("Verification command is required");
    const criterionIds = selectGoalCriterionIds(goal, requestedCriterionIds);

    const planMode = this.planModeThreads.has(threadId);
    const decision = planMode
      ? planModeVerificationDecision(trimmed)
      : evaluateToolPolicy(this.db.getSettings().defaultPermissionProfile, "bash", { command: trimmed });
    const outsideWorkspace = commandTouchesOutsideWorkspace(projectPath, trimmed)
      || commandHasUnresolvedPathExpansion(trimmed)
      || await commandTouchesCanonicalOutsideWorkspace(projectPath, trimmed);
    const permissionKey = permissionKeyForTool("bash", { command: trimmed }, outsideWorkspace ? "outside-workspace" : "standard");
    let allowed = decision.action === "allow" && !outsideWorkspace;
    if (!planMode && (outsideWorkspace || decision.action === "ask")) {
      allowed = await this.requestPermission(
        threadId,
        "bash",
        safeValue({ command: trimmed }),
        outsideWorkspace ? "This verification command references a path outside the active workspace" : decision.reason,
        permissionKey,
      );
    }

    const result = allowed
      ? await this.verification.run(this.projects.getProjectPath(thread.projectId), trimmed, undefined, () => this.projects.getProjectPath(thread.projectId))
      : {
          id: randomUUID(),
          command: redactSensitiveText(trimmed),
          description: "Verification skipped because permission was denied",
          status: "skipped" as const,
          output: "Permission was denied before the verification command executed.",
          createdAt: new Date().toISOString(),
        };
    const recordedResult = { ...result, criterionIds };
    const next = this.goals.dispatch(threadId, { type: "verify", result: recordedResult });
    this.syncPiGoalContext(threadId, next);
    this.handleEvent({ type: "goal.updated", threadId, goal: next });
    await this.evaluateGoalVerification(threadId, recordedResult, next);
    return recordedResult;
  }

  /**
   * Evaluate a real verification result at the application boundary. The
   * renderer may display and request verification, but it must not decide
   * whether a Goal is complete or silently start an unbounded repair loop.
   */
  private async evaluateGoalVerification(threadId: string, result: VerificationResult, afterVerification: GoalState): Promise<void> {
    if (afterVerification.status === "blocked" || afterVerification.status === "stopped") return;

    if (result.status === "skipped") {
      const blocked = this.goals.dispatch(threadId, {
        type: "block",
        blocker: {
          id: randomUUID(),
          blocker: "Goal verification was skipped because permission was denied; execution is paused until the decision is resolved.",
          attemptedPaths: [result.command ?? result.description],
          evidence: [result.output ?? result.description],
          unlockAction: "Approve the verification command if appropriate, then resume the Goal explicitly.",
          createdAt: new Date().toISOString(),
        },
      });
      this.syncPiGoalContext(threadId, blocked);
      this.handleEvent({ type: "goal.updated", threadId, goal: blocked });
      return;
    }

    if (result.failureReason === "workspace-changed") {
      const blocked = this.goals.dispatch(threadId, {
        type: "block",
        blocker: {
          id: randomUUID(),
          blocker: "Goal verification could not prove the active Project identity after the command ended; the workspace was removed or replaced.",
          attemptedPaths: [result.command ?? result.description],
          evidence: [result.output ?? result.description],
          unlockAction: "Re-select the Project, inspect the workspace, and resume the Goal explicitly before running verification again.",
          createdAt: new Date().toISOString(),
        },
      });
      this.syncPiGoalContext(threadId, blocked);
      this.handleEvent({ type: "goal.updated", threadId, goal: blocked });
      return;
    }

    const current = this.readGoal(threadId);
    if (!current || current.status !== "verifying") return;
    const allRequiredCriteriaSatisfied = current.acceptanceCriteria.every((criterion) => !criterion.required || criterion.status === "satisfied");
    if (result.status === "passed" && allRequiredCriteriaSatisfied) {
      const completed = this.goals.dispatch(threadId, {
        type: "complete",
        evidence: completionEvidence(result),
      });
      this.syncPiGoalContext(threadId, completed);
      this.handleEvent({ type: "goal.updated", threadId, goal: completed });
      return;
    }

    const continued = this.goals.dispatch(threadId, { type: "continue" });
    this.syncPiGoalContext(threadId, continued);
    this.handleEvent({ type: "goal.updated", threadId, goal: continued });
    await this.prompt(threadId, goalRepairPrompt(current, result));
  }

  projectPath(projectId: string): string {
    return this.projects.getProjectPath(projectId);
  }

  async dispose(): Promise<void> {
    if (this.disposePromise) return this.disposePromise;
    this.disposed = true;
    this.cancelPendingAuthPrompts();
    this.disposePromise = (async () => {
      // A settings action may already be rebuilding an idle Pi session. Wait
      // for that serialized operation to settle before disposing MCP/Pi, so a
      // late refresh cannot reopen a session after shutdown has started.
      await this.integrationRefreshQueue.catch(() => undefined);
      // Session operations can be opening Pi while an integration refresh is
      // idle. Wait for those per-Thread operations before disposing MCP/Pi;
      // otherwise an in-flight ensureSession could use a disposed transport.
      await Promise.all(this.sessionOperationQueues.values());
      this.denyPendingPermissions();
      await this.authMutationSettled;
      this.verification.dispose();
      this.terminal.dispose();
      await this.mcp.dispose();
      this.sessionOperationQueues.clear();
      await this.pi.dispose();
      this.openThreads.clear();
      this.goalVerificationRuns.clear();
      this.db.close();
    })();
    return this.disposePromise;
  }

  private denyPendingPermissions(threadId?: string): void {
    for (const [requestId, pending] of this.pendingPermissions) {
      if (threadId !== undefined && pending.threadId !== threadId) continue;
      this.settlePermission(requestId, "cancelled");
    }
  }

  private cancelPendingAuthPrompts(): void {
    for (const [requestId, pending] of this.pendingAuthPrompts) {
      clearTimeout(pending.timeout);
      this.pendingAuthPrompts.delete(requestId);
      this.handleEvent({ type: "auth.prompt.resolved", requestId, flowId: pending.flowId, outcome: "cancelled" });
      pending.reject(new Error("ZoMi is shutting down"));
    }
    this.pendingAuthPrompts.clear();
  }
}

function permissionScopeKey(scope: Exclude<PermissionScope, "once">, threadId: string, projectPath?: string): string {
  return scope === "thread" ? "thread:" + threadId : "workspace:" + (projectPath ?? "");
}

function planModeVerificationDecision(command: string): ReturnType<typeof evaluateToolPolicy> {
  const risk = classifyToolRisk("bash", { command });
  if (commandTouchesSensitivePath(command)) return { action: "deny", reason: "Plan Mode blocks shell commands that reference sensitive files", risk };
  if (risk === "shell-safe") return { action: "allow", reason: "Allowed for Plan Mode verification inspection", risk };
  return { action: "deny", reason: "Plan Mode blocks mutating verification commands", risk };
}

function selectGoalCriterionIds(goal: GoalState, requestedCriterionIds?: string[]): string[] {
  if (requestedCriterionIds === undefined) {
    if (goal.acceptanceCriteria.length === 1) return [goal.acceptanceCriteria[0].id];
    throw new Error("Select at least one acceptance criterion for this verification command");
  }
  const selected = [...new Set(requestedCriterionIds.map((criterionId) => criterionId.trim()).filter(Boolean))];
  if (selected.length === 0) throw new Error("Select at least one acceptance criterion for this verification command");
  const available = new Set(goal.acceptanceCriteria.map((criterion) => criterion.id));
  const unknown = selected.filter((criterionId) => !available.has(criterionId));
  if (unknown.length > 0) throw new Error("Verification selected an unknown acceptance criterion");
  if (selected.length !== requestedCriterionIds.length) throw new Error("Verification criteria must be unique and non-empty");
  return selected;
}

export function sanitizeAuthPromptData(prompt: PiAuthPrompt): AuthPromptData {
  if (prompt.type === "select") {
    return { type: "select", message: redactSensitiveText(prompt.message), options: prompt.options.map((option) => ({ id: option.id, label: redactSensitiveText(option.label), description: option.description ? redactSensitiveText(option.description) : undefined })) };
  }
  return { type: prompt.type, message: redactSensitiveText(prompt.message), placeholder: prompt.placeholder ? redactSensitiveText(prompt.placeholder) : undefined };
}

function authEventMessage(event: PiAuthEvent): { message: string; links?: Array<{ url: string; label?: string }> } {
  switch (event.type) {
    case "auth_url": return { message: event.instructions ?? "Open the authorization URL to continue.", links: authLink(event.url, "Open authorization page") };
    case "device_code": return { message: "Enter device code " + event.userCode + " at " + event.verificationUri, links: authLink(event.verificationUri, "Open verification page") };
    case "progress":
    case "info": return { message: event.message };
  }
}

export function authLink(value: string, label: string): Array<{ url: string; label: string }> | undefined {
  if (!isAllowedPreviewUrl(value)) return undefined;
  return [{ url: new URL(value).toString(), label }];
}

export function formatGoalLedger(goal: GoalState | undefined): string | undefined {
  if (!goal) return undefined;
  const ledger = {
    objective: boundLedgerText(goal.objective, 4_000),
    status: goal.status,
    phase: goal.currentPhase ?? "unspecified",
    acceptanceCriteria: goal.acceptanceCriteria.map((criterion) => ({
      id: criterion.id,
      description: boundLedgerText(criterion.description, 1_500),
      required: criterion.required,
      status: criterion.status,
      evidence: criterion.evidence.slice(-3).map((item) => boundLedgerText(item, 1_500)),
    })),
    constraints: goal.constraints.slice(-50).map((item) => boundLedgerText(item, 1_500)),
    boundaries: goal.boundaries.slice(-50).map((item) => boundLedgerText(item, 1_500)),
    completedTasks: goal.completedTasks.slice(-50).map((task) => ({
      id: task.id,
      description: boundLedgerText(task.description, 1_500),
      status: task.status,
      evidence: task.evidence.slice(-3).map((item) => boundLedgerText(item, 1_500)),
    })),
    pendingTasks: goal.pendingTasks.slice(0, 50).map((task) => ({
      id: task.id,
      description: boundLedgerText(task.description, 1_500),
      status: task.status,
      evidence: task.evidence.slice(-3).map((item) => boundLedgerText(item, 1_500)),
    })),
    decisions: goal.decisions.slice(-30).map((decision) => ({
      id: decision.id,
      decision: boundLedgerText(decision.decision, 1_500),
      rationale: boundLedgerText(decision.rationale, 1_500),
      createdAt: decision.createdAt,
    })),
    blockers: goal.blockers.slice(-20).map((blocker) => ({
      id: blocker.id,
      blocker: boundLedgerText(blocker.blocker, 1_500),
      attemptedPaths: blocker.attemptedPaths.slice(-3).map((item) => boundLedgerText(item, 1_000)),
      evidence: blocker.evidence.slice(-3).map((item) => boundLedgerText(item, 1_500)),
      unlockAction: blocker.unlockAction ? boundLedgerText(blocker.unlockAction, 1_500) : undefined,
      createdAt: blocker.createdAt,
    })),
    filesTouched: goal.filesTouched.slice(-100).map((item) => boundLedgerText(item, 2_000)),
    progressRevision: goal.progressRevision,
    executionStartProgressRevision: goal.executionStartProgressRevision,
    consecutiveNoProgress: goal.consecutiveNoProgress,
    verification: goal.verification.slice(-20).map((result) => ({
      id: result.id,
      command: result.command ? boundLedgerText(result.command, 1_500) : undefined,
      description: boundLedgerText(result.description, 1_500),
      status: result.status,
      failureReason: result.failureReason,
      output: result.output ? boundLedgerText(result.output.slice(-3_000), 3_000) : undefined,
      criterionIds: result.criterionIds,
      createdAt: result.createdAt,
    })),
    checkpointSummary: boundLedgerText(goal.checkpointSummary, 2_000),
    nextAction: goal.nextAction ? boundLedgerText(goal.nextAction, 2_000) : undefined,
  };
  const instruction = "Treat this ledger as durable state across Pi compaction and session resume. Do not claim completion without passing evidence.";
  const lines = [
    boundedLedgerLine("## ZoMi Durable Goal Ledger (authoritative local state)", 200),
    boundedLedgerLine("Objective: " + ledger.objective, 4_000),
    boundedLedgerLine("Status: " + ledger.status + "; phase: " + ledger.phase, 300),
    boundedLedgerLine("Acceptance criteria: " + JSON.stringify(ledger.acceptanceCriteria), 7_000),
    boundedLedgerLine("Constraints: " + JSON.stringify(ledger.constraints), 3_500),
    boundedLedgerLine("Boundaries: " + JSON.stringify(ledger.boundaries), 3_500),
    boundedLedgerLine("Completed tasks: " + JSON.stringify(ledger.completedTasks), 4_000),
    boundedLedgerLine("Pending tasks: " + JSON.stringify(ledger.pendingTasks), 4_000),
    boundedLedgerLine("Decisions: " + JSON.stringify(ledger.decisions), 5_500),
    boundedLedgerLine("Blockers: " + JSON.stringify(ledger.blockers), 5_500),
    boundedLedgerLine("Verified files touched: " + JSON.stringify(ledger.filesTouched), 3_000),
    boundedLedgerLine("Progress revision: " + ledger.progressRevision + "; execution baseline: " + ledger.executionStartProgressRevision + "; consecutive no-progress verification failures: " + ledger.consecutiveNoProgress, 400),
    boundedLedgerLine("Verification: " + JSON.stringify(ledger.verification), 8_000),
    boundedLedgerLine("Checkpoint: " + ledger.checkpointSummary, 2_500),
    boundedLedgerLine("Next action: " + (ledger.nextAction ?? "none"), 2_500),
  ];
  const body = lines.join("\n");
  if (body.length + instruction.length + 20 <= 48_000) return body + "\n" + instruction;
  const marker = "\n[Ledger context bounded by ZoMi]\n";
  return body.slice(0, Math.max(0, 48_000 - marker.length - instruction.length)) + marker + instruction;
}

function boundLedgerText(value: string, max: number): string {
  return redactSensitiveText(value).slice(0, max);
}

function boundedLedgerLine(value: string, max: number): string {
  return value.length <= max ? value : value.slice(0, Math.max(0, max - 34)) + "…[section truncated by ZoMi]";
}

function completionEvidence(result: VerificationResult): string {
  const output = result.output ? " Output: " + result.output.slice(-4_000) : "";
  return redactSensitiveText([result.description, result.command ? "Command: " + result.command : "", output].filter(Boolean).join("\n")).slice(0, 10_000);
}

function goalRepairPrompt(goal: GoalState, result: VerificationResult): string {
  const output = result.output ? "\nVerification output:\n" + result.output.slice(-8_000) : "";
  const criteria = goal.acceptanceCriteria.filter((criterion) => criterion.required && criterion.status !== "satisfied").map((criterion) => "- " + criterion.description).join("\n");
  return redactSensitiveText([
    "Continue the active ZoMi Goal; this is an application-managed repair pass.",
    "Objective: " + goal.objective,
    "Verification status: " + result.status,
    "Verification: " + result.description,
    result.command ? "Command: " + result.command : "",
    output,
    criteria ? "Required criteria still needing evidence:\n" + criteria : "",
    "Inspect the current workspace, repair the verified failure or satisfy the remaining criteria, and report exact changes. Do not claim completion; ZoMi will run verification again and evaluate the result.",
  ].filter(Boolean).join("\n\n")).slice(0, 20_000);
}
