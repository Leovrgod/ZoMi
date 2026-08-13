import {
  createAgentSession,
  createBashToolDefinition,
  defineTool,
  DefaultResourceLoader,
  getAgentDir,
  ModelRuntime,
  SessionManager,
  SettingsManager,
  type AgentSession,
  type AgentSessionEvent,
  type ExtensionAPI,
  type ToolDefinition,
  type ToolCallEvent,
} from "@earendil-works/pi-coding-agent";
import { lstat, realpath, stat } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import type { TSchema } from "typebox";
import { normalizePiSessionUsage, type AgentImage, type AgentMessage, type PermissionOutcome, type PermissionProfile, type PiAuthInfo, type PiContextInfo, type PiModelInfo, type PiSessionUsage, type PiThinkingLevel, type PiThinkingState, type ZomiEvent } from "../../src/shared/domain";
import { classifyToolRisk, commandTouchesOutsideWorkspace, commandTouchesSensitivePath, evaluateToolPolicy, isPathInside, isSensitivePath, permissionKeyForTool, toolInputLeavesWorkspace, type PolicyDecision } from "../../src/shared/permissions";
import { normalizeMessage, redactSensitiveText, safeValue, StreamingTextRedactor } from "../../src/shared/pi-events";
import { safeProcessEnvironment } from "../../src/shared/process-environment";
import { commandHasUnresolvedPathExpansion, commandTouchesCanonicalOutsideWorkspace, toolInputLeavesCanonicalWorkspace } from "../../src/shared/workspace-boundary";

export interface PiPermissionGate {
  profile(): PermissionProfile;
  planMode(threadId: string): boolean;
  /** Re-check the owning Project root before every real tool execution. */
  workspacePath?(threadId: string): string;
  /** Optional application-owned policy for custom tools such as MCP. */
  planModeDecision?(threadId: string, toolName: string, input: unknown): PolicyDecision | undefined;
  request(input: { threadId: string; toolName: string; args: unknown; permissionKey: string; reason: string }): Promise<boolean | { outcome: PermissionOutcome }>;
}

export interface PiAdapterOptions {
  onEvent(event: ZomiEvent): void;
  permissionGate: PiPermissionGate;
  apiKeyStore?: {
    list(): readonly { provider: string; apiKey: string }[] | Promise<readonly { provider: string; apiKey: string }[]>;
    save(provider: string, apiKey: string): void | Promise<void>;
    remove(provider: string): void | Promise<void>;
  };
}

type PiLoginInteraction = Parameters<ModelRuntime["login"]>[2];
export type PiAuthPrompt = Parameters<PiLoginInteraction["prompt"]>[0];
export type PiAuthEvent = Parameters<PiLoginInteraction["notify"]>[0];
/** Application services use this adapter-owned type instead of importing Pi contracts. */
export type PiCustomTool = ToolDefinition<TSchema>;

interface SessionHandle {
  threadId: string;
  cwd: string;
  session: AgentSession;
  unsubscribe: () => void;
  context: PiContextInfo;
  goalContext: { value?: string };
}

interface StreamRedactorHandle {
  threadId: string;
  messageId: string;
  kind: "thinking" | "text";
  redactor: StreamingTextRedactor;
}

/**
 * Convert Pi's persisted message union into ZoMi's renderer-facing history.
 * This is intentionally kept at the adapter boundary: the renderer should
 * never need to know that Pi calls tool results "toolResult" or that tool
 * calls are content blocks inside an assistant message.
 */
export function normalizePersistedMessages(messages: readonly unknown[]): AgentMessage[] {
  const normalized: AgentMessage[] = [];
  const toolIndexes = new Map<string, number>();

  for (const [index, message] of messages.entries()) {
    const safe = safeValue(message);
    if (!safe || typeof safe !== "object" || Array.isArray(safe)) continue;
    const record = safe as Record<string, unknown>;
    const timestamp = persistedTimestamp(record.timestamp, index);
    const role = record.role;

    if (role === "user") {
      const images = persistedImages(record.content);
      const text = persistedContentText(record.content, "text");
      if (text || images.length) normalized.push({ id: persistedId(record.id, "user", index), role: "user", text, images: images.length ? images : undefined, createdAt: timestamp });
      continue;
    }

    if (role === "assistant") {
      const blocks = Array.isArray(record.content) ? record.content : [];
      const thinking = persistedContentText(blocks, "thinking");
      const text = persistedContentText(blocks, "text");
      if (thinking) normalized.push({ id: persistedId(record.id, "thinking", index), role: "assistant", text: thinking, thinking: true, createdAt: timestamp });
      if (text) normalized.push({ id: persistedId(record.id, "assistant", index), role: "assistant", text, createdAt: timestamp });
      for (const [blockIndex, block] of blocks.entries()) {
        if (!block || typeof block !== "object" || (block as Record<string, unknown>).type !== "toolCall") continue;
        const tool = block as Record<string, unknown>;
        const toolCallId = typeof tool.id === "string" && tool.id ? tool.id : "history-tool-call-" + index + "-" + blockIndex;
        const card: AgentMessage = {
          id: "tool-" + toolCallId,
          role: "tool",
          text: "",
          toolName: typeof tool.name === "string" && tool.name ? tool.name : "Tool",
          toolCallId,
          toolArgs: safeValue(tool.arguments),
          createdAt: timestamp,
        };
        toolIndexes.set(toolCallId, normalized.length);
        normalized.push(card);
      }
      continue;
    }

    if (role === "toolResult") {
      const toolCallId = typeof record.toolCallId === "string" && record.toolCallId ? record.toolCallId : "history-tool-result-" + index;
      const toolResult = safeToolResult({ content: record.content, details: record.details });
      const permissionOutcome = permissionOutcomeFromValue(record.details);
      const existingIndex = toolIndexes.get(toolCallId);
      if (existingIndex !== undefined) {
        const existing = normalized[existingIndex];
        if (existing) normalized[existingIndex] = { ...existing, toolResult, permissionOutcome, isError: record.isError === true, createdAt: timestamp };
      } else {
        const card: AgentMessage = {
          id: "tool-" + toolCallId,
          role: "tool",
          text: "",
          toolName: typeof record.toolName === "string" && record.toolName ? record.toolName : "Tool",
          toolCallId,
          toolResult,
          permissionOutcome,
          isError: record.isError === true,
          createdAt: timestamp,
        };
        toolIndexes.set(toolCallId, normalized.length);
        normalized.push(card);
      }
    }
  }

  return normalized;
}

