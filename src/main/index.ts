import { app, BrowserWindow, dialog, ipcMain as electronIpcMain, shell, type IpcMainInvokeEvent } from "electron";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { z } from "zod";
import type { GoalDispatchAction } from "../shared/goal";
import type { AppSettings, PermissionScope, PiThinkingLevel } from "../shared/domain";
import type { McpServerInput } from "../shared/mcp";
import type { WebSearchInput } from "../shared/web-search";
import type { PreviewBounds } from "../shared/preview";
import { redactSensitiveText } from "../shared/pi-events";
import { isAllowedPreviewUrl } from "../shared/preview";
import { isAllowedRendererNavigation } from "./navigation-policy";
import { isAuthorizedRendererIpc } from "./ipc-policy";
import { PreviewService } from "./services/preview-service";
import { AppRuntime } from "./app-runtime";

const __dirname = dirname(fileURLToPath(import.meta.url));
let mainWindow: BrowserWindow | undefined;
let runtime: AppRuntime | undefined;
let preview: PreviewService | undefined;
let quitting = false;

const idSchema = z.string().min(1).max(200);
const textSchema = z.string().min(1).max(100_000);
const promptTextSchema = z.string().min(1).max(20_000_000);
const settingsSchema = z.object({
  language: z.enum(["en-US", "zh-CN"]),
  theme: z.enum(["system", "light", "dark"]),
  defaultPermissionProfile: z.enum(["read-only", "agent", "full-access"]),
  defaultProvider: z.string().max(200).optional(),
  defaultModel: z.string().max(300).optional(),
});
const goalCriterionSchema = z.object({
  id: idSchema,
  description: z.string().min(1).max(5_000),
  required: z.boolean(),
  status: z.enum(["pending", "satisfied", "failed"]),
  evidence: z.array(z.string().max(10_000)).max(100),
});
const goalTaskSchema = z.object({
  id: idSchema,
  description: z.string().min(1).max(5_000),
  status: z.enum(["pending", "in-progress", "completed", "blocked"]),
  evidence: z.array(z.string().max(10_000)).max(100),
});
const goalActionSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("start"), objective: textSchema, criteria: z.array(goalCriterionSchema).min(1).max(100).optional(), tasks: z.array(goalTaskSchema).max(100).optional() }),
  z.object({ type: z.literal("edit"), objective: textSchema.optional(), criteria: z.array(goalCriterionSchema).min(1).max(100).optional(), tasks: z.array(goalTaskSchema).max(100).optional() }),
  z.object({ type: z.literal("note"), kind: z.enum(["decision", "constraint", "boundary"]), text: z.string().min(1).max(2_000), rationale: z.string().max(2_000).optional() }),
  z.object({ type: z.literal("begin_verification") }),
  z.object({ type: z.literal("continue") }),
  z.object({ type: z.literal("pause"), reason: z.string().max(1_000).optional() }),
  z.object({ type: z.literal("resume") }),
  z.object({ type: z.literal("stop"), reason: z.string().max(1_000).optional() }),
]);
const imageSchema = z.object({
  type: z.literal("image"),
  data: z.string().min(1).max(12_000_000),
  mimeType: z.string().regex(/^image\/[A-Za-z0-9.+-]+$/).max(100),
});
const thinkingLevelSchema = z.enum(["off", "minimal", "low", "medium", "high", "xhigh", "max"]);

function getRuntime(): AppRuntime {
  if (!runtime) throw new Error("ZoMi runtime is not ready");
  return runtime;
}

function getPreview(): PreviewService {
  if (!preview) throw new Error("Preview is not ready");
  return preview;
}

function sendToRenderer(payload: unknown): void {
  if (!mainWindow || mainWindow.isDestroyed() || mainWindow.webContents.isDestroyed()) return;
  mainWindow.webContents.send("zomi:event", payload);
}

function validate<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new Error(parsed.error.message);
  return parsed.data;
}

