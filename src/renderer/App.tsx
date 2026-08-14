import { useCallback, useEffect, useMemo, useRef, useState, type JSX, type PointerEvent as ReactPointerEvent, type ReactNode, type SetStateAction } from "react";
import { ArrowLeft, ArrowRight, ChevronDown, ChevronRight, CircleDot, ExternalLink, File, Files, GitCompare, Plug, Plus, RefreshCw, Settings, SquareTerminal, Target, X } from "lucide-react";
import type { AppLocations, AppSettings, AppSnapshot, AgentMessage, GoalState, PermissionScope, PiContextInfo, PiModelInfo, PiThinkingLevel, PiThinkingState, Project, Thread, ZomiEvent } from "../shared/domain";
import { goalProgressPercent, type GoalDispatchAction, type GoalNoteKind } from "../shared/goal";
import type { FileContent, FileNode } from "../shared/files";
import { parseMcpArguments, parseMcpEnvironment, type McpServerInput, type McpServerSummary, type McpToolInfo } from "../shared/mcp";
import type { WebSearchSummary } from "../shared/web-search";
import { parseSlashCommand } from "../shared/slash-commands";
import { findPiModel } from "../shared/model-selection";
import { addFileContexts, appendFileContexts } from "../shared/file-context";
import { compactionDisplayState } from "../shared/compaction";
import { mergeMessageHistory } from "../shared/message-history";
import { CommandPalette } from "./components/CommandPalette";
import { Composer, type ComposerImage } from "./components/Composer";
import { DiffReviewPanel } from "./components/DiffReviewPanel";
import { ConversationWelcome, MessageRow, TurnReviewBar } from "./components/MessageList";
import { SettingsPage } from "./components/SettingsPage";
import { Sidebar } from "./components/Sidebar";
import { highlightSource, modelOptionValue, parseModelOptionValue, usageLabel, usageTitle } from "./lib/format";
import { useModalFocusTrap } from "./lib/focus-trap";
import { I18nProvider, useI18n } from "./lib/i18n";

type PanelName = "preview" | "diff" | "files" | "terminal" | "goal" | "mcp";

const EMPTY_SNAPSHOT: AppSnapshot = {
  projects: [],
  threads: [],
  settings: { language: "en-US", theme: "system", defaultPermissionProfile: "agent" },
};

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