function persistedContentText(content: unknown, field: "text" | "thinking"): string {
  if (typeof content === "string") return field === "text" ? redactSensitiveText(content) : "";
  if (!Array.isArray(content)) return "";
  return redactSensitiveText(content.map((block) => {
    if (!block || typeof block !== "object") return "";
    const value = (block as Record<string, unknown>)[field];
    return typeof value === "string" ? value : "";
  }).join(""));
}

function persistedImages(content: unknown): AgentImage[] {
  if (!Array.isArray(content)) return [];
  return content.flatMap((block) => {
    if (!block || typeof block !== "object") return [];
    const value = block as Record<string, unknown>;
    return value.type === "image" && typeof value.data === "string" && typeof value.mimeType === "string"
      ? [{ type: "image" as const, data: value.data, mimeType: value.mimeType }]
      : [];
  });
}

function persistedId(value: unknown, suffix: string, index: number): string {
  return typeof value === "string" && value ? value + "-" + suffix : "history-" + suffix + "-" + index;
}

function persistedTimestamp(value: unknown, index: number): string {
  const date = typeof value === "number" || typeof value === "string" ? new Date(value) : new Date(index);
  return Number.isNaN(date.getTime()) ? new Date(index).toISOString() : date.toISOString();
}

function activeModelReference(value: unknown): { provider: string; id: string } | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const record = value as { provider?: unknown; id?: unknown };
  if (typeof record.provider !== "string" || !record.provider.trim()) return undefined;
  if (typeof record.id !== "string" || !record.id.trim()) return undefined;
  // Pi's agent-core uses an explicit sentinel while no model is selected.
  // It is not a model that ZoMi can persist or present as the active target.
  if (record.provider === "unknown" || record.id === "unknown") return undefined;
  return { provider: record.provider, id: record.id };
}

async function readPiApiKey(runtime: ModelRuntime, provider: string): Promise<string | undefined> {
  const auth = await runtime.getAuth(provider);
  const value = auth?.auth.apiKey;
  return typeof value === "string" && value.trim() ? value : undefined;
}

export class PiAdapter {
  private readonly sessions = new Map<string, SessionHandle>();
  private readonly toolInputs = new Map<string, unknown>();
  private readonly streamRedactors = new Map<string, StreamRedactorHandle>();
  private readonly pendingAgentErrors = new Map<string, string>();
  private readonly blockedToolOutcomes = new Map<string, PermissionOutcome>();
  private runtimePromise: Promise<ModelRuntime> | undefined;

  constructor(private readonly options: PiAdapterOptions) {}

  private async runtime(): Promise<ModelRuntime> {
    this.runtimePromise ??= this.createRuntime();
    return this.runtimePromise;
  }

  private async createRuntime(): Promise<ModelRuntime> {
    const runtime = await ModelRuntime.create({
      allowModelNetwork: false,
      refreshOnCreate: false,
    });
    for (const { provider, apiKey } of await (this.options.apiKeyStore?.list() ?? [])) {
      await runtime.setRuntimeApiKey(provider, apiKey);
    }
    return runtime;
  }

  async listModels(): Promise<PiModelInfo[]> {
    const runtime = await this.runtime();
    return runtime.getModels().map((model) => ({
      provider: model.provider,
      id: model.id,
      name: model.name,
      reasoning: model.reasoning,
      input: [...model.input],
      contextWindow: model.contextWindow,
      maxTokens: model.maxTokens,
      authConfigured: runtime.hasConfiguredAuth(model.provider),
      api: model.api,
    }));
  }

  async listAuth(): Promise<PiAuthInfo[]> {
    const runtime = await this.runtime();
    return (await runtime.listCredentials()).map((credential) => ({ providerId: credential.providerId, type: credential.type }));
  }

