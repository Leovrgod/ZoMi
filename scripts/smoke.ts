import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { spawn } from "node:child_process";

const electronBinary = resolve("node_modules/.bin/electron");
const entry = resolve("out/main/index.js");
if (!existsSync(electronBinary) || !existsSync(entry)) {
  throw new Error("Build output or Electron binary is missing");
}

const child = spawn(electronBinary, [entry, "--no-sandbox", "--disable-gpu"], {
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
      terminateProcessTree(child, "SIGKILL");
    }, 1_000);
    forceTimer.unref();
  }, 5_000);
  child.once("exit", (code) => {
    clearTimeout(timer);
    resolveExit({ code, survived });
  });
});

if (!outcome.survived && outcome.code !== 0) {
  throw new Error("Electron exited early with code " + outcome.code + "\n" + output);
}
console.log("Electron smoke passed: process stayed alive for 5 seconds.");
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
