import { useCallback, useEffect, useRef, useState, type JSX } from "react";
import { useModalFocusTrap } from "../lib/focus-trap";
import type { Project } from "../../shared/domain";
import type { GitReview } from "../../shared/git";
import { parseDiffLines } from "../../shared/git-diff";
import { gitStatusLabel } from "./git-status";

export function DiffReviewPanel({ project, threadId, onComment }: { project: Project; threadId?: string; onComment: (path: string, line: string) => void }): JSX.Element {
  const [review, setReview] = useState<GitReview>();
  const [status, setStatus] = useState("Loading changes…");
  const [selected, setSelected] = useState<string>();
  const [message, setMessage] = useState("");
  const [commitStatus, setCommitStatus] = useState("");
  const [pendingCommit, setPendingCommit] = useState<string>();
  const refresh = useCallback(() => {
    void window.zomi.git.review(project.id, threadId).then((next) => {
      setReview(next);
      if (!next.status.isRepository) {
        setStatus("Not a Git repository");
        setSelected(undefined);
        return;
      }
      setStatus((next.status.branch ?? "Git repository") + " · " + next.status.files.length + " changed");
      setSelected((current) => current && next.files.some((file) => file.path === current) ? current : next.files[0]?.path);
    }).catch((reason: unknown) => {
      setReview(undefined);
      setStatus(reason instanceof Error ? reason.message : String(reason));
    });
  }, [project.id, threadId]);
  useEffect(() => { refresh(); }, [refresh]);
  const commit = async (commitMessage: string): Promise<void> => {
    setCommitStatus("Committing…");
    try {
      await window.zomi.git.commit(project.id, commitMessage, threadId);
      setMessage("");
      setPendingCommit(undefined);
      setCommitStatus("Committed staged changes after explicit confirmation.");
      refresh();
    } catch (reason) {
      setCommitStatus(reason instanceof Error ? reason.message : String(reason));
    }
  };
  const selectedFile = review?.files.find((file) => file.path === selected);
  const lines = selectedFile ? parseDiffLines(selectedFile.patch) : [];
  return (
    <div className="diff-panel review-panel">
      <div className="panel-inline-actions"><span className="panel-subtitle">{status}</span><button className="tiny-button" onClick={refresh}>Refresh</button></div>
      {review?.status.files.length ? <div className="git-file-list" role="list" aria-label="Changed files">{review.status.files.map((file) => <button type="button" className={"git-file-row " + (file.path === selected ? "is-active" : "")} role="listitem" key={file.path} onClick={() => setSelected(file.path)}><span className="truncate">{file.path}</span><small>{gitStatusLabel(file)}</small></button>)}</div> : null}
      {selectedFile ? (
        <div className="review-file">
          <div className="review-file-header"><strong>{selectedFile.path}</strong><small>{selectedFile.status}</small></div>
          <div className="review-lines diff-view" aria-label="File diff">
            {lines.map((line, index) => (
              <button
                type="button"
                key={selectedFile.path + index}
                className={"review-line review-line-" + line.type}
                title="Comment on this line"
                onClick={() => {
                  if (line.type === "meta" || line.type === "hunk") return;
                  onComment(selectedFile.path, line.text);
                }}
              >
                <span className="review-gutter">{line.newLine ?? line.oldLine ?? ""}</span>
                <span className="review-text">{line.text || " "}</span>
              </button>
            ))}
          </div>
        </div>
      ) : <div className="panel-empty">No unstaged or staged diff.</div>}
      <div className="commit-box"><span className="eyebrow">EXPLICIT COMMIT</span><input aria-label="Commit message" value={message} onChange={(event) => setMessage(event.target.value)} placeholder="Commit message" /><button className="secondary-button" onClick={() => setPendingCommit(message.trim())} disabled={!message.trim()}>Review commit</button>{commitStatus ? <small role="status">{commitStatus}</small> : null}</div>
      {pendingCommit ? <ConfirmLocal title="Commit staged changes" message={"Commit “" + pendingCommit + "”? Only changes already staged in Git will be included."} confirmLabel="Confirm commit" onCancel={() => setPendingCommit(undefined)} onConfirm={() => commit(pendingCommit)} /> : null}
    </div>
  );
}

function ConfirmLocal({ title, message, confirmLabel, onCancel, onConfirm }: { title: string; message: string; confirmLabel: string; onCancel: () => void; onConfirm: () => Promise<void> }): JSX.Element {
  const dialogRef = useRef<HTMLDivElement>(null);
  useModalFocusTrap(dialogRef);
  return (
    <div className="permission-backdrop">
      <div ref={dialogRef} className="permission-dialog confirm-dialog" role="dialog" aria-modal="true" tabIndex={-1} onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); onCancel(); } }}>
        <span className="eyebrow">CONFIRM LOCAL ACTION</span>
        <h2>{title}</h2>
        <p>{message}</p>
        <div className="permission-actions">
          <button autoFocus onClick={onCancel}>Cancel</button>
          <button className="primary-button" onClick={() => void onConfirm()}>{confirmLabel}</button>
        </div>
      </div>
    </div>
  );
}