  async setApiKey(provider: string, apiKey: string): Promise<void> {
    if (!apiKey.trim()) throw new Error("API key is required");
    try {
      const runtime = await this.runtime();
      const providerInfo = runtime.getProvider(provider);
      if (!providerInfo) throw new Error("Unknown provider: " + provider);
      if (providerInfo?.auth.apiKey?.login) {
        const apiKeyStore = this.options.apiKeyStore;
        const previous = (await apiKeyStore?.list() ?? []).find((entry) => entry.provider === provider);
        // A credential may have been created by Pi's own auth flow before ZoMi
        // ever had a local overlay. Keep that old Pi-owned API key available
        // for rollback too; listCredentials itself intentionally exposes only
        // non-secret metadata, so the secret is read through Pi's main-process
        // getAuth surface and never crosses the adapter boundary.
        const previousPiCredential = (await runtime.listCredentials()).find((entry) => entry.providerId === provider);
        if (previousPiCredential?.type === "oauth") {
          throw new Error("Remove the existing Pi OAuth credential before replacing it with an API key");
        }
        const previousPiApiKey = previousPiCredential?.type === "api_key" ? await readPiApiKey(runtime, provider) : undefined;
        const previousApiKey = previous?.apiKey ?? previousPiApiKey;
        const loginApiKey = (value: string): Promise<unknown> => runtime.login(provider, "api_key", {
          prompt: async (prompt) => prompt.type === "select" ? prompt.options[0]?.id ?? "" : value,
          notify: () => undefined,
        });
        const restorePrevious = async (): Promise<void> => {
          if (previousApiKey) {
            await loginApiKey(previousApiKey);
            if (previous) {
              await runtime.setRuntimeApiKey(provider, previous.apiKey);
              await apiKeyStore?.save(provider, previous.apiKey);
            } else {
              await runtime.removeRuntimeApiKey(provider);
              await apiKeyStore?.remove(provider);
            }
            return;
          }
          // With no known prior credential, fail closed by removing any
          // partially persisted replacement from Pi and ZoMi.
          await runtime.logout(provider);
          await runtime.removeRuntimeApiKey(provider);
          await apiKeyStore?.remove(provider);
        };
        // Let Pi atomically obtain and persist the replacement first. Removing
        // an older app-owned overlay before login would make a cancelled or
        // failed login look like a successful sign-out and could discard a
        // credential from an older ZoMi version.
        try {
          await loginApiKey(apiKey.trim());
        } catch (error) {
          try {
            await restorePrevious();
          } catch {
            throw new Error(redactedErrorMessage(error) + "; the previous provider credential could not be restored");
          }
          throw error;
        }
        try {
          // Login-capable providers are persisted by Pi. Clear only legacy ZoMi
          // overlay state after Pi has accepted the new credential.
          await runtime.removeRuntimeApiKey(provider);
          await apiKeyStore?.remove(provider);
        } catch (error) {
          try {
            // Pi login has already persisted the replacement. Roll the public
            // credential store back before restoring ZoMi's overlay, otherwise
            // this process and the next restart would disagree.
            await restorePrevious();
          } catch {
            throw new Error(redactedErrorMessage(error) + "; the previous provider credential could not be restored");
          }
          throw error;
        }
        return;
      }
      const apiKeyStore = this.options.apiKeyStore;
      if (!apiKeyStore) throw new Error("Local provider credential storage is unavailable");
      const previous = (await apiKeyStore.list()).find((entry) => entry.provider === provider);
      try {
        // Pi applies the runtime overlay before its local synchronization work.
        // Persist only after that succeeds, then restore both layers if the
        // encrypted local write fails. This keeps a failed Settings mutation
        // from leaving a new in-memory credential with an old disk value (or
        // vice versa).
        await runtime.setRuntimeApiKey(provider, apiKey.trim());
        await apiKeyStore.save(provider, apiKey.trim());
      } catch (error) {
        try {
          if (previous) {
            await runtime.setRuntimeApiKey(provider, previous.apiKey);
            await apiKeyStore.save(provider, previous.apiKey);
          } else {
            await runtime.removeRuntimeApiKey(provider);
            await apiKeyStore.remove(provider);
          }
        } catch {
          throw new Error(redactedErrorMessage(error) + "; the previous provider credential could not be restored");
        }
        throw error;
      }
    } catch (error) {
      throw new Error(redactedErrorMessage(error));
    }
  }

  async removeAuth(provider: string): Promise<void> {
    try {
      const runtime = await this.runtime();
      if (!runtime.getProvider(provider)) throw new Error("Unknown provider: " + provider);
      // Let Pi finish its own credential-store deletion before removing
      // ZoMi's runtime overlay and encrypted local copy. A failed logout must
      // remain visible to the caller instead of looking like a successful
      // sign-out while Pi may still restore a credential on restart.
      await runtime.logout(provider);
      await runtime.removeRuntimeApiKey(provider);
      await this.options.apiKeyStore?.remove(provider);
    } catch (error) {
      throw new Error(redactedErrorMessage(error));
    }
  }

  async login(provider: string, type: "api_key" | "oauth", interaction: PiLoginInteraction): Promise<void> {
    try {
      await (await this.runtime()).login(provider, type, interaction);
    } catch (error) {
      throw new Error(redactedErrorMessage(error));
    }
  }

