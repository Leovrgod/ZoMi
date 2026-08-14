import { contextBridge, ipcRenderer as electronIpcRenderer } from "electron";
import type { ZomiApi } from "../shared/ipc";

function normalizeBridgeError(error: unknown): Error {
  const raw = error instanceof Error ? error.message : String(error);
  const message = raw
    .replace(/^Error invoking remote method '[^']+':\s*/i, "")
    .replace(/^Error:\s*/i, "")
    .trim();
  return new Error((message || "ZoMi request failed").slice(0, 4_000));
}

const ipcRenderer = {
  invoke: <T>(channel: string, ...args: unknown[]): Promise<T> => electronIpcRenderer.invoke(channel, ...args).catch((error: unknown) => { throw normalizeBridgeError(error); }),
  on: electronIpcRenderer.on.bind(electronIpcRenderer),
  removeListener: electronIpcRenderer.removeListener.bind(electronIpcRenderer),
};

const api: ZomiApi = {
  app: {
    snapshot: () => ipcRenderer.invoke("app:snapshot"),
    locations: () => ipcRenderer.invoke("app:locations"),
    updateSettings: (settings) => ipcRenderer.invoke("app:update-settings", settings),
    chooseProject: () => ipcRenderer.invoke("app:choose-project"),
    addProject: (path) => ipcRenderer.invoke("app:add-project", path),
  },
  projects: {
    createThread: (projectId, title, options) => ipcRenderer.invoke("project:create-thread", projectId, title, options),
    renameThread: (threadId, title) => ipcRenderer.invoke("project:rename-thread", threadId, title),
    archiveThread: (threadId) => ipcRenderer.invoke("project:archive-thread", threadId),
    unarchiveThread: (threadId) => ipcRenderer.invoke("project:unarchive-thread", threadId),
    deleteThread: (threadId) => ipcRenderer.invoke("project:delete-thread", threadId),
    forkThread: (threadId, messageId) => ipcRenderer.invoke("project:fork-thread", threadId, messageId),
    revertThread: (threadId, messageId) => ipcRenderer.invoke("project:revert-thread", threadId, messageId),
  },
  agent: {
    open: (threadId) => ipcRenderer.invoke("agent:open", threadId),
    prompt: (threadId, text, images) => ipcRenderer.invoke("agent:prompt", threadId, text, images),
    steer: (threadId, text, images) => ipcRenderer.invoke("agent:steer", threadId, text, images),
    abort: (threadId) => ipcRenderer.invoke("agent:abort", threadId),
    compact: (threadId, instructions) => ipcRenderer.invoke("agent:compact", threadId, instructions),
    listModels: () => ipcRenderer.invoke("agent:list-models"),
    listAuth: () => ipcRenderer.invoke("agent:list-auth"),
    setApiKey: (provider, apiKey) => ipcRenderer.invoke("agent:set-api-key", provider, apiKey),
    removeAuth: (provider) => ipcRenderer.invoke("agent:remove-auth", provider),
    setPlanMode: (threadId, enabled) => ipcRenderer.invoke("agent:set-plan-mode", threadId, enabled),
    setModel: (threadId, provider, modelId) => ipcRenderer.invoke("agent:set-model", threadId, provider, modelId),
    setThinkingLevel: (threadId, level) => ipcRenderer.invoke("agent:set-thinking-level", threadId, level),
  },
  auth: {
    login: (provider, type, flowId) => ipcRenderer.invoke("auth:login", provider, type, flowId),
    respond: (requestId, value) => ipcRenderer.invoke("auth:respond", requestId, value),
  },
  permissions: {
    resolve: (requestId, approved, scope) => ipcRenderer.invoke("permission:resolve", requestId, approved, scope),
    cancel: (requestId) => ipcRenderer.invoke("permission:cancel", requestId),
  },
  goals: {
    get: (threadId) => ipcRenderer.invoke("goal:get", threadId),
    create: (threadId, objective) => ipcRenderer.invoke("goal:create", threadId, objective),
    verify: (threadId, command, criterionIds) => ipcRenderer.invoke("goal:verify", threadId, command, criterionIds),
    dispatch: (threadId, action) => ipcRenderer.invoke("goal:dispatch", threadId, action),
  },
  files: {
    tree: (projectId, relativePath, threadId) => ipcRenderer.invoke("file:tree", projectId, relativePath, threadId),
    read: (projectId, relativePath, threadId) => ipcRenderer.invoke("file:read", projectId, relativePath, threadId),
    choose: (projectId, threadId) => ipcRenderer.invoke("file:choose", projectId, threadId),
    reveal: (projectId, relativePath, threadId) => ipcRenderer.invoke("file:reveal", projectId, relativePath, threadId),
    search: (projectId, query, threadId) => ipcRenderer.invoke("file:search", projectId, query, threadId),
    listPaths: (projectId, query, threadId) => ipcRenderer.invoke("file:list-paths", projectId, query, threadId),
  },
  git: {
    status: (projectId, threadId) => ipcRenderer.invoke("git:status", projectId, threadId),
    diff: (projectId, threadId) => ipcRenderer.invoke("git:diff", projectId, threadId),
    review: (projectId, threadId) => ipcRenderer.invoke("git:review", projectId, threadId),
    commit: (projectId, message, threadId) => ipcRenderer.invoke("git:commit", projectId, message, threadId),
  },
  terminal: {
    start: (projectId, threadId) => ipcRenderer.invoke("terminal:start", projectId, threadId),
    write: (projectId, sessionId, data) => ipcRenderer.invoke("terminal:write", projectId, sessionId, data),
    resize: (projectId, sessionId, cols, rows) => ipcRenderer.invoke("terminal:resize", projectId, sessionId, cols, rows),
    stop: (projectId, sessionId) => ipcRenderer.invoke("terminal:stop", projectId, sessionId),
  },
  mcp: {
    list: (projectId) => ipcRenderer.invoke("mcp:list", projectId),
    save: (config) => ipcRenderer.invoke("mcp:save", config),
    remove: (serverId) => ipcRenderer.invoke("mcp:remove", serverId),
    connect: (serverId, projectId) => ipcRenderer.invoke("mcp:connect", serverId, projectId),
    disconnect: (serverId) => ipcRenderer.invoke("mcp:disconnect", serverId),
    tools: (serverId, projectId) => ipcRenderer.invoke("mcp:tools", serverId, projectId),
  },
  webSearch: {
    getConfig: () => ipcRenderer.invoke("web-search:get-config"),
    save: (config) => ipcRenderer.invoke("web-search:save", config),
    remove: () => ipcRenderer.invoke("web-search:remove"),
  },
  preview: {
    open: (url) => ipcRenderer.invoke("preview:open", url),
    setBounds: (bounds) => ipcRenderer.invoke("preview:set-bounds", bounds),
    back: () => ipcRenderer.invoke("preview:back"),
    forward: () => ipcRenderer.invoke("preview:forward"),
    reload: () => ipcRenderer.invoke("preview:reload"),
    openExternal: () => ipcRenderer.invoke("preview:open-external"),
    close: () => ipcRenderer.invoke("preview:close"),
  },
  events: {
    subscribe: (listener) => {
      const handler = (_event: Electron.IpcRendererEvent, payload: Parameters<typeof listener>[0]) => listener(payload);
      ipcRenderer.on("zomi:event", handler);
      return () => ipcRenderer.removeListener("zomi:event", handler);
    },
  },
};

contextBridge.exposeInMainWorld("zomi", api);