function AppContent(): JSX.Element {
  const { setLanguage, t } = useI18n();
  const [snapshot, setSnapshot] = useState<AppSnapshot>(EMPTY_SNAPSHOT);
  const [locations, setLocations] = useState<AppLocations>();
  const [activeProjectId, setActiveProjectId] = useState<string>();
  const [activeThreadId, setActiveThreadId] = useState<string>();
  const [messages, setMessages] = useState<AgentMessage[]>([]);
  const [models, setModels] = useState<PiModelInfo[]>([]);
  const [auth, setAuth] = useState<Array<{ providerId: string; type: "api_key" | "oauth" }>>([]);
  const [webSearch, setWebSearch] = useState<WebSearchSummary>({ enabled: false, configured: false });
  const [panel, setPanel] = useState<PanelName>();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const composerFocusRef = useRef<HTMLTextAreaElement | null>(null);
  const settingsCloseRef = useRef<HTMLButtonElement | null>(null);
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
    ? t("Image input enabled")
    : selectedModel
      ? t("Text-only model · choose an image-capable model to attach images")
      : t("Choose an image-capable model to enable image input");
  const imageCapabilitySummary = selectedModel?.input.includes("image")
    ? t("Image input on")
    : selectedModel
      ? t("Text-only · image input off")
      : t("Image input unavailable");

  useEffect(() => {
    setLanguage(snapshot.settings.language);
  }, [setLanguage, snapshot.settings.language]);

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

  const createThread = async (options?: { worktree?: boolean; title?: string }, projectId = activeProjectId): Promise<boolean> => {
    const project = snapshot.projects.find((candidate) => candidate.id === projectId);
    if (!project) return false;
    try {
      const thread = await window.zomi.projects.createThread(project.id, options?.title, options);
      clearThreadPlanMode(activeThreadId);
      setActiveProjectId(project.id);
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

  const forkThread = async (threadId = activeThreadId, messageId?: string): Promise<boolean> => {
    if (!threadId) return false;
    try {
      const thread = await window.zomi.projects.forkThread(threadId, messageId);
      clearThreadPlanMode(activeThreadId);
      setActiveProjectId(thread.projectId);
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

  const revertThread = async (messageId: string): Promise<void> => {
    if (!activeThreadId) return;
    try {
      const thread = await window.zomi.projects.revertThread(activeThreadId, messageId);
      clearThreadPlanMode(activeThreadId);
      setActiveThreadIdNow(thread.id);
      setPlanMode(false);
      setMessages([]);
      await refreshSnapshot();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  };

  const openSettings = useCallback((): void => {
    // Preview is an Electron WebContentsView, so it is rendered above the
    // renderer's z-index stack. Unmount it before showing the full-page
    // Settings surface rather than letting a stale native view cover it.
    setPanel(undefined);
    setSettingsOpen(true);
  }, []);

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
        openSettings();
      } else if (event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPaletteOpen((current) => !current);
      }
    };
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, [openSettings]);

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
          openSettings();
          return;
        }
        if (command.command.name === "/review") {
          clearComposer();
          setPanel("diff");
          return;
        }
        if (command.command.name === "/fork") {
          if (!await forkThread()) return;
          clearComposer();
          return;
        }
        if (command.command.name === "/worktree") {
          if (!await createThread({ worktree: true, title: "Worktree Thread" })) return;
          clearComposer();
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
        ? await addFileContexts(requestText, (path) => window.zomi.files.read(activeProject.id, path, activeThreadId))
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
      setLanguage(settings.language);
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
      const file = await window.zomi.files.choose(projectId, threadId);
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
    <div className={"app-shell theme-" + snapshot.settings.theme} lang={snapshot.settings.language} style={{ gridTemplateColumns: sidebarWidth + "px minmax(0, 1fr) auto" }}>
      <Sidebar
        projects={snapshot.projects}
        threads={threads}
        archivedThreads={archivedThreads}
        activeProjectId={activeProjectId}
        activeThreadId={activeThreadId}
        onProject={selectProject}
        onThread={activateThread}
        onOpenProject={openProject}
        onNewThreadInProject={(projectId) => void createThread(undefined, projectId)}
        onSettings={openSettings}
        onFork={(thread) => void forkThread(thread.id)}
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
            <span className="eyebrow">{t("WORKSPACE")}</span>
            <span className="crumb-title">{activeProject?.name ?? t("No Project selected")}</span>
            {activeThread ? <span className="crumb-muted">/ {activeThread.title}</span> : null}
          </div>
          <div className="topbar-actions">
            {activeThread ? <span className={"status-pill " + (assistantBusy ? "is-running" : "")}>{assistantBusy ? t("Working") : t("Ready")}</span> : null}
            {activeThread?.usage ? <span className="status-pill usage-pill" title={usageTitle(activeThread.usage)} aria-label={usageTitle(activeThread.usage)}>{usageLabel(activeThread.usage)}</span> : null}
            {activeThread && (contextInfo.agentsFiles.length > 0 || contextInfo.skills.length > 0) ? <span className="status-pill">{contextInfo.agentsFiles.length} AGENTS · {contextInfo.skills.length} {t("skills")}</span> : null}
            <button className="icon-button" aria-label={t("Open Settings")} title={t("Open Settings")} onClick={openSettings}><Settings size={15} strokeWidth={1.8} aria-hidden="true" /></button>
          </div>
        </header>
        {error ? <div className="error-banner" role="alert"><span>{error}</span><button onClick={() => setError(undefined)}>{t("Dismiss")}</button></div> : null}
        {!activeProject ? (
          <div className="empty-state"><div className="empty-orbit">Z</div><h1>{t("Build with a local agent.")}</h1><p>{t("Choose a folder on this device to start a private ZoMi workspace.")}</p><button className="primary-button" onClick={() => void openProject()}>{t("Open Project")}</button><span className="empty-hint">{t("Projects, sessions, credentials, and Goals stay on this computer.")}</span></div>
        ) : !activeThread ? (
          <div className="empty-state compact"><div className="empty-icon"><Plus size={23} strokeWidth={1.8} aria-hidden="true" /></div><h2>{t("Start a Thread")}</h2><p>{t("This Project is ready. Create a conversation to work with the local agent.")}</p><button className="primary-button" onClick={() => void createThread()}>{t("New Thread")}</button></div>
        ) : (
          <>
            <section className="message-list" aria-label={t("Agent conversation")} aria-busy={assistantBusy}>
              {messages.length === 0 ? <ConversationWelcome project={activeProject} onGoal={() => changeDraft("/goal ")} onFile={() => changeDraft((current) => current + " @")} onPanels={() => setPanel("files")} onPlan={() => changeDraft("/plan")} /> : null}
              {messages.map((message) => <MessageRow key={message.id} message={message} onOpenPreview={(url) => { setPreviewUrl(url); setPanel("preview"); void window.zomi.preview.open(url).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : String(reason))); }} onFork={(messageId) => void forkThread(activeThreadId, messageId)} onRevert={(messageId) => void revertThread(messageId)} />)}
              <TurnReviewBar messages={messages} onReview={() => setPanel("diff")} />
              {assistantBusy ? <div className="streaming-indicator"><span className="pulse-dot" /> {t("Agent is working…")}</div> : null}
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
              usage={activeThread.usage}
              projectId={activeProject.id}
              threadId={activeThread.id}
              pendingPermission={pendingPermission}
              onResolvePermission={resolvePermission}
              onCancelPermission={cancelPermission}
              composerRef={composerFocusRef}
            />
          </>
        )}
      </main>
      <RightRail panel={panel} onPanel={setPanel} panelWidth={panelWidth} onPanelWidth={setPanelWidth} previewUrl={previewUrl} onPreviewUrl={setPreviewUrl} onError={(message) => setError(message)}>
        {panel === "files" && activeProject ? <FilesPanel project={activeProject} threadId={activeThreadId} /> : null}
        {panel === "diff" && activeProject ? <DiffReviewPanel project={activeProject} threadId={activeThreadId} onComment={(path, line) => changeDraft((current) => (current ? current + "\n" : "") + "In " + path + ": " + line.trim())} /> : null}
        {panel === "terminal" && activeProject ? <TerminalPanel project={activeProject} threadId={activeThreadId} /> : null}
        {panel === "goal" ? <GoalPanel goal={goal} onVerify={runGoalVerification} onDispatch={dispatchGoalAction} /> : null}
        {panel === "mcp" ? <McpPanel projectId={activeProjectId} /> : null}
        {panel === "preview" ? <PreviewPanel url={previewUrl} state={previewState} onError={(message) => setError(message)} /> : null}
      </RightRail>
      {settingsOpen ? <SettingsPage settings={snapshot.settings} locations={locations} models={models} auth={auth} webSearch={webSearch} contextInfo={contextInfo} usageLabel={activeThread?.usage ? usageLabel(activeThread.usage) : undefined} onAuthChanged={() => void refreshAgentCatalog().catch((reason: unknown) => setError(reason instanceof Error ? reason.message : String(reason)))} onOAuth={(provider) => void loginWithPi(provider)} onWebSearchChanged={() => void window.zomi.webSearch.getConfig().then(setWebSearch).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : String(reason)))} onChange={(next) => void updateSettings(next)} onOpenMcp={() => { setSettingsOpen(false); setPanel("mcp"); }} onError={(message) => setError(message)} onClose={() => { setSettingsOpen(false); requestAnimationFrame(() => document.querySelector<HTMLButtonElement>('button[aria-label="' + t("Open Settings") + '"]')?.focus()); }} closeRef={(element) => { settingsCloseRef.current = element; }} /> : null}
      {paletteOpen ? <CommandPalette threads={threads} hasProject={Boolean(activeProject)} hasThread={Boolean(activeThread)} onClose={() => setPaletteOpen(false)} onThread={activateThread} onCommand={(id) => {
        if (id === "new-thread") void createThread();
        if (id === "new-worktree") void createThread({ worktree: true, title: "Worktree Thread" });
        if (id === "open-project") void openProject();
        if (id === "settings") openSettings();
        if (id === "review") setPanel("diff");
        if (id === "files") setPanel("files");
        if (id === "terminal") setPanel("terminal");
        if (id === "goal") setPanel("goal");
        if (id === "focus-composer") composerFocusRef.current?.focus();
        if (id === "fork-thread") void forkThread();
      }} /> : null}
      {authPrompt ? <AuthDialog key={authPrompt.requestId} request={authPrompt} info={authInfo} onResolve={respondAuthPrompt} /> : null}
      {archiveRequest ? <ConfirmDialog title="Archive Thread" message={"Archive “" + archiveRequest.title + "”? Its local Pi session will remain recoverable."} confirmLabel="Archive" onCancel={() => setArchiveRequest(undefined)} onConfirm={() => archiveThread(archiveRequest)} /> : null}
      {deleteRequest ? <ConfirmDialog title="Delete Thread" message={"Delete “" + deleteRequest.title + "”? Its local Pi session will be moved to the system Trash and its ZoMi metadata will be removed."} confirmLabel="Delete Thread" onCancel={() => setDeleteRequest(undefined)} onConfirm={() => deleteThread(deleteRequest)} /> : null}
      {renameRequest ? <TextEntryDialog title="Rename Thread" label="Thread title" initialValue={renameRequest.title} onCancel={() => setRenameRequest(undefined)} onSubmit={(title) => renameThread(renameRequest, title)} /> : null}
    </div>
  );
}