  async openSession(input: {
    threadId: string;
    cwd: string;
    sessionFile?: string;
    provider?: string;
    modelId?: string;
    thinkingLevel?: PiThinkingLevel;
    customTools?: PiCustomTool[];
    goalLedgerContext?: string;
  }): Promise<{ sessionFile?: string; sessionId: string; context: PiContextInfo; thinking: PiThinkingState; usage?: PiSessionUsage }> {
    await this.closeSession(input.threadId);
    const persistedSessionFile = input.sessionFile
      ? await validatePersistedSessionFile(input.sessionFile, join(getAgentDir(), "sessions"))
      : undefined;
    const runtime = await this.runtime();
    const manager = persistedSessionFile
      ? SessionManager.open(persistedSessionFile, undefined, input.cwd)
      : SessionManager.create(input.cwd);
    const settings = SettingsManager.create(input.cwd, getAgentDir());
    const goalContext = { value: input.goalLedgerContext };
    const permissionExtension = (pi: ExtensionAPI): void => {
      pi.on("tool_call", async (event: ToolCallEvent) => this.handleToolCall(input.threadId, event));
      pi.on("message_end", (event) => {
        if (event.message.role !== "toolResult") return undefined;
        const key = toolInputKey(input.threadId, event.message.toolCallId);
        const outcome = this.blockedToolOutcomes.get(key);
        if (!outcome) return undefined;
        this.blockedToolOutcomes.delete(key);
        const details = event.message.details && typeof event.message.details === "object" && !Array.isArray(event.message.details)
          ? { ...event.message.details, [PERMISSION_OUTCOME_DETAIL]: outcome }
          : { [PERMISSION_OUTCOME_DETAIL]: outcome };
        return { message: { ...event.message, details } };
      });
      pi.on("before_agent_start", (event) => goalContext.value ? { systemPrompt: event.systemPrompt + "\n\n" + goalContext.value } : undefined);
    };
    const loader = new DefaultResourceLoader({
      cwd: input.cwd,
      agentDir: getAgentDir(),
      settingsManager: settings,
      extensionFactories: [permissionExtension],
    });
    await loader.reload();
    // Pi owns persisted conversation model restoration and its auth-aware
    // fallback behavior. Passing `model` to createAgentSession is an explicit
    // selection and bypasses that restoration branch, so only a new/empty
    // session may use the Thread/default model as an initial selection.
    const existingSession = manager.buildSessionContext();
    const hasPersistedConversation = existingSession.messages.length > 0;
    const requestedModel = input.provider && input.modelId
      ? runtime.getModel(input.provider, input.modelId)
      : undefined;
    const requestedModelAuthenticated = requestedModel ? runtime.hasConfiguredAuth(requestedModel.provider) : false;
    const requestedModelDiffersFromPersisted = Boolean(
      requestedModel
      && existingSession.model
      && (existingSession.model.provider !== requestedModel.provider || existingSession.model.modelId !== requestedModel.id),
    );
    // A persisted conversation normally lets Pi restore its own model. If the
    // ZoMi Thread has already reconciled to a different, authenticated model,
    // honor that durable selection explicitly on the next open. An
    // unauthenticated selection is never passed as an explicit override: Pi
    // must retain authority to restore/fallback instead of opening a session
    // that can only fail on its first prompt.
    const selectedModel = requestedModel && requestedModelAuthenticated && (!hasPersistedConversation || requestedModelDiffersFromPersisted)
      ? requestedModel
      : undefined;
    const requestedModelFallbackMessage = input.provider && input.modelId && (
      (!requestedModel && !hasPersistedConversation)
      || (requestedModel !== undefined && !requestedModelAuthenticated && (!hasPersistedConversation || requestedModelDiffersFromPersisted))
    )
      ? `Could not restore selected model ${input.provider}/${input.modelId}`
      : undefined;
    const customTools = [
      ...(input.customTools ?? []),
      defineTool(createBashToolDefinition(input.cwd, {
        spawnHook: (context) => ({ ...context, env: safeProcessEnvironment(context.env) }),
      })),
    ];
    const activeToolNames = [...new Set([
      "read", "bash", "edit", "write", "grep", "find", "ls",
      ...customTools.map((tool) => tool.name),
    ])];
    const result = await createAgentSession({
      cwd: input.cwd,
      modelRuntime: runtime,
      ...(selectedModel ? { model: selectedModel } : {}),
      settingsManager: settings,
      resourceLoader: loader,
      sessionManager: manager,
      tools: activeToolNames,
      customTools,
      ...(input.thinkingLevel ? { thinkingLevel: input.thinkingLevel as Parameters<AgentSession["setThinkingLevel"]>[0] } : {}),
    });
    const unsubscribe = result.session.subscribe((event) => this.handleEvent(input.threadId, event));
    const context: PiContextInfo = {
      agentsFiles: loader.getAgentsFiles().agentsFiles.map((file) => file.path),
      skills: loader.getSkills().skills.map((skill) => ({ name: skill.name, description: skill.description, filePath: skill.filePath })),
      autoCompactionEnabled: result.session.autoCompactionEnabled,
      modelFallbackMessage: [requestedModelFallbackMessage, result.modelFallbackMessage]
        .filter((message): message is string => Boolean(message))
        .map((message) => redactSensitiveText(message).slice(0, 2_000))
        .join(". ") || undefined,
      activeModel: activeModelReference(result.session.model),
    };
    this.sessions.set(input.threadId, { threadId: input.threadId, cwd: input.cwd, session: result.session, unsubscribe, context, goalContext });
    return { sessionFile: result.session.sessionFile, sessionId: result.session.sessionId, context, thinking: readThinkingState(result.session), usage: this.getSessionUsage(input.threadId) };
  }

