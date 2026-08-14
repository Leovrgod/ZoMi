import { copyFile, lstat, realpath } from "node:fs/promises";
import { basename, extname, resolve } from "node:path";
import { isPathInside } from "../../shared/permissions";

export type SessionFileTrash = (path: string) => Promise<void>;

/**
 * Owns the narrow destructive boundary used when a Thread is deleted. The
 * actual platform trash implementation is injected by the Electron main
 * process so this service remains testable without importing Electron.
 */
export class SessionFileService {
  constructor(private readonly trash: SessionFileTrash) {}

  async trashSessionFile(sessionFile: string, sessionsDir: string, referencedSessionFiles: readonly string[]): Promise<void> {
    const sessionDirectory = resolve(sessionsDir);
    const candidate = resolve(sessionFile);
    if (!isPathInside(sessionDirectory, candidate)) {
      throw new Error("Refusing to delete a Pi session outside ZoMi's local session directory");
    }
    if (referencedSessionFiles.some((reference) => resolve(reference) === candidate)) {
      throw new Error("This Pi session is still referenced by another Thread");
    }

    let details: Awaited<ReturnType<typeof lstat>>;
    try {
      details = await lstat(candidate);
    } catch (error) {
      const code = error && typeof error === "object" && "code" in error ? String((error as { code?: unknown }).code ?? "") : "";
      if (code === "ENOENT") return;
      throw new Error("Could not inspect the Pi session before deletion" + (code ? " (" + code + ")" : ""));
    }
    if (!details.isFile()) throw new Error("The Pi session path is not a regular file");

    let canonicalDirectory: string;
    let canonicalCandidate: string;
    try {
      [canonicalDirectory, canonicalCandidate] = await Promise.all([realpath(sessionDirectory), realpath(candidate)]);
    } catch (error) {
      const code = error && typeof error === "object" && "code" in error ? String((error as { code?: unknown }).code ?? "") : "";
      throw new Error("Could not canonicalize the Pi session before deletion" + (code ? " (" + code + ")" : ""));
    }
    if (!isPathInside(canonicalDirectory, canonicalCandidate)) {
      throw new Error("Refusing to delete a Pi session that resolves outside ZoMi's local session directory");
    }

    const canonicalReferences = await Promise.all(referencedSessionFiles.map(async (reference) => {
      try {
        return await realpath(resolve(reference));
      } catch {
        return resolve(reference);
      }
    }));
    if (canonicalReferences.includes(canonicalCandidate)) {
      throw new Error("This Pi session is still referenced by another Thread");
    }
    await this.trash(candidate);
  }

  async copySessionFile(sessionFile: string, destFile: string, sessionsDir: string): Promise<string> {
    const sessionDirectory = resolve(sessionsDir);
    const source = resolve(sessionFile);
    const destination = resolve(destFile);
    if (!isPathInside(sessionDirectory, source) || !isPathInside(sessionDirectory, destination)) {
      throw new Error("Refusing to copy a Pi session outside ZoMi's local session directory");
    }
    const [canonicalDirectory, canonicalSource] = await Promise.all([realpath(sessionDirectory), realpath(source)]);
    if (!isPathInside(canonicalDirectory, canonicalSource)) {
      throw new Error("Refusing to copy a Pi session that resolves outside ZoMi's local session directory");
    }
    const details = await lstat(canonicalSource);
    if (!details.isFile()) throw new Error("The Pi session path is not a regular file");
    await copyFile(canonicalSource, destination);
    return destination;
  }

  forkDestination(sessionsDir: string, threadId: string, sourceFile: string): string {
    const extension = extname(sourceFile) || ".jsonl";
    const safeName = "zomi-fork-" + threadId.replace(/[^A-Za-z0-9_-]/g, "") + extension;
    return resolve(sessionsDir, basename(safeName));
  }
}
