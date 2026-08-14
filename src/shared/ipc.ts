import type { AgentImage, AgentMessage, AppLocations, AppSettings, AppSnapshot, GoalState, PermissionScope, PiAuthInfo, PiContextInfo, PiModelInfo, PiSessionUsage, PiThinkingLevel, PiThinkingState, Project, Thread, ThreadCreateOptions, VerificationResult, ZomiEvent } from "./domain";
import type { GoalDispatchAction } from "./goal";
import type { FileContent, FileNode } from "./files";
import type { GitReview, GitStatus } from "./git";
import type { TerminalSession } from "./terminal";
import type { McpServerInput, McpServerSummary, McpToolInfo } from "./mcp";
import type { WebSearchInput, WebSearchSummary } from "./web-search";
import type { PreviewBounds } from "./preview";

export interface ZomiApi {
  app: {
    snapshot(): Promise<AppSnapshot>;
    locations(): Promise<AppLocations>;
    updateSettings(settings: AppSettings): Promise<AppSettings>;
    chooseProject(): Promise<Project | null>;
    addProject(path: string): Promise<Project>;
  };
  projects: {
    createThread(projectId: string, title?: string, options?: ThreadCreateOptions): Promise<Thread>;
    renameThread(threadId: string, title: string): Promise<Thread>;
    archiveThread(threadId: string): Promise<Thread>;
    unarchiveThread(threadId: string): Promise<Thread>;
    deleteThread(threadId: string): Promise<Thread>;
    forkThread(threadId: string, messageId?: string): Promise<Thread>;
    revertThread(threadId: string, messageId: string): Promise<Thread>;
  };
  agent: {
    open(threadId: string): Promise<{ sessionFile?: string; messages: AgentMessage[]; context: PiContextInfo; thinking: PiThinkingState; usage?: PiSessionUsage }>;
    prompt(threadId: string, text: string, images?: AgentImage[]): Promise<void>;
    steer(threadId: string, text: string, images?: AgentImage[]): Promise<void>;
    abort(threadId: string): Promise<void>;
    compact(threadId: string, instructions?: string): Promise<void>;
    listModels(): Promise<PiModelInfo[]>;
    listAuth(): Promise<PiAuthInfo[]>;
    setApiKey(provider: string, apiKey: string): Promise<void>;
    removeAuth(provider: string): Promise<void>;
    setPlanMode(threadId: string, enabled: boolean): Promise<void>;
    setModel(threadId: string, provider: string, modelId: string): Promise<PiThinkingState>;
    setThinkingLevel(threadId: string, level: PiThinkingLevel): Promise<PiThinkingState>;
  };
  auth: {
    login(provider: string, type: "api_key" | "oauth", flowId: string): Promise<void>;
    respond(requestId: string, value: string | null): Promise<void>;
  };
  permissions: {
    resolve(requestId: string, approved: boolean, scope?: PermissionScope): Promise<void>;
    cancel(requestId: string): Promise<void>;
  };
  goals: {
    get(threadId: string): Promise<GoalState | null>;
    create(threadId: string, objective: string): Promise<GoalState>;
    verify(threadId: string, command: string, criterionIds?: string[]): Promise<VerificationResult>;
    dispatch(threadId: string, action: GoalDispatchAction): Promise<GoalState>;
  };
  files: {
    tree(projectId: string, relativePath?: string, threadId?: string): Promise<FileNode[]>;
    read(projectId: string, relativePath: string, threadId?: string): Promise<FileContent>;
    choose(projectId: string, threadId?: string): Promise<FileContent | null>;
    reveal(projectId: string, relativePath: string, threadId?: string): Promise<void>;
    search(projectId: string, query: string, threadId?: string): Promise<Array<{ path: string; line: number; text: string }>>;
    listPaths(projectId: string, query: string, threadId?: string): Promise<string[]>;
  };
  git: {
    status(projectId: string, threadId?: string): Promise<GitStatus>;
    diff(projectId: string, threadId?: string): Promise<string>;
    review(projectId: string, threadId?: string): Promise<GitReview>;
    commit(projectId: string, message: string, threadId?: string): Promise<string>;
  };
  terminal: {
    start(projectId: string, threadId?: string): Promise<TerminalSession>;
    write(projectId: string, sessionId: string, data: string): Promise<void>;
    resize(projectId: string, sessionId: string, cols: number, rows: number): Promise<void>;
    stop(projectId: string, sessionId: string): Promise<void>;
  };
  mcp: {
    list(projectId?: string): Promise<McpServerSummary[]>;
    save(config: McpServerInput): Promise<McpServerSummary>;
    remove(serverId: string): Promise<void>;
    connect(serverId: string, projectId?: string): Promise<McpServerSummary>;
    disconnect(serverId: string): Promise<void>;
    tools(serverId?: string, projectId?: string): Promise<McpToolInfo[]>;
  };
  webSearch: {
    getConfig(): Promise<WebSearchSummary>;
    save(config: WebSearchInput): Promise<WebSearchSummary>;
    remove(): Promise<WebSearchSummary>;
  };
  preview: {
    open(url: string): Promise<void>;
    setBounds(bounds: PreviewBounds): Promise<void>;
    back(): Promise<void>;
    forward(): Promise<void>;
    reload(): Promise<void>;
    openExternal(): Promise<void>;
    close(): Promise<void>;
  };
  events: {
    subscribe(listener: (event: ZomiEvent) => void): () => void;
  };
}
