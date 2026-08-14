import { readdir, readFile, realpath, stat } from "node:fs/promises";
import { join, relative, extname, basename } from "node:path";
import { isPathInside, isSensitivePath, normalizeWorkspacePath } from "../../shared/permissions";
import type { FileNode } from "../../shared/files";

const IGNORED_DIRECTORIES = new Set([".git", "node_modules", "dist", "out", "release", ".DS_Store"]);
export type ValidateWorkspaceRoot = () => string;

export class FileService {
  async tree(root: string, relativePath = "", depth = 3, validateRoot?: ValidateWorkspaceRoot): Promise<FileNode[]> {
    const canonicalRoot = await this.canonicalWorkspaceRoot(root, validateRoot);
    const directory = await this.safePath(root, relativePath, validateRoot);
    const entries = await readdir(directory, { withFileTypes: true }).catch((error: unknown) => { throw stableFileServiceError("Could not list workspace files", error); });
    const nodes: FileNode[] = [];
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.name.startsWith(".") && entry.name !== ".env.example") continue;
      const childPath = join(directory, entry.name);
      const childRelative = relative(canonicalRoot, childPath);
      if (isSensitivePath(childRelative)) continue;
      if (entry.isDirectory() && IGNORED_DIRECTORIES.has(entry.name)) continue;
      if (entry.isDirectory()) {
        nodes.push({ name: entry.name, relativePath: childRelative, kind: "directory", children: depth > 0 ? await this.tree(root, childRelative, depth - 1, validateRoot) : [] });
      } else if (entry.isFile()) {
        const details = await stat(childPath).catch((error: unknown) => {
          if (isTransientFileRace(error)) return undefined;
          throw stableFileServiceError("Could not inspect a workspace file", error);
        });
        if (details) nodes.push({ name: entry.name, relativePath: childRelative, kind: "file", size: details.size });
      }
    }
    await this.canonicalWorkspaceRoot(root, validateRoot);
    return nodes;
  }

  async read(root: string, relativePath: string, validateRoot?: ValidateWorkspaceRoot): Promise<{ path: string; content: string; language: string }> {
    const path = await this.safePath(root, relativePath, validateRoot);
    return this.readResolved(root, path, validateRoot);
  }

  /** Resolve a user-requested file for a main-process reveal action. */
  async resolve(root: string, relativePath: string, validateRoot?: ValidateWorkspaceRoot): Promise<string> {
    return this.safePath(root, relativePath, validateRoot);
  }

  /**
   * Read a native-dialog selection through the same canonical workspace and
   * sensitive-file boundary as normal renderer file reads.
   */
  async readAbsolute(root: string, selectedPath: string, validateRoot?: ValidateWorkspaceRoot): Promise<{ path: string; content: string; language: string }> {
    const path = await this.safePath(root, selectedPath, validateRoot);
    return this.readResolved(root, path, validateRoot);
  }

  private async readResolved(root: string, path: string, validateRoot?: ValidateWorkspaceRoot): Promise<{ path: string; content: string; language: string }> {
    const canonicalRoot = await this.canonicalWorkspaceRoot(root, validateRoot);
    const details = await stat(path).catch((error: unknown) => {
      const code = error && typeof error === "object" && "code" in error ? String((error as { code?: unknown }).code ?? "") : "";
      throw new Error(code === "ENOENT" || code === "ENOTDIR" ? "File or directory does not exist" : "Could not inspect the requested workspace file");
    });
    if (!details.isFile()) throw new Error("Only files can be read");
    if (details.size > 2_000_000) throw new Error("File is larger than the 2 MB preview limit");
    const displayPath = relative(canonicalRoot, path);
    const content = await readFile(path, "utf8").catch((error: unknown) => {
      const code = error && typeof error === "object" && "code" in error ? String((error as { code?: unknown }).code ?? "") : "";
      throw new Error(code === "ENOENT" || code === "ENOTDIR" ? "File or directory does not exist" : "Could not read the requested workspace file");
    });
    await this.canonicalWorkspaceRoot(root, validateRoot);
    return { path: displayPath, content, language: this.languageFor(displayPath) };
  }

  async search(root: string, query: string, validateRoot?: ValidateWorkspaceRoot): Promise<Array<{ path: string; line: number; text: string }>> {
    const canonicalRoot = await this.canonicalWorkspaceRoot(root, validateRoot);
    const results: Array<{ path: string; line: number; text: string }> = [];
    const walk = async (relativeDirectory: string): Promise<void> => {
      await this.canonicalWorkspaceRoot(root, validateRoot);
      const directory = normalizeWorkspacePath(canonicalRoot, relativeDirectory);
      const entries = await readdir(directory, { withFileTypes: true }).catch((error: unknown) => {
        if (isTransientFileRace(error)) return [];
        throw stableFileServiceError("File search could not list workspace files", error);
      });
      for (const entry of entries) {
        const childPath = join(directory, entry.name);
        const childRelative = relative(canonicalRoot, childPath);
        if (isSensitivePath(childRelative)) continue;
        if (entry.isDirectory()) {
          if (!entry.name.startsWith(".") && !IGNORED_DIRECTORIES.has(entry.name)) await walk(relative(canonicalRoot, childPath));
          continue;
        }
        if (!entry.isFile() || entry.name.startsWith(".")) continue;
        const details = await stat(childPath).catch((error: unknown) => {
          if (isTransientFileRace(error)) return undefined;
          throw stableFileServiceError("File search could not inspect a workspace file", error);
        });
        if (!details || details.size > 1_000_000) continue;
        let content: string;
        try {
          content = await readFile(childPath, "utf8");
        } catch (error) {
          const code = error && typeof error === "object" && "code" in error ? String((error as { code?: unknown }).code ?? "") : "";
          // A file disappearing while a user edits the workspace is a normal
          // scan race; every other read failure must remain visible to the UI.
          if (code === "ENOENT" || code === "ENOTDIR") continue;
          throw new Error("File search could not read a workspace file" + (code ? " (" + code + ")" : ""));
        }
        content.split(/\r?\n/).forEach((line, index) => {
          if (line.toLowerCase().includes(query.toLowerCase())) results.push({ path: relative(canonicalRoot, childPath), line: index + 1, text: line.trim().slice(0, 240) });
        });
      }
    };
    await walk("");
    await this.canonicalWorkspaceRoot(root, validateRoot);
    return results.slice(0, 500);
  }

  async listPaths(root: string, query: string, validateRoot?: ValidateWorkspaceRoot): Promise<string[]> {
    const canonicalRoot = await this.canonicalWorkspaceRoot(root, validateRoot);
    const needle = query.trim().toLowerCase();
    const paths: string[] = [];
    const walk = async (relativeDirectory: string): Promise<void> => {
      if (paths.length >= 80) return;
      await this.canonicalWorkspaceRoot(root, validateRoot);
      const directory = normalizeWorkspacePath(canonicalRoot, relativeDirectory);
      const entries = await readdir(directory, { withFileTypes: true }).catch((error: unknown) => {
        if (isTransientFileRace(error)) return [];
        throw stableFileServiceError("Could not list workspace files", error);
      });
      for (const entry of entries) {
        if (paths.length >= 80) return;
        const childPath = join(directory, entry.name);
        const childRelative = relative(canonicalRoot, childPath);
        if (isSensitivePath(childRelative)) continue;
        if (entry.isDirectory()) {
          if (!entry.name.startsWith(".") && !IGNORED_DIRECTORIES.has(entry.name)) await walk(childRelative);
          continue;
        }
        if (!entry.isFile() || entry.name.startsWith(".")) continue;
        if (!needle || childRelative.toLowerCase().includes(needle) || entry.name.toLowerCase().includes(needle)) paths.push(childRelative);
      }
    };
    await walk("");
    await this.canonicalWorkspaceRoot(root, validateRoot);
    return paths;
  }

  languageFor(path: string): string { return extname(basename(path)).replace(".", "") || "text"; }

  private async safePath(root: string, relativePath: string, validateRoot?: ValidateWorkspaceRoot): Promise<string> {
    const lexical = normalizeWorkspacePath(root, relativePath);
    const canonicalRoot = await this.canonicalWorkspaceRoot(root, validateRoot);
    const canonical = await realpath(lexical).catch((error: unknown) => {
      const code = error && typeof error === "object" && "code" in error ? String((error as { code?: unknown }).code ?? "") : "";
      if (code === "ENOENT" || code === "ENOTDIR") throw new Error("File or directory does not exist");
      throw new Error("Could not resolve the requested workspace path");
    });
    await this.canonicalWorkspaceRoot(root, validateRoot);
    if (!isPathInside(canonicalRoot, canonical)) throw new Error("Path resolves outside the active workspace");
    if (isSensitivePath(relative(canonicalRoot, canonical))) throw new Error("Sensitive files require explicit approval and are not exposed through file context");
    return canonical;
  }

  private async canonicalWorkspaceRoot(root: string, validateRoot?: ValidateWorkspaceRoot): Promise<string> {
    const expected = validateRoot?.();
    const canonical = await realpath(root).catch((error: unknown) => { throw stableFileServiceError("Could not access the workspace", error); });
    if (expected && !sameWorkspacePath(expected, canonical)) throw new Error("Project workspace changed; re-select the workspace");
    return canonical;
  }
}

function sameWorkspacePath(left: string, right: string): boolean {
  const normalize = (value: string): string => value.replaceAll("\\", "/").replace(/\/+$/, "") || "/";
  const normalizedLeft = normalize(left);
  const normalizedRight = normalize(right);
  return process.platform === "win32" ? normalizedLeft.toLowerCase() === normalizedRight.toLowerCase() : normalizedLeft === normalizedRight;
}

function isTransientFileRace(error: unknown): boolean {
  return fileErrorCode(error) === "ENOENT" || fileErrorCode(error) === "ENOTDIR";
}

function fileErrorCode(error: unknown): string {
  return error && typeof error === "object" && "code" in error ? String((error as { code?: unknown }).code ?? "") : "";
}

function stableFileServiceError(operation: string, error: unknown): Error {
  const code = fileErrorCode(error);
  if (isTransientFileRace(error)) return new Error(operation + "; the workspace changed while it was being read");
  if (code === "EACCES" || code === "EPERM") return new Error(operation + "; permission denied");
  return new Error(operation + (code ? " (" + code + ")" : ""));
}
