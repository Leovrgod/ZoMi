import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { _electron as electron } from "@playwright/test";

const configuredBinary = process.env.ZOMI_PACKAGED_BINARY?.trim();
const binaryCandidates = configuredBinary
  ? [resolve(configuredBinary)]
  : process.platform === "darwin"
    ? [
        resolve("dist/mac-" + process.arch + "/ZoMi.app/Contents/MacOS/ZoMi"),
        resolve("dist/mac-arm64/ZoMi.app/Contents/MacOS/ZoMi"),
        resolve("dist/mac-x64/ZoMi.app/Contents/MacOS/ZoMi"),
      ]
    : process.platform === "win32"
      ? [
          resolve("dist/win-unpacked/ZoMi.exe"),
          resolve("dist/win-current-source/win-unpacked/ZoMi.exe"),
          resolve("dist/win-release-ci/win-unpacked/ZoMi.exe"),
        ]
      : [resolve("dist/linux-unpacked/ZoMi")];
const binary = binaryCandidates.find((candidate) => existsSync(candidate));
if (!binary) throw new Error("Packaged ZoMi binary is missing. Checked: " + binaryCandidates.join(", "));

const userDataDir = mkdtempSync(join(tmpdir(), "zomi-packaged-e2e-"));
const projectDir = join(userDataDir, "project");
mkdirSync(projectDir);
let previewRequestCount = 0;
const previewServer = createServer((request, response) => {
  previewRequestCount += 1;
  const isSecondPage = request.url === "/second";
  response.writeHead(200, { "content-type": "text/html" });
  const body = isSecondPage
    ? "<!doctype html><title>ZoMi Packaged Preview Second</title><h1>Packaged Preview Second</h1>"
    : request.url === "/slow"
      ? "<!doctype html><title>ZoMi Packaged Preview Slow</title><h1>Packaged Preview Slow</h1>"
      : "<!doctype html><title>ZoMi Packaged Preview</title><h1>Packaged Preview OK</h1>";
  if (request.url === "/slow") setTimeout(() => response.end(body), 200);
  else response.end(body);
});
await new Promise<void>((resolveListen, rejectListen) => {
  previewServer.once("error", rejectListen);
  previewServer.listen(0, "127.0.0.1", () => resolveListen());
});
const previewAddress = previewServer.address();
if (!previewAddress || typeof previewAddress === "string") throw new Error("Could not start packaged Preview fixture");
const previewUrl = "http://127.0.0.1:" + previewAddress.port;
const previewRootUrl = previewUrl + "/";
const previewSecondUrl = previewUrl + "/second";
const previewSlowUrl = previewUrl + "/slow";
let app: Awaited<ReturnType<typeof electron.launch>> | undefined;