  hasSession(threadId: string): boolean {
    return this.sessions.has(threadId);
  }

  setGoalContext(threadId: string, context: string | undefined): void {
    const handle = this.sessions.get(threadId);
    if (handle) handle.goalContext.value = context;
  }

  private async handleToolCall(threadId: string, event: ToolCallEvent): Promise<{ block?: boolean; reason?: string }> {
    const session = this.sessions.get(threadId);
    if (!session) return { block: true, reason: "No active workspace session is available" };
    if (this.options.permissionGate.workspacePath) {
      let activeWorkspace: string;
      try {
        activeWorkspace = this.options.permissionGate.workspacePath(threadId);
      } catch {
        return this.blockToolCall(threadId, event, "denied", "Project workspace changed; re-select the workspace");
      }
      if (!sameWorkspacePath(activeWorkspace, session.cwd)) {
        return this.blockToolCall(threadId, event, "denied", "Project workspace changed; re-select the workspace");
      }
    }
    if (toolInputLeavesWorkspace(session.cwd, event.toolName, event.input) || await toolInputLeavesCanonicalWorkspace(session.cwd, event.toolName, event.input)) {
      return this.blockToolCall(threadId, event, "denied", "Tool path resolves outside the active workspace boundary");
    }
    const isPlanMode = this.options.permissionGate.planMode(threadId);
    const decision = isPlanMode
      ? this.options.permissionGate.planModeDecision?.(threadId, event.toolName, event.input) ?? planModeDecision(event.toolName, event.input)
      : evaluateToolPolicy(this.options.permissionGate.profile(), event.toolName, event.input);
    const bashPathLeavesWorkspace = event.toolName === "bash" && (
      commandTouchesOutsideWorkspace(session.cwd, bashCommand(event.input))
      || commandHasUnresolvedPathExpansion(bashCommand(event.input))
      || await commandTouchesCanonicalOutsideWorkspace(session.cwd, bashCommand(event.input))
    );
    if (bashPathLeavesWorkspace) {
      if (isPlanMode) return this.blockToolCall(threadId, event, "denied", "Plan Mode blocks commands that reference paths outside the active workspace");
      const outcome = await this.requestPermission({ threadId, toolName: event.toolName, args: safeValue(event.input), permissionKey: permissionKeyForTool(event.toolName, event.input, "outside-workspace"), reason: "This command references a path outside the active workspace" });
      return outcome === "approved" ? {} : this.blockToolCall(threadId, event, outcome, "Permission denied for an outside-workspace command");
    }
    if (decision.action === "allow") return {};
    if (decision.action === "deny") return this.blockToolCall(threadId, event, "denied", decision.reason);
    const outcome = await this.requestPermission({
      threadId,
      toolName: event.toolName,
      args: safeValue(event.input),
      permissionKey: permissionKeyForTool(event.toolName, event.input),
      reason: decision.reason,
    });
    return outcome === "approved" ? {} : this.blockToolCall(threadId, event, outcome, outcome === "cancelled" ? "Permission request was cancelled" : "Permission denied by user");
  }

  private async requestPermission(input: { threadId: string; toolName: string; args: unknown; permissionKey: string; reason: string }): Promise<PermissionOutcome> {
    const result = await this.options.permissionGate.request(input);
    if (typeof result === "boolean") return result ? "approved" : "denied";
    return result.outcome;
  }

  private blockToolCall(threadId: string, event: ToolCallEvent, outcome: PermissionOutcome, reason: string): { block: true; reason: string } {
    if (typeof event.toolCallId === "string" && event.toolCallId) this.blockedToolOutcomes.set(toolInputKey(threadId, event.toolCallId), outcome);
    return { block: true, reason };
  }

