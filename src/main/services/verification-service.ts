import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import type { VerificationResult } from "../../shared/domain";
import { redactSensitiveText } from "../../shared/pi-events";
import { safeProcessEnvironment } from "../../shared/process-environment";

const MAX_OUTPUT = 200_000;
const DEFAULT_TIMEOUT_MS = 120_000;
type ValidateWorkspaceRoot = () => string;

/**
 * Runs an explicit Goal verification command in the active Project.
 * Permission decisions happen in AppRuntime before this service is called;
 * this service owns process lifecycle, timeout, output capture, and evidence.
 */
export class VerificationService {
  private readonly processes = new Set<ChildProcess>();

  async run(cwd: string, command: string, timeoutMs = DEFAULT_TIMEOUT_MS, validateRoot?: ValidateWorkspaceRoot): Promise<VerificationResult> {
    const trimmed = command.trim();
    if (!trimmed) throw new Error("Verification command is required");
    validateRoot?.();
    const displayCommand = redactSensitiveText(trimmed);

    return new Promise<VerificationResult>((resolve) => {
      let output = "";
      let settled = false;
      const child = spawn(trimmed, {
        cwd,
        shell: true,
        detached: process.platform !== "win32",
        windowsHide: true,
        env: { ...safeProcessEnvironment(process.env), ZOMI_GOAL_VERIFICATION: "1" } as Record<string, string>,
        stdio: ["ignore", "pipe", "pipe"],
      });
      this.processes.add(child);

      const append = (chunk: Buffer): void => {
        output = (output + chunk.toString()).slice(-MAX_OUTPUT);
      };
      child.stdout?.on("data", append);
      child.stderr?.on("data", append);

      const finish = (status: VerificationResult["status"], description: string, extraOutput = ""): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        this.processes.delete(child);
        let finalStatus = status;
        let finalDescription = description;
        let finalExtraOutput = extraOutput;
        let failureReason: VerificationResult["failureReason"];
        if (validateRoot) {
          try {
            validateRoot();
          } catch {
            // A command is allowed to create files inside the Project, but a
            // verification result is not valid evidence if the Project root
            // was removed or replaced while the child was running.
            finalStatus = "failed";
            failureReason = "workspace-changed";
            finalDescription = "Verification result rejected because the Project workspace changed; re-select the workspace";
            finalExtraOutput = [finalExtraOutput, "Workspace validation failed after the verification process ended."].filter(Boolean).join("\n");
          }
        }
        const combined = [output, finalExtraOutput].filter(Boolean).join("\n").slice(-MAX_OUTPUT);
        resolve({
          id: randomUUID(),
          command: displayCommand,
          description: finalDescription,
          failureReason,
          status: finalStatus,
          output: redactSensitiveText(combined) || undefined,
          createdAt: new Date().toISOString(),
        });
      };

      child.once("error", (error) => finish("failed", "Verification command could not start: " + displayCommand, error.message));
      child.once("close", (code, signal) => {
        if (code === 0) finish("passed", "Verification passed: " + displayCommand);
        else finish("failed", "Verification failed: " + displayCommand, "exitCode=" + String(code ?? "null") + (signal ? " signal=" + signal : ""));
      });
      const timer = setTimeout(() => {
        terminateProcessTree(child);
        finish("failed", "Verification timed out after " + Math.round(timeoutMs / 1_000) + " seconds: " + displayCommand, "The verification process was terminated.");
      }, timeoutMs);
      timer.unref();
    });
  }

  dispose(): void {
    for (const child of this.processes) terminateProcessTree(child);
    this.processes.clear();
  }
}

function terminateProcessTree(child: ChildProcess): void {
  if (child.pid === undefined) return;
  if (process.platform === "win32") {
    spawn("taskkill", ["/pid", String(child.pid), "/t", "/f"], { windowsHide: true, stdio: "ignore" }).unref();
    child.kill();
    return;
  }
  try {
    process.kill(-child.pid, "SIGTERM");
  } catch {
    child.kill("SIGTERM");
  }
}
