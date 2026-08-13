import { existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
let electronPath;
try {
  // Loading Electron here is intentionally single-process. If npm install did
  // not finish the postinstall download, Electron's own installer completes it
  // before any parallel test worker can try to load the same directory.
  electronPath = require("electron");
} catch (error) {
  throw new Error("Electron runtime could not be installed or loaded", { cause: error });
}

if (typeof electronPath !== "string" || !existsSync(electronPath)) {
  throw new Error("Electron runtime binary is missing: " + String(electronPath));
}

const result = spawnSync(electronPath, ["--version"], {
  encoding: "utf8",
  stdio: ["ignore", "pipe", "pipe"],
});
if (result.error) throw new Error("Electron runtime preflight failed: " + result.error.message);
if (result.status !== 0) {
  const detail = (result.stderr || result.stdout || "").trim();
  const signal = result.signal ? "; signal " + result.signal : "";
  throw new Error("Electron runtime preflight exited with code " + String(result.status) + signal + (detail ? ": " + detail : ""));
}

const version = (result.stdout || result.stderr || "").trim().split(/\r?\n/)[0] || "unknown version";
process.stdout.write("Electron runtime ready: " + version + "\n");
