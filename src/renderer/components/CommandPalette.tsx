import { useEffect, useMemo, useRef, useState, type JSX } from "react";
import { defaultCommandItems, filterPaletteItems, type CommandPaletteItem } from "../../shared/command-palette";
import type { Thread } from "../../shared/domain";
import { useI18n } from "../lib/i18n";

export function CommandPalette(props: {
  threads: Thread[];
  hasProject: boolean;
  hasThread: boolean;
  onClose: () => void;
  onCommand: (id: string) => void;
  onThread: (threadId: string) => void;
}): JSX.Element {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const items = useMemo(() => {
    const commands = defaultCommandItems(props.hasProject, props.hasThread);
    const threads: CommandPaletteItem[] = props.threads.map((thread) => ({
      id: "thread:" + thread.id,
      kind: "thread" as const,
      title: thread.title,
      hint: thread.worktreeBranch ?? "Thread",
      keywords: thread.title + " " + (thread.worktreeBranch ?? ""),
    }));
    return filterPaletteItems([...commands, ...threads], query);
  }, [props.hasProject, props.hasThread, props.threads, query]);
  useEffect(() => { inputRef.current?.focus(); }, []);
  useEffect(() => { setIndex(0); }, [query]);
  const select = (item: CommandPaletteItem): void => {
    if (item.kind === "thread") props.onThread(item.id.slice("thread:".length));
    else props.onCommand(item.id);
    props.onClose();
  };
  return (
    <div className="palette-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) props.onClose(); }}>
      <div className="palette" role="dialog" aria-label={t("Command palette")} onKeyDown={(event) => {
        if (event.key === "Escape") { event.preventDefault(); props.onClose(); }
        if (event.key === "ArrowDown") { event.preventDefault(); setIndex((current) => Math.min(items.length - 1, current + 1)); }
        if (event.key === "ArrowUp") { event.preventDefault(); setIndex((current) => Math.max(0, current - 1)); }
        if (event.key === "Enter" && items[index]) { event.preventDefault(); select(items[index]); }
      }}>
        <input ref={inputRef} aria-label={t("Search commands")} placeholder={t("Search Threads or run a command…")} value={query} onChange={(event) => setQuery(event.target.value)} />
        <div className="palette-list" role="listbox">
          {items.length === 0 ? <div className="palette-empty">{t("No matching Threads or commands")}</div> : items.map((item, itemIndex) => (
            <button key={item.id} type="button" role="option" aria-selected={itemIndex === index} className={"palette-item " + (itemIndex === index ? "is-active" : "")} onMouseEnter={() => setIndex(itemIndex)} onClick={() => select(item)}>
              <span>{item.title}</span>
              {item.hint ? <small>{item.hint}</small> : null}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
