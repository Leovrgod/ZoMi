import type { JSX, ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { CornerDownRight } from "lucide-react";
import type { AgentMessage, Project } from "../../shared/domain";
import { findLocalPreviewUrl, isAllowedPreviewUrl } from "../../shared/preview";
import { humanToolLabel, toolChangedPaths } from "../../shared/tool-labels";
import { highlightSource, imageDataUrl } from "../lib/format";
import { useI18n } from "../lib/i18n";

export function ConversationWelcome({ project, onGoal, onFile, onPanels, onPlan }: { project: Project; onGoal: () => void; onFile: () => void; onPanels: () => void; onPlan?: () => void }): JSX.Element {
  const { t } = useI18n();
  return <div className="conversation-welcome"><div className="welcome-kicker">{t("READY IN")} {project.name.toUpperCase()}</div><h1>{t("What are we building?")}</h1><p>{t("Ask for an explanation, a change, or a verification step. Plan first when the work is large.")}</p><div className="suggestion-grid"><button onClick={onGoal}><span>/goal</span> {t("Make a durable plan")}</button><button onClick={onFile}><span>@file</span> {t("Add file context in the composer")}</button><button onClick={onPanels}><span>{t("FILES")}</span> {t("Inspect the workspace")}</button>{onPlan ? <button onClick={onPlan}><span>/plan</span> {t("Think before editing")}</button> : null}</div></div>;
}
export function MessageRow({ message, onOpenPreview, onFork, onRevert }: {
  message: AgentMessage;
  onOpenPreview: (url: string) => void;
  onFork?: (messageId: string) => void;
  onRevert?: (messageId: string) => void;
}): JSX.Element {
  const { t } = useI18n();
  if (message.role === "tool") {
    const localPreviewUrl = message.toolName === "bash" && !message.isError ? findLocalPreviewUrl(message.toolResult) : undefined;
    const hasToolResult = message.toolResult !== undefined;
    const permissionState = message.permissionOutcome === "denied" ? t("Denied") : message.permissionOutcome === "cancelled" ? t("Cancelled") : undefined;
    return <div className={"tool-card " + (message.isError ? "tool-error " : "") + (permissionState ? "tool-permission-" + message.permissionOutcome : "")}><div className="tool-card-header"><CornerDownRight className="tool-icon" size={14} strokeWidth={1.8} aria-hidden="true" /><strong>{humanToolLabel(message.toolName, message.toolArgs)}</strong><span className="tool-state">{permissionState ?? (message.isError ? t("Failed") : hasToolResult ? t("Completed") : t("Running"))}</span></div>{localPreviewUrl ? <button className="preview-suggestion" onClick={() => onOpenPreview(localPreviewUrl)}>{t("Open local Preview")} · {localPreviewUrl}</button> : null}<details><summary>{t("Inspect call")}</summary><pre>{JSON.stringify(message.toolArgs, null, 2)}</pre>{hasToolResult ? <pre>{JSON.stringify(message.toolResult, null, 2)}</pre> : null}</details></div>;
  }
  if (message.role === "system") return <div role={message.isError ? "alert" : "status"} className={"system-message " + (message.isError ? "is-error" : "")}>{message.text}</div>;
  return (
    <article className={"message-row message-" + message.role + (message.thinking ? " thinking-message" : "")}>
      <div className="message-avatar">{message.role === "user" ? "You" : "Z"}</div>
      <div className="message-body">
        <div className="message-meta">{message.role === "user" ? t("You") : message.thinking ? t("Reasoning") : "ZoMi"}</div>
        {message.images?.length ? <div className="message-images">{message.images.map((image, index) => <img key={image.mimeType + index} src={imageDataUrl(image)} alt={t("Attached image")} />)}</div> : null}
        <div className="markdown"><ReactMarkdown remarkPlugins={[remarkGfm]} components={{ code: MarkdownCode, a: MarkdownLink }}>{message.text}</ReactMarkdown></div>
        <div className="message-actions">
          <button type="button" className="tiny-button" onClick={() => void navigator.clipboard.writeText(message.text)}>{t("Copy")}</button>
          {message.role === "user" && onFork ? <button type="button" className="tiny-button" onClick={() => onFork(message.id)}>{t("Fork")}</button> : null}
          {message.role === "user" && onRevert ? <button type="button" className="tiny-button" onClick={() => onRevert(message.id)}>{t("Revert to here")}</button> : null}
        </div>
      </div>
    </article>
  );
}

export function TurnReviewBar({ messages, onReview }: { messages: AgentMessage[]; onReview: () => void }): JSX.Element | null {
  const { t } = useI18n();
  const paths = toolChangedPaths(messages);
  if (!paths.length) return null;
  return <div className="turn-review"><span>{t("Changed {count} file(s)", { count: paths.length })}</span><button type="button" className="tiny-button" onClick={onReview}>{t("Review")}</button></div>;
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