function RightRail({ panel, onPanel, panelWidth, onPanelWidth, children, previewUrl, onPreviewUrl, onError }: { panel?: PanelName; onPanel: (panel?: PanelName) => void; panelWidth: number; onPanelWidth: (width: number) => void; children: ReactNode; previewUrl: string; onPreviewUrl: (url: string) => void; onError: (message: string) => void }): JSX.Element {
  const { t } = useI18n();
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
  const buttons: Array<{ id: PanelName; label: string; icon: JSX.Element }> = [{ id: "preview", label: t("Preview"), icon: <CircleDot size={14} strokeWidth={1.8} aria-hidden="true" /> }, { id: "diff", label: t("Diff"), icon: <GitCompare size={14} strokeWidth={1.8} aria-hidden="true" /> }, { id: "files", label: t("Files"), icon: <Files size={14} strokeWidth={1.8} aria-hidden="true" /> }, { id: "terminal", label: t("Terminal"), icon: <SquareTerminal size={14} strokeWidth={1.8} aria-hidden="true" /> }, { id: "goal", label: t("Goal"), icon: <Target size={14} strokeWidth={1.8} aria-hidden="true" /> }, { id: "mcp", label: t("MCP"), icon: <Plug size={14} strokeWidth={1.8} aria-hidden="true" /> }];
  const panelTitles: Record<PanelName, string> = { preview: t("Preview"), diff: t("Diff"), files: t("Files"), terminal: t("Terminal"), goal: t("Goal"), mcp: t("MCP") };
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
  return <div className="right-context"><aside className="panel-rail" aria-label={t("Context panels")}>{buttons.map((button) => <button ref={(element) => { panelButtonRefs.current[button.id] = element; }} key={button.id} className={"rail-button " + (panel === button.id ? "is-active" : "")} aria-label={button.label} aria-pressed={panel === button.id} title={button.label} onClick={() => onPanel(panel === button.id ? undefined : button.id)}><span>{button.icon}</span><small>{button.label}</small></button>)}</aside>{panel ? <section className="context-panel" style={{ width: panelWidth }}><div className="panel-resizer" role="separator" aria-orientation="vertical" aria-label={t("Resize context panel")} aria-valuemin={280} aria-valuemax={640} aria-valuenow={panelWidth} tabIndex={0} onPointerDown={beginResize} onKeyDown={(event) => { if (event.key === "ArrowLeft") { event.preventDefault(); clampWidth(panelWidth + 24); } if (event.key === "ArrowRight") { event.preventDefault(); clampWidth(panelWidth - 24); } if (event.key === "Home") { event.preventDefault(); clampWidth(280); } if (event.key === "End") { event.preventDefault(); clampWidth(640); } }} /><div className="panel-header"><div><span className="eyebrow">{t("CONTEXT")}</span><h2>{panelTitles[panel]}</h2></div><button className="icon-button" onClick={() => onPanel(undefined)} aria-label={t("Close panel")}><X size={15} strokeWidth={1.8} aria-hidden="true" /></button></div>{panel === "preview" ? <div className="panel-preview-url"><button onClick={() => void window.zomi.preview.back()} aria-label={t("Back")} title={t("Back")}><ArrowLeft size={14} strokeWidth={1.8} aria-hidden="true" /></button><button onClick={() => void window.zomi.preview.forward()} aria-label={t("Forward")} title={t("Forward")}><ArrowRight size={14} strokeWidth={1.8} aria-hidden="true" /></button><input aria-label={t("Preview URL")} value={previewUrl} onChange={(event) => onPreviewUrl(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") void window.zomi.preview.open(previewUrl).catch((reason: unknown) => onError(reason instanceof Error ? reason.message : String(reason))); }} /><button onClick={() => void window.zomi.preview.reload()} aria-label={t("Refresh")} title={t("Refresh")}><RefreshCw size={14} strokeWidth={1.8} aria-hidden="true" /></button><button onClick={() => void window.zomi.preview.openExternal().catch((reason: unknown) => onError(reason instanceof Error ? reason.message : String(reason)))} aria-label={t("Open externally")} title={t("Open externally")}><ExternalLink size={14} strokeWidth={1.8} aria-hidden="true" /></button></div> : null}<div className="panel-content">{children}</div></section> : null}</div>;
}

function FilesPanel({ project, threadId }: { project: Project; threadId?: string }): JSX.Element {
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
    void window.zomi.files.tree(project.id, undefined, threadId).then((next) => {
      if (active) setTree(next);
    }).catch((reason: unknown) => {
      if (!active) return;
      setTree([]);
      setFileError(reason instanceof Error ? reason.message : String(reason));
    });
    return () => { active = false; };
  }, [project.id, threadId]);
  const revealSelected = async (): Promise<void> => {
    if (!selected) return;
    try {
      await window.zomi.files.reveal(project.id, selected.path, threadId);
      setFileError("");
    } catch (reason) {
      setFileError(reason instanceof Error ? reason.message : String(reason));
    }
  };
  return <div className="files-panel"><div className="panel-subtitle">{project.path}</div><input className="file-search" aria-label="Search filenames" placeholder="Search filenames" value={query} onChange={(event) => setQuery(event.target.value)} />{fileError ? <div className="panel-error" role="alert">{fileError}</div> : null}{visibleTree.length ? <div className="file-tree">{visibleTree.map((node) => <FileTreeNode key={node.relativePath} node={node} projectId={project.id} threadId={threadId} onSelect={(value) => { setFileError(""); setSelected(value); }} onError={(reason) => setFileError(reason)} expandMatches={Boolean(query.trim())} />)}</div> : <div className="panel-empty">No matching files.</div>}{selected ? <div className="file-preview"><div className="file-preview-heading"><div className="file-preview-title">{selected.path}</div><button className="tiny-button" onClick={() => void revealSelected()} aria-label="Reveal selected file" title="Reveal in Finder / file manager">Reveal</button></div><pre className="file-preview-code"><code dangerouslySetInnerHTML={{ __html: highlightSource(selected.content, selected.language) }} /></pre></div> : <div className="panel-empty">Select a file to preview it.</div>}</div>;
}

function FileTreeNode({ node, projectId, threadId, onSelect, onError, expandMatches = false }: { node: FileNode; projectId: string; threadId?: string; onSelect: (value: FileContent) => void; onError: (message: string) => void; expandMatches?: boolean }): JSX.Element {
  const [open, setOpen] = useState(node.kind === "directory" && expandMatches);
  useEffect(() => { if (expandMatches) setOpen(true); }, [expandMatches]);
  const icon = node.kind === "directory"
    ? open ? <ChevronDown className="tree-node-icon" size={13} strokeWidth={1.8} aria-hidden="true" /> : <ChevronRight className="tree-node-icon" size={13} strokeWidth={1.8} aria-hidden="true" />
    : <File className="tree-node-icon" size={13} strokeWidth={1.7} aria-hidden="true" />;
  return <div className="tree-node"><button className="tree-row" aria-label={(node.kind === "directory" ? "Toggle folder " : "Open file ") + node.relativePath} aria-expanded={node.kind === "directory" ? open : undefined} onClick={() => { if (node.kind === "directory") setOpen((value) => !value); else void window.zomi.files.read(projectId, node.relativePath, threadId).then(onSelect).catch((reason: unknown) => onError(reason instanceof Error ? reason.message : String(reason))); }}><span className="tree-node-icon-wrap">{icon}</span><span className="truncate">{node.name}</span></button>{open && node.children ? <div className="tree-children">{node.children.map((child) => <FileTreeNode key={child.relativePath} node={child} projectId={projectId} threadId={threadId} onSelect={onSelect} onError={onError} expandMatches={expandMatches} />)}</div> : null}</div>;
}

function TerminalPanel({ project, threadId }: { project: Project; threadId?: string }): JSX.Element {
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
  }, [project.id, threadId]);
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
      const session = await window.zomi.terminal.start(requestedProjectId, threadId);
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

function App(): JSX.Element {
  return <I18nProvider><AppContent /></I18nProvider>;
}

export default App;
