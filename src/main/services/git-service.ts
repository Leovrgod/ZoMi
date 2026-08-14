import { execFile } from "node:child_process";
import { mkdirSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { promisify } from "node:util";
import { parseUnifiedDiff } from "../../shared/git-diff";
import type { GitReview, GitStatus } from "../../shared/git";
import { isSensitivePath } from "../../shared/permissions";
import { redactSensitiveText } from "../../shared/pi-events";
import { safeProcessEnvironment } from "../../shared/process-environment";
const execFileAsync = promisify(execFile);
type ValidateWorkspaceRoot = () => string;

export class GitService {
  async status(cwd: string, validateRoot?: ValidateWorkspaceRoot): Promise<GitStatus> {
    try {
      assertWorkspaceRoot(cwd, validateRoot);
      const { stdout } = await execFileAsync("git", ["-C", cwd, "status", "--porcelain=v1", "--branch"], { cwd, timeout: 10_000, maxBuffer: 2_000_000, env: safeProcessEnvironment(process.env) });
      assertWorkspaceRoot(cwd, validateRoot);
      const lines = stdout.split(/\r?\n/).filter(Boolean);
      const branchLine = lines.find((line) => line.startsWith("## "));
      const head = await this.revParse(cwd, "HEAD", validateRoot).catch(() => undefined);
      return { isRepository: true, branch: branchLine?.slice(3).split("...")[0], head, files: lines.filter((line) => !line.startsWith("## ")).map((line) => ({ index: line[0] ?? " ", worktree: line[1] ?? " ", path: line.slice(3) })) };
    } catch (error) {
      return { isRepository: false, files: [], error: redactSensitiveText(error instanceof Error ? error.message : String(error)) };
    }
  }

  async diff(cwd: string, validateRoot?: ValidateWorkspaceRoot): Promise<string> {
    try {
      assertWorkspaceRoot(cwd, validateRoot);
      const options = { cwd, timeout: 10_000, maxBuffer: 5_000_000, env: safeProcessEnvironment(process.env) };
      const unstaged = await execFileAsync("git", ["-C", cwd, "diff", "--no-ext-diff", "--", "."], options);
      assertWorkspaceRoot(cwd, validateRoot);
      const staged = await execFileAsync("git", ["-C", cwd, "diff", "--cached", "--no-ext-diff", "--", "."], options);
      assertWorkspaceRoot(cwd, validateRoot);
      return redactSensitiveText(sanitizeDiff([staged.stdout, unstaged.stdout].filter(Boolean).join("\n")));
    } catch (error) {
      throw new Error(redactSensitiveText(error instanceof Error ? error.message : String(error)));
    }
  }

  async review(cwd: string, validateRoot?: ValidateWorkspaceRoot): Promise<GitReview> {
    const status = await this.status(cwd, validateRoot);
    const diff = status.isRepository ? await this.diff(cwd, validateRoot) : "";
    return { status, diff, files: parseUnifiedDiff(diff) };
  }

  async revParse(cwd: string, rev = "HEAD", validateRoot?: ValidateWorkspaceRoot): Promise<string> {
    assertWorkspaceRoot(cwd, validateRoot);
    const { stdout } = await execFileAsync("git", ["-C", cwd, "rev-parse", rev], { cwd, timeout: 10_000, maxBuffer: 64_000, env: safeProcessEnvironment(process.env) });
    assertWorkspaceRoot(cwd, validateRoot);
    return stdout.trim();
  }

  async commonDir(cwd: string, validateRoot?: ValidateWorkspaceRoot): Promise<string> {
    assertWorkspaceRoot(cwd, validateRoot);
    const { stdout } = await execFileAsync("git", ["-C", cwd, "rev-parse", "--git-common-dir"], { cwd, timeout: 10_000, maxBuffer: 256_000, env: safeProcessEnvironment(process.env) });
    assertWorkspaceRoot(cwd, validateRoot);
    const raw = stdout.trim();
    return isAbsolute(raw) ? resolve(raw) : resolve(join(cwd, raw));
  }

  async addWorktree(projectCwd: string, worktreePath: string, branch: string, startPoint?: string, validateRoot?: ValidateWorkspaceRoot): Promise<void> {
    assertWorkspaceRoot(projectCwd, validateRoot);
    mkdirSync(dirname(worktreePath), { recursive: true });
    const args = startPoint
      ? ["-C", projectCwd, "worktree", "add", "-b", branch, worktreePath, startPoint]
      : ["-C", projectCwd, "worktree", "add", "-b", branch, worktreePath];
    try {
      await execFileAsync("git", args, { cwd: projectCwd, timeout: 30_000, maxBuffer: 1_000_000, env: safeProcessEnvironment(process.env) });
    } catch (error) {
      throw new Error(redactSensitiveText(error instanceof Error ? error.message : String(error)));
    }
    assertWorkspaceRoot(projectCwd, validateRoot);
  }

  async removeWorktree(projectCwd: string, worktreePath: string, validateRoot?: ValidateWorkspaceRoot): Promise<void> {
    assertWorkspaceRoot(projectCwd, validateRoot);
    try {
      await execFileAsync("git", ["-C", projectCwd, "worktree", "remove", "--force", worktreePath], { cwd: projectCwd, timeout: 30_000, maxBuffer: 1_000_000, env: safeProcessEnvironment(process.env) });
    } catch {
      await execFileAsync("git", ["-C", projectCwd, "worktree", "prune"], { cwd: projectCwd, timeout: 15_000, maxBuffer: 256_000, env: safeProcessEnvironment(process.env) }).catch(() => undefined);
    }
    assertWorkspaceRoot(projectCwd, validateRoot);
  }

  async commit(cwd: string, message: string, validateRoot?: ValidateWorkspaceRoot): Promise<string> {
    if (!message.trim()) throw new Error("Commit message is required");
    try {
      assertWorkspaceRoot(cwd, validateRoot);
      const { stdout } = await execFileAsync("git", ["-C", cwd, "commit", "-m", message.trim()], { cwd, timeout: 30_000, maxBuffer: 1_000_000, env: safeProcessEnvironment(process.env) });
      assertWorkspaceRoot(cwd, validateRoot);
      return redactSensitiveText(stdout.trim());
    } catch (error) {
      throw new Error(redactSensitiveText(error instanceof Error ? error.message : String(error)));
    }
  }
}

function assertWorkspaceRoot(cwd: string, validateRoot?: ValidateWorkspaceRoot): void {
  const expected = validateRoot?.();
  if (!expected) return;
  let canonical: string;
  try {
    canonical = realpathSync(cwd);
  } catch {
    throw new Error("Project workspace is unavailable; re-select the workspace");
  }
  const normalize = (value: string): string => value.replaceAll("\\", "/").replace(/\/+$/, "") || "/";
  const left = normalize(expected);
  const right = normalize(canonical);
  if ((process.platform === "win32" ? left.toLowerCase() : left) !== (process.platform === "win32" ? right.toLowerCase() : right)) throw new Error("Project workspace changed; re-select the workspace");
}

function sanitizeDiff(value: string): string {
  return value.split(/(?=^diff --git )/m).map((section) => {
    const header = section.match(/^diff --git a\/(.+?) b\/(.+)$/m);
    if (!header) return section;
    const firstPath = unquoteGitPath(header[1]);
    const secondPath = unquoteGitPath(header[2]);
    if (!isSensitivePath(firstPath) && !isSensitivePath(secondPath)) return section;
    return "diff --git a/" + firstPath + " b/" + secondPath + "\n[redacted sensitive file diff]\n";
  }).join("");
}

function unquoteGitPath(value: string): string {
  const trimmed = value.trim();
  if (trimmed.startsWith('"') && trimmed.endsWith('"')) return trimmed.slice(1, -1);
  return trimmed;
}
