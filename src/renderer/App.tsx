import { useCallback, useEffect, useMemo, useRef, useState, type JSX, type PointerEvent as ReactPointerEvent, type ReactNode, type SetStateAction } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import hljs from "highlight.js";
import { ArrowLeft, ArrowRight, ArrowUp, AtSign, ChevronDown, ChevronRight, CircleDot, CornerDownRight, ExternalLink, File, Files, FolderOpen, GitCompare, ImagePlus, Paperclip, Pencil, Plug, Plus, RefreshCw, Settings, Slash, Square, SquareTerminal, Target, Trash2, X } from "lucide-react";
import type { AgentImage, AppLocations, AppSettings, AppSnapshot, AgentMessage, GoalState, PermissionScope, PiContextInfo, PiModelInfo, PiSessionUsage, PiThinkingLevel, PiThinkingState, Project, Thread, ZomiEvent } from "../shared/domain";
import { goalProgressPercent, type GoalDispatchAction, type GoalNoteKind } from "../shared/goal";
import type { FileContent, FileNode } from "../shared/files";
import type { GitStatus } from "../shared/git";
import { parseMcpArguments, parseMcpEnvironment, type McpServerInput, type McpServerSummary, type McpToolInfo } from "../shared/mcp";
import type { WebSearchSummary } from "../shared/web-search";
import { findLocalPreviewUrl, isAllowedPreviewUrl } from "../shared/preview";
import { parseSlashCommand, SLASH_COMMANDS } from "../shared/slash-commands";
import { findPiModel } from "../shared/model-selection";
import { addFileContexts, appendFileContexts } from "../shared/file-context";
import { compactionDisplayState } from "../shared/compaction";
import { mergeMessageHistory } from "../shared/message-history";

type PanelName = "preview" | "diff" | "files" | "terminal" | "goal" | "mcp" | "settings";
type ComposerImage = AgentImage & { id: string; name: string; preview: string };

const EMPTY_SNAPSHOT: AppSnapshot = {
  projects: [],
  threads: [],
  settings: { theme: "system", defaultPermissionProfile: "agent" },
};

const shortcutModifier = typeof navigator !== "undefined" && /Mac|iPhone|iPad/i.test(navigator.platform) ? "⌘" : "Ctrl";

function imageDataUrl(image: AgentImage): string {
  return "data:" + image.mimeType + ";base64," + image.data;
}

function goalExecutionPrompt(objective: string): string {
  return "Goal Mode objective: " + objective + "\n\nWork on this objective in the active workspace. Inspect first, make only the changes needed, and use the available tools. At the end of this execution pass, report the exact files changed, commands run, outputs, remaining risks, and any blocker. Do not claim completion without explicit verification evidence; ZoMi will move the local Goal Ledger to Verify when this pass settles.";
}

function readImage(file: File): Promise<ComposerImage> {
  if (!file.type.startsWith("image/")) return Promise.reject(new Error(file.name + " is not an image"));
  if (file.size > 8_000_000) return Promise.reject(new Error(file.name + " is larger than the 8 MB attachment limit"));
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error ?? new Error("Could not read image attachment"));
    reader.onload = () => {
      const dataUrl = typeof reader.result === "string" ? reader.result : "";
      const separator = dataUrl.indexOf(",");
      if (separator < 0) return reject(new Error("Image attachment has an invalid data URL"));
      resolve({ id: crypto.randomUUID(), name: file.name, preview: dataUrl, type: "image", data: dataUrl.slice(separator + 1), mimeType: file.type });
    };
    reader.readAsDataURL(file);
  });
}

function upsertMessage(messages: AgentMessage[], next: AgentMessage): AgentMessage[] {
  const index = messages.findIndex((message) => message.id === next.id);
  if (index < 0) return [...messages, next];
  const copy = [...messages];
  copy[index] = { ...copy[index], ...next };
  return copy;
}

function appendDelta(messages: AgentMessage[], id: string, delta: string, thinking = false): AgentMessage[] {
  const existing = messages.find((message) => message.id === id);
  if (existing) {
    return messages.map((message) => message.id === id ? { ...message, text: message.text + delta, thinking: thinking || message.thinking, streaming: true } : message);
  }
  return [...messages, { id, role: "assistant", text: delta, thinking, streaming: true, createdAt: new Date().toISOString() }];
}

function formatModel(model: PiModelInfo): string {
  return model.provider + " / " + model.name;
}

function formatModelOption(model: PiModelInfo): string {
  return formatModel(model) + " · " + (model.input.includes("image") ? "image" : "text") + (model.authConfigured ? "" : " · auth needed");
}

function compactCount(value: number): string {
  if (value < 1_000) return String(value);
  if (value < 1_000_000) return (value / 1_000).toFixed(value < 10_000 ? 1 : 0).replace(/\.0$/, "") + "k";
  return (value / 1_000_000).toFixed(value < 10_000_000 ? 1 : 0).replace(/\.0$/, "") + "m";
}

function usageLabel(usage: PiSessionUsage): string {
  const context = usage.contextUsage?.percent;
  return (context === null || context === undefined ? "Context —" : "Context " + Math.round(context) + "%") + " · " + compactCount(usage.tokens.total) + " tok";
}

function usageTitle(usage: PiSessionUsage): string {
  const context = usage.contextUsage;
  const contextText = context
    ? (context.tokens === null ? "Context estimate unavailable" : compactCount(context.tokens) + " / " + compactCount(context.contextWindow) + " context tokens")
    : "Context estimate unavailable";
  return contextText + " · " + compactCount(usage.tokens.total) + " total tokens · " + usage.userMessages + " user · " + usage.assistantMessages + " assistant · " + usage.toolCalls + " tool calls";
}

function gitStatusLabel(file: GitStatus["files"][number]): string {
  if (file.index === "?" && file.worktree === "?") return "untracked";
  const labels: string[] = [];
  if (file.index !== " ") labels.push("staged " + gitStatusCodeLabel(file.index));
  if (file.worktree !== " ") labels.push("unstaged " + gitStatusCodeLabel(file.worktree));
  return labels.join(" · ") || "unchanged";
}

function gitStatusCodeLabel(code: string): string {
  return ({ A: "added", C: "copied", D: "deleted", M: "modified", R: "renamed", T: "type changed", U: "conflict", "?": "untracked", "!": "ignored" } as Record<string, string>)[code] ?? "changed";
}

function modelOptionValue(provider: string, modelId: string): string {
  return JSON.stringify([provider, modelId]);
}

function parseModelOptionValue(value: string): { provider: string; modelId: string } | undefined {
  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed) || parsed.length !== 2 || typeof parsed[0] !== "string" || typeof parsed[1] !== "string") return undefined;
    return { provider: parsed[0], modelId: parsed[1] };
  } catch {
    return undefined;
  }
}

function filterFileTree(nodes: FileNode[], query: string): FileNode[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return nodes;
  return nodes.flatMap((node) => {
    const matches = node.name.toLowerCase().includes(needle);
    if (node.kind === "file") return matches ? [node] : [];
    const children = filterFileTree(node.children ?? [], needle);
    return matches || children.length > 0 ? [{ ...node, children }] : [];
  });
}

