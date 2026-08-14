import Database from "better-sqlite3";
import { isPiThinkingLevel, normalizePiSessionUsage, type AppSettings, type GoalCheckpoint, type GoalState, type Project, type Thread, type ThreadCheckpoint, type ThreadStatus } from "../../shared/domain";

type ProjectRow = { id: string; name: string; path: string; created_at: string; updated_at: string };
type ThreadRow = {
  id: string; project_id: string; title: string; pi_session_file: string | null;
  selected_provider: string | null; selected_model: string | null; thinking_level: string | null;
  usage_json: string | null; worktree_path: string | null; worktree_branch: string | null;
  forked_from_thread_id: string | null; fork_context: string | null;
  status: ThreadStatus; created_at: string; updated_at: string;
};
type GoalRow = { id: string; thread_id: string; state_json: string };
const DEFAULT_APP_SETTINGS: AppSettings = { language: "en-US", theme: "system", defaultPermissionProfile: "agent" };
export interface StoredMcpServer {
  id: string;
  name: string;
  configJson: string;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export class AppDatabase {
  readonly db: Database.Database;

  constructor(path: string) {
    this.db = new Database(path);
    this.db.pragma("journal_mode = WAL");
    this.db.pragma("foreign_keys = ON");
    this.db.exec([
      "CREATE TABLE IF NOT EXISTS projects (",
      "  id TEXT PRIMARY KEY, name TEXT NOT NULL, path TEXT NOT NULL UNIQUE,",
      "  created_at TEXT NOT NULL, updated_at TEXT NOT NULL",
      ");",
      "CREATE TABLE IF NOT EXISTS threads (",
      "  id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,",
      "  title TEXT NOT NULL, pi_session_file TEXT, selected_provider TEXT, selected_model TEXT,",
      "  thinking_level TEXT, usage_json TEXT, status TEXT NOT NULL DEFAULT 'idle', created_at TEXT NOT NULL, updated_at TEXT NOT NULL",
      ");",
      "CREATE INDEX IF NOT EXISTS threads_project_idx ON threads(project_id, updated_at DESC);",
      "CREATE TABLE IF NOT EXISTS goals (",
      "  id TEXT PRIMARY KEY, thread_id TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE,",
      "  state_json TEXT NOT NULL, UNIQUE(thread_id)",
      ");",
      "CREATE TABLE IF NOT EXISTS goal_checkpoints (",
      "  id TEXT PRIMARY KEY, goal_id TEXT NOT NULL REFERENCES goals(id) ON DELETE CASCADE,",
      "  summary TEXT NOT NULL, status TEXT NOT NULL, evidence_json TEXT NOT NULL, created_at TEXT NOT NULL",
      ");",
      "CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value_json TEXT NOT NULL);",
      "CREATE TABLE IF NOT EXISTS permission_decisions (",
      "  id INTEGER PRIMARY KEY AUTOINCREMENT, scope TEXT NOT NULL, tool_name TEXT NOT NULL,",
      "  decision TEXT NOT NULL, created_at TEXT NOT NULL",
      ");",
      "CREATE TABLE IF NOT EXISTS mcp_servers (",
      "  id TEXT PRIMARY KEY, name TEXT NOT NULL, config_json TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 1,",
      "  created_at TEXT NOT NULL, updated_at TEXT NOT NULL",
      ");",
    ].join("\n"));
    this.ensureThreadUsageColumn();
    this.ensureThreadWorkspaceColumns();
    this.ensureThreadCheckpoints();
    this.ensureDefaultSettings();
  }

  private ensureThreadUsageColumn(): void {
    const columns = this.db.prepare("PRAGMA table_info(threads)").all() as Array<{ name?: string }>;
    if (!columns.some((column) => column.name === "usage_json")) this.db.exec("ALTER TABLE threads ADD COLUMN usage_json TEXT");
  }

  private ensureThreadWorkspaceColumns(): void {
    const columns = this.db.prepare("PRAGMA table_info(threads)").all() as Array<{ name?: string }>;
    const names = new Set(columns.map((column) => column.name));
    if (!names.has("worktree_path")) this.db.exec("ALTER TABLE threads ADD COLUMN worktree_path TEXT");
    if (!names.has("worktree_branch")) this.db.exec("ALTER TABLE threads ADD COLUMN worktree_branch TEXT");
    if (!names.has("forked_from_thread_id")) this.db.exec("ALTER TABLE threads ADD COLUMN forked_from_thread_id TEXT");
    if (!names.has("fork_context")) this.db.exec("ALTER TABLE threads ADD COLUMN fork_context TEXT");
  }

  private ensureThreadCheckpoints(): void {
    this.db.exec([
      "CREATE TABLE IF NOT EXISTS thread_checkpoints (",
      "  id TEXT PRIMARY KEY, thread_id TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE,",
      "  message_id TEXT NOT NULL, git_sha TEXT NOT NULL, created_at TEXT NOT NULL",
      ");",
      "CREATE INDEX IF NOT EXISTS thread_checkpoints_thread_idx ON thread_checkpoints(thread_id, created_at DESC);",
    ].join("\n"));
  }

  private ensureDefaultSettings(): void {
    const existing = this.db.prepare("SELECT key FROM settings WHERE key = ?").get("app") as { key: string } | undefined;
    if (!existing) this.db.prepare("INSERT INTO settings (key, value_json) VALUES (?, ?)").run("app", JSON.stringify(DEFAULT_APP_SETTINGS));
  }

  listProjects(): Project[] {
    return (this.db.prepare("SELECT * FROM projects ORDER BY updated_at DESC").all() as ProjectRow[]).map(toProject);
  }

  getProject(id: string): Project | undefined {
    const row = this.db.prepare("SELECT * FROM projects WHERE id = ?").get(id) as ProjectRow | undefined;
    return row ? toProject(row) : undefined;
  }

  getProjectByPath(path: string): Project | undefined {
    const row = this.db.prepare("SELECT * FROM projects WHERE path = ?").get(path) as ProjectRow | undefined;
    return row ? toProject(row) : undefined;
  }

  upsertProject(project: Project): Project {
    this.db.prepare([
      "INSERT INTO projects (id, name, path, created_at, updated_at) VALUES (@id, @name, @path, @createdAt, @updatedAt)",
      "ON CONFLICT(id) DO UPDATE SET name = excluded.name, path = excluded.path, updated_at = excluded.updated_at",
    ].join(" ")).run(project);
    return project;
  }

  listThreads(projectId?: string): Thread[] {
    const rows = projectId
      ? this.db.prepare("SELECT * FROM threads WHERE project_id = ? ORDER BY updated_at DESC").all(projectId)
      : this.db.prepare("SELECT * FROM threads ORDER BY updated_at DESC").all();
    return (rows as ThreadRow[]).map(toThread);
  }

  getThread(id: string): Thread | undefined {
    const row = this.db.prepare("SELECT * FROM threads WHERE id = ?").get(id) as ThreadRow | undefined;
    return row ? toThread(row) : undefined;
  }

  upsertThread(thread: Thread): Thread {
    this.db.prepare([
      "INSERT INTO threads (id, project_id, title, pi_session_file, selected_provider, selected_model, thinking_level, usage_json, worktree_path, worktree_branch, forked_from_thread_id, fork_context, status, created_at, updated_at)",
      "VALUES (@id, @projectId, @title, @piSessionFile, @selectedProvider, @selectedModel, @thinkingLevel, @usageJson, @worktreePath, @worktreeBranch, @forkedFromThreadId, @forkContext, @status, @createdAt, @updatedAt)",
      "ON CONFLICT(id) DO UPDATE SET title = excluded.title, pi_session_file = excluded.pi_session_file,",
      "selected_provider = excluded.selected_provider, selected_model = excluded.selected_model,",
      "thinking_level = excluded.thinking_level, usage_json = excluded.usage_json,",
      "worktree_path = excluded.worktree_path, worktree_branch = excluded.worktree_branch,",
      "forked_from_thread_id = excluded.forked_from_thread_id, fork_context = excluded.fork_context,",
      "status = excluded.status, updated_at = excluded.updated_at",
    ].join(" ")).run({
      id: thread.id, projectId: thread.projectId, title: thread.title, piSessionFile: thread.piSessionFile ?? null,
      selectedProvider: thread.selectedProvider ?? null, selectedModel: thread.selectedModel ?? null,
      thinkingLevel: thread.thinkingLevel ?? null, usageJson: thread.usage ? JSON.stringify(thread.usage) : null,
      worktreePath: thread.worktreePath ?? null, worktreeBranch: thread.worktreeBranch ?? null,
      forkedFromThreadId: thread.forkedFromThreadId ?? null, forkContext: thread.forkContext ?? null,
      status: thread.status, createdAt: thread.createdAt, updatedAt: thread.updatedAt,
    });
    return thread;
  }

  addThreadCheckpoint(checkpoint: ThreadCheckpoint): ThreadCheckpoint {
    this.db.prepare([
      "INSERT INTO thread_checkpoints (id, thread_id, message_id, git_sha, created_at)",
      "VALUES (@id, @threadId, @messageId, @gitSha, @createdAt)",
    ].join(" ")).run(checkpoint);
    return checkpoint;
  }

  latestThreadCheckpoint(threadId: string, messageId?: string): ThreadCheckpoint | undefined {
    const row = (messageId
      ? this.db.prepare("SELECT * FROM thread_checkpoints WHERE thread_id = ? AND message_id = ? ORDER BY created_at DESC LIMIT 1").get(threadId, messageId)
      : this.db.prepare("SELECT * FROM thread_checkpoints WHERE thread_id = ? ORDER BY created_at DESC LIMIT 1").get(threadId)
    ) as { id: string; thread_id: string; message_id: string; git_sha: string; created_at: string } | undefined;
    return row ? { id: row.id, threadId: row.thread_id, messageId: row.message_id, gitSha: row.git_sha, createdAt: row.created_at } : undefined;
  }

  deleteThread(id: string): void {
    this.db.prepare("DELETE FROM threads WHERE id = ?").run(id);
  }

  upsertGoal(goal: GoalState): GoalState {
    this.db.prepare([
      "INSERT INTO goals (id, thread_id, state_json) VALUES (@id, @threadId, @stateJson)",
      "ON CONFLICT(thread_id) DO UPDATE SET id = excluded.id, state_json = excluded.state_json",
    ].join(" ")).run({ id: goal.id, threadId: goal.threadId, stateJson: JSON.stringify(goal) });
    return goal;
  }

  getGoalByThread(threadId: string): GoalState | undefined {
    const row = this.db.prepare("SELECT * FROM goals WHERE thread_id = ?").get(threadId) as GoalRow | undefined;
    return row ? JSON.parse(row.state_json) as GoalState : undefined;
  }

  addGoalCheckpoint(checkpoint: GoalCheckpoint): void {
    this.db.prepare([
      "INSERT INTO goal_checkpoints (id, goal_id, summary, status, evidence_json, created_at)",
      "VALUES (@id, @goalId, @summary, @status, @evidenceJson, @createdAt)",
    ].join(" ")).run({
      id: checkpoint.id, goalId: checkpoint.goalId, summary: checkpoint.summary,
      status: checkpoint.status, evidenceJson: JSON.stringify(checkpoint.evidence), createdAt: checkpoint.createdAt,
    });
  }

  getSettings(): AppSettings {
    const row = this.db.prepare("SELECT value_json FROM settings WHERE key = ?").get("app") as { value_json: string };
    const value = JSON.parse(row.value_json) as Partial<AppSettings>;
    return {
      ...DEFAULT_APP_SETTINGS,
      ...value,
      language: value.language === "zh-CN" ? "zh-CN" : DEFAULT_APP_SETTINGS.language,
    };
  }

  updateSettings(settings: AppSettings): AppSettings {
    this.db.prepare("INSERT INTO settings (key, value_json) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json")
      .run("app", JSON.stringify(settings));
    return settings;
  }

  getJsonSetting(key: string): unknown {
    const row = this.db.prepare("SELECT value_json FROM settings WHERE key = ?").get(key) as { value_json: string } | undefined;
    return row ? JSON.parse(row.value_json) as unknown : undefined;
  }

  setJsonSetting(key: string, value: unknown): void {
    this.db.prepare("INSERT INTO settings (key, value_json) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json")
      .run(key, JSON.stringify(value));
  }

  deleteJsonSetting(key: string): void {
    this.db.prepare("DELETE FROM settings WHERE key = ?").run(key);
  }

  getPermissionDecision(scope: string, toolName: string): "allow" | "deny" | undefined {
    const row = this.db.prepare("SELECT decision FROM permission_decisions WHERE scope = ? AND tool_name = ? ORDER BY id DESC LIMIT 1").get(scope, toolName) as { decision?: string } | undefined;
    return row?.decision === "allow" || row?.decision === "deny" ? row.decision : undefined;
  }

  setPermissionDecision(scope: string, toolName: string, decision: "allow" | "deny"): void {
    this.db.prepare("INSERT INTO permission_decisions (scope, tool_name, decision, created_at) VALUES (?, ?, ?, ?)")
      .run(scope, toolName, decision, new Date().toISOString());
  }

  listMcpServers(): StoredMcpServer[] {
    const rows = this.db.prepare("SELECT * FROM mcp_servers ORDER BY name").all() as Array<{ id: string; name: string; config_json: string; enabled: number; created_at: string; updated_at: string }>;
    return rows.map((row) => ({ id: row.id, name: row.name, configJson: row.config_json, enabled: row.enabled === 1, createdAt: row.created_at, updatedAt: row.updated_at }));
  }

  getMcpServer(id: string): StoredMcpServer | undefined {
    const row = this.db.prepare("SELECT * FROM mcp_servers WHERE id = ?").get(id) as { id: string; name: string; config_json: string; enabled: number; created_at: string; updated_at: string } | undefined;
    return row ? { id: row.id, name: row.name, configJson: row.config_json, enabled: row.enabled === 1, createdAt: row.created_at, updatedAt: row.updated_at } : undefined;
  }

  upsertMcpServer(server: StoredMcpServer): StoredMcpServer {
    this.db.prepare([
      "INSERT INTO mcp_servers (id, name, config_json, enabled, created_at, updated_at)",
      "VALUES (@id, @name, @configJson, @enabled, @createdAt, @updatedAt)",
      "ON CONFLICT(id) DO UPDATE SET name = excluded.name, config_json = excluded.config_json, enabled = excluded.enabled, updated_at = excluded.updated_at",
    ].join(" ")).run({ ...server, enabled: server.enabled ? 1 : 0 });
    return server;
  }

  deleteMcpServer(id: string): void {
    this.db.prepare("DELETE FROM mcp_servers WHERE id = ?").run(id);
  }

  close(): void {
    this.db.close();
  }
}

function toProject(row: ProjectRow): Project {
  return { id: row.id, name: row.name, path: row.path, createdAt: row.created_at, updatedAt: row.updated_at };
}

function toThread(row: ThreadRow): Thread {
  let usage: Thread["usage"];
  if (row.usage_json) {
    try { usage = normalizePiSessionUsage(JSON.parse(row.usage_json)); } catch { usage = undefined; }
  }
  return {
    id: row.id, projectId: row.project_id, title: row.title, piSessionFile: row.pi_session_file ?? undefined,
    selectedProvider: row.selected_provider ?? undefined, selectedModel: row.selected_model ?? undefined,
    thinkingLevel: isPiThinkingLevel(row.thinking_level) ? row.thinking_level : undefined, usage,
    status: row.status, createdAt: row.created_at, updatedAt: row.updated_at,
    worktreePath: row.worktree_path ?? undefined,
    worktreeBranch: row.worktree_branch ?? undefined,
    forkedFromThreadId: row.forked_from_thread_id ?? undefined,
    forkContext: row.fork_context ?? undefined,
  };
}