try {
  app = await electron.launch({
    executablePath: binary,
    args: ["--no-sandbox", "--disable-gpu", "--user-data-dir=" + userDataDir],
    env: { ...process.env, ELECTRON_NO_ATTACH_CONSOLE: "1" },
  });
  const page = await app.firstWindow();
  page.on("console", (message) => console.log("[packaged-renderer:" + message.type() + "] " + message.text()));
  page.on("pageerror", (error) => console.error("[packaged-renderer:error] " + error.message));
  await page.waitForLoadState("domcontentloaded");
  await page.getByRole("button", { name: "Open Project" }).first().waitFor({ state: "visible", timeout: 10_000 });
  const project = await page.evaluate((path) => window.zomi.app.addProject(path), projectDir);
  await page.evaluate((projectId) => window.zomi.projects.createThread(projectId, "Packaged Terminal E2E"), project.id);
  await page.reload();
  const projectButton = page.locator('button[aria-label="Open project project"]');
  await projectButton.waitFor({ state: "visible", timeout: 10_000 });
  await projectButton.click();
  await page.getByText("Packaged Terminal E2E", { exact: true }).waitFor({ state: "visible", timeout: 10_000 });
  await page.getByRole("button", { name: /Preview/ }).click();
  await page.locator(".preview-panel").waitFor({ state: "visible", timeout: 10_000 });
  const previewUrlInput = page.locator(".panel-preview-url input");
  await previewUrlInput.fill(previewUrl);
  await page.getByRole("button", { name: "Load Preview", exact: true }).click();
  try {
    await page.waitForFunction(() => document.querySelector(".preview-status")?.textContent?.trim() === "loaded", undefined, { timeout: 30_000 });
  } catch (error) {
    console.error("Packaged Preview state:", await page.locator(".preview-panel").innerText().catch(() => "<unavailable>"));
    throw error;
  }
  await previewUrlInput.fill(previewSecondUrl);
  await page.getByRole("button", { name: "Load Preview", exact: true }).click();
  await page.waitForFunction((expected) => (document.querySelector(".panel-preview-url input") as HTMLInputElement | null)?.value === expected, previewSecondUrl);
  await page.waitForFunction(() => document.querySelector(".preview-status")?.textContent?.trim() === "loaded");
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await page.waitForFunction((expected) => (document.querySelector(".panel-preview-url input") as HTMLInputElement | null)?.value === expected, previewRootUrl);
  await page.getByRole("button", { name: "Forward", exact: true }).click();
  await page.waitForFunction((expected) => (document.querySelector(".panel-preview-url input") as HTMLInputElement | null)?.value === expected, previewSecondUrl);
  const previewRequestsBeforeReload = previewRequestCount;
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  const previewReloadDeadline = Date.now() + 10_000;
  while (previewRequestCount <= previewRequestsBeforeReload && Date.now() < previewReloadDeadline) {
    await new Promise((resolveWait) => setTimeout(resolveWait, 25));
  }
  if (previewRequestCount <= previewRequestsBeforeReload) throw new Error("Packaged Preview Refresh did not reload the embedded page");
  await page.evaluate(async ({ slowUrl, finalUrl }) => {
    const slow = window.zomi.preview.open(slowUrl);
    await new Promise((resolve) => setTimeout(resolve, 25));
    const final = window.zomi.preview.open(finalUrl);
    await Promise.all([slow, final]);
  }, { slowUrl: previewSlowUrl, finalUrl: previewSecondUrl });
  await page.waitForFunction((expected) => (document.querySelector(".panel-preview-url input") as HTMLInputElement | null)?.value === expected, previewSecondUrl);
  await page.waitForFunction(() => document.querySelector(".preview-status")?.textContent?.trim() === "loaded");
  await page.getByRole("button", { name: "Close panel" }).click();
  await page.getByRole("button", { name: "Terminal", exact: true }).click();
  await page.getByRole("button", { name: "Start", exact: true }).evaluate((button) => {
    (button as HTMLButtonElement).click();
    (button as HTMLButtonElement).click();
  });
  await page.getByRole("button", { name: "Restart", exact: true }).waitFor({ state: "visible", timeout: 10_000 });
  await page.getByRole("button", { name: "Restart", exact: true }).click();
  const terminalInput = page.getByPlaceholder("Type a command…");
  try {
    await terminalInput.waitFor({ state: "visible", timeout: 10_000 });
  } catch (error) {
    console.error("Packaged Terminal panel:", (await page.locator(".context-panel").innerText().catch(() => "<unavailable>")).slice(0, 4_000));
    throw error;
  }
  await terminalInput.fill(process.platform === "win32" ? "echo zomi-packaged-terminal" : "printf zomi-packaged-terminal");
  await terminalInput.press("Enter");
  await page.getByText("zomi-packaged-terminal", { exact: false }).waitFor({ state: "visible", timeout: 10_000 });
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  console.log("Packaged Electron E2E passed: the packaged renderer loaded a real HTTP Preview and started a real Terminal with command output.");
} finally {
  await app?.close().catch(() => undefined);
  await new Promise<void>((resolveClose) => previewServer.close(() => resolveClose()));
  rmSync(userDataDir, { recursive: true, force: true });
}
