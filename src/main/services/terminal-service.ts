import * as pty from "node-pty";
import { randomUUID } from "node:crypto";
import type { TerminalSession } from "../../shared/terminal";
import { safeProcessEnvironment } from "../../shared/process-environment";
type ValidateWorkspaceRoot = () => string;

export class TerminalService {
  private readonly sessions = new Map<string, { ownerId: string; child: pty.IPty }>();
  private readonly ownerSessions = new Map<string, string>();

  start(ownerId: string, cwd: string, onData: (sessionId: string, data: string) => void, onExit: (sessionId: string, exitCode: number) => void, validateRoot?: ValidateWorkspaceRoot): TerminalSession {
    if (!ownerId.trim()) throw new Error("Terminal owner is required");
    const activeCwd = validateRoot?.() ?? cwd;
    const previousSessionId = this.ownerSessions.get(ownerId);
    if (previousSessionId) this.stop(ownerId, previousSessionId);
    const sessionId = randomUUID();
    const shell = process.platform === "win32" ? (process.env.ComSpec ?? "cmd.exe") : (process.env.SHELL ?? "/bin/zsh");
    const child = pty.spawn(shell, [], {
      name: "xterm-256color",
      cols: 120,
      rows: 32,
      cwd: activeCwd,
      env: { ...safeProcessEnvironment(process.env), TERM: "xterm-256color" } as Record<string, string>,
    });
    this.sessions.set(sessionId, { ownerId, child });
    this.ownerSessions.set(ownerId, sessionId);
    child.onData((data) => onData(sessionId, data));
    child.onExit(({ exitCode }) => {
      const current = this.sessions.get(sessionId);
      if (current?.child === child) this.sessions.delete(sessionId);
      if (this.ownerSessions.get(ownerId) === sessionId) this.ownerSessions.delete(ownerId);
      onExit(sessionId, exitCode);
    });
    return { sessionId, cwd: activeCwd };
  }

  write(ownerId: string, sessionId: string, data: string, validateRoot?: ValidateWorkspaceRoot): void {
    validateRoot?.();
    this.get(ownerId, sessionId).write(data);
  }

  resize(ownerId: string, sessionId: string, cols: number, rows: number, validateRoot?: ValidateWorkspaceRoot): void {
    validateRoot?.();
    const safeCols = Math.max(40, Math.min(400, Math.floor(cols)));
    const safeRows = Math.max(8, Math.min(200, Math.floor(rows)));
    this.get(ownerId, sessionId).resize(safeCols, safeRows);
  }

  stop(ownerId: string, sessionId: string): void {
    // Stopping is cleanup, not workspace execution. The owning Project ID and
    // session ownership are sufficient, so a deleted/replaced workspace must
    // not prevent the app from releasing an already-open PTY.
    const session = this.sessions.get(sessionId);
    if (!session) return;
    if (session.ownerId !== ownerId) throw new Error("Terminal session does not belong to this Project");
    session.child.kill();
    this.sessions.delete(sessionId);
    if (this.ownerSessions.get(ownerId) === sessionId) this.ownerSessions.delete(ownerId);
  }

  dispose(): void {
    for (const [sessionId, session] of this.sessions) this.stop(session.ownerId, sessionId);
  }

  private get(ownerId: string, sessionId: string): pty.IPty {
    const session = this.sessions.get(sessionId);
    if (!session) throw new Error("Terminal session not found");
    if (session.ownerId !== ownerId) throw new Error("Terminal session does not belong to this Project");
    return session.child;
  }
}
