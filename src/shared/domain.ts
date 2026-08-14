export type PermissionProfile = "read-only" | "agent" | "full-access";
export type PermissionScope = "once" | "thread" | "workspace";
export type PermissionOutcome = "approved" | "denied" | "cancelled";
export type Language = "en-US" | "zh-CN";
export type ThreadStatus = "idle" | "running" | "error" | "archived";
export type GoalStatus = "planning" | "executing" | "verifying" | "paused" | "blocked" | "completed" | "stopped";
export type PiThinkingLevel = "off" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max";

export interface PiThinkingState {
  current: PiThinkingLevel;
  available: PiThinkingLevel[];
}

export function isPiThinkingLevel(value: unknown): value is PiThinkingLevel {
  return value === "off" || value === "minimal" || value === "low" || value === "medium" || value === "high" || value === "xhigh" || value === "max";
}

export interface Project {
  id: string;
  name: string;
  path: string;
  createdAt: string;
  updatedAt: string;
}

export interface Thread {
  id: string;
  projectId: string;
  title: string;
  piSessionFile?: string;
  selectedProvider?: string;
  selectedModel?: string;
  thinkingLevel?: PiThinkingLevel;
  /** Provider-agnostic usage/context snapshot reported by the live Pi session. */
  usage?: PiSessionUsage;
  /** Main-process-created Git worktree used as this Thread's workspace. */
  worktreePath?: string;
  worktreeBranch?: string;
  forkedFromThreadId?: string;
  /** Bounded conversation excerpt injected into the first prompt after a fork/revert. */
  forkContext?: string;
  status: ThreadStatus;
  createdAt: string;
  updatedAt: string;
}

export interface ThreadCreateOptions {
  title?: string;
  worktree?: boolean;
  forkedFromThreadId?: string;
  forkContext?: string;
}

export interface ThreadCheckpoint {
  id: string;
  threadId: string;
  messageId: string;
  gitSha: string;
  createdAt: string;
}

export interface GoalCriterion {
  id: string;
  description: string;
  required: boolean;
  status: "pending" | "satisfied" | "failed";
  evidence: string[];
}

export interface GoalTask {
  id: string;
  description: string;
  status: "pending" | "in-progress" | "completed" | "blocked";
  evidence: string[];
}

export interface GoalDecision {
  id: string;
  decision: string;
  rationale: string;
  createdAt: string;
}

export interface GoalBlocker {
  id: string;
  blocker: string;
  attemptedPaths: string[];
  evidence: string[];
  unlockAction?: string;
  createdAt: string;
}

export interface VerificationResult {
  id: string;
  command?: string;
  description: string;
  criterionIds?: string[];
  /** The process result cannot be trusted against a changed Project root. */
  failureReason?: "workspace-changed";
  status: "passed" | "failed" | "skipped";
  output?: string;
  createdAt: string;
}

export interface GoalState {
  id: string;
  threadId: string;
  objective: string;
  acceptanceCriteria: GoalCriterion[];
  constraints: string[];
  boundaries: string[];
  status: GoalStatus;
  currentPhase?: string;
  completedTasks: GoalTask[];
  pendingTasks: GoalTask[];
  decisions: GoalDecision[];
  blockers: GoalBlocker[];
  filesTouched: string[];
  /** Monotonic count of successful, workspace-bounded file progress events. */
  progressRevision: number;
  /** Progress revision captured when the current execution pass began. */
  executionStartProgressRevision: number;
  /** Consecutive failed/skipped verification attempts without verified progress. */
  consecutiveNoProgress: number;
  verification: VerificationResult[];
  checkpointSummary: string;
  nextAction?: string;
  createdAt: string;
  updatedAt: string;
}

export interface GoalCheckpoint {
  id: string;
  goalId: string;
  summary: string;
  status: GoalStatus;
  evidence: string[];
  createdAt: string;
}

export interface AppSettings {
  language: Language;
  theme: "system" | "light" | "dark";
  defaultPermissionProfile: PermissionProfile;
  defaultProvider?: string;
  defaultModel?: string;
}

export interface AppSnapshot {
  projects: Project[];
  threads: Thread[];
  settings: AppSettings;
}

export interface AppLocations {
  userDataDir: string;
  databasePath: string;
  piAgentDir: string;
  piSessionsDir: string;
}

export interface PiModelInfo {
  provider: string;
  id: string;
  name: string;
  reasoning: boolean;
  input: Array<"text" | "image">;
  contextWindow: number;
  maxTokens: number;
  authConfigured: boolean;
  api?: string;
}

export interface PiAuthInfo {
  providerId: string;
  type: "api_key" | "oauth";
}

export interface PiContextInfo {
  agentsFiles: string[];
  skills: Array<{ name: string; description?: string; filePath: string }>;
  /** Pi's provider-agnostic automatic compaction setting for this session. */
  autoCompactionEnabled?: boolean;
  /** Public Pi warning when a persisted session model could not be restored. */
  modelFallbackMessage?: string;
  /** The model currently attached to the live Pi session, if one is available. */
  activeModel?: { provider: string; id: string };
}

export interface PiTokenUsage {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  total: number;
}

export interface PiContextUsage {
  /** Estimated context tokens, or null until Pi has a trustworthy estimate. */
  tokens: number | null;
  contextWindow: number;
  /** Estimated context usage percentage, or null when tokens are unknown. */
  percent: number | null;
}