function registerIpc(): void {
  const handle = (channel: string, listener: (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown): void => {
    electronIpcMain.handle(channel, (event, ...args) => {
      if (!mainWindow || !isAuthorizedRendererIpc(event, mainWindow)) throw new Error("Unauthorized renderer IPC sender");
      return listener(event, ...args);
    });
  };
  const ipcMain = { handle };
  ipcMain.handle("app:snapshot", () => getRuntime().snapshot());
  ipcMain.handle("app:locations", () => getRuntime().locations());
  ipcMain.handle("app:update-settings", (_event, value: unknown) => getRuntime().updateSettings(validate(settingsSchema, value) as AppSettings));
  ipcMain.handle("app:add-project", (_event, path: unknown) => getRuntime().addProject(validate(z.string().min(1).max(4_000), path)));
  ipcMain.handle("app:choose-project", async () => {
    const options = { title: "Open Project", properties: ["openDirectory", "createDirectory"] as Array<"openDirectory" | "createDirectory"> };
    const result = mainWindow ? await dialog.showOpenDialog(mainWindow, options) : await dialog.showOpenDialog(options);
    if (result.canceled || result.filePaths.length === 0) return null;
    return getRuntime().addProject(result.filePaths[0]);
  });

  ipcMain.handle("project:create-thread", (_event, projectId: unknown, title: unknown, options: unknown) => {
    const validatedOptions = options === undefined ? undefined : validate(z.object({
      title: z.string().max(200).optional(),
      worktree: z.boolean().optional(),
      forkedFromThreadId: idSchema.optional(),
      forkContext: z.string().max(20_000).optional(),
    }), options);
    const validatedProjectId = validate(idSchema, projectId);
    const validatedTitle = title === undefined ? undefined : validate(z.string().max(200), title);
    if (validatedOptions?.worktree) return getRuntime().createWorktreeThread(validatedProjectId, validatedTitle, validatedOptions);
    return getRuntime().createThread(validatedProjectId, validatedTitle, validatedOptions);
  });
  ipcMain.handle("project:rename-thread", (_event, threadId: unknown, title: unknown) => getRuntime().renameThread(validate(idSchema, threadId), validate(z.string().max(200), title)));
  ipcMain.handle("project:archive-thread", async (_event, threadId: unknown) => getRuntime().archiveThread(validate(idSchema, threadId)));
  ipcMain.handle("project:unarchive-thread", (_event, threadId: unknown) => getRuntime().unarchiveThread(validate(idSchema, threadId)));
  ipcMain.handle("project:delete-thread", (_event, threadId: unknown) => getRuntime().deleteThread(validate(idSchema, threadId)));
  ipcMain.handle("project:fork-thread", (_event, threadId: unknown, messageId: unknown) => getRuntime().forkThread(validate(idSchema, threadId), messageId === undefined ? undefined : validate(idSchema, messageId)));
  ipcMain.handle("project:revert-thread", (_event, threadId: unknown, messageId: unknown) => getRuntime().revertThread(validate(idSchema, threadId), validate(idSchema, messageId)));

  ipcMain.handle("agent:open", async (_event, threadId: unknown) => getRuntime().openThread(validate(idSchema, threadId)));
  ipcMain.handle("agent:prompt", async (_event, threadId: unknown, text: unknown, images: unknown) => getRuntime().prompt(
    validate(idSchema, threadId),
    validate(promptTextSchema, text),
    images === undefined ? undefined : validate(z.array(imageSchema).max(4), images),
  ));
  ipcMain.handle("agent:steer", async (_event, threadId: unknown, text: unknown, images: unknown) => getRuntime().steer(
    validate(idSchema, threadId),
    validate(promptTextSchema, text),
    images === undefined ? undefined : validate(z.array(imageSchema).max(4), images),
  ));
  ipcMain.handle("agent:abort", async (_event, threadId: unknown) => getRuntime().abort(validate(idSchema, threadId)));
  ipcMain.handle("agent:compact", async (_event, threadId: unknown, instructions: unknown) => getRuntime().compact(validate(idSchema, threadId), instructions === undefined ? undefined : validate(z.string().max(10_000), instructions)));
  ipcMain.handle("agent:list-models", () => getRuntime().listModels());
  ipcMain.handle("agent:list-auth", () => getRuntime().listAuth());
  ipcMain.handle("agent:set-api-key", (_event, provider: unknown, apiKey: unknown) => getRuntime().setApiKey(validate(idSchema, provider), validate(z.string().min(1).max(20_000), apiKey)));
  ipcMain.handle("agent:remove-auth", (_event, provider: unknown) => getRuntime().removeAuth(validate(idSchema, provider)));
  ipcMain.handle("agent:set-plan-mode", (_event, threadId: unknown, enabled: unknown) => getRuntime().setPlanMode(validate(idSchema, threadId), validate(z.boolean(), enabled)));
  ipcMain.handle("agent:set-model", async (_event, threadId: unknown, provider: unknown, modelId: unknown) => getRuntime().setModel(validate(idSchema, threadId), validate(idSchema, provider), validate(idSchema, modelId)));
  ipcMain.handle("agent:set-thinking-level", async (_event, threadId: unknown, level: unknown) => getRuntime().setThinkingLevel(validate(idSchema, threadId), validate(thinkingLevelSchema, level) as PiThinkingLevel));
  ipcMain.handle("auth:login", async (_event, provider: unknown, type: unknown, flowId: unknown) => getRuntime().login(
    validate(idSchema, provider),
    validate(z.enum(["api_key", "oauth"]), type),
    validate(idSchema, flowId),
  ));
  ipcMain.handle("auth:respond", (_event, requestId: unknown, value: unknown) => getRuntime().respondAuthPrompt(validate(idSchema, requestId), value === null ? null : validate(z.string().max(20_000), value)));

  ipcMain.handle("permission:resolve", (_event, requestId: unknown, approved: unknown, scope: unknown) => {
    getRuntime().resolvePermission(
      validate(idSchema, requestId),
      validate(z.boolean(), approved),
      validate(z.enum(["once", "thread", "workspace"]), scope ?? "once") as PermissionScope,
    );
  });
  ipcMain.handle("permission:cancel", (_event, requestId: unknown) => {
    getRuntime().cancelPermission(validate(idSchema, requestId));
  });

  ipcMain.handle("goal:get", (_event, threadId: unknown) => getRuntime().getGoal(validate(idSchema, threadId)) ?? null);
  ipcMain.handle("goal:create", (_event, threadId: unknown, objective: unknown) => getRuntime().createGoal(validate(idSchema, threadId), validate(textSchema, objective)));
  ipcMain.handle("goal:verify", (_event, threadId: unknown, command: unknown, criterionIds: unknown) => getRuntime().verifyGoal(
    validate(idSchema, threadId),
    validate(z.string().min(1).max(2_000), command),
    criterionIds === undefined ? undefined : validate(z.array(idSchema).min(1).max(100), criterionIds),
  ));
  ipcMain.handle("goal:dispatch", (_event, threadId: unknown, action: unknown) => getRuntime().dispatchGoal(validate(idSchema, threadId), validate(goalActionSchema, action) as GoalDispatchAction));

  const optionalThreadId = (value: unknown): string | undefined => value === undefined ? undefined : validate(idSchema, value);
  const workspaceOf = (projectId: string, threadId?: string): string => getRuntime().workspaceFor(projectId, threadId);
  ipcMain.handle("file:tree", (_event, projectId: unknown, relativePath: unknown, threadId: unknown) => {
    const validatedProjectId = validate(idSchema, projectId);
    const validatedThreadId = optionalThreadId(threadId);
    const root = workspaceOf(validatedProjectId, validatedThreadId);
    return getRuntime().files.tree(root, relativePath === undefined ? "" : validate(z.string().max(2_000), relativePath), 3, () => workspaceOf(validatedProjectId, validatedThreadId));
  });
  ipcMain.handle("file:read", (_event, projectId: unknown, relativePath: unknown, threadId: unknown) => {
    const validatedProjectId = validate(idSchema, projectId);
    const validatedThreadId = optionalThreadId(threadId);
    const root = workspaceOf(validatedProjectId, validatedThreadId);
    return getRuntime().files.read(root, validate(z.string().min(1).max(2_000), relativePath), () => workspaceOf(validatedProjectId, validatedThreadId));
  });
  ipcMain.handle("file:choose", async (_event, projectId: unknown, threadId: unknown) => {
    const validatedProjectId = validate(idSchema, projectId);
    const validatedThreadId = optionalThreadId(threadId);
    const root = workspaceOf(validatedProjectId, validatedThreadId);
    const options = { title: "Attach File", defaultPath: root, properties: ["openFile"] as Array<"openFile"> };
    const result = mainWindow ? await dialog.showOpenDialog(mainWindow, options) : await dialog.showOpenDialog(options);
    if (result.canceled || result.filePaths.length === 0) return null;
    return getRuntime().files.readAbsolute(workspaceOf(validatedProjectId, validatedThreadId), result.filePaths[0], () => workspaceOf(validatedProjectId, validatedThreadId));
  });
  ipcMain.handle("file:reveal", (_event, projectId: unknown, relativePath: unknown, threadId: unknown) => getRuntime().revealFile(
    validate(idSchema, projectId),
    validate(z.string().min(1).max(2_000), relativePath),
    optionalThreadId(threadId),
  ));
  ipcMain.handle("file:search", (_event, projectId: unknown, query: unknown, threadId: unknown) => {
    const validatedProjectId = validate(idSchema, projectId);
    const validatedThreadId = optionalThreadId(threadId);
    const root = workspaceOf(validatedProjectId, validatedThreadId);
    return getRuntime().files.search(root, validate(z.string().min(1).max(500), query), () => workspaceOf(validatedProjectId, validatedThreadId));
  });
  ipcMain.handle("file:list-paths", (_event, projectId: unknown, query: unknown, threadId: unknown) => {
    const validatedProjectId = validate(idSchema, projectId);
    const validatedThreadId = optionalThreadId(threadId);
    const root = workspaceOf(validatedProjectId, validatedThreadId);
    return getRuntime().files.listPaths(root, validate(z.string().max(500), query), () => workspaceOf(validatedProjectId, validatedThreadId));
  });

  ipcMain.handle("git:status", (_event, projectId: unknown, threadId: unknown) => {
    const validatedProjectId = validate(idSchema, projectId);
    const validatedThreadId = optionalThreadId(threadId);
    return getRuntime().git.status(workspaceOf(validatedProjectId, validatedThreadId), () => workspaceOf(validatedProjectId, validatedThreadId));
  });
  ipcMain.handle("git:diff", (_event, projectId: unknown, threadId: unknown) => {
    const validatedProjectId = validate(idSchema, projectId);
    const validatedThreadId = optionalThreadId(threadId);
    return getRuntime().git.diff(workspaceOf(validatedProjectId, validatedThreadId), () => workspaceOf(validatedProjectId, validatedThreadId));
  });
  ipcMain.handle("git:review", (_event, projectId: unknown, threadId: unknown) => {
    const validatedProjectId = validate(idSchema, projectId);
    const validatedThreadId = optionalThreadId(threadId);
    return getRuntime().git.review(workspaceOf(validatedProjectId, validatedThreadId), () => workspaceOf(validatedProjectId, validatedThreadId));
  });
  ipcMain.handle("git:commit", (_event, projectId: unknown, message: unknown, threadId: unknown) => {
    const validatedProjectId = validate(idSchema, projectId);
    const validatedThreadId = optionalThreadId(threadId);
    return getRuntime().git.commit(workspaceOf(validatedProjectId, validatedThreadId), validate(z.string().min(1).max(1_000), message), () => workspaceOf(validatedProjectId, validatedThreadId));
  });
  ipcMain.handle("terminal:start", (_event, projectId: unknown, threadId: unknown) => {
    const validatedProjectId = validate(idSchema, projectId);
    const validatedThreadId = optionalThreadId(threadId);
    return getRuntime().terminal.start(
    validatedProjectId,
    workspaceOf(validatedProjectId, validatedThreadId),
    (sessionId, data) => sendToRenderer({ type: "terminal.output", projectId: validatedProjectId, sessionId, data }),
    (sessionId, exitCode) => sendToRenderer({ type: "terminal.exit", projectId: validatedProjectId, sessionId, exitCode }),
    () => workspaceOf(validatedProjectId, validatedThreadId),
    );
  });
  ipcMain.handle("terminal:write", (_event, projectId: unknown, sessionId: unknown, data: unknown) => {
    const validatedProjectId = validate(idSchema, projectId);
    getRuntime().projectPath(validatedProjectId);
    return getRuntime().terminal.write(validatedProjectId, validate(idSchema, sessionId), validate(z.string().max(50_000), data), () => getRuntime().projectPath(validatedProjectId));
  });
  ipcMain.handle("terminal:resize", (_event, projectId: unknown, sessionId: unknown, cols: unknown, rows: unknown) => {
    const validatedProjectId = validate(idSchema, projectId);
    getRuntime().projectPath(validatedProjectId);
    return getRuntime().terminal.resize(
      validatedProjectId,
      validate(idSchema, sessionId),
      validate(z.number().int().min(1).max(500), cols),
      validate(z.number().int().min(1).max(300), rows),
      () => getRuntime().projectPath(validatedProjectId),
    );
  });
  ipcMain.handle("terminal:stop", (_event, projectId: unknown, sessionId: unknown) => {
    const validatedProjectId = validate(idSchema, projectId);
    return getRuntime().terminal.stop(validatedProjectId, validate(idSchema, sessionId));
  });
  ipcMain.handle("mcp:list", (_event, projectId: unknown) => getRuntime().listMcp(projectId === undefined ? undefined : validate(idSchema, projectId)));
  ipcMain.handle("mcp:save", (_event, config: unknown) => getRuntime().saveMcp(validate(z.object({
    id: z.string().max(200).optional(),
    name: z.string().min(1).max(200),
    transport: z.enum(["stdio", "http"]),
    command: z.string().max(2_000).optional(),
    args: z.array(z.string().max(4_000)).max(50).optional(),
    url: z.string().url().max(4_000).optional(),
    cwd: z.string().max(4_000).optional(),
    env: z.record(z.string().max(200), z.string().max(20_000)).optional(),
    enabled: z.boolean(),
  }), config) as McpServerInput));
  ipcMain.handle("mcp:remove", (_event, serverId: unknown) => getRuntime().removeMcp(validate(idSchema, serverId)));
  ipcMain.handle("mcp:connect", (_event, serverId: unknown, projectId: unknown) => getRuntime().connectMcp(validate(idSchema, serverId), projectId === undefined ? undefined : validate(idSchema, projectId)));
  ipcMain.handle("mcp:disconnect", (_event, serverId: unknown) => getRuntime().disconnectMcp(validate(idSchema, serverId)));
  ipcMain.handle("mcp:tools", (_event, serverId: unknown, projectId: unknown) => getRuntime().listMcpTools(
    serverId === undefined ? undefined : validate(idSchema, serverId),
    projectId === undefined ? undefined : validate(idSchema, projectId),
  ));
  ipcMain.handle("web-search:get-config", () => getRuntime().getWebSearchConfig());
  ipcMain.handle("web-search:save", (_event, config: unknown) => getRuntime().saveWebSearch(validate(z.object({
    enabled: z.boolean(),
    provider: z.enum(["brave", "tavily"]),
    apiKey: z.string().min(1).max(20_000),
  }), config) as WebSearchInput));
  ipcMain.handle("web-search:remove", () => getRuntime().removeWebSearch());
  ipcMain.handle("preview:open", (_event, url: unknown) => getPreview().open(validate(z.string().url().max(4_000), url)));
  ipcMain.handle("preview:set-bounds", (_event, bounds: unknown) => getPreview().setBounds(validate(z.object({
    x: z.number().finite(), y: z.number().finite(), width: z.number().finite(), height: z.number().finite(),
  }), bounds) as PreviewBounds));
  ipcMain.handle("preview:back", () => getPreview().back());
  ipcMain.handle("preview:forward", () => getPreview().forward());
  ipcMain.handle("preview:reload", () => getPreview().reload());
  ipcMain.handle("preview:open-external", () => getPreview().openExternal());
  ipcMain.handle("preview:close", () => getPreview().close());
}

function createWindow(): void {
  const preload = join(__dirname, "../preload/index.cjs");
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 940,
    minWidth: 1024,
    minHeight: 680,
    backgroundColor: "#0b0d12",
    title: "ZoMi",
    webPreferences: {
      preload,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isAllowedPreviewUrl(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  mainWindow.webContents.on("will-navigate", (event, url) => {
    const rendererUrl = process.env.ELECTRON_RENDERER_URL;
    const appEntryUrl = pathToFileURL(join(__dirname, "../renderer/index.html")).toString();
    const allowed = isAllowedRendererNavigation(url, appEntryUrl, rendererUrl);
    if (!allowed) event.preventDefault();
  });
  mainWindow.webContents.on("did-start-loading", () => {
    runtime?.disposeUserTerminalsForRendererLifecycle();
  });
  mainWindow.webContents.on("render-process-gone", () => {
    runtime?.disposeUserTerminalsForRendererLifecycle();
  });
  const rendererUrl = process.env.ELECTRON_RENDERER_URL;
  if (rendererUrl) void mainWindow.loadURL(rendererUrl);
  else void mainWindow.loadFile(join(__dirname, "../renderer/index.html"));
  mainWindow.on("closed", () => {
    if (!quitting) void runtime?.pauseExecutingGoalsForWindowClose();
    preview?.dispose();
    preview = undefined;
    mainWindow = undefined;
  });
}

function createPreviewForMainWindow(): void {
  if (!mainWindow) return;
  preview?.dispose();
  preview = new PreviewService(mainWindow, sendToRenderer);
}

app.whenReady().then(() => {
  runtime = new AppRuntime(join(app.getPath("userData"), "zomi.sqlite"));
  registerIpc();
  runtime.subscribe(sendToRenderer);
  createWindow();
  createPreviewForMainWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
      createPreviewForMainWindow();
    }
  });
}).catch((error: unknown) => {
  dialog.showErrorBox("ZoMi could not start", redactSensitiveText(error instanceof Error ? error.message : String(error)));
  app.quit();
});

app.on("before-quit", (event) => {
  if (quitting) return;
  event.preventDefault();
  quitting = true;
  preview?.dispose();
  const activeRuntime = runtime;
  void (async () => {
    try {
      // Window-close safety does not run when Electron is quitting. Persist the
      // Goal pause before Pi sessions are disposed so Cmd+Q and OS shutdown
      // cannot leave durable Goals claiming unattended execution.
      await activeRuntime?.pauseExecutingGoalsForShutdown();
    } finally {
      // A cleanup failure must not leave SQLite or Pi sessions open while the
      // app is waiting to quit. The runtime owns its own redacted diagnostics.
      await activeRuntime?.dispose();
    }
  })().finally(() => app.quit());
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