  private handleEvent(threadId: string, event: AgentSessionEvent): void {
    switch (event.type) {
      case "agent_start":
        this.clearStreamRedactors(threadId);
        // A new loop may be the recovery/continuation after a transient
        // provider error or automatic compaction. Do not carry the earlier
        // candidate into the final settled state.
        this.pendingAgentErrors.delete(threadId);
        this.emit({ type: "agent.status", threadId, status: "running" });
        break;
      case "agent_end":
        // Pi 0.84.1 emits agent_end for the current loop before it drains
        // queued follow-ups and before post-run compaction/retry handling.
        // It is not an idle boundary for AgentSession.prompt(). Keep the
        // running state until the public agent_settled event below.
        if (!event.willRetry) {
          const assistant = [...event.messages].reverse().find((message) => {
            if (!message || typeof message !== "object") return false;
            const record = message as unknown as Record<string, unknown>;
            return record.role === "assistant" && record.stopReason === "error";
          });
          if (assistant && typeof assistant === "object") {
            const errorMessage = (assistant as unknown as Record<string, unknown>).errorMessage;
            this.pendingAgentErrors.set(threadId, redactSensitiveText(typeof errorMessage === "string" && errorMessage.trim() ? errorMessage : "Pi provider/runtime error"));
          }
        }
        break;
      case "agent_settled":
        {
          this.flushStreamRedactors(threadId);
          const errorMessage = this.pendingAgentErrors.get(threadId);
          this.pendingAgentErrors.delete(threadId);
          this.emit(errorMessage
            ? { type: "agent.status", threadId, status: "error", message: errorMessage }
            : { type: "agent.status", threadId, status: "idle" });
          // A normal tool-result message_end removes the outcome after Pi has
          // persisted it. Clear any leftovers as a bounded fail-safe for
          // aborted/exceptional event sequences.
          for (const key of this.blockedToolOutcomes.keys()) if (key.startsWith(threadId + ":")) this.blockedToolOutcomes.delete(key);
          const usage = this.sessions.has(threadId) ? this.getSessionUsage(threadId) : undefined;
          if (usage) this.emit({ type: "agent.usage.updated", threadId, usage });
        }
        break;
      case "message_update": {
        const update = event.assistantMessageEvent as unknown as Record<string, unknown>;
        const rawDelta = typeof update.delta === "string" ? update.delta : "";
        if (!rawDelta) break;
        const messageId = messageIdFrom(event.message);
        if (update.type === "thinking_delta") {
          const delta = this.streamDelta(threadId, messageId, "thinking", rawDelta);
          if (delta) this.emit({ type: "agent.thinking.delta", threadId, messageId, delta });
        } else if (update.type === "text_delta") {
          const delta = this.streamDelta(threadId, messageId, "text", rawDelta);
          if (delta) this.emit({ type: "agent.message.delta", threadId, messageId, delta });
        }
        break;
      }
      case "message_end": {
        const messageId = messageIdFrom(event.message);
        this.flushStreamRedactors(threadId, messageId);
        const normalized = normalizeMessage(threadId, event.message, messageId);
        if (normalized) this.emit(normalized);
        break;
      }
      case "thinking_level_changed": {
        const session = this.sessions.get(threadId)?.session;
        if (session) this.emit({ type: "agent.thinking.level", threadId, state: readThinkingState(session) });
        break;
      }
      case "tool_execution_start":
        this.toolInputs.set(toolInputKey(threadId, event.toolCallId), safeValue(event.args));
        this.emit({ type: "agent.tool.started", threadId, toolCallId: event.toolCallId, toolName: event.toolName, args: safeValue(event.args) });
        break;
      case "tool_execution_update":
        this.emit({ type: "agent.tool.updated", threadId, toolCallId: event.toolCallId, toolName: event.toolName, partialResult: safeValue(event.partialResult) });
        break;
      case "tool_execution_end":
        {
          const key = toolInputKey(threadId, event.toolCallId);
          const permissionOutcome = this.blockedToolOutcomes.get(key);
          this.emit({ type: "agent.tool.completed", threadId, toolCallId: event.toolCallId, toolName: event.toolName, args: this.toolInputs.get(key), result: safeToolResult(event.result), isError: event.isError, permissionOutcome });
        }
        this.toolInputs.delete(toolInputKey(threadId, event.toolCallId));
        break;
      case "compaction_start":
        this.emit({ type: "agent.compaction.started", threadId, reason: event.reason });
        break;
      case "compaction_end":
        this.emit({
          type: "agent.compaction.completed",
          threadId,
          reason: event.reason,
          aborted: event.aborted,
          errorMessage: event.errorMessage ? redactSensitiveText(event.errorMessage) : undefined,
        });
        break;
      default:
        break;
    }
  }

  private emit(event: ZomiEvent): void {
    this.options.onEvent(event);
  }

  private streamDelta(threadId: string, messageId: string, kind: StreamRedactorHandle["kind"], value: string): string {
    const key = streamRedactorKey(threadId, messageId, kind);
    let handle = this.streamRedactors.get(key);
    if (!handle) {
      handle = { threadId, messageId, kind, redactor: new StreamingTextRedactor() };
      this.streamRedactors.set(key, handle);
    }
    return handle.redactor.push(value);
  }

  private flushStreamRedactors(threadId: string, messageId?: string): void {
    for (const [key, handle] of this.streamRedactors) {
      if (handle.threadId !== threadId || (messageId !== undefined && handle.messageId !== messageId)) continue;
      const delta = handle.redactor.flush();
      if (delta) {
        if (handle.kind === "thinking") this.emit({ type: "agent.thinking.delta", threadId, messageId: handle.messageId, delta });
        else this.emit({ type: "agent.message.delta", threadId, messageId: handle.messageId, delta });
      }
      this.streamRedactors.delete(key);
    }
  }

  private clearStreamRedactors(threadId: string): void {
    for (const [key, handle] of this.streamRedactors) if (handle.threadId === threadId) this.streamRedactors.delete(key);
  }

  private getHandle(threadId: string, expectedSessionId?: string): SessionHandle {
    const handle = this.sessions.get(threadId);
    if (!handle) throw new Error("Pi session is not open for this Thread");
    if (expectedSessionId !== undefined && handle.session.sessionId !== expectedSessionId) {
      throw new Error("Pi session changed while this Thread operation was starting");
    }
    return handle;
  }

  getSessionId(threadId: string): string {
    return this.getHandle(threadId).session.sessionId;
  }

