import { execFileSync } from "node:child_process";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { GitService } from "../../src/main/services/git-service";

const tempRoots: string[] = [];

afterEach(() => {
  for (const root of tempRoots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("Git service", () => {
  it("reports status/diff and commits only through its explicit method", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-git-"));
    tempRoots.push(root);
    execFileSync("git", ["init", "-q", root]);
    execFileSync("git", ["-C", root, "config", "user.email", "zomi-test@example.invalid"]);
    execFileSync("git", ["-C", root, "config", "user.name", "ZoMi Test"]);
    writeFileSync(join(root, "README.md"), "# ZoMi\n");
    const service = new GitService();
    const status = await service.status(root);
    expect(status.isRepository).toBe(true);
    expect(status.files.some((file) => file.path === "README.md")).toBe(true);
    execFileSync("git", ["-C", root, "add", "README.md"]);
    expect(await service.diff(root)).toContain("+# ZoMi");
    expect((await service.commit(root, "Add README")).toLowerCase()).toContain("readme");
    expect((await service.status(root)).files).toHaveLength(0);
  });

  it("does not expose sensitive file contents through the diff panel", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-git-sensitive-"));
    tempRoots.push(root);
    execFileSync("git", ["init", "-q", root]);
    execFileSync("git", ["-C", root, "config", "user.email", "zomi-test@example.invalid"]);
    execFileSync("git", ["-C", root, "config", "user.name", "ZoMi Test"]);
    writeFileSync(join(root, ".env"), "API_KEY=sk-test-secret-value\n");
    writeFileSync(join(root, "notes.txt"), "api_key=sk-test-secret-value\nBearer abc.def.ghi\n");
    execFileSync("git", ["-C", root, "add", ".env", "notes.txt"]);
    const diff = await new GitService().diff(root);
    expect(diff).toContain("[redacted sensitive file diff]");
    expect(diff).not.toContain("sk-test-secret-value");
    expect(diff).toContain("api_key=[redacted]");
    expect(diff).toContain("Bearer [redacted]");
  });

  it("rechecks the Project root after asynchronous Git work", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-git-root-validator-"));
    tempRoots.push(root);
    execFileSync("git", ["init", "-q", root]);
    let calls = 0;
    const validateRoot = (): string => {
      calls += 1;
      if (calls > 1) throw new Error("Project workspace changed; re-select the workspace");
      return realpathSync(root);
    };
    await expect(new GitService().diff(root, validateRoot)).rejects.toThrow(/workspace changed/);
    expect(calls).toBeGreaterThan(1);
  });

  it("creates a review snapshot and an isolated worktree", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-git-worktree-"));
    const worktree = join(tmpdir(), "zomi-git-worktree-checkout-" + Date.now());
    tempRoots.push(root, worktree);
    execFileSync("git", ["init", "-q", root]);
    execFileSync("git", ["-C", root, "config", "user.email", "zomi-test@example.invalid"]);
    execFileSync("git", ["-C", root, "config", "user.name", "ZoMi Test"]);
    writeFileSync(join(root, "README.md"), "# ZoMi\n");
    execFileSync("git", ["-C", root, "add", "README.md"]);
    execFileSync("git", ["-C", root, "commit", "-qm", "baseline"]);
    writeFileSync(join(root, "README.md"), "# Changed\n");
    const service = new GitService();
    const review = await service.review(root);
    expect(review.files.some((file) => file.path === "README.md")).toBe(true);
    await service.addWorktree(root, worktree, "zomi/testwt");
    expect((await service.status(worktree)).isRepository).toBe(true);
    await service.removeWorktree(root, worktree);
  });

  it("does not let inherited Git workspace variables redirect the real repository", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-git-env-root-"));
    const redirected = mkdtempSync(join(tmpdir(), "zomi-git-env-redirected-"));
    tempRoots.push(root, redirected);
    execFileSync("git", ["init", "-q", root]);
    execFileSync("git", ["init", "-q", redirected]);
    const previousDir = process.env.GIT_DIR;
    const previousWorkTree = process.env.GIT_WORK_TREE;
    process.env.GIT_DIR = join(redirected, ".git");
    process.env.GIT_WORK_TREE = redirected;
    try {
      const status = await new GitService().status(root);
      expect(status.isRepository).toBe(true);
      expect(status.error).toBeUndefined();
    } finally {
      if (previousDir === undefined) delete process.env.GIT_DIR;
      else process.env.GIT_DIR = previousDir;
      if (previousWorkTree === undefined) delete process.env.GIT_WORK_TREE;
      else process.env.GIT_WORK_TREE = previousWorkTree;
    }
  });
});
