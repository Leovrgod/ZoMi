import { useEffect, useMemo, useRef, useState, type JSX } from "react";
import { ArrowUp, AtSign, ImagePlus, Paperclip, Slash, Square, X } from "lucide-react";
import type { AgentImage, PermissionScope, PiModelInfo, PiSessionUsage, PiThinkingLevel, PiThinkingState, ZomiEvent } from "../../shared/domain";
import type { FileContent } from "../../shared/files";
import { SLASH_COMMANDS } from "../../shared/slash-commands";
import { formatModelOption, modelOptionValue } from "../lib/format";
import { useI18n } from "../lib/i18n";
import { ContextRing } from "./ContextRing";

type ComposerImage = AgentImage & { id: string; name: string; preview: string };

export function Composer(props: {
  value: string;
  onChange: (value: string) => void;
  onSend: () => void;
  onSteer: () => void;
  onStop: () => void;
  busy: boolean;
  planMode: boolean;
  onTogglePlan: () => void;
  models: PiModelInfo[];
  selectedModel: string;
  onModel: (value: string) => void;
  thinking: PiThinkingState;
  onThinking: (value: PiThinkingLevel) => void;
  images: ComposerImage[];
  files: FileContent[];
  imagesSupported: boolean;
  imageCapabilityLabel: string;
  imageCapabilitySummary: string;
  onAttachImages: (files: FileList | null) => void;
  onRemoveImage: (id: string) => void;
  onAttachFile: () => void;
  onRemoveFile: (path: string) => void;
  usage?: PiSessionUsage;
  projectId?: string;
  threadId?: string;
  pendingPermission?: Extract<ZomiEvent, { type: "permission.requested" }>;
  onResolvePermission?: (approved: boolean, scope: PermissionScope) => Promise<void>;
  onCancelPermission?: () => Promise<void>;
  composerRef?: { current: HTMLTextAreaElement | null };
}): JSX.Element {
  const { t } = useI18n();
  const inputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [dragging, setDragging] = useState(false);
  const [modelOpen, setModelOpen] = useState(false);
  const [modelQuery, setModelQuery] = useState("");
  const [mentions, setMentions] = useState<string[]>([]);
  const canSend = Boolean(props.value.trim() || props.images.length || props.files.length);
  const slashPrefix = props.value.trimStart();
  const commandSuggestions = slashPrefix.startsWith("/") && !/\s/.test(slashPrefix)
    ? SLASH_COMMANDS.filter((command) => command.name.startsWith(slashPrefix.toLowerCase()))
    : [];
  const mentionMatch = props.value.match(/(?:^|\s)@([^\s]*)$/);
  useEffect(() => {
    if (props.composerRef) props.composerRef.current = textareaRef.current;
  });
  useEffect(() => {
    if (!mentionMatch || !props.projectId) {
      setMentions([]);
      return;
    }
    const query = mentionMatch[1] ?? "";
    let active = true;
    void window.zomi.files.listPaths(props.projectId, query, props.threadId).then((paths) => {
      if (active) setMentions(paths.slice(0, 12));
    }).catch(() => {
      if (active) setMentions([]);
    });
    return () => { active = false; };
  }, [mentionMatch, props.projectId, props.threadId]);
  const groupedModels = useMemo(() => {
    const needle = modelQuery.trim().toLowerCase();
    const groups = new Map<string, PiModelInfo[]>();
    for (const model of props.models) {
      const haystack = (model.provider + " " + model.name + " " + model.id).toLowerCase();
      if (needle && !haystack.includes(needle)) continue;
      const list = groups.get(model.provider) ?? [];
      list.push(model);
      groups.set(model.provider, list);
    }
    return [...groups.entries()];
  }, [modelQuery, props.models]);
  const selectedLabel = props.models.find((model) => modelOptionValue(model.provider, model.id) === props.selectedModel);
  const insertMention = (path: string): void => {
    props.onChange(props.value.replace(/@([^\s]*)$/, "@" + path + " "));
    setMentions([]);
    textareaRef.current?.focus();
  };
  return (
    <div className={"composer-wrap " + (dragging ? "is-dragging" : "")} onDragOver={(event) => { if (!props.imagesSupported) return; event.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={(event) => { event.preventDefault(); setDragging(false); if (props.imagesSupported) props.onAttachImages(event.dataTransfer.files); }}>
      {props.pendingPermission && props.onResolvePermission && props.onCancelPermission ? (
        <div className="permission-card" role="dialog" aria-labelledby="permission-dialog-title">
          <div className="permission-card-title" id="permission-dialog-title">{t("Allow")} {props.pendingPermission.toolName}?</div>
          <p>{props.pendingPermission.reason}</p>
          <pre>{JSON.stringify(props.pendingPermission.input, null, 2)}</pre>
          <div className="permission-card-actions">
            <button type="button" onClick={() => void props.onCancelPermission?.()}>{t("Cancel")}</button>
            <button type="button" onClick={() => void props.onResolvePermission?.(false, "once")}>{t("Deny")}</button>
            <button type="button" onClick={() => void props.onResolvePermission?.(true, "once")}>{t("Allow once")}</button>
            <button type="button" onClick={() => void props.onResolvePermission?.(true, "thread")}>{t("This Thread")}</button>
            <button type="button" className="primary-button" onClick={() => void props.onResolvePermission?.(true, "workspace")}>{t("This Workspace")}</button>
          </div>
        </div>
      ) : null}
      <div className="composer">
        {props.images.length ? <div className="composer-images">{props.images.map((image) => <div className="composer-image" key={image.id}><img src={image.preview} alt={image.name} /><span className="truncate">{image.name}</span><button onClick={() => props.onRemoveImage(image.id)} aria-label={t("Remove {item}", { item: image.name })}><X size={13} strokeWidth={1.8} aria-hidden="true" /></button></div>)}</div> : null}
        {props.files.length ? <div className="composer-files">{props.files.map((file) => <div className="composer-file" key={file.path}><Paperclip size={13} strokeWidth={1.8} aria-hidden="true" /><span className="truncate" title={file.path}>{file.path}</span><button onClick={() => props.onRemoveFile(file.path)} aria-label={t("Remove file {item}", { item: file.path })}><X size={13} strokeWidth={1.8} aria-hidden="true" /></button></div>)}</div> : null}
        <textarea
          ref={textareaRef}
          aria-label={t("Message Pi")}
          value={props.value}
          onChange={(event) => props.onChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey || !event.shiftKey)) {
              event.preventDefault();
              props.onSend();
            }
          }}
          placeholder={props.planMode ? t("Plan a change without editing files…") : props.busy ? t("Queue a follow-up…") : t("Ask ZoMi to inspect, change, or verify your project…")}
          rows={3}
        />
        {commandSuggestions.length ? <div className="slash-hints" role="listbox" aria-label={t("Slash commands")}>{commandSuggestions.map((command) => <button type="button" role="option" key={command.name} onClick={() => props.onChange(command.name + (command.requiresArgument ? " " : ""))}><strong>{command.name}</strong><span>{command.description}</span></button>)}</div> : null}
        {mentions.length ? <div className="mention-hints" role="listbox" aria-label={t("File mentions")}>{mentions.map((path) => <button type="button" role="option" key={path} onClick={() => insertMention(path)}>{path}</button>)}</div> : null}
        <div className="composer-toolbar">
          <div className="composer-tools">
            <button className={"mode-chip " + (props.planMode ? "is-active" : "")} aria-pressed={props.planMode} onClick={props.onTogglePlan}>{props.planMode ? t("Plan Mode") : t("Agent Mode")}</button>
            <div className="model-picker">
              <button type="button" className="mode-chip" aria-label={t("Open model picker")} onClick={() => setModelOpen((value) => !value)}>{selectedLabel ? selectedLabel.name : t("Select model")}</button>
              <select className="sr-only" aria-label={t("Select model")} value={props.selectedModel} onChange={(event) => props.onModel(event.target.value)}>
                <option value="">{t("Select model")}</option>
                {props.models.map((model) => <option key={model.provider + ":" + model.id} value={modelOptionValue(model.provider, model.id)}>{formatModelOption(model)}</option>)}
              </select>
              {modelOpen ? (
                <div className="model-popover">
                  <input aria-label={t("Search models")} placeholder={t("Search models")} value={modelQuery} onChange={(event) => setModelQuery(event.target.value)} />
                  {groupedModels.map(([provider, models]) => (
                    <div key={provider} className="model-group">
                      <div className="eyebrow">{provider}</div>
                      {models.map((model) => (
                        <button type="button" key={model.provider + model.id} className={modelOptionValue(model.provider, model.id) === props.selectedModel ? "is-active" : ""} onClick={() => { props.onModel(modelOptionValue(model.provider, model.id)); setModelOpen(false); }}>
                          {model.name}<small>{model.input.includes("image") ? "image" : "text"}{model.authConfigured ? "" : " · auth needed"}</small>
                        </button>
                      ))}
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
            <select aria-label={t("Thinking level")} value={props.thinking.current} disabled={props.thinking.available.length < 2} onChange={(event) => props.onThinking(event.target.value as PiThinkingLevel)} title={props.thinking.available.length < 2 ? t("This model does not expose multiple reasoning levels") : t("Reasoning level")}>{props.thinking.available.map((level) => <option key={level} value={level}>{level === "off" ? t("Reasoning off") : t("Reasoning {level}", { level })}</option>)}</select>
            <button className="composer-icon" aria-label={t("Add @file context")} onClick={() => props.onChange(props.value + (props.value.endsWith(" ") || !props.value ? "@" : " @"))}><AtSign size={15} strokeWidth={1.8} aria-hidden="true" /></button>
            <button className="composer-icon" aria-label={t("Attach file")} title={t("Attach a workspace file")} onClick={props.onAttachFile}><Paperclip size={15} strokeWidth={1.8} aria-hidden="true" /></button>
            <button className="composer-icon" aria-label={t("Attach image")} disabled={!props.imagesSupported} title={props.imagesSupported ? t("Attach image") : props.imageCapabilityLabel} onClick={() => inputRef.current?.click()}><ImagePlus size={15} strokeWidth={1.8} aria-hidden="true" /></button>
            <input ref={inputRef} type="file" accept="image/*" multiple hidden onChange={(event) => { props.onAttachImages(event.target.files); event.target.value = ""; }} />
            <button className="composer-icon" aria-label={t("Slash commands")} onClick={() => props.onChange(props.value + "/")}><Slash size={15} strokeWidth={1.8} aria-hidden="true" /></button>
          </div>
          <div className="composer-submit">
            <ContextRing usage={props.usage} />
            <span className="shortcut-hint">{t("Enter to send")}</span>
            {props.busy ? <><button className="steer-button" onClick={props.onSteer} disabled={!canSend}>{t("Steer")}</button><button className="queue-button" onClick={props.onSend} disabled={!canSend}>{t("Queue")}</button><button className="stop-button" onClick={props.onStop}><Square size={13} strokeWidth={2} fill="currentColor" aria-hidden="true" /> {t("Stop")}</button></> : <button className="send-button" aria-label={t("Send message")} title={t("Send message")} onClick={props.onSend} disabled={!canSend}><ArrowUp size={15} strokeWidth={2.2} aria-hidden="true" /></button>}
          </div>
        </div>
      </div>
      <div className="composer-note"><span>{t("Local agent · tools wait for approval")}</span><span className={"composer-capability " + (props.imagesSupported ? "is-enabled" : "is-disabled")} title={props.imageCapabilityLabel}><ImagePlus size={11} strokeWidth={1.8} aria-hidden="true" /> {props.imageCapabilitySummary}</span></div>
    </div>
  );
}

export type { ComposerImage };