  async prompt(threadId: string, text: string, images?: AgentImage[], expectedSessionId?: string): Promise<void> {
    const handle = this.getHandle(threadId, expectedSessionId);
    try {
      if (images?.length && !handle.session.model?.input.includes("image")) {
        throw new Error("The selected Pi model does not advertise image input");
      }
      if (handle.session.isStreaming) {
        await handle.session.prompt(text, { images, streamingBehavior: "followUp" });
      } else {
        await handle.session.prompt(text, images?.length ? { images } : undefined);
      }
    } catch (error) {
      const message = redactSensitiveText(error instanceof Error ? error.message : String(error));
      this.emit({ type: "agent.status", threadId, status: "error", message });
      throw new Error(message);
    }
  }

  async steer(threadId: string, text: string, images?: AgentImage[], expectedSessionId?: string): Promise<void> {
    const handle = this.getHandle(threadId, expectedSessionId);
    try {
      if (images?.length && !handle.session.model?.input.includes("image")) {
        throw new Error("The selected Pi model does not advertise image input");
      }
      await handle.session.steer(text, images);
    } catch (error) {
      const message = redactSensitiveText(error instanceof Error ? error.message : String(error));
      this.emit({ type: "agent.status", threadId, status: "error", message });
      throw new Error(message);
    }
  }

  async abort(threadId: string): Promise<void> {
    await this.getHandle(threadId).session.abort();
  }

  isStreaming(threadId: string): boolean {
    return this.getHandle(threadId).session.isStreaming;
  }

  async compact(threadId: string, instructions?: string, expectedSessionId?: string): Promise<void> {
    await this.getHandle(threadId, expectedSessionId).session.compact(instructions);
  }

  async setModel(threadId: string, provider: string, modelId: string, expectedSessionId?: string): Promise<PiThinkingState> {
    const runtime = await this.runtime();
    const model = runtime.getModel(provider, modelId);
    if (!model) throw new Error("Model is not available in Pi's current catalog");
    const handle = this.getHandle(threadId, expectedSessionId);
    const session = handle.session;
    await session.setModel(model);
    // A user-selected model is an explicit recovery from a persisted-model
    // drift warning. Clear the one-shot warning in the live context so the
    // main process and a later renderer refresh do not keep reporting stale
    // recovery state after Pi has accepted the new model.
    handle.context = { ...handle.context, modelFallbackMessage: undefined };
    return readThinkingState(session);
  }

  async setThinkingLevel(threadId: string, level: PiThinkingLevel, expectedSessionId?: string): Promise<PiThinkingState> {
    const session = this.getHandle(threadId, expectedSessionId).session;
    session.setThinkingLevel(level as Parameters<AgentSession["setThinkingLevel"]>[0]);
    return readThinkingState(session);
  }

  getThinkingState(threadId: string): PiThinkingState {
    return readThinkingState(this.getHandle(threadId).session);
  }

  getSessionFile(threadId: string): string | undefined {
    return this.getHandle(threadId).session.sessionFile;
  }

  getDefaultDataLocations(): { agentDir: string; sessionsDir: string } {
    const agentDir = getAgentDir();
    return { agentDir, sessionsDir: join(agentDir, "sessions") };
  }

  getMessages(threadId: string): AgentMessage[] {
    return normalizePersistedMessages(this.getHandle(threadId).session.messages as unknown[]);
  }

  getSessionStats(threadId: string): ReturnType<AgentSession["getSessionStats"]> {
    return this.getHandle(threadId).session.getSessionStats();
  }

  getSessionUsage(threadId: string): PiSessionUsage | undefined {
    return normalizePiSessionUsage(this.getSessionStats(threadId));
  }

  getContext(threadId: string): PiContextInfo {
    const handle = this.getHandle(threadId);
    return {
      ...handle.context,
      autoCompactionEnabled: handle.session.autoCompactionEnabled,
      activeModel: activeModelReference(handle.session.model),
    };
  }

  getActiveToolNames(threadId: string): string[] {
    return this.getHandle(threadId).session.getActiveToolNames();
  }

  async closeSession(threadId: string): Promise<void> {
    const existing = this.sessions.get(threadId);
    if (!existing) return;
    existing.unsubscribe();
    existing.session.dispose();
    this.sessions.delete(threadId);
    this.pendingAgentErrors.delete(threadId);
    for (const key of this.toolInputs.keys()) if (key.startsWith(threadId + ":")) this.toolInputs.delete(key);
    for (const key of this.blockedToolOutcomes.keys()) if (key.startsWith(threadId + ":")) this.blockedToolOutcomes.delete(key);
    this.clearStreamRedactors(threadId);
  }

  async dispose(): Promise<void> {
    for (const threadId of this.sessions.keys()) await this.closeSession(threadId);
    this.toolInputs.clear();
    this.blockedToolOutcomes.clear();
    this.pendingAgentErrors.clear();
    this.streamRedactors.clear();
  }
}

function toolInputKey(threadId: string, toolCallId: string): string {
  return threadId + ":" + toolCallId;
}

const PERMISSION_OUTCOME_DETAIL = "_zomiPermissionOutcome";

function permissionOutcomeFromValue(value: unknown): PermissionOutcome | undefined {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const direct = (value as Record<string, unknown>)[PERMISSION_OUTCOME_DETAIL];
    if (direct === "approved" || direct === "denied" || direct === "cancelled") return direct;
  }
  return undefined;
}