/**
 * Stable ZoMi projection of Pi's session statistics. Keep Pi's raw SessionStats
 * type at the adapter boundary so the renderer and persistence do not depend on
 * Pi internals or expose session paths/cost implementation details accidentally.
 */
export interface PiSessionUsage {
  userMessages: number;
  assistantMessages: number;
  toolCalls: number;
  toolResults: number;
  totalMessages: number;
  tokens: PiTokenUsage;
  cost: number;
  contextUsage?: PiContextUsage;
}

function boundedCounter(value: unknown, maximum = Number.MAX_SAFE_INTEGER): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? Math.min(Math.floor(value), maximum)
    : 0;
}

function boundedPercent(value: unknown): number | null {
  return value === null
    ? null
    : typeof value === "number" && Number.isFinite(value) && value >= 0
      ? Math.min(value, 100_000)
      : null;
}

/** Normalize an unknown Pi stats value before persistence or renderer delivery. */
export function normalizePiSessionUsage(value: unknown): PiSessionUsage | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  const rawTokens = record.tokens && typeof record.tokens === "object" && !Array.isArray(record.tokens)
    ? record.tokens as Record<string, unknown>
    : {};
  const rawContext = record.contextUsage && typeof record.contextUsage === "object" && !Array.isArray(record.contextUsage)
    ? record.contextUsage as Record<string, unknown>
    : undefined;
  const contextWindow = boundedCounter(rawContext?.contextWindow, 1_000_000_000);
  return {
    userMessages: boundedCounter(record.userMessages),
    assistantMessages: boundedCounter(record.assistantMessages),
    toolCalls: boundedCounter(record.toolCalls),
    toolResults: boundedCounter(record.toolResults),
    totalMessages: boundedCounter(record.totalMessages),
    tokens: {
      input: boundedCounter(rawTokens.input),
      output: boundedCounter(rawTokens.output),
      cacheRead: boundedCounter(rawTokens.cacheRead),
      cacheWrite: boundedCounter(rawTokens.cacheWrite),
      total: boundedCounter(rawTokens.total),
    },
    cost: typeof record.cost === "number" && Number.isFinite(record.cost) && record.cost >= 0
      ? Math.min(record.cost, 1_000_000_000)
      : 0,
    ...(rawContext && contextWindow > 0 ? {
      contextUsage: {
        tokens: rawContext.tokens === null ? null : boundedCounter(rawContext.tokens, 1_000_000_000),
        contextWindow,
        percent: boundedPercent(rawContext.percent),
      },
    } : {}),
  };
}

export interface AgentImage {
  type: "image";
  data: string;
  mimeType: string;
}

export interface AgentMessage {
  id: string;
  role: "user" | "assistant" | "tool" | "system";
  text: string;
  images?: AgentImage[];
  thinking?: boolean;
  createdAt: string;
  streaming?: boolean;
  toolName?: string;
  toolCallId?: string;
  toolArgs?: unknown;
  toolResult?: unknown;
  permissionOutcome?: PermissionOutcome;
  isError?: boolean;
}

export type ZomiEvent =
  | { type: "agent.message.delta"; threadId: string; messageId: string; delta: string }
  | { type: "agent.thinking.delta"; threadId: string; messageId: string; delta: string }
  | { type: "agent.message.completed"; threadId: string; message: AgentMessage }
  | { type: "agent.thinking.level"; threadId: string; state: PiThinkingState }
  | { type: "agent.tool.started"; threadId: string; toolCallId: string; toolName: string; args: unknown }
  | { type: "agent.tool.updated"; threadId: string; toolCallId: string; toolName: string; partialResult: unknown }
  | { type: "agent.tool.completed"; threadId: string; toolCallId: string; toolName: string; args?: unknown; result: unknown; isError: boolean; permissionOutcome?: PermissionOutcome }
  | { type: "agent.compaction.started"; threadId: string; reason: "manual" | "threshold" | "overflow" }
  | { type: "agent.compaction.completed"; threadId: string; reason: "manual" | "threshold" | "overflow"; aborted: boolean; errorMessage?: string }
  | { type: "agent.usage.updated"; threadId: string; usage: PiSessionUsage }
  | { type: "agent.status"; threadId: string; status: "idle" | "running" | "error"; message?: string }
  | { type: "permission.requested"; threadId: string; requestId: string; toolName: string; input: unknown; reason: string; profile: PermissionProfile }
  | { type: "permission.resolved"; threadId: string; requestId: string; toolName: string; outcome: PermissionOutcome }
  | { type: "auth.prompt.requested"; requestId: string; flowId: string; providerId: string; prompt: AuthPromptData }
  | { type: "auth.prompt.resolved"; requestId: string; flowId: string; outcome: "answered" | "cancelled" | "expired" }
  | { type: "auth.info"; flowId: string; providerId: string; message: string; links?: Array<{ url: string; label?: string }> }
  | { type: "goal.updated"; threadId: string; goal: GoalState }
  | { type: "terminal.output"; projectId: string; sessionId: string; data: string }
  | { type: "terminal.exit"; projectId: string; sessionId: string; exitCode: number }
  | { type: "preview.state"; state: "idle" | "loading" | "loaded" | "error"; url?: string; message?: string };

export interface PermissionRequest {
  requestId: string;
  threadId: string;
  toolName: string;
  input: unknown;
  reason: string;
  profile: PermissionProfile;
}

export type AuthPromptData =
  | { type: "text" | "secret" | "manual_code"; message: string; placeholder?: string }
  | { type: "select"; message: string; options: Array<{ id: string; label: string; description?: string }> };
