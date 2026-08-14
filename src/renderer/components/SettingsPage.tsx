import { useEffect, useMemo, useRef, useState, type JSX } from "react";
import { ArrowLeft, CheckCircle2, ChevronDown, ClipboardPaste, Eye, EyeOff, X } from "lucide-react";
import type { AppLocations, AppSettings, PiContextInfo, PiModelInfo } from "../../shared/domain";
import type { WebSearchSummary } from "../../shared/web-search";
import { SETTINGS_SECTIONS, visibleSettingsSections, type SettingsSectionId } from "../../shared/settings-nav";
import { formatModelOption, modelOptionValue, parseModelOptionValue } from "../lib/format";
import { useI18n } from "../lib/i18n";

const MAX_VISIBLE_MODEL_RESULTS = 160;

export function SettingsPage(props: {
  settings: AppSettings;
  locations?: AppLocations;
  models: PiModelInfo[];
  auth: Array<{ providerId: string; type: "api_key" | "oauth" }>;
  webSearch: WebSearchSummary;
  contextInfo: PiContextInfo;
  usageLabel?: string;
  onAuthChanged: () => void;
  onOAuth: (provider: string) => void;
  onWebSearchChanged: () => void;
  onChange: (settings: AppSettings) => void;
  onOpenMcp: () => void;
  onError: (message: string) => void;
  onClose: () => void;
  closeRef?: (element: HTMLButtonElement | null) => void;
}): JSX.Element {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const [section, setSection] = useState<SettingsSectionId>("appearance");
  const [provider, setProvider] = useState("");
  const apiKeyRef = useRef<HTMLInputElement>(null);
  const [hasApiKey, setHasApiKey] = useState(false);
  const [apiKeyVisible, setApiKeyVisible] = useState(false);
  const [searchProvider, setSearchProvider] = useState<"brave" | "tavily">(props.webSearch.provider ?? "brave");
  const searchKeyRef = useRef<HTMLInputElement>(null);
  const [hasSearchKey, setHasSearchKey] = useState(false);
  const [searchKeyVisible, setSearchKeyVisible] = useState(false);
  const [defaultModelPickerOpen, setDefaultModelPickerOpen] = useState(false);
  const [modelQuery, setModelQuery] = useState("");
  const modelPickerRef = useRef<HTMLDivElement>(null);
  const settingsBodyRef = useRef<HTMLDivElement>(null);
  const sections = visibleSettingsSections(query);
  const providers = useMemo(() => {
    const configured = new Set(props.auth.map((item) => item.providerId));
    return [...new Set(props.models.map((model) => model.provider))].sort((left, right) => {
      const rank = (value: string): number => value === props.settings.defaultProvider ? 0 : configured.has(value) ? 1 : 2;
      return rank(left) - rank(right) || left.localeCompare(right);
    });
  }, [props.auth, props.models, props.settings.defaultProvider]);
  const preferredProvider = useMemo(() => {
    if (props.settings.defaultProvider && providers.includes(props.settings.defaultProvider)) return props.settings.defaultProvider;
    const configured = props.auth.find((item) => providers.includes(item.providerId))?.providerId;
    return configured ?? providers[0] ?? "";
  }, [props.auth, providers, props.settings.defaultProvider]);
  const defaultModel = props.settings.defaultProvider && props.settings.defaultModel ? modelOptionValue(props.settings.defaultProvider, props.settings.defaultModel) : "";
  const defaultModelInfo = useMemo(() => props.models.find((model) => modelOptionValue(model.provider, model.id) === defaultModel), [defaultModel, props.models]);
  const matchingModels = useMemo(() => {
    const needle = modelQuery.trim().toLowerCase();
    return props.models.filter((model) => !needle || (model.provider + " " + model.name + " " + model.id).toLowerCase().includes(needle));
  }, [modelQuery, props.models]);
  const visibleModelGroups = useMemo(() => {
    const groups = new Map<string, PiModelInfo[]>();
    for (const model of matchingModels.slice(0, MAX_VISIBLE_MODEL_RESULTS)) {
      const list = groups.get(model.provider) ?? [];
      list.push(model);
      groups.set(model.provider, list);
    }
    return [...groups.entries()];
  }, [matchingModels]);

  useEffect(() => {
    if (!provider || !providers.includes(provider)) setProvider(preferredProvider);
  }, [preferredProvider, provider, providers]);
  useEffect(() => {
    if (sections.length && !sections.some((item) => item.id === section)) setSection(sections[0].id);
  }, [section, sections]);
  useEffect(() => {
    if (!defaultModelPickerOpen) return;
    const closeOnOutsidePointer = (event: PointerEvent): void => {
      if (!(event.target instanceof Node) || !modelPickerRef.current?.contains(event.target)) setDefaultModelPickerOpen(false);
    };
    document.addEventListener("pointerdown", closeOnOutsidePointer);
    return () => document.removeEventListener("pointerdown", closeOnOutsidePointer);
  }, [defaultModelPickerOpen]);

  const scrollToSection = (id: SettingsSectionId): void => {
    setSection(id);
    requestAnimationFrame(() => settingsBodyRef.current?.querySelector<HTMLElement>("#settings-" + id)?.scrollIntoView({ block: "start" }));
  };
  const pasteSecret = async (input: HTMLInputElement | null, setHasValue: (value: boolean) => void, label: string): Promise<void> => {
    if (!input) return;
    try {
      if (!navigator.clipboard) throw new Error("Clipboard unavailable");
      const value = (await navigator.clipboard.readText()).trim();
      if (!value) {
        props.onError(label + " clipboard is empty.");
        input.focus();
        return;
      }
      input.value = value;
      setHasValue(true);
      input.focus();
    } catch {
      props.onError("ZoMi could not read the clipboard. Use ⌘V / Ctrl+V in the focused field instead.");
      input.focus();
    }
  };
  const saveKey = async (): Promise<void> => {
    const apiKey = apiKeyRef.current?.value.trim() ?? "";
    if (!provider || !apiKey) return;
    try {
      await window.zomi.agent.setApiKey(provider, apiKey);
      props.onAuthChanged();
    } catch (reason) {
      props.onError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      if (apiKeyRef.current) apiKeyRef.current.value = "";
      setHasApiKey(false);
      setApiKeyVisible(false);
    }
  };
  const removeKey = async (): Promise<void> => {
    if (!provider) return;
    try {
      await window.zomi.agent.removeAuth(provider);
      props.onAuthChanged();
    } catch (reason) {
      props.onError(reason instanceof Error ? reason.message : String(reason));
    }
  };
  const saveSearch = async (): Promise<void> => {
    const apiKey = searchKeyRef.current?.value.trim() ?? "";
    if (!apiKey) return;
    try {
      await window.zomi.webSearch.save({ enabled: true, provider: searchProvider, apiKey });
      props.onWebSearchChanged();
    } catch (reason) {
      props.onError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      if (searchKeyRef.current) searchKeyRef.current.value = "";
      setHasSearchKey(false);
      setSearchKeyVisible(false);
    }
  };
  const removeSearch = async (): Promise<void> => {
    if (!props.webSearch.configured) return;
    try {
      await window.zomi.webSearch.remove();
      props.onWebSearchChanged();
    } catch (reason) {
      props.onError(reason instanceof Error ? reason.message : String(reason));
    }
  };
  const selectDefaultModel = (value: string): void => {
    const selected = parseModelOptionValue(value);
    props.onChange({ ...props.settings, defaultProvider: selected?.provider, defaultModel: selected?.modelId });
    setDefaultModelPickerOpen(false);
    setModelQuery("");
  };
  const show = (id: SettingsSectionId): boolean => sections.some((item) => item.id === id);
  return (
    <div className="settings-overlay" role="dialog" aria-modal="true" aria-label={t("Settings")} onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); props.onClose(); } }}>
      <aside className="settings-nav">
        <div className="settings-nav-heading"><span className="eyebrow">{t("ZOMI DESKTOP")}</span><h1>{t("Settings")}</h1></div>
        <button type="button" className="settings-back" onClick={props.onClose}><ArrowLeft size={14} strokeWidth={1.8} aria-hidden="true" /> {t("Back to app")}</button>
        <label className="settings-search"><span className="sr-only">{t("Search Settings")}</span><input aria-label={t("Search Settings")} placeholder={t("Search Settings")} value={query} onChange={(event) => setQuery(event.target.value)} /></label>
        <nav aria-label={t("Settings sections")}>
          {sections.map((item) => <button key={item.id} type="button" className={section === item.id ? "is-active" : ""} onClick={() => scrollToSection(item.id)}>{t(item.label)}</button>)}
        </nav>
        {!sections.length ? <p className="settings-nav-empty">{t("No settings match “{query}”.", { query })}</p> : null}
        <div className="settings-nav-footer"><span className="settings-local-dot" /> {t("Stored locally on this device")}</div>
      </aside>
      <section className="settings-panel">
        <div className="settings-panel-header">
          <div><span className="eyebrow">{t("Settings")}</span><h2>{t(SETTINGS_SECTIONS.find((item) => item.id === section)?.label ?? "Settings")}</h2><p>{t("Configure ZoMi without leaving your local workspace.")}</p></div>
          <button ref={props.closeRef} className="icon-button" onClick={props.onClose} aria-label={t("Close panel")} title={t("Close Settings")}><X size={16} strokeWidth={1.8} aria-hidden="true" /></button>
        </div>
        <div className="settings-panel-body" ref={settingsBodyRef}>
          {!sections.length ? <div className="settings-empty-state"><h3>{t("No matching settings")}</h3><p>{t("Try a different search term or clear the filter.")}</p><button className="secondary-button" type="button" onClick={() => setQuery("")}>{t("Clear search")}</button></div> : null}
          {show("appearance") ? <div className="setting-group" id="settings-appearance"><span className="eyebrow">{t("Appearance")}</span><label>{t("Language")}<select value={props.settings.language} onChange={(event) => props.onChange({ ...props.settings, language: event.target.value as AppSettings["language"] })}><option value="en-US">{t("English")}</option><option value="zh-CN">{t("Simplified Chinese")}</option></select></label><label>{t("Theme")}<select value={props.settings.theme} onChange={(event) => props.onChange({ ...props.settings, theme: event.target.value as AppSettings["theme"] })}><option value="system">{t("System")}</option><option value="dark">{t("Dark")}</option><option value="light">{t("Light")}</option></select></label><p className="setting-help">{t("Use the system appearance or choose a fixed theme for long coding sessions.")}</p></div> : null}
          {show("permissions") ? <div className="setting-group" id="settings-permissions"><span className="eyebrow">{t("PERMISSIONS")}</span><label>{t("Default execution profile")}<select value={props.settings.defaultPermissionProfile} onChange={(event) => props.onChange({ ...props.settings, defaultPermissionProfile: event.target.value as AppSettings["defaultPermissionProfile"] })}><option value="read-only">{t("Read Only")}</option><option value="agent">{t("Agent")}</option><option value="full-access">{t("Full Access")}</option></select></label><p className="setting-help">{t("Tools are checked before they run. High-impact operations still ask in Full Access.")}</p></div> : null}
          {show("providers") ? <div className="setting-group" id="settings-providers"><span className="eyebrow">{t("PROVIDERS & AUTH")}</span><p className="setting-help">{t("Credentials are handed directly to the main process and stored in OS secure storage. ZoMi never displays or persists the key in the renderer.")}</p><label className="settings-field-label">{t("Provider")}<select className="auth-provider-select" value={provider} onChange={(event) => setProvider(event.target.value)}><option value="">{t("Select provider")}</option>{providers.map((item) => <option key={item} value={item}>{item}{props.auth.some((entry) => entry.providerId === item) ? " · " + t("configured") : ""}</option>)}</select></label><div className="secret-field"><input ref={apiKeyRef} className="auth-key-input" aria-label={t("Provider API key")} type={apiKeyVisible ? "text" : "password"} autoComplete="new-password" spellCheck={false} onChange={(event) => setHasApiKey(Boolean(event.target.value.trim()))} onPaste={() => requestAnimationFrame(() => setHasApiKey(Boolean(apiKeyRef.current?.value.trim())))} placeholder={t("Paste API key")} /><button type="button" className="input-action-button" aria-label={t("Paste provider API key")} title={t("Paste from clipboard")} onClick={() => void pasteSecret(apiKeyRef.current, setHasApiKey, t("Provider API key"))}><ClipboardPaste size={14} strokeWidth={1.8} aria-hidden="true" /></button><button type="button" className="input-action-button" aria-label={t(apiKeyVisible ? "Hide provider API key" : "Show provider API key")} title={t(apiKeyVisible ? "Hide provider API key" : "Show provider API key")} onClick={() => setApiKeyVisible((value) => !value)}><>{apiKeyVisible ? <EyeOff size={14} strokeWidth={1.8} aria-hidden="true" /> : <Eye size={14} strokeWidth={1.8} aria-hidden="true" />}</></button></div><p className="secret-hint">{t("Paste with ⌘V / Ctrl+V, or use the clipboard button. The field is cleared after saving.")}</p><div className="auth-actions"><button className="secondary-button" onClick={() => void saveKey()} disabled={!provider || !hasApiKey}>{t("Save key locally")}</button><button className="tiny-button" onClick={() => void props.onOAuth(provider)} disabled={!provider}>{t("Sign in with provider")}</button><button className="tiny-button" onClick={() => void removeKey()} disabled={!provider}>{t("Remove")}</button></div>{props.auth.length ? <div className="model-list auth-status-list">{props.auth.map((item) => <div key={item.providerId} className="model-row"><span>{item.providerId}</span><small><CheckCircle2 size={12} strokeWidth={1.8} aria-hidden="true" /> {item.type === "api_key" ? t("API key configured") : t("OAuth connected")}</small></div>)}</div> : <div className="settings-inline-note">{t("No provider credentials configured yet.")}</div>}</div> : null}
          {show("search") ? <div className="setting-group" id="settings-search"><span className="eyebrow">{t("WEB SEARCH")}</span><p className="setting-help">{t("Optional. Use your own search key or a Search MCP server. Search requests stay in the local adapter and require the same approval policy as other network tools.")}</p><label className="settings-field-label">{t("Search provider")}<select className="auth-provider-select" value={searchProvider} onChange={(event) => setSearchProvider(event.target.value as "brave" | "tavily")}><option value="brave">{t("Brave Search API")}</option><option value="tavily">{t("Tavily API")}</option></select></label><div className="secret-field"><input ref={searchKeyRef} className="auth-key-input" aria-label={t("Search API key")} type={searchKeyVisible ? "text" : "password"} autoComplete="new-password" spellCheck={false} onChange={(event) => setHasSearchKey(Boolean(event.target.value.trim()))} onPaste={() => requestAnimationFrame(() => setHasSearchKey(Boolean(searchKeyRef.current?.value.trim())))} placeholder={t("Paste Search API key")} /><button type="button" className="input-action-button" aria-label={t("Paste Search API key")} title={t("Paste from clipboard")} onClick={() => void pasteSecret(searchKeyRef.current, setHasSearchKey, t("Search API key"))}><ClipboardPaste size={14} strokeWidth={1.8} aria-hidden="true" /></button><button type="button" className="input-action-button" aria-label={t(searchKeyVisible ? "Hide Search API key" : "Show Search API key")} title={t(searchKeyVisible ? "Hide Search API key" : "Show Search API key")} onClick={() => setSearchKeyVisible((value) => !value)}><>{searchKeyVisible ? <EyeOff size={14} strokeWidth={1.8} aria-hidden="true" /> : <Eye size={14} strokeWidth={1.8} aria-hidden="true" />}</></button></div><p className="secret-hint">{props.webSearch.configured ? t("Configured with your {provider} credentials.", { provider: props.webSearch.provider ?? "" }) : t("Not configured. Keys stay in OS secure storage.")}</p><div className="auth-actions"><button className="secondary-button" onClick={() => void saveSearch()} disabled={!hasSearchKey}>{t("Save Web Search")}</button><button className="tiny-button" onClick={() => void removeSearch()} disabled={!props.webSearch.configured}>{t("Disable & Remove key")}</button></div></div> : null}
          {show("models") ? (
            <div className="setting-group" id="settings-models">
              <span className="eyebrow">{t("PI MODELS")}</span>
              <p className="setting-help">{props.models.length ? props.models.length + " " + t("models discovered from the installed runtime.") : t("No models are available yet.")} {t("Choose a default for new Threads; each Thread can still switch models from the composer.")}</p>
              <label className="settings-field-label">{t("Default Pi model")}
                <div className="settings-model-picker" ref={modelPickerRef}>
                  <select className="sr-only" aria-label={t("Default Pi model")} tabIndex={-1} value={defaultModel} onChange={(event) => selectDefaultModel(event.target.value)}><option value="">{t("Runtime default")}</option>{props.models.map((model) => <option key={model.provider + model.id} value={modelOptionValue(model.provider, model.id)}>{formatModelOption(model)}</option>)}</select>
                  <button type="button" className="settings-model-trigger" aria-label={t("Open model picker")} aria-haspopup="listbox" aria-expanded={defaultModelPickerOpen} onClick={() => setDefaultModelPickerOpen((value) => !value)}><span className="settings-model-trigger-copy"><strong>{defaultModelInfo?.name ?? t("Runtime default")}</strong><small>{defaultModelInfo ? defaultModelInfo.provider + " · " + (defaultModelInfo.input.includes("image") ? t("image") : t("text")) : t("Pi chooses the model")}</small></span><ChevronDown size={15} strokeWidth={1.8} aria-hidden="true" /></button>
                  {defaultModelPickerOpen ? <div className="settings-model-popover" role="listbox" aria-label={t("Default model options")} onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); setDefaultModelPickerOpen(false); } }}><input aria-label={t("Search default models")} autoFocus placeholder={t("Search models or providers")} value={modelQuery} onChange={(event) => setModelQuery(event.target.value)} />{!matchingModels.length ? <p className="settings-model-empty">{t("No matching models.")}</p> : <><button type="button" role="option" aria-selected={!defaultModel} className={!defaultModel ? "is-active" : ""} onClick={() => selectDefaultModel("")}><span><strong>{t("Runtime default")}</strong><small>{t("Let Pi choose the model")}</small></span>{!defaultModel ? <CheckCircle2 size={14} strokeWidth={1.8} aria-hidden="true" /> : null}</button>{visibleModelGroups.map(([modelProvider, models]) => <div className="settings-model-group" key={modelProvider}><span className="eyebrow">{modelProvider}</span>{models.map((model) => { const value = modelOptionValue(model.provider, model.id); const selected = value === defaultModel; return <button type="button" role="option" aria-selected={selected} className={selected ? "is-active" : ""} key={value} onClick={() => selectDefaultModel(value)}><span><strong>{model.name}</strong><small>{model.id} · {model.input.includes("image") ? t("image") : t("text")}{model.authConfigured ? " · " + t("ready") : " · " + t("auth needed")}</small></span>{selected ? <CheckCircle2 size={14} strokeWidth={1.8} aria-hidden="true" /> : null}</button>; })}</div>)}</>}{matchingModels.length > MAX_VISIBLE_MODEL_RESULTS ? <p className="settings-model-more">{t("Showing {visible} of {total}. Refine the search to see more.", { visible: MAX_VISIBLE_MODEL_RESULTS, total: matchingModels.length })}</p> : null}</div> : null}
                </div>
              </label>
              <div className="model-list"><div className="model-list-heading"><span>{t("Discovered models")}</span><small>{props.models.length > 12 ? t("Showing {visible} of {total}", { visible: 12, total: props.models.length }) : props.models.length + " " + t("available")}</small></div>{props.models.slice(0, 12).map((model) => <div key={model.provider + model.id} className="model-row"><span>{model.name}</span><small>{model.provider} · {model.input.includes("image") ? t("image") : t("text")}{model.authConfigured ? " · " + t("ready") : " · " + t("auth needed")}</small></div>)}</div>
            </div>
          ) : null}
          {show("advanced") ? <div className="setting-group" id="settings-advanced"><span className="eyebrow">{t("PI CONTEXT")}</span><p className="setting-help">{t("Conversation memory is compacted by the local agent. Goal state is stored separately on this computer.")}</p>{props.contextInfo.modelFallbackMessage ? <div className="panel-error" role="status">{props.contextInfo.modelFallbackMessage}</div> : null}<div className="model-list"><div className="model-row"><span>{t("Automatic compaction")}</span><small>{props.contextInfo.autoCompactionEnabled === undefined ? t("open a Thread to inspect") : props.contextInfo.autoCompactionEnabled ? t("enabled · Pi managed") : t("disabled · Pi managed")}</small></div>{props.contextInfo.activeModel ? <div className="model-row"><span>{t("Active session model")}</span><small>{props.contextInfo.activeModel.provider} · {props.contextInfo.activeModel.id}</small></div> : null}</div></div> : null}
          {show("skills") || show("advanced") ? <div className="setting-group" id="settings-skills"><span className="eyebrow">{t("PROJECT CONTEXT")}</span><p className="setting-help">{t("Detected project instructions and Skills for the active Thread.")}</p><div className="model-list"><div className="model-row"><span>AGENTS.md</span><small>{props.contextInfo.agentsFiles.length ? props.contextInfo.agentsFiles.join(" · ") : t("none detected")}</small></div><div className="model-row"><span>{t("Skills")}</span><small>{props.contextInfo.skills.length ? props.contextInfo.skills.map((skill) => skill.name).join(" · ") : t("none detected")}</small></div></div></div> : null}
          {show("mcp") ? <div className="setting-group" id="settings-mcp"><span className="eyebrow">{t("MCP")}</span><p className="setting-help">{t("Local stdio or HTTP servers. Tools use the same approval policy as built-in tools.")}</p><button className="secondary-button" onClick={props.onOpenMcp}>{t("Open MCP Servers")}</button></div> : null}
          {show("usage") ? <div className="setting-group" id="settings-usage"><span className="eyebrow">{t("USAGE")}</span><p className="setting-help">{t("Token totals come from the active Thread. Nothing is sent to a ZoMi service.")}</p><div className="usage-card">{props.usageLabel ?? t("Open a Thread to see context and token usage.")}</div></div> : null}
          {show("general") || show("advanced") ? <div className="setting-group" id="settings-general"><span className="eyebrow">{t("GENERAL & LOCAL DATA")}</span><p className="setting-help">{t("These are the local locations used by ZoMi. Credentials remain encrypted; the paths below do not expose their contents.")}</p><div className="local-path-list"><div className="local-path-row"><span>{t("ZoMi user data")}</span><code>{props.locations?.userDataDir ?? t("Loading…")}</code></div><div className="local-path-row"><span>{t("ZoMi database")}</span><code>{props.locations?.databasePath ?? t("Loading…")}</code></div><div className="local-path-row"><span>{t("Pi agent data")}</span><code>{props.locations?.piAgentDir ?? t("Loading…")}</code></div><div className="local-path-row"><span>{t("Pi sessions")}</span><code>{props.locations?.piSessionsDir ?? t("Loading…")}</code></div></div></div> : null}
          {show("advanced") ? <div className="setting-group"><span className="eyebrow">{t("ADVANCED / ABOUT")}</span><p className="setting-help">{t("ZoMi Desktop 0.1.0 · local-first runtime. No ZoMi-operated account, conversation, search, proxy, telemetry, or cloud persistence service is required.")}</p></div> : null}
          {show("advanced") ? <div className="setting-group"><span className="eyebrow">{t("SECURITY")}</span><p className="setting-help">{t("Renderer Node access is disabled. Credentials never enter renderer storage. Electron sandboxing is not a substitute for an OS-level agent sandbox.")}</p></div> : null}
        </div>
      </section>
    </div>
  );
}