function safeToolResult(value: unknown): unknown {
  return stripPermissionMetadata(safeValue(value));
}

function stripPermissionMetadata(value: unknown): unknown {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map(stripPermissionMetadata);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value)
      .filter(([key]) => key !== PERMISSION_OUTCOME_DETAIL)
      .map(([key, item]) => [key, stripPermissionMetadata(item)]));
  }
  return value;
}

function streamRedactorKey(threadId: string, messageId: string, kind: StreamRedactorHandle["kind"]): string {
  return threadId + ":" + messageId + ":" + kind;
}

function bashCommand(input: unknown): string {
  return typeof input === "object" && input !== null && "command" in input ? String((input as { command?: unknown }).command ?? "") : "";
}

function sameWorkspacePath(left: string, right: string): boolean {
  const normalize = (value: string): string => value.replaceAll("\\", "/").replace(/\/+$/, "") || "/";
  const normalizedLeft = normalize(left);
  const normalizedRight = normalize(right);
  return process.platform === "win32" ? normalizedLeft.toLowerCase() === normalizedRight.toLowerCase() : normalizedLeft === normalizedRight;
}

/**
 * Pi's public tool_call extension runs immediately before a built-in or
 * custom tool executes. Re-check structured `path` inputs after following
 * symlinks so a workspace-local link cannot expose or mutate an external
 * file. Missing write targets are checked through their nearest existing
 * parent, including broken symlink targets. Uncertainty is fail-closed.
 */
function planModeDecision(toolName: string, input: unknown): { action: "allow" | "ask" | "deny"; reason: string; risk: ReturnType<typeof classifyToolRisk> } {
  const risk = classifyToolRisk(toolName, input);
  if (toolName === "bash" && commandTouchesSensitivePath(bashCommand(input))) {
    return { action: "deny", reason: "Plan Mode blocks shell commands that reference sensitive files", risk };
  }
  if (typeof input === "object" && input !== null && "path" in input && typeof (input as { path?: unknown }).path === "string" && isSensitivePath((input as { path: string }).path)) {
    return { action: "deny", reason: "Plan Mode blocks sensitive file access", risk };
  }
  if (risk === "read" || risk === "shell-safe" || risk === "network") {
    return { action: "allow", reason: "Allowed for Plan Mode inspection", risk };
  }
  return { action: "deny", reason: "Plan Mode blocks workspace mutations and mutating integrations", risk };
}

function messageIdFrom(message: unknown): string {
  if (typeof message === "object" && message !== null && "id" in message) {
    const id = (message as { id?: unknown }).id;
    if (typeof id === "string") return id;
  }
  return "stream";
}

function readThinkingState(session: AgentSession): PiThinkingState {
  const available = session.getAvailableThinkingLevels() as PiThinkingLevel[];
  const current = session.thinkingLevel as PiThinkingLevel;
  return { current, available: available.length ? available : ["off"] };
}

function redactedErrorMessage(error: unknown): string {
  return redactSensitiveText(error instanceof Error ? error.message : String(error));
}

/**
 * A Thread's session reference is local metadata, not an authorization to
 * read an arbitrary file. Re-check both the lexical and canonical path at
 * the Pi adapter boundary before SessionManager restores persisted history.
 * Missing/corrupt references fail closed instead of being handed to Pi.
 */
async function validatePersistedSessionFile(sessionFile: string, sessionsDir: string): Promise<string> {
  const candidate = resolveLocalPath(sessionFile);
  const directory = resolveLocalPath(sessionsDir);
  if (!isPathInside(directory, candidate)) throw new Error("Pi session path is outside ZoMi's local session directory");
  try {
    const canonicalDirectory = await realpath(directory);
    try {
      const canonicalCandidate = await realpath(candidate);
      if (!isPathInside(canonicalDirectory, canonicalCandidate)) throw new Error("Pi session path resolves outside ZoMi's local session directory");
      if (!(await stat(candidate)).isFile()) throw new Error("Persisted Pi session is not a regular file");
      return canonicalCandidate;
    } catch (error) {
      const code = error && typeof error === "object" && "code" in error ? String((error as { code?: unknown }).code ?? "") : "";
      if (code !== "ENOENT" && !(error instanceof Error && /ENOENT/.test(error.message))) throw error;
      const existing = await lstat(candidate).catch((lstatError: unknown) => {
        const lstatCode = lstatError && typeof lstatError === "object" && "code" in lstatError ? String((lstatError as { code?: unknown }).code ?? "") : "";
        if (lstatCode === "ENOENT") return undefined;
        throw lstatError;
      });
      if (existing) throw new Error("Persisted Pi session is a broken symbolic link or unavailable file");
      // Pi allocates the session filename before the first message is
      // persisted. Allow that directory-local creation path, but canonicalize
      // the nearest existing parent so a symlinked parent cannot escape.
      const canonicalParent = await realpath(dirname(candidate));
      if (!isPathInside(canonicalDirectory, canonicalParent)) throw new Error("Pi session path resolves outside ZoMi's local session directory");
      return candidate;
    }
  } catch (error) {
    if (error instanceof Error && /outside ZoMi's local session directory/.test(error.message)) throw error;
    throw new Error("Persisted Pi session is unavailable or could not be canonicalized");
  }
}

function resolveLocalPath(value: string): string {
  return resolve(value.trim());
}
