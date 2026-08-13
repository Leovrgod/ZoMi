import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const configuredBinary = process.env.ZOMI_PACKAGED_BINARY?.trim();
const binaryCandidates = configuredBinary
  ? [resolve(configuredBinary)]
  : process.platform === "darwin"
    ? [
        resolve("dist/mac-" + process.arch + "/ZoMi.app/Contents/MacOS/ZoMi"),
        resolve("dist/mac-arm64/ZoMi.app/Contents/MacOS/ZoMi"),
        resolve("dist/mac-x64/ZoMi.app/Contents/MacOS/ZoMi"),
        resolve("dist/mac/ZoMi.app/Contents/MacOS/ZoMi"),
    ]
    : process.platform === "win32"
      ? [
          resolve("dist/win-unpacked/ZoMi.exe"),
          resolve("dist/win-current-source/win-unpacked/ZoMi.exe"),
          resolve("dist/win-release-ci/win-unpacked/ZoMi.exe"),
          resolve("dist/win-check-final-ui/win-unpacked/ZoMi.exe"),
        ]
      : [resolve("dist/linux-unpacked/ZoMi")];
const binary = binaryCandidates.find((candidate) => existsSync(candidate));
if (!binary) throw new Error("Packaged ZoMi binary is missing. Checked: " + binaryCandidates.join(", "));

const userDataDir = mkdtempSync(join(tmpdir(), "zomi-packaged-smoke-"));
const child = spawn(binary, ["--no-sandbox", "--disable-gpu", "--user-data-dir=" + userDataDir], {
  cwd: process.cwd(),
  env: { ...process.env, ELECTRON_NO_ATTACH_CONSOLE: "1" },
  stdio: ["ignore", "pipe", "pipe"],
  detached: process.platform !== "win32",
});
let output = "";
child.stdout.on("data", (chunk: Buffer) => { output += chunk.toString(); });
child.stderr.on("data", (chunk: Buffer) => { output += chunk.toString(); });

const outcome = await new Promise<{ code: number | null; survived: boolean }>((resolveExit) => {
  let survived = false;
  const timer = setTimeout(() => {
    survived = true;
    terminateProcessTree(child, "SIGTERM");
    const forceTimer = setTimeout(() => {
      if (child.exitCode === null) terminateProcessTree(child, "SIGKILL");
    }, 1_000);
    forceTimer.unref();
  }, 5_000);
  child.once("exit", (code) => {
    clearTimeout(timer);
    resolveExit({ code, survived });
  });
});

rmSync(userDataDir, { recursive: true, force: true });
if (!outcome.survived && outcome.code !== 0) throw new Error("Packaged ZoMi exited early with code " + outcome.code + "\n" + output);
console.log("Packaged Electron smoke passed: " + binary + " stayed alive for five seconds.");
if (output.trim()) console.log(output.trim());

function terminateProcessTree(processHandle: ReturnType<typeof spawn>, signal: NodeJS.Signals): void {
  if (processHandle.pid === undefined) return;
  if (process.platform === "win32") {
    processHandle.kill();
    return;
  }
  try {
    process.kill(-processHandle.pid, signal);
  } catch {
    processHandle.kill(signal);
  }
}
