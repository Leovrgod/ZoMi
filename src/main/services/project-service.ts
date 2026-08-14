import { basename, resolve } from "node:path";
import { realpathSync, statSync } from "node:fs";
import { realpath, stat } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import type { Project, Thread, ThreadCreateOptions } from "../../shared/domain";
import type { AppDatabase } from "../persistence/database";

export class ProjectService {
  constructor(private readonly db: AppDatabase) {}

  async addProject(inputPath: string): Promise<Project> {
    const canonicalPath = await realpath(resolve(inputPath));
    if (!(await stat(canonicalPath)).isDirectory()) throw new Error("A Project must point to a directory");
    const existing = this.db.getProjectByPath(canonicalPath);
    if (existing) return existing;
    const now = new Date().toISOString();
    return this.db.upsertProject({ id: randomUUID(), name: basename(canonicalPath) || canonicalPath, path: canonicalPath, createdAt: now, updatedAt: now });
  }

  listProjects(): Project[] { return this.db.listProjects(); }
  listThreads(projectId?: string): Thread[] { return this.db.listThreads(projectId); }

  getProject(id: string): Project {
    const project = this.db.getProject(id);
    if (!project) throw new Error("Project not found");
    return project;
  }

  /**
   * Resolve the workspace root at every main-process operation boundary.
   * Projects are persisted by canonical path, so a later replacement of that
   * directory with a symlink/junction must not silently retarget Pi, Git,
   * Terminal, MCP, or Goal verification to a different workspace.
   */
  getProjectPath(id: string): string {
    const project = this.getProject(id);
    let canonicalPath: string;
    try {
      canonicalPath = realpathSync(project.path);
      if (!statSync(canonicalPath).isDirectory()) throw new Error("not a directory");
    } catch {
      throw new Error("Project workspace is unavailable; re-select the workspace");
    }
    const comparableStored = process.platform === "win32" ? project.path.toLowerCase() : project.path;
    const comparableCanonical = process.platform === "win32" ? canonicalPath.toLowerCase() : canonicalPath;
    if (comparableStored !== comparableCanonical) {
      throw new Error("Project workspace changed; re-select the workspace");
    }
    return project.path;
  }

  getThread(id: string): Thread {
    const thread = this.db.getThread(id);
    if (!thread) throw new Error("Thread not found");
    return thread;
  }

  createThread(projectId: string, title = "New Thread", options: ThreadCreateOptions = {}): Thread {
    this.getProject(projectId);
    const now = new Date().toISOString();
    return this.db.upsertThread({
      id: randomUUID(),
      projectId,
      title: (options.title ?? title).trim() || "New Thread",
      status: "idle",
      createdAt: now,
      updatedAt: now,
      forkedFromThreadId: options.forkedFromThreadId,
      forkContext: options.forkContext,
    });
  }

  renameThread(threadId: string, title: string): Thread {
    const thread = this.getThread(threadId);
    return this.db.upsertThread({ ...thread, title: title.trim() || thread.title, updatedAt: new Date().toISOString() });
  }

  updateThread(thread: Thread): Thread { return this.db.upsertThread({ ...thread, updatedAt: new Date().toISOString() }); }

  archiveThread(threadId: string): Thread {
    return this.updateThread({ ...this.getThread(threadId), status: "archived" });
  }

  unarchiveThread(threadId: string): Thread {
    const thread = this.getThread(threadId);
    if (thread.status !== "archived") return thread;
    return this.updateThread({ ...thread, status: "idle" });
  }

  deleteThread(threadId: string): Thread {
    const thread = this.getThread(threadId);
    this.db.deleteThread(threadId);
    return thread;
  }
}