function App(): JSX.Element {
  const [snapshot, setSnapshot] = useState<AppSnapshot>(EMPTY_SNAPSHOT);
  const [locations, setLocations] = useState<AppLocations>();
  const [activeProjectId, setActiveProjectId] = useState<string>();
  const [activeThreadId, setActiveThreadId] = useState<string>();
  const [messages, setMessages] = useState<AgentMessage[]>([]);
  const [models, setModels] = useState<PiModelInfo[]>([]);
  const [auth, setAuth] = useState<Array<{ providerId: string; type: "api_key" | "oauth" }>>([]);
  const [webSearch, setWebSearch] = useState<WebSearchSummary>({ enabled: false, configured: false });
  const [panel, setPanel] = useState<PanelName>();
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [images, setImages] = useState<ComposerImage[]>([]);
  const [files, setFiles] = useState<FileContent[]>([]);
  const [error, setError] = useState<string>();
  const [pendingPermission, setPendingPermission] = useState<Extract<ZomiEvent, { type: "permission.requested" }>>();
  const [authPrompt, setAuthPrompt] = useState<Extract<ZomiEvent, { type: "auth.prompt.requested" }>>();
  const [authInfo, setAuthInfo] = useState<Extract<ZomiEvent, { type: "auth.info" }>>();
  const [archiveRequest, setArchiveRequest] = useState<Thread>();
  const [deleteRequest, setDeleteRequest] = useState<Thread>();
  const [renameRequest, setRenameRequest] = useState<Thread>();
  const [goal, setGoal] = useState<GoalState>();
  const [planMode, setPlanMode] = useState(false);
  const [assistantBusy, setAssistantBusy] = useState(false);
  const [previewUrl, setPreviewUrl] = useState("http://localhost:3000");
  const [previewState, setPreviewState] = useState<Extract<ZomiEvent, { type: "preview.state" }>>({ type: "preview.state", state: "idle" });
  const [contextInfo, setContextInfo] = useState<PiContextInfo>({ agentsFiles: [], skills: [] });
  const [thinking, setThinking] = useState<PiThinkingState>({ current: "off", available: ["off"] });
  const [sidebarWidth, setSidebarWidth] = useState(260);
  const [panelWidth, setPanelWidth] = useState(380);
  const selectionInitialized = useRef(false);
  const createThreadShortcut = useRef<() => Promise<boolean>>(() => Promise.resolve(false));
  const attachmentContext = useRef<{ projectId?: string; threadId?: string }>({});
  const composerRevision = useRef(0);
  const activeThreadIdRef = useRef<string | undefined>(undefined);
  const historyRequestRef = useRef(0);
  const agentStateRef = useRef(new Map<string, { running: boolean; compacting: boolean }>());
  const snapshotRef = useRef<AppSnapshot>(EMPTY_SNAPSHOT);
  const authLoginInFlight = useRef(false);
  const authProviderInFlight = useRef<string | undefined>(undefined);
  const authFlowIdInFlight = useRef<string | undefined>(undefined);

  activeThreadIdRef.current = activeThreadId;
  snapshotRef.current = snapshot;
  const updateAssistantBusy = useCallback((): void => {
    const state = activeThreadIdRef.current ? agentStateRef.current.get(activeThreadIdRef.current) : undefined;
    setAssistantBusy(Boolean(state?.running || state?.compacting));
  }, []);

  const setActiveThreadIdNow = useCallback((threadId?: string): void => {
    activeThreadIdRef.current = threadId;
    setActiveThreadId(threadId);
    updateAssistantBusy();
  }, [updateAssistantBusy]);

  const updateAgentState = useCallback((threadId: string, patch: Partial<{ running: boolean; compacting: boolean }>): void => {
    const previous = agentStateRef.current.get(threadId) ?? { running: false, compacting: false };
    agentStateRef.current.set(threadId, { ...previous, ...patch });
    if (activeThreadIdRef.current === threadId) updateAssistantBusy();
  }, [updateAssistantBusy]);

  const forgetAgentState = useCallback((threadId: string): void => {
    agentStateRef.current.delete(threadId);
    if (activeThreadIdRef.current === threadId) updateAssistantBusy();
  }, [updateAssistantBusy]);

  const activeProject = useMemo(() => snapshot.projects.find((project) => project.id === activeProjectId), [snapshot.projects, activeProjectId]);
  const threads = useMemo(() => snapshot.threads.filter((thread) => thread.projectId === activeProjectId && thread.status !== "archived"), [snapshot.threads, activeProjectId]);
  const archivedThreads = useMemo(() => snapshot.threads.filter((thread) => thread.projectId === activeProjectId && thread.status === "archived"), [snapshot.threads, activeProjectId]);
  const activeThread = useMemo(() => snapshot.threads.find((thread) => thread.id === activeThreadId), [snapshot.threads, activeThreadId]);
  const draft = activeThreadId ? drafts[activeThreadId] ?? "" : "";
  attachmentContext.current = { projectId: activeProjectId, threadId: activeThreadId };
  const selectedModel = useMemo(() => models.find((model) => {
    const provider = activeThread?.selectedProvider ?? snapshot.settings.defaultProvider;
    const modelId = activeThread?.selectedModel ?? snapshot.settings.defaultModel;
    return provider === model.provider && modelId === model.id;
  }), [models, activeThread?.selectedModel, activeThread?.selectedProvider, snapshot.settings.defaultModel, snapshot.settings.defaultProvider]);
  const imagesSupported = selectedModel?.input.includes("image") ?? false;
  const imageCapabilityLabel = selectedModel?.input.includes("image")
    ? "Image input enabled"
    : selectedModel
      ? "Text-only model · choose an image-capable model to attach images"
      : "Choose an image-capable model to enable image input";
  const imageCapabilitySummary = selectedModel?.input.includes("image")
    ? "Image input on"
    : selectedModel
      ? "Text-only · image input off"
      : "Image input unavailable";

  useEffect(() => {
    // Attachments are ephemeral composer state and must never follow a
    // selection change into a different Project or Thread.
    composerRevision.current += 1;
    setImages([]);
    setFiles([]);
  }, [activeProjectId, activeThreadId]);

  const changeDraft = useCallback((next: SetStateAction<string>): void => {
    composerRevision.current += 1;
    setDrafts((current) => {
      if (!activeThreadId) return current;
      const previous = current[activeThreadId] ?? "";
      const value = typeof next === "function" ? next(previous) : next;
      return value === previous && current[activeThreadId] === value ? current : { ...current, [activeThreadId]: value };
    });
  }, [activeThreadId]);

  const changeImages = useCallback((next: SetStateAction<ComposerImage[]>): void => {
    composerRevision.current += 1;
    setImages(next);
  }, []);

  const changeFiles = useCallback((next: SetStateAction<FileContent[]>): void => {
    composerRevision.current += 1;
    setFiles(next);
  }, []);

  const clearThreadPlanMode = useCallback((threadId?: string): void => {
    if (!threadId) return;
    void window.zomi.agent.setPlanMode(threadId, false).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : String(reason)));
  }, []);

  const refreshSnapshot = useCallback(async (): Promise<AppSnapshot> => {
    const next = await window.zomi.app.snapshot();
    setSnapshot(next);
    return next;
  }, []);

  const refreshAgentCatalog = useCallback(async (): Promise<void> => {
    const [nextModels, nextAuth] = await Promise.all([
      window.zomi.agent.listModels(),
      window.zomi.agent.listAuth(),
    ]);
    setModels(nextModels);
    setAuth(nextAuth);
  }, []);

  useEffect(() => {
    void refreshSnapshot().then((next) => {
      if (selectionInitialized.current) return;
      const availableThreads = next.threads.filter((thread) => thread.status !== "archived");
      const firstProject = next.projects.find((project) => availableThreads.some((thread) => thread.projectId === project.id)) ?? next.projects[0];
      const firstThread = firstProject ? availableThreads.find((thread) => thread.projectId === firstProject.id) : availableThreads[0];
      selectionInitialized.current = true;
      setActiveProjectId(firstProject?.id);
      setActiveThreadIdNow(firstThread?.id);
    }).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : String(reason)));
    void refreshAgentCatalog().catch((reason: unknown) => setError(reason instanceof Error ? reason.message : String(reason)));
    void window.zomi.webSearch.getConfig().then(setWebSearch).catch((reason: unknown) => {
      setWebSearch({ enabled: false, configured: false });
      setError(reason instanceof Error ? reason.message : String(reason));
    });
    void window.zomi.app.locations().then(setLocations).catch((reason: unknown) => {
      setLocations(undefined);
      setError(reason instanceof Error ? reason.message : String(reason));
    });
  }, [refreshAgentCatalog, refreshSnapshot, setActiveThreadIdNow]);

  useEffect(() => {
    const activeThreadIds = new Set(snapshot.threads.filter((thread) => thread.status !== "archived").map((thread) => thread.id));
    for (const threadId of agentStateRef.current.keys()) {
      if (!activeThreadIds.has(threadId)) agentStateRef.current.delete(threadId);
    }
    updateAssistantBusy();
  }, [snapshot.threads, updateAssistantBusy]);

  useEffect(() => {
    return window.zomi.events.subscribe((event) => {
      if (event.type === "permission.requested") {
        if (event.threadId !== activeThreadIdRef.current) {
          void window.zomi.permissions.cancel(event.requestId).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : String(reason)));
          return;
        }
        setPendingPermission(event);
        return;
      }
      if (event.type === "permission.resolved") {
        setPendingPermission((current) => current?.requestId === event.requestId ? undefined : current);
        if (event.threadId === activeThreadIdRef.current) {
          const outcomeText = event.outcome === "approved"
            ? `Permission approved for ${event.toolName}.`
            : event.outcome === "denied"
              ? `Permission denied for ${event.toolName}.`
              : `Permission cancelled for ${event.toolName}.`;
          setMessages((current) => [...current, { id: crypto.randomUUID(), role: "system", text: outcomeText, createdAt: new Date().toISOString(), isError: event.outcome === "denied" }]);
        }
        return;
      }
      if (event.type === "auth.prompt.requested") {
        if (!authLoginInFlight.current || authProviderInFlight.current !== event.providerId || authFlowIdInFlight.current !== event.flowId) return;
        setAuthPrompt(event);
        return;
      }
      if (event.type === "auth.prompt.resolved") {
        if (authFlowIdInFlight.current !== event.flowId) return;
        setAuthPrompt((current) => current?.requestId === event.requestId ? undefined : current);
        setAuthInfo(undefined);
        if (event.outcome === "expired") setError("Pi authentication prompt expired; start sign-in again.");
        return;
      }
      if (event.type === "auth.info") {
        if (!authLoginInFlight.current || authProviderInFlight.current !== event.providerId || authFlowIdInFlight.current !== event.flowId) return;
        setAuthInfo(event);
        return;
      }
      if (event.type === "preview.state") {
        setPreviewState(event);
        if (event.url) setPreviewUrl(event.url);
        return;
      }
      if (event.type === "agent.status" || event.type === "agent.compaction.started" || event.type === "agent.compaction.completed" || event.type === "agent.message.delta" || event.type === "agent.thinking.delta") {
        const thread = snapshotRef.current.threads.find((candidate) => candidate.id === event.threadId);
        if (thread?.status === "archived") forgetAgentState(event.threadId);
        else if (event.type === "agent.status") updateAgentState(event.threadId, { running: event.status === "running", ...(event.status === "error" ? { compacting: false } : {}) });
        else if (event.type === "agent.compaction.started") updateAgentState(event.threadId, { compacting: true });
        else if (event.type === "agent.compaction.completed") updateAgentState(event.threadId, { compacting: false });
        else updateAgentState(event.threadId, { running: true });
      }
      if ("threadId" in event && event.threadId !== activeThreadIdRef.current) return;
      switch (event.type) {
        case "agent.usage.updated":
          setSnapshot((current) => ({ ...current, threads: current.threads.map((thread) => thread.id === event.threadId ? { ...thread, usage: event.usage } : thread) }));
          break;
        case "agent.message.delta":
          setMessages((current) => appendDelta(current, event.messageId, event.delta));
          break;
        case "agent.thinking.delta":
          setMessages((current) => appendDelta(current, event.messageId, event.delta, true));
          break;
        case "agent.message.completed":
          setMessages((current) => upsertMessage(current, { ...event.message, streaming: false }));
          break;
        case "agent.thinking.level":
          setThinking(event.state);
          break;
        case "agent.compaction.started":
          setMessages((current) => [...current, { id: crypto.randomUUID(), role: "system", text: "Compacting context… Pi is preserving the conversation while ZoMi keeps durable Goal state in the local ledger.", createdAt: new Date().toISOString() }]);
          break;
        case "agent.compaction.completed":
          {
            const display = compactionDisplayState(event);
            setMessages((current) => [...current, { id: crypto.randomUUID(), role: "system", text: display.text, createdAt: new Date().toISOString(), isError: display.isError }]);
          }
          break;
        case "agent.tool.started":
          setMessages((current) => upsertMessage(current, {
            id: "tool-" + event.toolCallId,
            role: "tool",
            text: "",
            toolName: event.toolName,
            toolCallId: event.toolCallId,
            toolArgs: event.args,
            createdAt: new Date().toISOString(),
          }));
          break;
        case "agent.tool.updated":
          setMessages((current) => current.map((message) => message.toolCallId === event.toolCallId ? { ...message, toolResult: event.partialResult } : message));
          break;
        case "agent.tool.completed":
          setMessages((current) => current.map((message) => message.toolCallId === event.toolCallId ? { ...message, toolResult: event.result, isError: event.isError, permissionOutcome: event.permissionOutcome } : message));
          break;
        case "agent.status":
          setSnapshot((current) => ({ ...current, threads: current.threads.map((thread) => thread.id === event.threadId && thread.status !== "archived" ? { ...thread, status: event.status } : thread) }));
          break;
        case "goal.updated":
          setGoal(event.goal);
          break;
        default:
          break;
      }
    });
  }, [forgetAgentState, updateAgentState]);

  useEffect(() => {
    if (!pendingPermission || pendingPermission.threadId === activeThreadId) return;
    const requestId = pendingPermission.requestId;
    void window.zomi.permissions.cancel(requestId)
      .then(() => setPendingPermission((current) => current?.requestId === requestId ? undefined : current))
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : String(reason)));
  }, [activeThreadId, pendingPermission]);

  useEffect(() => {
    if (!activeThreadId) {
      historyRequestRef.current += 1;
      updateAssistantBusy();
      setMessages([]);
      setGoal(undefined);
      setContextInfo({ agentsFiles: [], skills: [] });
      setThinking({ current: "off", available: ["off"] });
      setPlanMode(false);
      return;
    }
    const requestId = ++historyRequestRef.current;
    updateAssistantBusy();
    setPlanMode(false);
    void window.zomi.agent.setPlanMode(activeThreadId, false).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : String(reason)));
    const threadId = activeThreadId;
    void window.zomi.agent.open(threadId).then(async (history) => {
      if (activeThreadIdRef.current !== threadId || historyRequestRef.current !== requestId) return;
      setContextInfo(history.context);
      setThinking(history.thinking);
      if (history.usage) setSnapshot((current) => ({ ...current, threads: current.threads.map((candidate) => candidate.id === threadId ? { ...candidate, usage: history.usage } : candidate) }));
      setMessages((current) => mergeMessageHistory(history.messages, current));
      // Opening a persisted Pi session may reconcile Thread model metadata
      // after a catalog/auth fallback. Refresh the renderer snapshot so the
      // Composer selector and sidebar observe the same durable Thread state.
      const latestSnapshot = await window.zomi.app.snapshot();
      if (activeThreadIdRef.current === threadId && historyRequestRef.current === requestId) setSnapshot(latestSnapshot);
    }).catch((reason: unknown) => {
      if (activeThreadIdRef.current === threadId && historyRequestRef.current === requestId) setError(reason instanceof Error ? reason.message : String(reason));
    });
    void window.zomi.goals.get(threadId).then((next) => {
      if (activeThreadIdRef.current === threadId && historyRequestRef.current === requestId) setGoal(next ?? undefined);
    }).catch((reason: unknown) => {
      if (activeThreadIdRef.current === threadId && historyRequestRef.current === requestId) {
        setError(reason instanceof Error ? reason.message : String(reason));
      }
    });
  }, [activeThreadId, updateAssistantBusy]);

  useEffect(() => {
    if (!activeProjectId) return;
    const projectThreads = snapshot.threads.filter((thread) => thread.projectId === activeProjectId && thread.status !== "archived");
    const activeThreadBelongsToProject = activeThreadId ? projectThreads.some((thread) => thread.id === activeThreadId) : false;
    if (activeThreadBelongsToProject) return;

    const nextThreadId = projectThreads[0]?.id;
    if (nextThreadId === activeThreadId) return;
    clearThreadPlanMode(activeThreadId);
    setActiveThreadIdNow(nextThreadId);
    setMessages([]);
    setGoal(undefined);
    setContextInfo({ agentsFiles: [], skills: [] });
    setPlanMode(false);
  }, [activeProjectId, activeThreadId, clearThreadPlanMode, setActiveThreadIdNow, snapshot.threads, updateAssistantBusy]);

  const openProject = async (): Promise<void> => {
    try {
      const project = await window.zomi.app.chooseProject();
      if (project) {
        const next = await refreshSnapshot();
        clearThreadPlanMode(activeThreadId);
        setActiveProjectId(project.id);
        const projectThread = next.threads.find((thread) => thread.projectId === project.id && thread.status !== "archived");
        if (projectThread) {
          setActiveThreadIdNow(projectThread.id);
          setPlanMode(false);
          setMessages([]);
        } else {
          const thread = await window.zomi.projects.createThread(project.id);
          setActiveThreadIdNow(thread.id);
          setPlanMode(false);
          setMessages([]);
          await refreshSnapshot();
        }
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  };

  const createThread = async (): Promise<boolean> => {
    if (!activeProject) return false;
    try {
      const thread = await window.zomi.projects.createThread(activeProject.id);
      clearThreadPlanMode(activeThreadId);
      setActiveThreadIdNow(thread.id);
      setPlanMode(false);
      setMessages([]);
      await refreshSnapshot();
      return true;
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
      return false;
    }
  };

  createThreadShortcut.current = createThread;

  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || event.isComposing || !event.altKey && !event.metaKey && !event.ctrlKey) return;
      if (event.altKey) return;
      if (event.key.toLowerCase() === "n") {
        event.preventDefault();
        void createThreadShortcut.current();
      } else if (event.key === ",") {
        event.preventDefault();
        setPanel("settings");
      }
    };
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, []);

  const send = async (mode: "prompt" | "steer" = "prompt"): Promise<void> => {
    const text = draft.trim();
    if ((!text && images.length === 0 && files.length === 0) || !activeThreadId) return;
    if (images.length > 0 && !imagesSupported) {
      setError("The selected Pi model does not advertise image input. Choose an image-capable model first.");
      return;
    }
    const pendingImages = images.map(({ id: _id, name: _name, preview: _preview, ...image }) => image);
    const pendingFiles = files;
    const previousDraft = draft;
    const previousImages = images;
    const previousFiles = files;
    const submissionThreadId = activeThreadId;
    const submissionRevision = composerRevision.current;
    const clearComposer = (): void => {
      composerRevision.current += 1;
      setDrafts((current) => {
        if (!submissionThreadId || current[submissionThreadId] === "") return current;
        return { ...current, [submissionThreadId]: "" };
      });
      setImages([]);
      setFiles([]);
    };
    const restoreComposer = (): void => {
      // Do not overwrite any input or attachment edit made while an
      // asynchronous Pi request was in flight, including an intentional clear.
      if (composerRevision.current !== submissionRevision) return;
      changeDraft(previousDraft);
      setImages(previousImages);
      setFiles(previousFiles);
    };
    let restoreOnError = true;
    const command = parseSlashCommand(text);
    try {
      if (mode === "steer" && command) throw new Error("Steer accepts a normal message, not a slash command");
      if (command) {
        if (pendingImages.length || pendingFiles.length) throw new Error("Attachments can be sent with a normal prompt, not with a slash command");
        if (command.command.name === "/settings") {
          clearComposer();
          setPanel("settings");
          return;
        }
        if (command.command.name === "/new") {
          if (!await createThread()) return;
          clearComposer();
          return;
        }
        if (command.command.name === "/compact") {
          await window.zomi.agent.compact(activeThreadId);
          clearComposer();
          return;
        }
        if (command.command.name === "/plan") {
          await window.zomi.agent.setPlanMode(activeThreadId, true);
          clearComposer();
          setPlanMode(true);
          setMessages((current) => [...current, { id: crypto.randomUUID(), role: "system", text: "Plan Mode enabled. Reads and safe inspection are allowed; mutations require an explicit switch back to Agent mode.", createdAt: new Date().toISOString() }]);
          return;
        }
        if (command.command.name === "/goal") {
          if (!command.argument) throw new Error("/goal needs an objective");
          const created = await window.zomi.goals.create(activeThreadId, command.argument);
          // The durable Goal now owns the objective. Keep a failed dispatch
          // from leaving a stale command in the composer that would create a
          // duplicate Goal on retry.
          restoreOnError = false;
          clearComposer();
          setGoal(created);
          const started = await window.zomi.goals.dispatch(activeThreadId, { type: "start", objective: command.argument } satisfies GoalDispatchAction);
          setGoal(started ?? created);
          await window.zomi.agent.setPlanMode(activeThreadId, false);
          setPlanMode(false);
          setPanel("goal");
          setMessages((current) => [...current, { id: crypto.randomUUID(), role: "system", text: "Goal started. Pi will work until the current execution pass ends, then ZoMi will pause in Verify for explicit evidence.", createdAt: new Date().toISOString() }]);
          await window.zomi.agent.prompt(activeThreadId, goalExecutionPrompt(command.argument));
          return;
        }
        if (command.command.name === "/model") {
          const candidate = findPiModel(models, command.argument);
          if (!candidate) throw new Error("Model not found. Use the selector to choose an available Pi model.");
          const nextThinking = await window.zomi.agent.setModel(activeThreadId, candidate.provider, candidate.id);
          setThinking(nextThinking);
          setContextInfo((current) => ({
            ...current,
            modelFallbackMessage: undefined,
            activeModel: { provider: candidate.provider, id: candidate.id },
          }));
          await refreshSnapshot();
          clearComposer();
          return;
        }
      }
      const userMessage = text || (pendingImages.length ? "Attached image" : "Attached file");
      const promptText = text || (pendingImages.length ? "Please inspect the attached image and describe what you find." : "Please inspect the attached file and describe what you find.");
      const requestText = planMode
        ? "Plan Mode is active. Do not mutate files, run destructive commands, or invoke mutating integrations. Return a structured plan with: understanding, proposed architecture/approach, affected files, implementation steps, verification strategy, and risks or open questions.\n\nUser request:\n" + promptText
        : promptText;
      const withMentions = activeProject
        ? await addFileContexts(requestText, (path) => window.zomi.files.read(activeProject.id, path))
        : requestText;
      const promptTextWithFiles = appendFileContexts(withMentions, pendingFiles);
      setMessages((current) => [...current, { id: crypto.randomUUID(), role: "user", text: userMessage, images: pendingImages, createdAt: new Date().toISOString() }]);
      clearComposer();
      if (mode === "steer") await window.zomi.agent.steer(activeThreadId, promptTextWithFiles, pendingImages);
      else await window.zomi.agent.prompt(activeThreadId, promptTextWithFiles, pendingImages);
    } catch (reason) {
      if (restoreOnError) restoreComposer();
      setError(reason instanceof Error ? reason.message : String(reason));
      setMessages((current) => [...current, { id: crypto.randomUUID(), role: "system", text: "Error: " + (reason instanceof Error ? reason.message : String(reason)), createdAt: new Date().toISOString(), isError: true }]);
    }
  };

  const selectModel = async (value: string): Promise<void> => {
    if (!activeThreadId || !value) return;
    const selected = parseModelOptionValue(value);
    if (!selected) return;
    try {
      const nextThinking = await window.zomi.agent.setModel(activeThreadId, selected.provider, selected.modelId);
      setThinking(nextThinking);
      setContextInfo((current) => ({
        ...current,
        modelFallbackMessage: undefined,
        activeModel: { provider: selected.provider, id: selected.modelId },
      }));
      await refreshSnapshot();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  };

  const selectThinkingLevel = async (level: PiThinkingLevel): Promise<void> => {
    if (!activeThreadId) return;
    try {
      setThinking(await window.zomi.agent.setThinkingLevel(activeThreadId, level));
      await refreshSnapshot();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  };

  const updateSettings = async (next: AppSettings): Promise<void> => {
    try {
      const settings = await window.zomi.app.updateSettings(next);
      setSnapshot((current) => ({ ...current, settings }));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  };

  const selectProject = (projectId: string): void => {
    clearThreadPlanMode(activeThreadId);
    setActiveProjectId(projectId);
    const nextThread = snapshot.threads.find((thread) => thread.projectId === projectId && thread.status !== "archived");
    setActiveThreadIdNow(nextThread?.id);
    setMessages([]);
    setGoal(undefined);
    setContextInfo({ agentsFiles: [], skills: [] });
    setPlanMode(false);
  };

  const activateThread = (threadId: string): void => {
    if (activeThreadId !== threadId) {
      clearThreadPlanMode(activeThreadId);
      setMessages([]);
      setGoal(undefined);
      setContextInfo({ agentsFiles: [], skills: [] });
    }
    clearThreadPlanMode(threadId);
    setActiveThreadIdNow(threadId);
    setPlanMode(false);
  };

  const archiveThread = async (thread: Thread): Promise<void> => {
    try {
      if (thread.id === activeThreadId) clearThreadPlanMode(thread.id);
      await window.zomi.projects.archiveThread(thread.id);
      forgetAgentState(thread.id);
      if (thread.id === activeThreadId) {
        const nextThread = snapshot.threads.find((candidate) => candidate.id !== thread.id && candidate.projectId === thread.projectId && candidate.status !== "archived");
        setActiveThreadIdNow(nextThread?.id);
        setMessages([]);
      }
      await refreshSnapshot();
      setArchiveRequest(undefined);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  };

  const renameThread = async (thread: Thread, title: string): Promise<void> => {
    try {
      await window.zomi.projects.renameThread(thread.id, title);
      setRenameRequest(undefined);
      await refreshSnapshot();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  };

  const restoreThread = async (thread: Thread): Promise<void> => {
    try {
      const restored = await window.zomi.projects.unarchiveThread(thread.id);
      const next = await refreshSnapshot();
      clearThreadPlanMode(activeThreadId);
      setActiveProjectId(restored.projectId);
      setActiveThreadIdNow(next.threads.some((candidate) => candidate.id === restored.id && candidate.status !== "archived") ? restored.id : undefined);
      setMessages([]);
      setGoal(undefined);
      setContextInfo({ agentsFiles: [], skills: [] });
      setPlanMode(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  };

  const deleteThread = async (thread: Thread): Promise<void> => {
    try {
      const wasActive = thread.id === activeThreadId;
      await window.zomi.projects.deleteThread(thread.id);
      if (wasActive) composerRevision.current += 1;
      forgetAgentState(thread.id);
      setDrafts((current) => {
        if (!(thread.id in current)) return current;
        const next = { ...current };
        delete next[thread.id];
        return next;
      });
      const next = await refreshSnapshot();
      setDeleteRequest(undefined);
      if (wasActive) {
        const nextThread = next.threads.find((candidate) => candidate.projectId === thread.projectId && candidate.status !== "archived");
        setActiveThreadIdNow(nextThread?.id);
        setMessages([]);
        setGoal(undefined);
        setContextInfo({ agentsFiles: [], skills: [] });
        setPlanMode(false);
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  };

  const loginWithPi = async (provider: string): Promise<void> => {
    if (authLoginInFlight.current) {
      setError("Pi authentication is already in progress.");
      return;
    }
    authLoginInFlight.current = true;
    authProviderInFlight.current = provider;
    const flowId = crypto.randomUUID();
    authFlowIdInFlight.current = flowId;
    setAuthInfo(undefined);
    try {
      await window.zomi.auth.login(provider, "oauth", flowId);
      setAuthPrompt(undefined);
      setAuthInfo(undefined);
      await refreshAgentCatalog();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
      setAuthPrompt(undefined);
      setAuthInfo(undefined);
    } finally {
      if (authFlowIdInFlight.current === flowId) {
        authProviderInFlight.current = undefined;
        authFlowIdInFlight.current = undefined;
        authLoginInFlight.current = false;
      }
    }
  };

  const resolvePermission = async (approved: boolean, scope: PermissionScope): Promise<void> => {
    const request = pendingPermission;
    if (!request) return;
    try {
      await window.zomi.permissions.resolve(request.requestId, approved, scope);
      setPendingPermission((current) => current?.requestId === request.requestId ? undefined : current);
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : String(reason);
      setError(message);
      throw reason instanceof Error ? reason : new Error(message);
    }
  };

  const cancelPermission = async (): Promise<void> => {
    const request = pendingPermission;
    if (!request) return;
    try {
      await window.zomi.permissions.cancel(request.requestId);
      setPendingPermission((current) => current?.requestId === request.requestId ? undefined : current);
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : String(reason);
      setError(message);
      throw reason instanceof Error ? reason : new Error(message);
    }
  };

  const respondAuthPrompt = async (value: string | null): Promise<void> => {
    const request = authPrompt;
    if (!request) return;
    try {
      await window.zomi.auth.respond(request.requestId, value);
      setAuthPrompt((current) => current?.requestId === request.requestId ? undefined : current);
      setAuthInfo(undefined);
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : String(reason);
      setError(message);
      throw reason instanceof Error ? reason : new Error(message);
    }
  };

  const togglePlanMode = async (): Promise<void> => {
    const next = !planMode;
    try {
      if (activeThreadId) await window.zomi.agent.setPlanMode(activeThreadId, next);
      setPlanMode(next);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  };

  const attachImages = async (files: FileList | null): Promise<void> => {
    if (!files) return;
    const projectId = activeProject?.id;
    const threadId = activeThreadId;
    try {
      const next = await Promise.all(Array.from(files).slice(0, 4 - images.length).map(readImage));
      if (attachmentContext.current.projectId !== projectId || attachmentContext.current.threadId !== threadId) return;
      changeImages((current) => [...current, ...next].slice(0, 4));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  };

  const attachFile = async (): Promise<void> => {
    if (!activeProject) return;
    const projectId = activeProject.id;
    const threadId = activeThreadId;
    try {
      const file = await window.zomi.files.choose(projectId);
      if (!file) return;
      if (attachmentContext.current.projectId !== projectId || attachmentContext.current.threadId !== threadId) return;
      changeFiles((current) => current.some((attached) => attached.path === file.path) ? current : [...current, file].slice(0, 4));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  };

  const runGoalVerification = async (command: string, criterionIds?: string[]): Promise<void> => {
    if (!activeThreadId) return;
    try {
      const result = await window.zomi.goals.verify(activeThreadId, command, criterionIds);
      setMessages((current) => [...current, {
        id: crypto.randomUUID(),
        role: "system",
        text: result.status === "passed" ? "Verification passed: " + (result.command ?? command) : "Verification " + result.status + ": " + (result.description ?? command),
        createdAt: new Date().toISOString(),
        isError: result.status === "failed",
      }]);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  };

  const dispatchGoalAction = async (action: GoalDispatchAction): Promise<void> => {
    if (!activeThreadId) return;
    try {
      const next = await window.zomi.goals.dispatch(activeThreadId, action);
      setGoal(next);
      if (action.type === "resume" || action.type === "continue") {
        await window.zomi.agent.prompt(activeThreadId, goalExecutionPrompt(next.objective));
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  };

  return (
    <div className={"app-shell theme-" + snapshot.settings.theme} style={{ gridTemplateColumns: sidebarWidth + "px minmax(0, 1fr) auto" }}>
      <Sidebar
        projects={snapshot.projects}
        threads={threads}
        archivedThreads={archivedThreads}
        activeProjectId={activeProjectId}
        activeThreadId={activeThreadId}
        onProject={selectProject}
        onThread={activateThread}
        onOpenProject={openProject}
        onNewThread={createThread}
        onSettings={() => setPanel("settings")}
        onArchive={(thread) => setArchiveRequest(thread)}
        onDelete={(thread) => setDeleteRequest(thread)}
        onRestore={restoreThread}
        width={sidebarWidth}
        onWidth={setSidebarWidth}
        onRename={(thread) => setRenameRequest(thread)}
      />
      <main className="conversation-shell">
        <header className="topbar">
          <div className="breadcrumb">
            <span className="eyebrow">WORKSPACE</span>
            <span className="crumb-title">{activeProject?.name ?? "No Project selected"}</span>
            {activeThread ? <span className="crumb-muted">/ {activeThread.title}</span> : null}
          </div>
          <div className="topbar-actions">
            {activeThread ? <span className={"status-pill " + (assistantBusy ? "is-running" : "")}>{assistantBusy ? "Working" : "Ready"}</span> : null}
            {activeThread?.usage ? <span className="status-pill usage-pill" title={usageTitle(activeThread.usage)} aria-label={usageTitle(activeThread.usage)}>{usageLabel(activeThread.usage)}</span> : null}
            {activeThread && (contextInfo.agentsFiles.length > 0 || contextInfo.skills.length > 0) ? <span className="status-pill">{contextInfo.agentsFiles.length} AGENTS · {contextInfo.skills.length} skills</span> : null}
            <button className="icon-button" aria-label="Open Settings" title="Open Settings" onClick={() => setPanel("settings")}><Settings size={15} strokeWidth={1.8} aria-hidden="true" /></button>
          </div>
        </header>
        {error ? <div className="error-banner" role="alert"><span>{error}</span><button onClick={() => setError(undefined)}>Dismiss</button></div> : null}
        {!activeProject ? (
          <Welcome onOpen={openProject} />
        ) : !activeThread ? (
          <EmptyThread onCreate={createThread} />
        ) : (
          <>
            <section className="message-list" aria-label="Agent conversation" aria-busy={assistantBusy}>
              {messages.length === 0 ? <ConversationWelcome project={activeProject} onGoal={() => changeDraft("/goal ")} onFile={() => changeDraft((current) => current + " @")} onPanels={() => setPanel("files")} /> : null}
              {messages.map((message) => <MessageRow key={message.id} message={message} onOpenPreview={(url) => { setPreviewUrl(url); setPanel("preview"); void window.zomi.preview.open(url).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : String(reason))); }} />)}
              {assistantBusy ? <div className="streaming-indicator"><span className="pulse-dot" /> Agent is working…</div> : null}
            </section>
            <Composer
              value={draft}
              onChange={changeDraft}
              onSend={() => void send()}
              onSteer={() => void send("steer")}
              onStop={() => {
                if (!activeThreadId) return;
                void window.zomi.agent.abort(activeThreadId).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : String(reason)));
              }}
              busy={assistantBusy}
              planMode={planMode}
              onTogglePlan={() => void togglePlanMode()}
              models={models}
              selectedModel={(activeThread.selectedProvider ?? snapshot.settings.defaultProvider) && (activeThread.selectedModel ?? snapshot.settings.defaultModel) ? modelOptionValue(activeThread.selectedProvider ?? snapshot.settings.defaultProvider ?? "", activeThread.selectedModel ?? snapshot.settings.defaultModel ?? "") : ""}
              onModel={(value) => void selectModel(value)}
              thinking={thinking}
              onThinking={(value) => void selectThinkingLevel(value)}
              images={images}
              files={files}
              imagesSupported={imagesSupported}
              imageCapabilityLabel={imageCapabilityLabel}
              imageCapabilitySummary={imageCapabilitySummary}
              onAttachImages={(files) => void attachImages(files)}
              onRemoveImage={(id) => changeImages((current) => current.filter((image) => image.id !== id))}
              onAttachFile={() => void attachFile()}
              onRemoveFile={(path) => changeFiles((current) => current.filter((file) => file.path !== path))}
            />
          </>
        )}
      </main>
      <RightRail panel={panel} onPanel={setPanel} panelWidth={panelWidth} onPanelWidth={setPanelWidth} previewUrl={previewUrl} onPreviewUrl={setPreviewUrl} onError={(message) => setError(message)}>
        {panel === "files" && activeProject ? <FilesPanel project={activeProject} /> : null}
        {panel === "diff" && activeProject ? <DiffPanel project={activeProject} /> : null}
        {panel === "terminal" && activeProject ? <TerminalPanel project={activeProject} /> : null}
        {panel === "goal" ? <GoalPanel goal={goal} onVerify={runGoalVerification} onDispatch={dispatchGoalAction} /> : null}
        {panel === "mcp" ? <McpPanel projectId={activeProjectId} /> : null}
        {panel === "preview" ? <PreviewPanel url={previewUrl} state={previewState} onError={(message) => setError(message)} /> : null}
        {panel === "settings" ? <SettingsPanel settings={snapshot.settings} locations={locations} models={models} auth={auth} webSearch={webSearch} contextInfo={contextInfo} onAuthChanged={() => void refreshAgentCatalog().catch((reason: unknown) => setError(reason instanceof Error ? reason.message : String(reason)))} onOAuth={(provider) => void loginWithPi(provider)} onWebSearchChanged={() => void window.zomi.webSearch.getConfig().then(setWebSearch).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : String(reason)))} onChange={(next) => void updateSettings(next)} onOpenMcp={() => setPanel("mcp")} onError={(message) => setError(message)} /> : null}
      </RightRail>
      {pendingPermission ? <PermissionDialog key={pendingPermission.requestId} request={pendingPermission} onCancel={cancelPermission} onResolve={resolvePermission} /> : null}
      {authPrompt ? <AuthDialog key={authPrompt.requestId} request={authPrompt} info={authInfo} onResolve={respondAuthPrompt} /> : null}
      {archiveRequest ? <ConfirmDialog title="Archive Thread" message={"Archive “" + archiveRequest.title + "”? Its local Pi session will remain recoverable."} confirmLabel="Archive" onCancel={() => setArchiveRequest(undefined)} onConfirm={() => archiveThread(archiveRequest)} /> : null}
      {deleteRequest ? <ConfirmDialog title="Delete Thread" message={"Delete “" + deleteRequest.title + "”? Its local Pi session will be moved to the system Trash and its ZoMi metadata will be removed."} confirmLabel="Delete Thread" onCancel={() => setDeleteRequest(undefined)} onConfirm={() => deleteThread(deleteRequest)} /> : null}
      {renameRequest ? <TextEntryDialog title="Rename Thread" label="Thread title" initialValue={renameRequest.title} onCancel={() => setRenameRequest(undefined)} onSubmit={(title) => renameThread(renameRequest, title)} /> : null}
    </div>
  );
}

function Sidebar(props: {
  projects: Project[];
  threads: Thread[];
  archivedThreads: Thread[];
  activeProjectId?: string;
  activeThreadId?: string;
  onProject: (id: string) => void;
  onThread: (id: string) => void;
  onOpenProject: () => void;
  onNewThread: () => void;
  onSettings: () => void;
  onArchive: (thread: Thread) => void;
  onDelete: (thread: Thread) => void;
  onRestore: (thread: Thread) => void;
  onRename: (thread: Thread) => void;
  width: number;
  onWidth: (width: number) => void;
}): JSX.Element {
  const clampWidth = (value: number): void => props.onWidth(Math.max(208, Math.min(360, Math.round(value))));
  const beginResize = (event: ReactPointerEvent<HTMLDivElement>): void => {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = props.width;
    const move = (moveEvent: PointerEvent): void => clampWidth(startWidth + moveEvent.clientX - startX);
    const end = (): void => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end, { once: true });
    window.addEventListener("pointercancel", end, { once: true });
  };
  return (
    <aside className="sidebar">
      <div
        className="sidebar-resizer"
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize sidebar"
        aria-valuemin={208}
        aria-valuemax={360}
        aria-valuenow={props.width}
        tabIndex={0}
        onPointerDown={beginResize}
        onKeyDown={(event) => {
          if (event.key === "ArrowRight") { event.preventDefault(); clampWidth(props.width + 24); }
          if (event.key === "ArrowLeft") { event.preventDefault(); clampWidth(props.width - 24); }
          if (event.key === "Home") { event.preventDefault(); clampWidth(208); }
          if (event.key === "End") { event.preventDefault(); clampWidth(360); }
        }}
      />
      <div className="brand"><span className="brand-mark">Z</span><span>ZoMi</span><span className="brand-beta">DESKTOP</span></div>
      <button className="new-thread-button" aria-label="New Thread" onClick={props.onNewThread} disabled={!props.activeProjectId} title={props.activeProjectId ? "Create a Thread in the active Project" : "Open a Project before creating a Thread"}><Plus className="ui-icon" size={15} strokeWidth={2} aria-hidden="true" /> New Thread <kbd aria-hidden="true">{shortcutModifier} N</kbd></button>
      <div className="sidebar-section">
        <div className="section-label"><span>PROJECTS</span><button className="tiny-button" aria-label="Open Project" title="Open Project" onClick={props.onOpenProject}><Plus size={14} strokeWidth={2} aria-hidden="true" /></button></div>
        {props.projects.length === 0 ? <p className="sidebar-empty">Open a local folder to begin.</p> : props.projects.map((project) => (
          <div className="project-group" key={project.id}>
              <button className={"project-row " + (project.id === props.activeProjectId ? "is-active" : "")} aria-label={"Open project " + project.name} onClick={() => props.onProject(project.id)}>
              <FolderOpen className="project-glyph" size={14} strokeWidth={1.8} aria-hidden="true" /><span className="truncate">{project.name}</span>
            </button>
            {project.id === props.activeProjectId ? props.threads.map((thread) => (
              <div key={thread.id} className={"thread-row " + (thread.id === props.activeThreadId ? "is-active" : "")} role="group">
                <button className="thread-select" aria-label={"Open " + thread.title} onClick={() => props.onThread(thread.id)} onDoubleClick={() => props.onRename(thread)}><span className={"thread-dot " + (thread.status === "running" ? "is-running" : "")} /> <span className="truncate">{thread.title}</span>{thread.status === "running" ? <span className="mini-spinner" /> : null}</button>
                <button className="thread-action thread-rename" aria-label={"Rename " + thread.title} title="Rename thread" onClick={(event) => { event.stopPropagation(); props.onRename(thread); }}><Pencil size={12} strokeWidth={1.8} aria-hidden="true" /></button>
                <button className="thread-action" aria-label={"Archive " + thread.title} title="Archive thread" onClick={(event) => { event.stopPropagation(); props.onArchive(thread); }}><X size={13} strokeWidth={1.8} aria-hidden="true" /></button>
                <button className="thread-action thread-delete" aria-label={"Delete " + thread.title} title="Delete thread" onClick={(event) => { event.stopPropagation(); props.onDelete(thread); }}><Trash2 size={12} strokeWidth={1.8} aria-hidden="true" /></button>
              </div>
            )) : null}
            {project.id === props.activeProjectId && props.archivedThreads.length > 0 ? <details className="archived-threads" open><summary>ARCHIVED · {props.archivedThreads.length}</summary>{props.archivedThreads.map((thread) => <div key={thread.id} className="archived-thread-row"><span className="thread-dot" /><span className="truncate">{thread.title}</span><button className="thread-restore" aria-label={"Restore " + thread.title} title="Restore thread" onClick={() => props.onRestore(thread)}>Restore</button><button className="thread-restore thread-delete" aria-label={"Delete " + thread.title} title="Delete thread" onClick={() => props.onDelete(thread)}><Trash2 size={12} strokeWidth={1.8} aria-hidden="true" /></button></div>)}</details> : null}
          </div>
        ))}
      </div>
      <div className="sidebar-footer">
        <button className="sidebar-link" onClick={props.onSettings}><Settings className="ui-icon" size={14} strokeWidth={1.8} aria-hidden="true" /> Settings <kbd>{shortcutModifier} ,</kbd></button>
        <div className="local-badge"><span className="online-dot" /> Local-first · no ZoMi cloud</div>
      </div>
    </aside>
  );
}

function Welcome({ onOpen }: { onOpen: () => void }): JSX.Element {
  return <div className="empty-state"><div className="empty-orbit">Z</div><h1>Build with a local agent.</h1><p>Choose a folder on this device to start a private ZoMi workspace.</p><button className="primary-button" onClick={onOpen}>Open Project</button><span className="empty-hint">Projects, sessions, credentials, and Goals stay on this computer.</span></div>;
}

function EmptyThread({ onCreate }: { onCreate: () => void }): JSX.Element {
  return <div className="empty-state compact"><div className="empty-icon"><Plus size={23} strokeWidth={1.8} aria-hidden="true" /></div><h2>Start a Thread</h2><p>This Project is ready. Create a conversation to work with Pi.</p><button className="primary-button" onClick={onCreate}>New Thread</button></div>;
}

function ConversationWelcome({ project, onGoal, onFile, onPanels }: { project: Project; onGoal: () => void; onFile: () => void; onPanels: () => void }): JSX.Element {
  return <div className="conversation-welcome"><div className="welcome-kicker">READY IN {project.name.toUpperCase()}</div><h1>What are we building?</h1><p>ZoMi connects this workspace to Pi. Ask for an explanation, a change, or a verification step.</p><div className="suggestion-grid"><button onClick={onGoal}><span>/goal</span> Make a durable plan</button><button onClick={onFile}><span>@file</span> Add file context in the composer</button><button onClick={onPanels}><span>FILES</span> Inspect the workspace</button></div></div>;
}

function MessageRow({ message, onOpenPreview }: { message: AgentMessage; onOpenPreview: (url: string) => void }): JSX.Element {
  if (message.role === "tool") {
    const localPreviewUrl = message.toolName === "bash" && !message.isError ? findLocalPreviewUrl(message.toolResult) : undefined;
    const hasToolResult = message.toolResult !== undefined;
    const permissionState = message.permissionOutcome === "denied" ? "Denied" : message.permissionOutcome === "cancelled" ? "Cancelled" : undefined;
    return <div className={"tool-card " + (message.isError ? "tool-error " : "") + (permissionState ? "tool-permission-" + message.permissionOutcome : "")}><div className="tool-card-header"><CornerDownRight className="tool-icon" size={14} strokeWidth={1.8} aria-hidden="true" /><strong>{message.toolName ?? "Tool"}</strong><span className="tool-state">{permissionState ?? (message.isError ? "Failed" : hasToolResult ? "Completed" : "Running")}</span></div>{localPreviewUrl ? <button className="preview-suggestion" onClick={() => onOpenPreview(localPreviewUrl)}>Open local Preview · {localPreviewUrl}</button> : null}<details><summary>Inspect call</summary><pre>{JSON.stringify(message.toolArgs, null, 2)}</pre>{hasToolResult ? <pre>{JSON.stringify(message.toolResult, null, 2)}</pre> : null}</details></div>;
  }
  if (message.role === "system") return <div role={message.isError ? "alert" : "status"} className={"system-message " + (message.isError ? "is-error" : "")}>{message.text}</div>;
  return <article className={"message-row message-" + message.role + (message.thinking ? " thinking-message" : "")}><div className="message-avatar">{message.role === "user" ? "You" : "Z"}</div><div className="message-body"><div className="message-meta">{message.role === "user" ? "You" : message.thinking ? "Reasoning" : "ZoMi"}</div>{message.images?.length ? <div className="message-images">{message.images.map((image, index) => <img key={image.mimeType + index} src={imageDataUrl(image)} alt="Attached image" />)}</div> : null}<div className="markdown"><ReactMarkdown remarkPlugins={[remarkGfm]} components={{ code: MarkdownCode, a: MarkdownLink }}>{message.text}</ReactMarkdown></div></div></article>;
}

function MarkdownLink({ href, children }: { href?: string; children?: ReactNode }): JSX.Element {
  const safeHref = href && /^https?:\/\//i.test(href) && isAllowedPreviewUrl(href) ? href : undefined;
  if (!safeHref) return <span>{children}</span>;
  return <a href={safeHref} target="_blank" rel="noreferrer">{children}</a>;
}

function MarkdownCode({ className, children, ...props }: { className?: string; children?: ReactNode }): JSX.Element {
  const language = className?.replace("language-", "");
  const source = String(children ?? "").replace(/\n$/, "");
  if (!language) return <code className={className} {...props}>{children}</code>;
  const highlighted = highlightSource(source, language);
  return <code className={className} dangerouslySetInnerHTML={{ __html: highlighted }} />;
}

function highlightSource(source: string, language?: string): string {
  if (!source) return "";
  if (language === "text") return escapeHtml(source);
  return language && hljs.getLanguage(language)
    ? hljs.highlight(source, { language }).value
    : hljs.highlightAuto(source).value;
}

function escapeHtml(source: string): string {
  return source.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

function useModalFocusTrap(dialogRef: { current: HTMLDivElement | null }): void {
  const previouslyFocusedRef = useRef<HTMLElement | null>(typeof document !== "undefined" && document.activeElement instanceof HTMLElement ? document.activeElement : null);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const previouslyFocused = previouslyFocusedRef.current;
    const getFocusable = (): HTMLElement[] => Array.from(dialog.querySelectorAll<HTMLElement>([
      "button:not([disabled])",
      "input:not([disabled])",
      "select:not([disabled])",
      "textarea:not([disabled])",
      "a[href]",
      '[tabindex]:not([tabindex="-1"])',
    ].join(","))).filter((element) => !element.hidden && element.getClientRects().length > 0);
    const focusFirst = (): void => {
      const first = getFocusable()[0];
      (first ?? dialog).focus({ preventScroll: true });
    };
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== "Tab") return;
      const focusable = getFocusable();
      if (!focusable.length) {
        event.preventDefault();
        dialog.focus({ preventScroll: true });
        return;
      }
      const current = document.activeElement;
      if (event.shiftKey && current === focusable[0]) {
        event.preventDefault();
        focusable[focusable.length - 1]?.focus({ preventScroll: true });
      } else if (!event.shiftKey && current === focusable[focusable.length - 1]) {
        event.preventDefault();
        focusable[0]?.focus({ preventScroll: true });
      }
    };
    const handleFocusIn = (event: FocusEvent): void => {
      if (event.target instanceof Node && !dialog.contains(event.target)) focusFirst();
    };
    focusFirst();
    dialog.addEventListener("keydown", handleKeyDown);
    document.addEventListener("focusin", handleFocusIn);
    return () => {
      dialog.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("focusin", handleFocusIn);
      if (previouslyFocused?.isConnected) previouslyFocused.focus({ preventScroll: true });
    };
  }, [dialogRef, previouslyFocusedRef]);
}

function Composer(props: { value: string; onChange: (value: string) => void; onSend: () => void; onSteer: () => void; onStop: () => void; busy: boolean; planMode: boolean; onTogglePlan: () => void; models: PiModelInfo[]; selectedModel: string; onModel: (value: string) => void; thinking: PiThinkingState; onThinking: (value: PiThinkingLevel) => void; images: ComposerImage[]; files: FileContent[]; imagesSupported: boolean; imageCapabilityLabel: string; imageCapabilitySummary: string; onAttachImages: (files: FileList | null) => void; onRemoveImage: (id: string) => void; onAttachFile: () => void; onRemoveFile: (path: string) => void }): JSX.Element {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const canSend = Boolean(props.value.trim() || props.images.length || props.files.length);
  const slashPrefix = props.value.trimStart();
  const commandSuggestions = slashPrefix.startsWith("/") && !/\s/.test(slashPrefix)
    ? SLASH_COMMANDS.filter((command) => command.name.startsWith(slashPrefix.toLowerCase()))
    : [];
  return (
    <div className={"composer-wrap " + (dragging ? "is-dragging" : "")} onDragOver={(event) => { if (!props.imagesSupported) return; event.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={(event) => { event.preventDefault(); setDragging(false); if (props.imagesSupported) props.onAttachImages(event.dataTransfer.files); }}>
      <div className="composer">
        {props.images.length ? <div className="composer-images">{props.images.map((image) => <div className="composer-image" key={image.id}><img src={image.preview} alt={image.name} /><span className="truncate">{image.name}</span><button onClick={() => props.onRemoveImage(image.id)} aria-label={"Remove " + image.name}><X size={13} strokeWidth={1.8} aria-hidden="true" /></button></div>)}</div> : null}
        {props.files.length ? <div className="composer-files">{props.files.map((file) => <div className="composer-file" key={file.path}><Paperclip size={13} strokeWidth={1.8} aria-hidden="true" /><span className="truncate" title={file.path}>{file.path}</span><button onClick={() => props.onRemoveFile(file.path)} aria-label={"Remove file " + file.path}><X size={13} strokeWidth={1.8} aria-hidden="true" /></button></div>)}</div> : null}
        <textarea aria-label="Message Pi" value={props.value} onChange={(event) => props.onChange(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) { event.preventDefault(); props.onSend(); } }} placeholder={props.planMode ? "Plan a change without editing files…" : props.busy ? "Queue a follow-up for Pi…" : "Ask ZoMi to inspect, change, or verify your project…"} rows={3} />
        {commandSuggestions.length ? <div className="slash-hints" role="listbox" aria-label="Slash commands">{commandSuggestions.map((command) => <button type="button" role="option" key={command.name} onClick={() => props.onChange(command.name + (command.requiresArgument ? " " : ""))}><strong>{command.name}</strong><span>{command.description}</span></button>)}</div> : null}
        <div className="composer-toolbar"><div className="composer-tools"><button className={"mode-chip " + (props.planMode ? "is-active" : "")} aria-pressed={props.planMode} onClick={props.onTogglePlan}>{props.planMode ? "Plan Mode" : "Agent Mode"}</button><select aria-label="Select model" value={props.selectedModel} onChange={(event) => props.onModel(event.target.value)}><option value="">Select model</option>{props.models.map((model) => <option key={model.provider + ":" + model.id} value={modelOptionValue(model.provider, model.id)}>{formatModelOption(model)}</option>)}</select><select aria-label="Thinking level" value={props.thinking.current} disabled={props.thinking.available.length < 2} onChange={(event) => props.onThinking(event.target.value as PiThinkingLevel)} title={props.thinking.available.length < 2 ? "The selected model does not expose multiple reasoning levels" : "Pi thinking level"}>{props.thinking.available.map((level) => <option key={level} value={level}>{level === "off" ? "Reasoning off" : "Reasoning " + level}</option>)}</select><button className="composer-icon" aria-label="Add @file context" onClick={() => props.onChange(props.value + " @")}><AtSign size={15} strokeWidth={1.8} aria-hidden="true" /></button><button className="composer-icon" aria-label="Attach file" title="Attach a workspace file" onClick={props.onAttachFile}><Paperclip size={15} strokeWidth={1.8} aria-hidden="true" /></button><button className="composer-icon" aria-label="Attach image" disabled={!props.imagesSupported} title={props.imagesSupported ? "Attach image" : props.imageCapabilityLabel} onClick={() => inputRef.current?.click()}><ImagePlus size={15} strokeWidth={1.8} aria-hidden="true" /></button><input ref={inputRef} type="file" accept="image/*" multiple hidden onChange={(event) => { props.onAttachImages(event.target.files); event.target.value = ""; }} /><button className="composer-icon" aria-label="Slash commands" onClick={() => props.onChange(props.value + "/")}><Slash size={15} strokeWidth={1.8} aria-hidden="true" /></button></div><div className="composer-submit"><span className="shortcut-hint">{shortcutModifier} ↵ to send</span>{props.busy ? <><button className="steer-button" onClick={props.onSteer} disabled={!canSend}>Steer</button><button className="queue-button" onClick={props.onSend} disabled={!canSend}>Queue</button><button className="stop-button" onClick={props.onStop}><Square size={13} strokeWidth={2} fill="currentColor" aria-hidden="true" /> Stop</button></> : <button className="send-button" aria-label="Send message" title="Send message" onClick={props.onSend} disabled={!canSend}><ArrowUp size={15} strokeWidth={2.2} aria-hidden="true" /></button>}</div></div>
      </div>
      <div className="composer-note"><span>Local agent · permissions before tools · follow-ups stay in Pi</span><span className={"composer-capability " + (props.imagesSupported ? "is-enabled" : "is-disabled")} title={props.imageCapabilityLabel}><ImagePlus size={11} strokeWidth={1.8} aria-hidden="true" /> {props.imageCapabilitySummary}</span></div>
    </div>
  );
}

function RightRail({ panel, onPanel, panelWidth, onPanelWidth, children, previewUrl, onPreviewUrl, onError }: { panel?: PanelName; onPanel: (panel?: PanelName) => void; panelWidth: number; onPanelWidth: (width: number) => void; children: ReactNode; previewUrl: string; onPreviewUrl: (url: string) => void; onError: (message: string) => void }): JSX.Element {
  const panelButtonRefs = useRef<Partial<Record<PanelName, HTMLButtonElement | null>>>({});
  const panelTriggerRef = useRef<HTMLElement | null>(null);
  const previousPanelRef = useRef<PanelName | undefined>(undefined);
  useEffect(() => {
    const previousPanel = previousPanelRef.current;
    if (!previousPanel && panel) {
      const activeElement = document.activeElement;
      panelTriggerRef.current = activeElement instanceof HTMLElement && activeElement !== document.body ? activeElement : null;
    }
    if (previousPanel && !panel) {
      const trigger = panelTriggerRef.current;
      const fallback = panelButtonRefs.current[previousPanel];
      const target = trigger?.isConnected ? trigger : fallback;
      target?.focus({ preventScroll: true });
      panelTriggerRef.current = null;
    }
    previousPanelRef.current = panel;
  }, [panel]);
  const buttons: Array<{ id: PanelName; label: string; icon: JSX.Element }> = [{ id: "preview", label: "Preview", icon: <CircleDot size={14} strokeWidth={1.8} aria-hidden="true" /> }, { id: "diff", label: "Diff", icon: <GitCompare size={14} strokeWidth={1.8} aria-hidden="true" /> }, { id: "files", label: "Files", icon: <Files size={14} strokeWidth={1.8} aria-hidden="true" /> }, { id: "terminal", label: "Terminal", icon: <SquareTerminal size={14} strokeWidth={1.8} aria-hidden="true" /> }, { id: "goal", label: "Goal", icon: <Target size={14} strokeWidth={1.8} aria-hidden="true" /> }, { id: "mcp", label: "MCP", icon: <Plug size={14} strokeWidth={1.8} aria-hidden="true" /> }];
  const panelTitles: Record<PanelName, string> = { preview: "Preview", diff: "Diff", files: "Files", terminal: "Terminal", goal: "Goal", mcp: "MCP", settings: "Settings" };
  const clampWidth = (value: number): void => onPanelWidth(Math.max(280, Math.min(640, Math.round(value))));
  const beginResize = (event: ReactPointerEvent<HTMLDivElement>): void => {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = panelWidth;
    const move = (moveEvent: PointerEvent): void => clampWidth(startWidth + startX - moveEvent.clientX);
    const end = (): void => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end, { once: true });
    window.addEventListener("pointercancel", end, { once: true });
  };
  return <div className="right-context"><aside className="panel-rail" aria-label="Context panels">{buttons.map((button) => <button ref={(element) => { panelButtonRefs.current[button.id] = element; }} key={button.id} className={"rail-button " + (panel === button.id ? "is-active" : "")} aria-label={button.label} aria-pressed={panel === button.id} title={button.label} onClick={() => onPanel(panel === button.id ? undefined : button.id)}><span>{button.icon}</span><small>{button.label}</small></button>)}</aside>{panel ? <section className="context-panel" style={{ width: panelWidth }}><div className="panel-resizer" role="separator" aria-orientation="vertical" aria-label="Resize context panel" aria-valuemin={280} aria-valuemax={640} aria-valuenow={panelWidth} tabIndex={0} onPointerDown={beginResize} onKeyDown={(event) => { if (event.key === "ArrowLeft") { event.preventDefault(); clampWidth(panelWidth + 24); } if (event.key === "ArrowRight") { event.preventDefault(); clampWidth(panelWidth - 24); } if (event.key === "Home") { event.preventDefault(); clampWidth(280); } if (event.key === "End") { event.preventDefault(); clampWidth(640); } }} /><div className="panel-header"><div><span className="eyebrow">CONTEXT</span><h2>{panelTitles[panel]}</h2></div><button className="icon-button" onClick={() => onPanel(undefined)} aria-label="Close panel"><X size={15} strokeWidth={1.8} aria-hidden="true" /></button></div>{panel === "preview" ? <div className="panel-preview-url"><button onClick={() => void window.zomi.preview.back()} aria-label="Back" title="Back"><ArrowLeft size={14} strokeWidth={1.8} aria-hidden="true" /></button><button onClick={() => void window.zomi.preview.forward()} aria-label="Forward" title="Forward"><ArrowRight size={14} strokeWidth={1.8} aria-hidden="true" /></button><input aria-label="Preview URL" value={previewUrl} onChange={(event) => onPreviewUrl(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") void window.zomi.preview.open(previewUrl).catch((reason: unknown) => onError(reason instanceof Error ? reason.message : String(reason))); }} /><button onClick={() => void window.zomi.preview.reload()} aria-label="Refresh" title="Refresh"><RefreshCw size={14} strokeWidth={1.8} aria-hidden="true" /></button><button onClick={() => void window.zomi.preview.openExternal().catch((reason: unknown) => onError(reason instanceof Error ? reason.message : String(reason)))} aria-label="Open externally" title="Open externally"><ExternalLink size={14} strokeWidth={1.8} aria-hidden="true" /></button></div> : null}<div className="panel-content">{children}</div></section> : null}</div>;
}

function FilesPanel({ project }: { project: Project }): JSX.Element {
  const [tree, setTree] = useState<FileNode[]>([]);
  const [selected, setSelected] = useState<FileContent>();
  const [query, setQuery] = useState("");
  const [fileError, setFileError] = useState("");
  const visibleTree = useMemo(() => filterFileTree(tree, query), [tree, query]);
  useEffect(() => {
    let active = true;
    setSelected(undefined);
    setQuery("");
    setTree([]);
    setFileError("");
    void window.zomi.files.tree(project.id).then((next) => {
      if (active) setTree(next);
    }).catch((reason: unknown) => {
      if (!active) return;
      setTree([]);
      setFileError(reason instanceof Error ? reason.message : String(reason));
    });
    return () => { active = false; };
  }, [project.id]);
  const revealSelected = async (): Promise<void> => {
    if (!selected) return;
    try {
      await window.zomi.files.reveal(project.id, selected.path);
      setFileError("");
    } catch (reason) {
      setFileError(reason instanceof Error ? reason.message : String(reason));
    }
  };
  return <div className="files-panel"><div className="panel-subtitle">{project.path}</div><input className="file-search" aria-label="Search filenames" placeholder="Search filenames" value={query} onChange={(event) => setQuery(event.target.value)} />{fileError ? <div className="panel-error" role="alert">{fileError}</div> : null}{visibleTree.length ? <div className="file-tree">{visibleTree.map((node) => <FileTreeNode key={node.relativePath} node={node} projectId={project.id} onSelect={(value) => { setFileError(""); setSelected(value); }} onError={(reason) => setFileError(reason)} expandMatches={Boolean(query.trim())} />)}</div> : <div className="panel-empty">No matching files.</div>}{selected ? <div className="file-preview"><div className="file-preview-heading"><div className="file-preview-title">{selected.path}</div><button className="tiny-button" onClick={() => void revealSelected()} aria-label="Reveal selected file" title="Reveal in Finder / file manager">Reveal</button></div><pre className="file-preview-code"><code dangerouslySetInnerHTML={{ __html: highlightSource(selected.content, selected.language) }} /></pre></div> : <div className="panel-empty">Select a file to preview it.</div>}</div>;
}

function FileTreeNode({ node, projectId, onSelect, onError, expandMatches = false }: { node: FileNode; projectId: string; onSelect: (value: FileContent) => void; onError: (message: string) => void; expandMatches?: boolean }): JSX.Element {
  const [open, setOpen] = useState(node.kind === "directory" && expandMatches);
  useEffect(() => { if (expandMatches) setOpen(true); }, [expandMatches]);
  const icon = node.kind === "directory"
    ? open ? <ChevronDown className="tree-node-icon" size={13} strokeWidth={1.8} aria-hidden="true" /> : <ChevronRight className="tree-node-icon" size={13} strokeWidth={1.8} aria-hidden="true" />
    : <File className="tree-node-icon" size={13} strokeWidth={1.7} aria-hidden="true" />;
  return <div className="tree-node"><button className="tree-row" aria-label={(node.kind === "directory" ? "Toggle folder " : "Open file ") + node.relativePath} aria-expanded={node.kind === "directory" ? open : undefined} onClick={() => { if (node.kind === "directory") setOpen((value) => !value); else void window.zomi.files.read(projectId, node.relativePath).then(onSelect).catch((reason: unknown) => onError(reason instanceof Error ? reason.message : String(reason))); }}><span className="tree-node-icon-wrap">{icon}</span><span className="truncate">{node.name}</span></button>{open && node.children ? <div className="tree-children">{node.children.map((child) => <FileTreeNode key={child.relativePath} node={child} projectId={projectId} onSelect={onSelect} onError={onError} expandMatches={expandMatches} />)}</div> : null}</div>;
}

function DiffPanel({ project }: { project: Project }): JSX.Element {
  const [diff, setDiff] = useState("");
  const [files, setFiles] = useState<GitStatus["files"]>([]);
  const [status, setStatus] = useState("Loading Git status…");
  const [message, setMessage] = useState("");
  const [commitStatus, setCommitStatus] = useState("");
  const [pendingCommit, setPendingCommit] = useState<string>();
  const refresh = useCallback(() => { void window.zomi.git.status(project.id).then(async (nextStatus) => { if (!nextStatus.isRepository) { setStatus("Not a Git repository"); setFiles([]); setDiff(""); return; } setFiles(nextStatus.files); setStatus((nextStatus.branch ?? "Git repository") + " · " + nextStatus.files.length + " changed"); setDiff(await window.zomi.git.diff(project.id)); }).catch((reason: unknown) => { setFiles([]); setStatus(reason instanceof Error ? reason.message : String(reason)); }); }, [project.id]);
  useEffect(() => { refresh(); }, [refresh]);
  const commit = async (commitMessage: string): Promise<void> => { setCommitStatus("Committing…"); try { await window.zomi.git.commit(project.id, commitMessage); setMessage(""); setPendingCommit(undefined); setCommitStatus("Committed staged changes after explicit confirmation."); refresh(); } catch (reason) { setCommitStatus(reason instanceof Error ? reason.message : String(reason)); } };
  return <div className="diff-panel"><div className="panel-inline-actions"><span className="panel-subtitle">{status}</span><button className="tiny-button" onClick={refresh}>Refresh</button></div>{files.length ? <div className="git-file-list" role="list" aria-label="Changed files">{files.map((file) => <div className="git-file-row" role="listitem" key={file.path}><span className="truncate">{file.path}</span><small>{gitStatusLabel(file)}</small></div>)}</div> : null}{diff ? <pre className="diff-view" aria-label="Git diff">{diff}</pre> : <div className="panel-empty">No unstaged or staged diff.</div>}<div className="commit-box"><span className="eyebrow">EXPLICIT COMMIT</span><input aria-label="Commit message" value={message} onChange={(event) => setMessage(event.target.value)} placeholder="Commit message" /><button className="secondary-button" onClick={() => setPendingCommit(message.trim())} disabled={!message.trim()}>Review commit</button>{commitStatus ? <small role="status">{commitStatus}</small> : null}</div>{pendingCommit ? <ConfirmDialog title="Commit staged changes" message={"Commit “" + pendingCommit + "”? Only changes already staged in Git will be included."} confirmLabel="Confirm commit" onCancel={() => setPendingCommit(undefined)} onConfirm={() => commit(pendingCommit)} /> : null}</div>;
}

function TerminalPanel({ project }: { project: Project }): JSX.Element {
  const [sessionId, setSessionId] = useState<string>();
  const [output, setOutput] = useState("");
  const [input, setInput] = useState("");
  const [terminalStatus, setTerminalStatus] = useState<"stopped" | "running" | "exited">("stopped");
  const [notice, setNotice] = useState("");
  const [terminalError, setTerminalError] = useState("");
  const terminalRef = useRef<HTMLDivElement>(null);
  const mountedRef = useRef(true);
  const lifecycleRevisionRef = useRef(0);
  const startRevisionRef = useRef(0);
  const startTokenRef = useRef(0);
  const startInFlightRef = useRef(false);
  const activeProjectId = useRef(project.id);
  const sessionProjectId = useRef<string | undefined>(undefined);
  const sessionIdRef = useRef<string | undefined>(undefined);
  useEffect(() => () => { mountedRef.current = false; }, []);
  useEffect(() => {
    const previousProjectId = activeProjectId.current;
    const previousSessionId = sessionIdRef.current;
    lifecycleRevisionRef.current += 1;
    startRevisionRef.current += 1;
    startTokenRef.current += 1;
    startInFlightRef.current = false;
    activeProjectId.current = project.id;
    sessionProjectId.current = undefined;
    sessionIdRef.current = undefined;
    if (previousSessionId) void window.zomi.terminal.stop(previousProjectId, previousSessionId).catch(() => undefined);
    setSessionId(undefined);
    setOutput("");
    setInput("");
    setTerminalStatus("stopped");
    setNotice("");
    setTerminalError("");
    return () => {
      lifecycleRevisionRef.current += 1;
      startRevisionRef.current += 1;
      startTokenRef.current += 1;
      startInFlightRef.current = false;
      if (sessionIdRef.current) void window.zomi.terminal.stop(sessionProjectId.current ?? previousProjectId, sessionIdRef.current).catch(() => undefined);
    };
  }, [project.id]);
  useEffect(() => window.zomi.events.subscribe((event) => {
    if (event.type === "terminal.output" && event.projectId === project.id && event.sessionId === sessionId && event.sessionId === sessionIdRef.current && sessionProjectId.current === project.id) setOutput((current) => (current + event.data).slice(-100_000));
    if (event.type === "terminal.exit" && event.projectId === project.id && event.sessionId === sessionId && event.sessionId === sessionIdRef.current && sessionProjectId.current === project.id) {
      sessionProjectId.current = undefined;
      sessionIdRef.current = undefined;
      setOutput((current) => current + "\n[process exited " + event.exitCode + "]\n");
      setSessionId(undefined);
      setTerminalStatus("exited");
    }
  }), [project.id, sessionId]);
  useEffect(() => {
    if (!sessionId || !terminalRef.current) return;
    const ownerProjectId = sessionProjectId.current;
    const syncSize = (): void => {
      const rect = terminalRef.current?.getBoundingClientRect();
      if (rect && ownerProjectId) void window.zomi.terminal.resize(ownerProjectId, sessionId, Math.max(40, Math.floor(rect.width / 8)), Math.max(8, Math.floor(rect.height / 18)));
    };
    syncSize();
    const observer = new ResizeObserver(syncSize);
    observer.observe(terminalRef.current);
    return () => {
      observer.disconnect();
      if (ownerProjectId) void window.zomi.terminal.stop(ownerProjectId, sessionId).catch(() => undefined);
    };
  }, [sessionId]);
  const start = async (): Promise<void> => {
    if (startInFlightRef.current) return;
    startInFlightRef.current = true;
    const startToken = ++startTokenRef.current;
    const requestedProjectId = project.id;
    const requestRevision = lifecycleRevisionRef.current;
    const startRevision = ++startRevisionRef.current;
    try {
      const existingOwnerProjectId = sessionProjectId.current ?? requestedProjectId;
      if (sessionId) await window.zomi.terminal.stop(existingOwnerProjectId, sessionId);
      const session = await window.zomi.terminal.start(requestedProjectId);
      if (!mountedRef.current || lifecycleRevisionRef.current !== requestRevision || startRevisionRef.current !== startRevision || activeProjectId.current !== requestedProjectId) {
        await window.zomi.terminal.stop(requestedProjectId, session.sessionId).catch(() => undefined);
        return;
      }
      sessionProjectId.current = requestedProjectId;
      sessionIdRef.current = session.sessionId;
      setSessionId(session.sessionId); setTerminalStatus("running"); setOutput(""); setNotice(""); setTerminalError("");
    } catch (reason) {
      if (activeProjectId.current === requestedProjectId && startRevisionRef.current === startRevision) setTerminalError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      if (startTokenRef.current === startToken) startInFlightRef.current = false;
    }
  };
  const send = async (): Promise<void> => {
    if (!sessionId || !input) return;
    try {
      const ownerProjectId = sessionProjectId.current;
      if (!ownerProjectId) return;
      await window.zomi.terminal.write(ownerProjectId, sessionId, input + "\n");
      setInput(""); setTerminalError("");
    } catch (reason) {
      setTerminalError(reason instanceof Error ? reason.message : String(reason));
    }
  };
  const copyOutput = async (): Promise<void> => { try { await navigator.clipboard.writeText(output); setNotice("Output copied"); } catch (reason) { setNotice(reason instanceof Error ? reason.message : "Clipboard is unavailable"); } };
  const stop = async (): Promise<void> => {
    const stopRevision = ++startRevisionRef.current;
    startTokenRef.current += 1;
    startInFlightRef.current = false;
    if (!sessionId) return;
    const sessionToStop = sessionId;
    try {
      const ownerProjectId = sessionProjectId.current ?? project.id;
      await window.zomi.terminal.stop(ownerProjectId, sessionToStop);
      if (startRevisionRef.current !== stopRevision || sessionIdRef.current !== sessionToStop) return;
      sessionProjectId.current = undefined;
      sessionIdRef.current = undefined;
      setSessionId(undefined); setTerminalStatus("stopped"); setTerminalError("");
    } catch (reason) {
      setTerminalError(reason instanceof Error ? reason.message : String(reason));
    }
  };
  return <div ref={terminalRef} className="terminal-panel"><div className="terminal-toolbar"><span className="panel-subtitle">{sessionId ? "User terminal · " + project.name : terminalStatus === "exited" ? "Terminal exited" : "Terminal stopped"}</span><div className="terminal-actions"><button className="tiny-button" onClick={() => setOutput("")}>Clear</button><button className="tiny-button" onClick={() => void copyOutput()} disabled={!output}>Copy</button><button className="tiny-button" onClick={() => void start()}>{sessionId ? "Restart" : "Start"}</button>{sessionId ? <button className="tiny-button" onClick={() => void stop()}>Stop</button> : null}</div></div>{terminalError ? <div className="panel-error" role="alert">{terminalError}</div> : null}<pre className="terminal-output" aria-label="Terminal output">{output || "Run commands in the active Project. Agent shell calls remain separate and appear in the conversation."}</pre>{sessionId ? <div className="terminal-input"><ChevronRight className="ui-icon" size={14} strokeWidth={2} aria-hidden="true" /><input aria-label="Terminal command" value={input} onChange={(event) => setInput(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") void send(); }} placeholder="Type a command…" /></div> : null}{notice ? <div className="terminal-notice" role="status">{notice}</div> : null}</div>;
}

function GoalPanel({ goal, onDispatch, onVerify }: { goal?: GoalState; onDispatch: (action: GoalDispatchAction) => Promise<void>; onVerify: (command: string, criterionIds?: string[]) => Promise<void> }): JSX.Element {
  const [verificationCommand, setVerificationCommand] = useState("npm test");
  const [verificationCriteria, setVerificationCriteria] = useState<string[]>([]);
  const [noteKind, setNoteKind] = useState<GoalNoteKind>("decision");
  const [noteText, setNoteText] = useState("");
  const [noteRationale, setNoteRationale] = useState("");
  const [editObjective, setEditObjective] = useState("");
  const [editCriteria, setEditCriteria] = useState("");
  const [editTasks, setEditTasks] = useState("");
  const goalObjective = goal?.objective ?? "";
  const goalCriteriaText = goal?.acceptanceCriteria.map((criterion) => criterion.description).join("\n") ?? "";
  const goalTasksText = goal ? [...goal.completedTasks, ...goal.pendingTasks].map((task) => task.description).join("\n") : "";
  useEffect(() => {
    setEditObjective(goalObjective);
    setEditCriteria(goalCriteriaText);
    setEditTasks(goalTasksText);
  }, [goal?.id, goalCriteriaText, goalObjective, goalTasksText]);
  useEffect(() => {
    setVerificationCriteria(goal?.acceptanceCriteria.filter((criterion) => criterion.status !== "satisfied").map((criterion) => criterion.id) ?? []);
  }, [goal?.id, goal?.acceptanceCriteria, goalCriteriaText]);
  if (!goal) return <div className="panel-empty">No active Goal. Use /goal objective in the composer to create a durable Goal Ledger entry.</div>;
  const progressPercent = goalProgressPercent(goal);
  const requiresCriterionSelection = goal.acceptanceCriteria.length > 1;
  const selectableCriteria = goal.acceptanceCriteria.filter((criterion) => criterion.status !== "satisfied");
  const verify = async (): Promise<void> => {
    if (verificationCommand.trim() && (!requiresCriterionSelection || verificationCriteria.length > 0)) {
      await onVerify(verificationCommand.trim(), verificationCriteria.length > 0 ? verificationCriteria : undefined);
    }
  };
  const recordNote = async (kind: GoalNoteKind): Promise<void> => {
    if (!noteText.trim()) return;
    await onDispatch({ type: "note", kind, text: noteText.trim(), rationale: kind === "decision" ? noteRationale.trim() || undefined : undefined });
    setNoteText("");
    setNoteRationale("");
  };
  const edit = async (): Promise<void> => {
    const descriptions = editCriteria.split(/\r?\n/).map((description) => description.trim()).filter(Boolean);
    if (!editObjective.trim() || descriptions.length === 0) return;
    const criteria = descriptions.map((description, index) => {
      const current = goal.acceptanceCriteria[index];
      return current ? { ...current, description } : { id: crypto.randomUUID(), description, required: true, status: "pending" as const, evidence: [] };
    });
    const tasks = editTasks.split(/\r?\n/).map((description) => description.trim()).filter(Boolean).map((description, index) => {
      const current = [...goal.completedTasks, ...goal.pendingTasks][index];
      return current ? { ...current, description } : { id: crypto.randomUUID(), description, status: "pending" as const, evidence: [] };
    });
    await onDispatch({ type: "edit", objective: editObjective.trim(), criteria, tasks });
  };
  const canEdit = goal.status === "planning" || goal.status === "paused" || goal.status === "blocked";
  return <div className="goal-panel">
    <div className={"goal-status status-" + goal.status}>{goal.status}</div>
    <h3>{goal.objective}</h3>
    <div className="goal-progress"><span className="progress-bar" aria-label={progressPercent + "% measured Goal progress"} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progressPercent}><i style={{ width: progressPercent + "%" }} /></span><span>{progressPercent}% measured · {goal.completedTasks.length} completed · {goal.pendingTasks.length} pending</span></div>
    <div className="goal-section"><span className="eyebrow">CHECKPOINT</span><p>{goal.checkpointSummary}</p></div>
    {goal.nextAction ? <div className="goal-next"><span className="eyebrow">NEXT ACTION</span><p>{goal.nextAction}</p></div> : null}
    {goal.acceptanceCriteria.length ? <div className="goal-section"><span className="eyebrow">ACCEPTANCE CRITERIA</span><div className="goal-list">{goal.acceptanceCriteria.map((criterion) => <div className="goal-item" key={criterion.id}><span>{criterion.description}</span><small>{criterion.status}{criterion.required ? " · required" : ""}</small></div>)}</div></div> : null}
    {goal.pendingTasks.length || goal.completedTasks.length ? <div className="goal-section"><span className="eyebrow">TASKS</span><div className="goal-list">{[...goal.completedTasks, ...goal.pendingTasks].map((task) => <div className="goal-item" key={task.id}><span>{task.description}</span><small>{task.status}</small></div>)}</div></div> : null}
    {goal.decisions.length ? <div className="goal-section"><span className="eyebrow">DECISIONS</span><div className="goal-list">{goal.decisions.map((decision) => <div className="goal-item" key={decision.id}><span>{decision.decision}</span><small>{decision.rationale}</small></div>)}</div></div> : null}
    {goal.constraints.length ? <div className="goal-section"><span className="eyebrow">CONSTRAINTS</span><div className="goal-list">{goal.constraints.map((constraint) => <div className="goal-item" key={constraint}><span>{constraint}</span></div>)}</div></div> : null}
    {goal.boundaries.length ? <div className="goal-section"><span className="eyebrow">BOUNDARIES</span><div className="goal-list">{goal.boundaries.map((boundary) => <div className="goal-item" key={boundary}><span>{boundary}</span></div>)}</div></div> : null}
    {goal.blockers.length ? <div className="goal-section"><span className="eyebrow">BLOCKERS</span><div className="goal-list">{goal.blockers.map((blocker) => <div className="goal-item goal-item-error" key={blocker.id}><span>{blocker.blocker}</span><small>{blocker.unlockAction ?? "Review evidence before resuming"}</small></div>)}</div></div> : null}
    {goal.verification.length ? <div className="goal-section"><span className="eyebrow">VERIFICATION</span><div className="goal-list">{goal.verification.map((result) => <div className="goal-item" key={result.id}><span>{result.description}</span><small>{result.status}{result.command ? " · " + result.command : ""}</small></div>)}</div></div> : null}
    {goal.status === "verifying" ? <details className="goal-action-editor"><summary>Run verification</summary><p className="panel-subtitle">ZoMi evaluates the real result in the main process: a passing check that satisfies every required criterion completes the Goal; a failed check starts a bounded repair pass; a denied check becomes a blocker.</p><label>Verification command<input aria-label="Goal verification command" value={verificationCommand} onChange={(event) => setVerificationCommand(event.target.value)} /></label>{requiresCriterionSelection ? <fieldset className="goal-criteria-picker"><legend>Criteria covered by this command</legend>{selectableCriteria.length ? selectableCriteria.map((criterion) => <label key={criterion.id}><input type="checkbox" aria-label={"Verify criterion " + criterion.description} checked={verificationCriteria.includes(criterion.id)} onChange={(event) => setVerificationCriteria((current) => event.target.checked ? [...new Set([...current, criterion.id])] : current.filter((id) => id !== criterion.id))} />{criterion.description}{criterion.required ? " · required" : " · optional"}</label>) : <span className="panel-subtitle">All criteria already have passing evidence.</span>}</fieldset> : null}<button type="button" onClick={() => void verify()} disabled={!verificationCommand.trim() || (requiresCriterionSelection && verificationCriteria.length === 0)}>Run verification</button></details> : null}
    {canEdit ? <details className="goal-note-editor"><summary>Edit goal</summary><p className="panel-subtitle">Safe edits are available before execution, while paused, or while blocked. Changing a criterion clears its old evidence; satisfied criteria cannot be removed.</p><label>Goal objective<input aria-label="Goal objective" value={editObjective} onChange={(event) => setEditObjective(event.target.value)} /></label><label>Goal acceptance criteria<textarea aria-label="Goal acceptance criteria" rows={4} value={editCriteria} onChange={(event) => setEditCriteria(event.target.value)} placeholder="One criterion per line" /></label><label>Goal tasks<textarea aria-label="Goal tasks" rows={3} value={editTasks} onChange={(event) => setEditTasks(event.target.value)} placeholder="One task per line (optional)" /></label><div className="goal-note-actions"><button type="button" onClick={() => void edit()} disabled={!editObjective.trim() || !editCriteria.trim()}>Save Goal changes</button></div></details> : null}
    {goal.status !== "stopped" && goal.status !== "completed" ? <details className="goal-note-editor"><summary>Update ledger</summary><p className="panel-subtitle">Record durable decisions, constraints, and workspace boundaries without changing verification or completion state.</p><label>Note type<select aria-label="Goal note type" value={noteKind} onChange={(event) => setNoteKind(event.target.value as GoalNoteKind)}><option value="decision">Decision</option><option value="constraint">Constraint</option><option value="boundary">Boundary</option></select></label><label>Note<input aria-label="Goal note" value={noteText} onChange={(event) => setNoteText(event.target.value)} placeholder="Record context that must survive compaction" /></label>{noteKind === "decision" ? <label>Rationale<textarea aria-label="Goal note rationale" value={noteRationale} onChange={(event) => setNoteRationale(event.target.value)} placeholder="Why this decision matters" /></label> : null}<div className="goal-note-actions"><button type="button" onClick={() => void recordNote(noteKind)} disabled={!noteText.trim()}>Record {noteKind}</button></div></details> : null}
    <div className="goal-actions">{goal.status === "executing" ? <button onClick={() => void onDispatch({ type: "pause" })}>Pause</button> : null}{goal.status === "verifying" ? <button onClick={() => void onDispatch({ type: "continue" })}>Repair / Continue</button> : null}{goal.status === "paused" || goal.status === "blocked" ? <button onClick={() => void onDispatch({ type: "resume" })}>Resume</button> : null}{goal.status !== "stopped" && goal.status !== "completed" ? <button className="danger-link" onClick={() => void onDispatch({ type: "stop", reason: "Stopped by user" })}>Stop</button> : null}</div>
    <div className="panel-note">Goal state is stored in the local Goal Ledger, independently of Pi conversation compaction. Completion requires a passed verification record; repeated failures block unattended spinning.</div>
  </div>;
}

function McpPanel({ projectId }: { projectId?: string }): JSX.Element {
  const [servers, setServers] = useState<McpServerSummary[]>([]);
  const [tools, setTools] = useState<McpToolInfo[]>([]);
  const [name, setName] = useState("");
  const [transport, setTransport] = useState<"stdio" | "http">("stdio");
  const [command, setCommand] = useState("");
  const [url, setUrl] = useState("");
  const [args, setArgs] = useState("");
  const envRef = useRef<HTMLTextAreaElement>(null);
  const [panelError, setPanelError] = useState("");
  const reload = useCallback(async (): Promise<void> => {
    try {
      setServers(await window.zomi.mcp.list(projectId)); setTools(await window.zomi.mcp.tools(undefined, projectId)); setPanelError("");
    } catch (reason) {
      setPanelError(reason instanceof Error ? reason.message : String(reason));
    }
  }, [projectId]);
  useEffect(() => { void reload(); }, [reload]);
  const save = async (): Promise<void> => {
    const envText = envRef.current?.value ?? "";
    try {
      const config: McpServerInput = {
        name, transport, command: transport === "stdio" ? command : undefined, args: parseMcpArguments(args),
        url: transport === "http" ? url : undefined, env: parseMcpEnvironment(envText),
        enabled: true,
      };
      await window.zomi.mcp.save(config);
      setName(""); setCommand(""); setUrl(""); setArgs("");
      if (envRef.current) envRef.current.value = "";
      await reload();
    } catch (reason) {
      setPanelError(reason instanceof Error ? reason.message : String(reason));
    }
  };
  const runServerAction = (action: () => Promise<unknown>): void => { void action().then(() => reload()).catch((reason: unknown) => setPanelError(reason instanceof Error ? reason.message : String(reason))); };
  return <div className="mcp-panel mcp-panel-full"><div className="mcp-heading"><span className="mcp-empty-icon"><Plug size={22} strokeWidth={1.6} aria-hidden="true" /></span><div><h3>MCP Servers</h3><p>Local stdio and standard HTTP connections. Tool calls use the same approval policy as Pi tools.</p></div></div>{panelError ? <div className="panel-error" role="alert">{panelError}</div> : null}<div className="mcp-server-list">{servers.map((server) => <div className="mcp-server-row" key={server.id}><div><strong>{server.name}</strong><small>{server.transport} · {server.status}{server.status === "connected" ? " · " + server.toolCount + " tools" : ""}</small></div><div className="mcp-row-actions">{server.status === "connected" ? <button className="tiny-button" onClick={() => runServerAction(() => window.zomi.mcp.disconnect(server.id))}>Disable</button> : <button className="tiny-button" onClick={() => runServerAction(() => window.zomi.mcp.connect(server.id, projectId))}>Enable / Connect</button>}<button className="tiny-button" onClick={() => runServerAction(() => window.zomi.mcp.remove(server.id))}>Remove</button></div>{server.error ? <em>{server.error}</em> : null}</div>)}</div><div className="mcp-form"><span className="eyebrow">ADD SERVER</span><input aria-label="MCP server name" value={name} onChange={(event) => setName(event.target.value)} placeholder="Server name" /><select aria-label="MCP transport" value={transport} onChange={(event) => setTransport(event.target.value as "stdio" | "http")}><option value="stdio">stdio process</option><option value="http">Streamable HTTP</option></select>{transport === "stdio" ? <><input aria-label="MCP command" value={command} onChange={(event) => setCommand(event.target.value)} placeholder="Command, e.g. npx" /><input aria-label="MCP arguments" value={args} onChange={(event) => setArgs(event.target.value)} placeholder="Arguments separated by spaces" /><textarea aria-label="MCP environment" ref={envRef} autoComplete="off" spellCheck={false} placeholder={"Optional env, one KEY=VALUE per line"} rows={3} /></> : <input aria-label="MCP server URL" value={url} onChange={(event) => setUrl(event.target.value)} placeholder="https://localhost:3000/mcp" />}<button className="primary-button" onClick={() => void save()} disabled={!name || (transport === "stdio" ? !command : !url)}>Save and connect later</button></div>{tools.length ? <div className="mcp-tools"><span className="eyebrow">DISCOVERED TOOLS</span>{tools.map((tool) => <div className="model-row mcp-tool-row" key={tool.serverId + tool.name}><div><span>{tool.serverName} · {tool.name}</span><small>{tool.readOnly && !tool.destructive ? "read-only" : tool.destructive ? "mutating" : "safety metadata unavailable · approvals required"}</small></div><details><summary>Schema</summary><pre>{JSON.stringify(tool.inputSchema, null, 2)}</pre></details></div>)}</div> : null}</div>;
}

function PreviewPanel({ url, state, onError }: { url: string; state: Extract<ZomiEvent, { type: "preview.state" }>; onError: (message: string) => void }): JSX.Element {
  const target = useRef<HTMLDivElement>(null);
  const syncBounds = useCallback(() => {
    const rect = target.current?.getBoundingClientRect();
    if (rect) void window.zomi.preview.setBounds({ x: rect.x, y: rect.y, width: rect.width, height: rect.height });
  }, []);
  useEffect(() => {
    syncBounds();
    const observer = target.current ? new ResizeObserver(syncBounds) : undefined;
    if (target.current && observer) observer.observe(target.current);
    window.addEventListener("resize", syncBounds);
    return () => { observer?.disconnect(); window.removeEventListener("resize", syncBounds); void window.zomi.preview.close(); };
  }, [syncBounds]);
  return <div ref={target} className="preview-panel"><div className="preview-underlay"><div className="preview-icon"><CircleDot size={22} strokeWidth={1.6} aria-hidden="true" /></div><h3>Browser Preview</h3><p>{state.state === "error" ? state.message : "Open a local development server or HTTP(S) URL. The preview is isolated from the ZoMi renderer."}</p><span className="preview-status">{state.state === "idle" ? "Not loaded" : state.state}</span><button className="secondary-button" onClick={() => void window.zomi.preview.open(url).then(syncBounds).catch((reason: unknown) => onError(reason instanceof Error ? reason.message : String(reason)))}>Load Preview</button></div></div>;
}

function SettingsPanel({ settings, locations, models, auth, webSearch, contextInfo, onAuthChanged, onOAuth, onWebSearchChanged, onChange, onOpenMcp, onError }: { settings: AppSettings; locations?: AppLocations; models: PiModelInfo[]; auth: Array<{ providerId: string; type: "api_key" | "oauth" }>; webSearch: WebSearchSummary; contextInfo: PiContextInfo; onAuthChanged: () => void; onOAuth: (provider: string) => void; onWebSearchChanged: () => void; onChange: (settings: AppSettings) => void; onOpenMcp: () => void; onError: (message: string) => void }): JSX.Element {
  const [provider, setProvider] = useState("");
  const apiKeyRef = useRef<HTMLInputElement>(null);
  const [hasApiKey, setHasApiKey] = useState(false);
  const [searchProvider, setSearchProvider] = useState<"brave" | "tavily">(webSearch.provider ?? "brave");
  const searchKeyRef = useRef<HTMLInputElement>(null);
  const [hasSearchKey, setHasSearchKey] = useState(false);
  const providers = useMemo(() => {
    const configured = new Set(auth.map((item) => item.providerId));
    return [...new Set(models.map((model) => model.provider))].sort((left, right) => {
      const rank = (value: string): number => value === settings.defaultProvider ? 0 : configured.has(value) ? 1 : 2;
      return rank(left) - rank(right) || left.localeCompare(right);
    });
  }, [auth, models, settings.defaultProvider]);
  const preferredProvider = useMemo(() => {
    if (settings.defaultProvider && providers.includes(settings.defaultProvider)) return settings.defaultProvider;
    const configured = auth.find((item) => providers.includes(item.providerId))?.providerId;
    return configured ?? providers[0] ?? "";
  }, [auth, providers, settings.defaultProvider]);
  const defaultModel = settings.defaultProvider && settings.defaultModel ? modelOptionValue(settings.defaultProvider, settings.defaultModel) : "";
  useEffect(() => {
    if (!provider || !providers.includes(provider)) setProvider(preferredProvider);
  }, [preferredProvider, provider, providers]);
  const saveKey = async (): Promise<void> => {
    const apiKey = apiKeyRef.current?.value.trim() ?? "";
    if (!provider || !apiKey) return;
    try {
      await window.zomi.agent.setApiKey(provider, apiKey);
      onAuthChanged();
    } catch (reason) {
      onError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      if (apiKeyRef.current) apiKeyRef.current.value = "";
      setHasApiKey(false);
    }
  };
  const removeKey = async (): Promise<void> => { if (!provider) return; try { await window.zomi.agent.removeAuth(provider); onAuthChanged(); } catch (reason) { onError(reason instanceof Error ? reason.message : String(reason)); } };
  const saveSearch = async (): Promise<void> => {
    const apiKey = searchKeyRef.current?.value.trim() ?? "";
    if (!apiKey) return;
    try {
      await window.zomi.webSearch.save({ enabled: true, provider: searchProvider, apiKey });
      onWebSearchChanged();
    } catch (reason) {
      onError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      if (searchKeyRef.current) searchKeyRef.current.value = "";
      setHasSearchKey(false);
    }
  };
  const removeSearch = async (): Promise<void> => {
    if (!webSearch.configured) return;
    try {
      await window.zomi.webSearch.remove();
      onWebSearchChanged();
    } catch (reason) {
      onError(reason instanceof Error ? reason.message : String(reason));
    }
  };
  const selectDefaultModel = (value: string): void => {
    const selected = parseModelOptionValue(value);
    onChange({
      ...settings,
      defaultProvider: selected?.provider,
      defaultModel: selected?.modelId,
    });
  };
  return <div className="settings-panel">
    <div className="setting-group"><span className="eyebrow">APPEARANCE</span><label>Theme<select value={settings.theme} onChange={(event) => onChange({ ...settings, theme: event.target.value as AppSettings["theme"] })}><option value="system">System</option><option value="dark">Dark</option><option value="light">Light</option></select></label></div>
    <div className="setting-group"><span className="eyebrow">PERMISSIONS</span><label>Default execution profile<select value={settings.defaultPermissionProfile} onChange={(event) => onChange({ ...settings, defaultPermissionProfile: event.target.value as AppSettings["defaultPermissionProfile"] })}><option value="read-only">Read Only</option><option value="agent">Agent</option><option value="full-access">Full Access</option></select></label><p className="setting-help">Tools are checked before execution. High-impact operations still ask in Full Access.</p></div>
    <div className="setting-group"><span className="eyebrow">PROVIDERS & AUTH</span><p className="setting-help">Pi owns supported local auth flows. Providers without a Pi API-key login method use OS-encrypted local storage; ZoMi only renders non-secret status metadata. OAuth prompts are handled transiently by ZoMi and stored by Pi.</p><select className="auth-provider-select" value={provider} onChange={(event) => setProvider(event.target.value)}><option value="">Select provider</option>{providers.map((item) => <option key={item} value={item}>{item}{auth.some((entry) => entry.providerId === item) ? " · configured" : ""}</option>)}</select><input ref={apiKeyRef} className="auth-key-input" type="password" autoComplete="new-password" spellCheck={false} onChange={(event) => setHasApiKey(Boolean(event.target.value))} placeholder="Paste API key (never displayed again)" /><div className="auth-actions"><button className="secondary-button" onClick={() => void saveKey()} disabled={!provider || !hasApiKey}>Save key locally</button><button className="tiny-button" onClick={() => void onOAuth(provider)} disabled={!provider}>Sign in with Pi OAuth</button><button className="tiny-button" onClick={() => void removeKey()} disabled={!provider}>Remove</button></div><div className="model-list">{auth.map((item) => <div key={item.providerId} className="model-row"><span>{item.providerId}</span><small>{item.type} · configured</small></div>)}</div></div>
    <div className="setting-group"><span className="eyebrow">WEB SEARCH</span><p className="setting-help">{webSearch.configured ? "Configured with user-owned " + webSearch.provider + " credentials." : "Optional. ZoMi never proxies search requests; use your own provider key or Search MCP."}</p><select className="auth-provider-select" value={searchProvider} onChange={(event) => setSearchProvider(event.target.value as "brave" | "tavily")}><option value="brave">Brave Search API</option><option value="tavily">Tavily API</option></select><input ref={searchKeyRef} className="auth-key-input" type="password" autoComplete="new-password" spellCheck={false} onChange={(event) => setHasSearchKey(Boolean(event.target.value))} placeholder="Search API key (stored in OS secure storage)" /><div className="auth-actions"><button className="secondary-button" onClick={() => void saveSearch()} disabled={!hasSearchKey}>Save Web Search</button><button className="tiny-button" onClick={() => void removeSearch()} disabled={!webSearch.configured}>Disable & Remove key</button></div></div>
    <div className="setting-group"><span className="eyebrow">PI MODELS</span><p className="setting-help">{models.length ? models.length + " models discovered from the installed Pi runtime." : "No models are available in the current Pi catalog."}</p><label>Default Pi model<select aria-label="Default Pi model" value={defaultModel} onChange={(event) => selectDefaultModel(event.target.value)}><option value="">Pi runtime default</option>{models.map((model) => <option key={model.provider + model.id} value={modelOptionValue(model.provider, model.id)}>{formatModelOption(model)}</option>)}</select></label><div className="model-list">{models.slice(0, 12).map((model) => <div key={model.provider + model.id} className="model-row"><span>{model.name}</span><small>{model.provider} · {model.input.includes("image") ? "image" : "text"}{model.authConfigured ? " · ready" : " · auth needed"}</small></div>)}</div></div>
    <div className="setting-group"><span className="eyebrow">PI CONTEXT</span><p className="setting-help">Compaction remains Pi's provider-agnostic session operation. ZoMi keeps the Goal Ledger separate and shows the active session's automatic compaction setting here.</p>{contextInfo.modelFallbackMessage ? <div className="panel-error" role="status">{contextInfo.modelFallbackMessage}</div> : null}<div className="model-list"><div className="model-row"><span>Automatic compaction</span><small>{contextInfo.autoCompactionEnabled === undefined ? "open a Thread to inspect" : contextInfo.autoCompactionEnabled ? "enabled · Pi managed" : "disabled · Pi managed"}</small></div>{contextInfo.activeModel ? <div className="model-row"><span>Active session model</span><small>{contextInfo.activeModel.provider} · {contextInfo.activeModel.id}</small></div> : null}</div></div>
    <div className="setting-group"><span className="eyebrow">PROJECT CONTEXT</span><p className="setting-help">Pi's ResourceLoader detected these local instructions and Skills for the active Thread.</p><div className="model-list"><div className="model-row"><span>AGENTS.md</span><small>{contextInfo.agentsFiles.length ? contextInfo.agentsFiles.join(" · ") : "none detected"}</small></div><div className="model-row"><span>Skills</span><small>{contextInfo.skills.length ? contextInfo.skills.map((skill) => skill.name).join(" · ") : "none detected"}</small></div></div></div>
    <div className="setting-group"><span className="eyebrow">MCP</span><p className="setting-help">Configure local stdio or Streamable HTTP servers. Environment values are encrypted with OS secure storage and MCP tools use the normal approval policy.</p><button className="secondary-button" onClick={onOpenMcp}>Open MCP Servers</button></div>
    <div className="setting-group"><span className="eyebrow">GENERAL & LOCAL DATA</span><p className="setting-help">These are the local locations used by ZoMi and the installed Pi runtime. Credentials remain encrypted or managed by Pi; the paths below do not expose their contents.</p><div className="local-path-list"><div className="local-path-row"><span>ZoMi user data</span><code>{locations?.userDataDir ?? "Loading…"}</code></div><div className="local-path-row"><span>ZoMi database</span><code>{locations?.databasePath ?? "Loading…"}</code></div><div className="local-path-row"><span>Pi agent data</span><code>{locations?.piAgentDir ?? "Loading…"}</code></div><div className="local-path-row"><span>Pi sessions</span><code>{locations?.piSessionsDir ?? "Loading…"}</code></div></div></div>
    <div className="setting-group"><span className="eyebrow">ADVANCED / ABOUT</span><p className="setting-help">ZoMi Desktop 0.1.0 · local-first runtime. No ZoMi-operated account, conversation, search, proxy, telemetry, or cloud persistence service is required.</p></div>
    <div className="setting-group"><span className="eyebrow">SECURITY</span><p className="setting-help">Renderer Node access is disabled. Plaintext credentials never enter renderer storage or ZoMi metadata; provider keys may be stored as OS-encrypted ciphertext in the main process. Electron sandboxing is not a substitute for an OS-level agent sandbox.</p></div>
  </div>;
}

function PermissionDialog({ request, onResolve, onCancel }: { request: Extract<ZomiEvent, { type: "permission.requested" }>; onResolve: (approved: boolean, scope: PermissionScope) => Promise<void>; onCancel: () => Promise<void> }): JSX.Element {
  const dialogRef = useRef<HTMLDivElement>(null);
  useModalFocusTrap(dialogRef);
  const [submitting, setSubmitting] = useState(false);
  const resolve = async (approved: boolean, scope: PermissionScope): Promise<void> => {
    if (submitting) return;
    setSubmitting(true);
    try {
      await onResolve(approved, scope);
    } catch {
      // The parent keeps the dialog open and surfaces the redacted error.
    } finally {
      setSubmitting(false);
    }
  };
  const cancel = async (): Promise<void> => {
    if (submitting) return;
    setSubmitting(true);
    try {
      await onCancel();
    } catch {
      // The parent keeps the dialog open and surfaces the redacted error.
    } finally {
      setSubmitting(false);
    }
  };
  return <div className="permission-backdrop"><div ref={dialogRef} className="permission-dialog" role="dialog" aria-modal="true" aria-labelledby="permission-dialog-title" tabIndex={-1} onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); void cancel(); } }}><span className="eyebrow">APPROVAL REQUIRED</span><h2 id="permission-dialog-title">Allow {request.toolName}?</h2><p>{request.reason}</p><pre>{JSON.stringify(request.input, null, 2)}</pre><div className="permission-actions"><button autoFocus onClick={() => void cancel()} disabled={submitting}>Cancel</button><button onClick={() => void resolve(false, "once")} disabled={submitting}>Deny</button><button onClick={() => void resolve(true, "once")} disabled={submitting}>Allow once</button><button onClick={() => void resolve(true, "thread")} disabled={submitting}>Allow Thread</button><button className="primary-button" onClick={() => void resolve(true, "workspace")} disabled={submitting}>{submitting ? "Working…" : "Allow Workspace"}</button></div></div></div>;
}

function AuthDialog({ request, info, onResolve }: { request: Extract<ZomiEvent, { type: "auth.prompt.requested" }>; info?: Extract<ZomiEvent, { type: "auth.info" }>; onResolve: (value: string | null) => Promise<void> }): JSX.Element {
  const dialogRef = useRef<HTMLDivElement>(null);
  useModalFocusTrap(dialogRef);
  const [value, setValue] = useState(request.prompt.type === "select" ? request.prompt.options[0]?.id ?? "" : "");
  const secretRef = useRef<HTMLInputElement>(null);
  const [hasSecret, setHasSecret] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const prompt = request.prompt;
  const clearSensitiveInput = (): void => {
    if (secretRef.current) secretRef.current.value = "";
    setHasSecret(false);
    if (prompt.type === "manual_code") setValue("");
  };
  const submit = async (): Promise<void> => {
    const answer = prompt.type === "secret" ? secretRef.current?.value ?? "" : value;
    if (!answer || submitting) return;
    if (prompt.type === "secret" || prompt.type === "manual_code") clearSensitiveInput();
    setSubmitting(true);
    try {
      await onResolve(answer);
    } catch {
      // Keep the prompt for retry, but never retain a secret/manual code in the renderer.
    } finally {
      setSubmitting(false);
    }
  };
  const cancel = async (): Promise<void> => {
    if (submitting) return;
    clearSensitiveInput();
    setSubmitting(true);
    try {
      await onResolve(null);
    } catch {
      // The parent keeps the prompt open when the request cannot be cancelled.
    } finally {
      setSubmitting(false);
    }
  };
  return <div className="permission-backdrop"><div ref={dialogRef} className="permission-dialog auth-dialog" role="dialog" aria-modal="true" aria-labelledby="auth-dialog-title" tabIndex={-1} onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); void cancel(); } }}><span className="eyebrow">PI AUTH · {request.providerId}</span><h2 id="auth-dialog-title">{prompt.message}</h2>{info ? <div className="auth-info"><p>{info.message}</p>{info.links?.map((link) => <a key={link.url} href={link.url} target="_blank" rel="noreferrer">{link.label ?? link.url}</a>)}</div> : null}{prompt.type === "select" ? <select autoFocus disabled={submitting} value={value} onChange={(event) => setValue(event.target.value)}>{prompt.options.map((option) => <option key={option.id} value={option.id}>{option.label}{option.description ? " · " + option.description : ""}</option>)}</select> : <input ref={prompt.type === "secret" ? secretRef : undefined} autoFocus disabled={submitting} type={prompt.type === "secret" ? "password" : "text"} defaultValue={prompt.type === "secret" ? "" : undefined} value={prompt.type === "secret" ? undefined : value} placeholder={prompt.placeholder} autoComplete={prompt.type === "secret" ? "new-password" : undefined} onChange={(event) => prompt.type === "secret" ? setHasSecret(Boolean(event.target.value)) : setValue(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") void submit(); }} /> }<div className="permission-actions"><button onClick={() => void cancel()} disabled={submitting}>Cancel</button><button className="primary-button" onClick={() => void submit()} disabled={submitting || (prompt.type === "secret" ? !hasSecret : !value)}>{submitting ? "Working…" : "Continue"}</button></div></div></div>;
}

function TextEntryDialog({ title, label, initialValue, onCancel, onSubmit }: { title: string; label: string; initialValue: string; onCancel: () => void; onSubmit: (value: string) => Promise<void> }): JSX.Element {
  const dialogRef = useRef<HTMLDivElement>(null);
  useModalFocusTrap(dialogRef);
  const [value, setValue] = useState(initialValue);
  const [submitting, setSubmitting] = useState(false);
  const submit = async (): Promise<void> => {
    const trimmed = value.trim();
    if (!trimmed || submitting) return;
    setSubmitting(true);
    try {
      await onSubmit(trimmed);
    } finally {
      setSubmitting(false);
    }
  };
  return <div className="permission-backdrop"><div ref={dialogRef} className="permission-dialog text-entry-dialog" role="dialog" aria-modal="true" aria-labelledby="text-entry-title" tabIndex={-1} onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); onCancel(); } }}><span className="eyebrow">EDIT LOCAL METADATA</span><h2 id="text-entry-title">{title}</h2><label>{label}<input aria-label={label} autoFocus value={value} onChange={(event) => setValue(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") void submit(); }} /></label><div className="permission-actions"><button onClick={onCancel} disabled={submitting}>Cancel</button><button className="primary-button" onClick={() => void submit()} disabled={!value.trim() || submitting}>{submitting ? "Saving…" : "Save"}</button></div></div></div>;
}

function ConfirmDialog({ title, message, confirmLabel, onCancel, onConfirm }: { title: string; message: string; confirmLabel: string; onCancel: () => void; onConfirm: () => Promise<void> }): JSX.Element {
  const dialogRef = useRef<HTMLDivElement>(null);
  useModalFocusTrap(dialogRef);
  const [submitting, setSubmitting] = useState(false);
  const confirm = async (): Promise<void> => {
    if (submitting) return;
    setSubmitting(true);
    try {
      await onConfirm();
    } finally {
      setSubmitting(false);
    }
  };
  return <div className="permission-backdrop"><div ref={dialogRef} className="permission-dialog confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="confirm-dialog-title" tabIndex={-1} onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); onCancel(); } }}><span className="eyebrow">CONFIRM LOCAL ACTION</span><h2 id="confirm-dialog-title">{title}</h2><p>{message}</p><div className="permission-actions"><button autoFocus onClick={onCancel} disabled={submitting}>Cancel</button><button className="primary-button" onClick={() => void confirm()} disabled={submitting}>{submitting ? "Working…" : confirmLabel}</button></div></div></div>;
}

export default App;
