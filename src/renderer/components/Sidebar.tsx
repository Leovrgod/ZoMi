import { useMemo, useState, type JSX, type PointerEvent as ReactPointerEvent } from "react";
import { FolderOpen, GitBranch, Pencil, Plus, Settings, Trash2, X } from "lucide-react";
import type { Project, Thread } from "../../shared/domain";
import { formatRelativeTime, formatWorkingElapsed } from "../../shared/relative-time";
import { shortcutModifier } from "../lib/format";
import { useI18n } from "../lib/i18n";

export function Sidebar(props: {
  projects: Project[];
  threads: Thread[];
  archivedThreads: Thread[];
  activeProjectId?: string;
  activeThreadId?: string;
  onProject: (id: string) => void;
  onThread: (id: string) => void;
  onOpenProject: () => void;
  onNewThreadInProject: (projectId: string) => void;
  onSettings: () => void;
  onArchive: (thread: Thread) => void;
  onDelete: (thread: Thread) => void;
  onRestore: (thread: Thread) => void;
  onRename: (thread: Thread) => void;
  onFork?: (thread: Thread) => void;
  width: number;
  onWidth: (width: number) => void;
}): JSX.Element {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const now = Date.now();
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
  const visibleThreads = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return props.threads;
    return props.threads.filter((thread) => thread.title.toLowerCase().includes(needle) || (thread.worktreeBranch ?? "").toLowerCase().includes(needle));
  }, [props.threads, query]);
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
      <div className="sidebar-section">
        <div className="section-label"><span>{t("PROJECTS")}</span><button className="tiny-button" aria-label={t("Open Project")} title={t("Open Project")} onClick={props.onOpenProject}><Plus size={14} strokeWidth={2} aria-hidden="true" /></button></div>
        {props.projects.length === 0 ? <p className="sidebar-empty">{t("Open a local folder to begin.")}</p> : props.projects.map((project) => (
          <div className="project-group" key={project.id}>
            <div className="project-row-wrap">
              <button className={"project-row " + (project.id === props.activeProjectId ? "is-active" : "")} aria-label={t("Open project {project}", { project: project.name })} onClick={() => props.onProject(project.id)}>
                <FolderOpen className="project-glyph" size={14} strokeWidth={1.8} aria-hidden="true" /><span className="truncate">{project.name}</span>
              </button>
              <button className="project-new-thread" aria-label={t("New Thread in {project}", { project: project.name })} title={t("New Thread in {project}", { project: project.name })} onClick={(event) => { event.stopPropagation(); props.onNewThreadInProject(project.id); }}><Plus size={14} strokeWidth={1.9} aria-hidden="true" /></button>
            </div>
            {project.id === props.activeProjectId ? (
              <>
                <input className="sidebar-search" aria-label={t("Search Threads")} placeholder={t("Search Threads in {project}", { project: project.name })} value={query} onChange={(event) => setQuery(event.target.value)} />
                {visibleThreads.length ? visibleThreads.map((thread) => (
                  <div key={thread.id} className={"thread-row " + (thread.id === props.activeThreadId ? "is-active" : "")} role="group">
                    <button className="thread-select" aria-label={t("Open {thread}", { thread: thread.title })} onClick={() => props.onThread(thread.id)} onDoubleClick={() => props.onRename(thread)}>
                      <span className={"thread-dot " + (thread.status === "running" ? "is-running" : "")} />
                      <span className="truncate">{thread.title}</span>
                      {thread.worktreeBranch ? <GitBranch className="thread-worktree" size={11} strokeWidth={1.8} aria-label={t("Worktree Thread")} /> : null}
                      {thread.status === "running" ? <span className="thread-time">{formatWorkingElapsed(thread.updatedAt, now)}</span> : <span className="thread-time">{formatRelativeTime(thread.updatedAt, now)}</span>}
                      {thread.status === "running" ? <span className="mini-spinner" /> : null}
                    </button>
                    <div className="thread-actions">
                      <button className="thread-action thread-rename" aria-label={t("Rename {thread}", { thread: thread.title })} title={t("Rename thread")} onClick={(event) => { event.stopPropagation(); props.onRename(thread); }}><Pencil size={12} strokeWidth={1.8} aria-hidden="true" /></button>
                      {props.onFork ? <button className="thread-action" aria-label={t("Fork {thread}", { thread: thread.title })} title={t("Fork thread")} onClick={(event) => { event.stopPropagation(); props.onFork?.(thread); }}>{t("Fork")}</button> : null}
                      <button className="thread-action" aria-label={t("Archive {thread}", { thread: thread.title })} title={t("Archive thread")} onClick={(event) => { event.stopPropagation(); props.onArchive(thread); }}><X size={13} strokeWidth={1.8} aria-hidden="true" /></button>
                      <button className="thread-action thread-delete" aria-label={t("Delete {thread}", { thread: thread.title })} title={t("Delete thread")} onClick={(event) => { event.stopPropagation(); props.onDelete(thread); }}><Trash2 size={12} strokeWidth={1.8} aria-hidden="true" /></button>
                    </div>
                  </div>
                )) : <p className="sidebar-empty">{t(query.trim() ? "No matching Threads" : "No Threads yet. Use + to start one.")}</p>}
              </>
            ) : null}
            {project.id === props.activeProjectId && props.archivedThreads.length > 0 ? <details className="archived-threads" open><summary>{t("ARCHIVED · {count}", { count: props.archivedThreads.length })}</summary>{props.archivedThreads.map((thread) => <div key={thread.id} className="archived-thread-row"><span className="thread-dot" /><span className="truncate">{thread.title}</span><button className="thread-restore" aria-label={t("Restore {thread}", { thread: thread.title })} title={t("Restore thread")} onClick={() => props.onRestore(thread)}>{t("Restore")}</button><button className="thread-restore thread-delete" aria-label={t("Delete {thread}", { thread: thread.title })} title={t("Delete thread")} onClick={() => props.onDelete(thread)}><Trash2 size={12} strokeWidth={1.8} aria-hidden="true" /></button></div>)}</details> : null}
          </div>
        ))}
      </div>
      <div className="sidebar-footer">
        <button className="sidebar-link" onClick={props.onSettings}><Settings className="ui-icon" size={14} strokeWidth={1.8} aria-hidden="true" /> {t("Settings")} <kbd>{shortcutModifier} ,</kbd></button>
        <div className="local-badge"><span className="online-dot" /> {t("Local-first · no ZoMi cloud")}</div>
      </div>
    </aside>
  );
}
