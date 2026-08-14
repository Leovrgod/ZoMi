import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { _electron as electron, type Page } from "@playwright/test";

const userDataDir = mkdtempSync(join(tmpdir(), "zomi-e2e-"));
const projectDir = join(userDataDir, "project");
const secondProjectDir = join(userDataDir, "second-project");
const piAgentDir = join(userDataDir, "pi-agent");
mkdirSync(projectDir);
mkdirSync(secondProjectDir);
mkdirSync(piAgentDir);
writeFileSync(join(projectDir, "fixture.txt"), "fixture content\n");
writeFileSync(join(projectDir, "other.txt"), "other content\n");
mkdirSync(join(projectDir, "src"));
writeFileSync(join(projectDir, "src", "app.ts"), "export const fixture = true;\n");
writeFileSync(join(projectDir, "AGENTS.md"), "# E2E project instructions\nPrefer verified changes.\n");
writeFileSync(join(secondProjectDir, "second.txt"), "second project content\n");
mkdirSync(join(projectDir, ".pi", "skills", "demo"), { recursive: true });
writeFileSync(join(projectDir, ".pi", "skills", "demo", "SKILL.md"), "---\nname: demo\ndescription: E2E skill\n---\nUse the demo skill.\n");
execFileSync("git", ["init", "-q", projectDir]);
execFileSync("git", ["-C", projectDir, "config", "user.email", "zomi-e2e@example.invalid"]);
execFileSync("git", ["-C", projectDir, "config", "user.name", "ZoMi E2E"]);
execFileSync("git", ["-C", projectDir, "add", "."]);
execFileSync("git", ["-C", projectDir, "commit", "-qm", "E2E baseline"]);
writeFileSync(join(projectDir, "fixture.txt"), "fixture content changed\n");
writeFileSync(join(projectDir, "untracked.txt"), "untracked fixture\n");
let previewRequestCount = 0;
const previewServer = createServer((request, response) => {
  previewRequestCount += 1;
  const isSecondPage = request.url === "/second";
  response.writeHead(200, { "content-type": "text/html" });
  const body = isSecondPage
    ? "<!doctype html><title>ZoMi Preview Second</title><h1>Preview Second</h1>"
    : request.url === "/slow"
      ? "<!doctype html><title>ZoMi Preview Slow</title><h1>Preview Slow</h1>"
      : "<!doctype html><title>ZoMi Preview</title><h1>Preview OK</h1>";
  if (request.url === "/slow") setTimeout(() => response.end(body), 200);
  else response.end(body);
});
await new Promise<void>((resolveListen, rejectListen) => {
  previewServer.once("error", rejectListen);
  previewServer.listen(0, "127.0.0.1", () => resolveListen());
});
const previewAddress = previewServer.address();
if (!previewAddress || typeof previewAddress === "string") throw new Error("Could not start preview fixture");
const previewUrl = "http://127.0.0.1:" + previewAddress.port;
const previewRootUrl = previewUrl + "/";
const previewSecondUrl = previewUrl + "/second";
const previewSlowUrl = previewUrl + "/slow";
const primaryShortcut = process.platform === "darwin" ? "Meta" : "Control";

async function expectActiveElementInside(page: Page, selector: string): Promise<void> {
  const inside = await page.evaluate((target) => {
    const container = document.querySelector(target);
    return container instanceof HTMLElement && container.contains(document.activeElement);
  }, selector);
  if (!inside) throw new Error("Active element escaped modal " + selector);
}

let app: Awaited<ReturnType<typeof electron.launch>>;
try {
  app = await electron.launch({
    args: [resolve("out/main/index.js"), "--no-sandbox", "--disable-gpu", "--user-data-dir=" + userDataDir],
    env: { ...process.env, ELECTRON_NO_ATTACH_CONSOLE: "1", PI_CODING_AGENT_DIR: piAgentDir },
  });
} catch (error) {
  await new Promise<void>((resolveClose) => previewServer.close(() => resolveClose()));
  rmSync(userDataDir, { recursive: true, force: true });
  throw error;
}
const page = await app.firstWindow();
page.on("console", (message) => console.log("[renderer:" + message.type() + "] " + message.text()));
page.on("pageerror", (error) => console.error("[renderer:error] " + error.message));
const switchProject = async (projectName: string, threadTitle: string): Promise<void> => {
  const projectButton = page.locator('button[aria-label="Open project ' + projectName + '"]');
  if (await projectButton.count() !== 1) throw new Error("Expected exactly one project button for " + projectName);
  await projectButton.click();
  await page.waitForFunction((expected) => document.querySelector(".crumb-title")?.textContent === expected, projectName);
  await page.getByText(threadTitle, { exact: true }).waitFor({ state: "visible", timeout: 10_000 });
};

try {
  await page.waitForLoadState("domcontentloaded");
  await page.getByRole("button", { name: "Open Project" }).first().waitFor({ state: "visible", timeout: 10_000 });
  if (await page.locator(".new-thread-button, .worktree-create").count() !== 0) throw new Error("Sidebar still renders the removed top-level Thread actions");
  const nodeAccess = await page.evaluate(() => typeof (window as Window & { require?: unknown }).require);
  if (nodeAccess !== "undefined") throw new Error("Renderer unexpectedly exposes Node require");
  const invalidSettingsResult = await page.evaluate(async () => {
    try {
      await window.zomi.app.updateSettings({ theme: "not-a-theme", defaultPermissionProfile: "agent" } as never);
      return "accepted";
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
  });
  if (invalidSettingsResult === "accepted") throw new Error("IPC accepted an invalid settings payload");
  const settingsAfterInvalidPayload = await page.evaluate(() => window.zomi.app.snapshot());
  if (settingsAfterInvalidPayload.settings.theme !== "system") throw new Error("Invalid IPC payload mutated persisted settings");
  const project = await page.evaluate((path) => window.zomi.app.addProject(path), projectDir);
  const thread = await page.evaluate((projectId) => window.zomi.projects.createThread(projectId, "E2E Thread"), project.id);
  const secondProject = await page.evaluate((path) => window.zomi.app.addProject(path), secondProjectDir);
  await page.evaluate((projectId) => window.zomi.projects.createThread(projectId, "Second Project Thread"), secondProject.id);
  await page.reload();
  await switchProject("project", "E2E Thread");
  const projectThreadButton = page.getByRole("button", { name: "New Thread in project", exact: true });
  await projectThreadButton.click();
  await page.getByRole("button", { name: "Open New Thread", exact: true }).waitFor({ state: "visible", timeout: 10_000 });
  const projectThreadSnapshot = await page.evaluate(async (projectId) => (await window.zomi.app.snapshot()).threads.find((candidate) => candidate.projectId === projectId && candidate.title === "New Thread"), project.id);
  if (!projectThreadSnapshot) throw new Error("Project row did not create a Thread in the selected Project");
  await page.getByRole("button", { name: "Open E2E Thread", exact: true }).click();
  await page.getByLabel("Message Pi").waitFor({ state: "visible", timeout: 10_000 });
  const primaryDraft = "draft stays with the primary Thread";
  const secondaryDraft = "draft stays with the secondary Thread";
  await page.getByLabel("Message Pi").fill(primaryDraft);
  await switchProject("second-project", "Second Project Thread");
  if (await page.getByLabel("Message Pi").inputValue() !== "") throw new Error("Composer draft leaked into another Project");
  await page.getByLabel("Message Pi").fill(secondaryDraft);
  await switchProject("project", "E2E Thread");
  if (await page.getByLabel("Message Pi").inputValue() !== primaryDraft) throw new Error("Composer draft was not restored for the original Thread");
  await switchProject("second-project", "Second Project Thread");
  if (await page.getByLabel("Message Pi").inputValue() !== secondaryDraft) throw new Error("Composer draft was not isolated to the secondary Thread");
  await switchProject("project", "E2E Thread");
  await page.getByRole("button", { name: "Agent Mode", exact: true }).click();
  await switchProject("second-project", "Second Project Thread");
  await page.getByRole("button", { name: "Agent Mode", exact: true }).waitFor({ state: "visible", timeout: 10_000 });
  await switchProject("project", "E2E Thread");
  await page.getByLabel("Message Pi").waitFor({ state: "visible", timeout: 10_000 });
  await page.locator(".usage-pill").waitFor({ state: "visible", timeout: 10_000 });
  if (!(await page.locator(".usage-pill").textContent())?.includes("tok")) {
    throw new Error("Thread usage/context state was not visible in the active conversation header");
  }
  await page.getByRole("button", { name: "Send message" }).waitFor({ state: "visible", timeout: 10_000 });
  await page.getByLabel("Thinking level").waitFor({ state: "visible", timeout: 10_000 });
  const failedCommand = "/model definitely-not-installed";
  await page.getByLabel("Message Pi").fill(failedCommand);
  await page.getByRole("button", { name: "Send message" }).click();
  await page.locator(".error-banner").getByText("Model not found. Use the selector to choose an available Pi model.", { exact: true }).waitFor({ state: "visible", timeout: 10_000 });
  if (await page.getByLabel("Message Pi").inputValue() !== failedCommand) {
    throw new Error("Composer cleared a failed slash command instead of preserving it for retry");
  }
  const missingFilePrompt = "Inspect @missing-file.ts";
  await page.getByLabel("Message Pi").fill(missingFilePrompt);
  await page.getByRole("button", { name: "Send message" }).click();
  await page.locator(".error-banner").getByText("Could not read @missing-file.ts: File or directory does not exist", { exact: true }).waitFor({ state: "visible", timeout: 10_000 });
  if ((await page.locator(".error-banner").textContent())?.includes("remote method")) throw new Error("Renderer exposed an internal IPC error prefix");
  if (await page.getByLabel("Message Pi").inputValue() !== missingFilePrompt) {
    throw new Error("Composer cleared a failed @file request instead of preserving it for retry");
  }
  const failedCompactCommand = "/compact";
  const previousCompactError = await page.locator(".error-banner").textContent();
  await page.getByLabel("Message Pi").fill(failedCompactCommand);
  await page.getByRole("button", { name: "Send message" }).click();
  await page.waitForFunction((previous) => document.querySelector(".error-banner")?.textContent !== previous, previousCompactError, { timeout: 10_000 });
  if (await page.getByLabel("Message Pi").inputValue() !== failedCompactCommand) {
    throw new Error("Composer cleared a failed /compact command instead of preserving it for retry");
  }
  const slashModelValue = await page.getByLabel("Select model").locator("option").evaluateAll((options) => {
    const preferredProviders = ["deepseek", "openai", "anthropic", "google", "mistral", "groq", "xai", "openrouter"];
    const textOptions = options.filter((option) => option.getAttribute("value") && !option.textContent?.includes(" · image"));
    const preferred = textOptions.find((option) => {
      const value = option.getAttribute("value");
      if (!value) return false;
      try {
        const parsed: unknown = JSON.parse(value);
        return Array.isArray(parsed) && typeof parsed[0] === "string" && preferredProviders.includes(parsed[0]);
      } catch {
        return false;
      }
    });
    return (preferred ?? textOptions[0])?.getAttribute("value") ?? undefined;
  });
  if (!slashModelValue) throw new Error("Pi catalog did not expose a text model for slash-command selection");
  const [slashProvider, slashModel] = JSON.parse(slashModelValue) as [string, string];
  // This test-only credential enables local model selection; it never submits a
  // provider request and the temporary user-data directory is removed on exit.
  await page.evaluate((provider) => window.zomi.agent.setApiKey(provider, "e2e-model-selection-placeholder"), slashProvider);
  const slashModelCommand = "/model " + slashProvider + "/" + slashModel;
  await page.getByLabel("Message Pi").fill(slashModelCommand);
  await page.getByRole("button", { name: "Send message" }).click();
  await page.waitForFunction(async ({ threadId, provider, modelId }) => {
    const current = await window.zomi.app.snapshot();
    const selected = current.threads.find((candidate) => candidate.id === threadId);
    return selected?.selectedProvider === provider && selected.selectedModel === modelId;
  }, { threadId: thread.id, provider: slashProvider, modelId: slashModel });
  await page.waitForFunction(() => (document.querySelector('textarea[aria-label="Message Pi"]') as HTMLTextAreaElement | null)?.value === "");
  if (await page.getByLabel("Select model").inputValue() !== slashModelValue) throw new Error("Successful /model command left the Composer selector stale");
  const attachImage = page.getByRole("button", { name: "Attach image" });
  await attachImage.waitFor({ state: "visible", timeout: 10_000 });
  if (!(await attachImage.isDisabled())) throw new Error("Image attachment was enabled without an image-capable model");
  const imageCapability = page.locator(".composer-capability");
  await imageCapability.waitFor({ state: "visible", timeout: 10_000 });
  if (!(await imageCapability.textContent())?.includes("Text-only · image input off")) {
    throw new Error("Composer did not expose the expected text-only image capability state");
  }
  const imageModelValue = await page.getByLabel("Select model").locator("option").evaluateAll((options) => {
    const imageOption = options.find((option) => option.textContent?.includes(" · image"));
    return imageOption instanceof HTMLOptionElement ? imageOption.value : undefined;
  });
  if (!imageModelValue) throw new Error("Pi catalog did not expose an image-capable model for attachment isolation");
  const [imageProvider, imageModel] = JSON.parse(imageModelValue) as [string, string];
  // This local placeholder only satisfies Pi's model-selection auth check. The test never submits an agent prompt.
  await page.evaluate((provider) => window.zomi.agent.setApiKey(provider, "e2e-image-capability-placeholder"), imageProvider);
  await page.getByLabel("Select model").selectOption(imageModelValue);
  await page.waitForFunction(async ({ threadId, provider, modelId }) => {
    const snapshot = await window.zomi.app.snapshot();
    const thread = snapshot.threads.find((candidate) => candidate.id === threadId);
    return thread?.selectedProvider === provider && thread.selectedModel === modelId;
  }, { threadId: thread.id, provider: imageProvider, modelId: imageModel });
  await page.waitForFunction(() => !(document.querySelector('button[aria-label="Attach image"]') as HTMLButtonElement | null)?.disabled);
  const imageInput = page.locator('input[type="file"][accept="image/*"]');
  await imageInput.setInputFiles({ name: "isolation.png", mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64") });
  const composerImage = page.locator(".composer-image").filter({ hasText: "isolation.png" });
  await composerImage.waitFor({ state: "visible", timeout: 10_000 });
  await switchProject("second-project", "Second Project Thread");
  await composerImage.waitFor({ state: "detached", timeout: 10_000 });
  if (await page.locator(".composer-image").count() !== 0) throw new Error("Image attachment leaked across Project selection");
  await switchProject("project", "E2E Thread");
  if (await page.locator(".composer-image").count() !== 0) throw new Error("Image attachment leaked across Thread selection");
  await page.getByText(/1 AGENTS · \d+ skills/).waitFor({ state: "visible", timeout: 10_000 });
  await page.getByRole("button", { name: "Open Settings" }).click();
  await page.locator(".settings-panel").waitFor({ state: "visible", timeout: 10_000 });
  await page.getByText("PROJECT CONTEXT", { exact: true }).waitFor({ state: "visible", timeout: 10_000 });
  await page.getByText("Automatic compaction", { exact: true }).waitFor({ state: "visible", timeout: 10_000 });
  await page.getByText("enabled · Pi managed", { exact: true }).waitFor({ state: "visible", timeout: 10_000 });
  await page.getByText("demo", { exact: false }).waitFor({ state: "visible", timeout: 10_000 });
  await page.getByText("zomi.sqlite", { exact: false }).waitFor({ state: "visible", timeout: 10_000 });
  const locations = await page.evaluate(() => window.zomi.app.locations());
  if (!locations.databasePath.endsWith("zomi.sqlite") || !locations.piSessionsDir.includes("sessions")) throw new Error("Local data locations were not exposed through the typed bridge");
  const settingsDialog = page.getByRole("dialog", { name: "Settings", exact: true });
  const languageSelect = page.locator("#settings-appearance select").first();
  await languageSelect.selectOption("zh-CN");
  await page.getByRole("dialog", { name: "设置", exact: true }).waitFor({ state: "visible", timeout: 10_000 });
  if (await page.getByText("常规", { exact: true }).count() === 0) throw new Error("Settings language switch did not render Chinese labels");
  await page.locator("#settings-appearance select").first().selectOption("en-US");
  await settingsDialog.waitFor({ state: "visible", timeout: 10_000 });
  const defaultModelSelect = page.getByLabel("Default Pi model");
  const modelValues = await defaultModelSelect.locator("option").evaluateAll((options) => options.map((option) => option.getAttribute("value")).filter((value): value is string => Boolean(value)));
  const deepseekModelValue = modelValues.find((value) => {
    try {
      const parsed: unknown = JSON.parse(value);
      return Array.isArray(parsed) && parsed[0] === "deepseek";
    } catch {
      return false;
    }
  });
  const defaultModelValue = deepseekModelValue ?? modelValues[0];
  if (!defaultModelValue) throw new Error("Pi catalog did not expose a selectable default model");
  const [defaultProvider, defaultModel] = JSON.parse(defaultModelValue) as [string, string];
  const modelPicker = settingsDialog.getByRole("button", { name: "Open model picker", exact: true });
  await modelPicker.click();
  const modelPopover = settingsDialog.getByRole("listbox", { name: "Default model options", exact: true });
  await modelPopover.waitFor({ state: "visible", timeout: 10_000 });
  await modelPopover.getByLabel("Search default models").fill(defaultModel.slice(0, 4));
  if (await modelPopover.getByRole("option").count() === 0) throw new Error("Settings model picker did not return a searchable model result");
  await modelPopover.getByLabel("Search default models").press("Escape");
  await modelPopover.waitFor({ state: "hidden", timeout: 10_000 });
  await defaultModelSelect.selectOption(defaultModelValue);
  await page.waitForFunction(async (expected) => {
    const current = await window.zomi.app.snapshot();
    return current.settings.defaultProvider === expected.provider && current.settings.defaultModel === expected.model;
  }, { provider: defaultProvider, model: defaultModel });
  await page.getByRole("button", { name: "Close panel" }).click();
  await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Open Settings");
  await page.keyboard.press(primaryShortcut + "+,");
  await page.locator(".settings-panel").waitFor({ state: "visible", timeout: 10_000 });
  const reopenedSettings = page.getByRole("dialog", { name: "Settings", exact: true });
  const providerKeyField = reopenedSettings.locator('input[aria-label="Provider API key"]');
  const clipboardPlaceholder = "e2e-ui-clipboard-placeholder";
  const clipboardReady = await page.evaluate(async (value) => {
    try {
      await navigator.clipboard.writeText(value);
      return true;
    } catch {
      return false;
    }
  }, clipboardPlaceholder);
  if (clipboardReady) {
    await reopenedSettings.getByRole("button", { name: "Paste provider API key", exact: true }).click();
    await page.waitForFunction((expected) => (document.querySelector('input[aria-label="Provider API key"]') as HTMLInputElement | null)?.value === expected, clipboardPlaceholder);
    await reopenedSettings.getByRole("button", { name: "Show provider API key", exact: true }).click();
    if (await providerKeyField.getAttribute("type") !== "text") throw new Error("Provider API key reveal control did not work");
    await providerKeyField.fill("");
  }
  await page.evaluate(async () => window.zomi.agent.setApiKey("deepseek", "e2e-local-placeholder"));
  const configuredAuth = await page.evaluate(() => window.zomi.agent.listAuth());
  if (!configuredAuth.some((entry) => entry.providerId === "deepseek" && entry.type === "api_key")) {
    throw new Error("Provider API key was not reported as configured after local save");
  }
  const webSearchSettings = page.locator(".setting-group").filter({ hasText: "WEB SEARCH" });
  await webSearchSettings.locator('input[type="password"]').fill("e2e-search-placeholder");
  await webSearchSettings.getByRole("button", { name: "Save Web Search", exact: true }).click();
  const configuredSearch = await page.evaluate(() => window.zomi.webSearch.getConfig());
  if (!configuredSearch.configured || !configuredSearch.enabled || configuredSearch.provider !== "brave") {
    throw new Error("Web Search did not report the saved non-secret configuration");
  }
  await webSearchSettings.getByRole("button", { name: "Disable & Remove key", exact: true }).click();
  const removedSearch = await page.evaluate(() => window.zomi.webSearch.getConfig());
  if (removedSearch.configured || removedSearch.enabled || removedSearch.provider !== undefined) {
    throw new Error("Web Search credential removal did not clear the local configuration");
  }
  await page.locator("#settings-appearance select").nth(1).selectOption("light");
  await page.locator(".app-shell.theme-light").waitFor({ state: "visible", timeout: 10_000 });
  await page.getByRole("button", { name: "Open MCP Servers", exact: true }).click();
  await page.locator(".context-panel h2").filter({ hasText: "MCP" }).waitFor({ state: "visible", timeout: 10_000 });
  const mcpPanel = page.locator(".mcp-panel");
  const mcpFixtureName = "E2E Echo Fixture";
  await mcpPanel.getByLabel("MCP server name").fill(mcpFixtureName);
  await mcpPanel.getByLabel("MCP command").fill(process.execPath);
  await mcpPanel.getByLabel("MCP arguments").fill('"' + resolve("tests/fixtures/mcp-echo-server.mjs") + '"');
  const malformedMcpEnvironment = "MISSING_SEPARATOR";
  await mcpPanel.getByLabel("MCP environment").fill(malformedMcpEnvironment);
  await mcpPanel.getByRole("button", { name: "Save and connect later", exact: true }).click();
  await mcpPanel.getByText("MCP environment line 1 must use KEY=VALUE", { exact: true }).waitFor({ state: "visible", timeout: 10_000 });
  if (await mcpPanel.getByLabel("MCP environment").inputValue() !== malformedMcpEnvironment) {
    throw new Error("MCP form cleared malformed environment input instead of preserving it for correction");
  }
  await mcpPanel.getByLabel("MCP environment").fill("TOKEN=abc=def");
  await mcpPanel.getByRole("button", { name: "Save and connect later", exact: true }).click();
  const mcpRow = page.locator(".mcp-server-row").filter({ hasText: mcpFixtureName });
  await mcpRow.waitFor({ state: "visible", timeout: 10_000 });
  await mcpRow.getByRole("button", { name: "Enable / Connect", exact: true }).click();
  await mcpRow.getByText(/stdio · connected · 1 tools/, { exact: false }).waitFor({ state: "visible", timeout: 10_000 });
  await mcpPanel.getByText("E2E Echo Fixture · echo", { exact: true }).waitFor({ state: "visible", timeout: 10_000 });
  const discoveredMcpTools = await page.evaluate((projectId) => window.zomi.mcp.tools(undefined, projectId), project.id);
  if (!discoveredMcpTools.some((tool) => tool.name === "echo" && tool.serverName === mcpFixtureName)) throw new Error("Electron MCP UI did not expose the discovered fixture tool");
  await mcpRow.getByRole("button", { name: "Disable", exact: true }).click();
  await mcpRow.getByText(/stdio · disconnected/, { exact: false }).waitFor({ state: "visible", timeout: 10_000 });
  await mcpRow.getByRole("button", { name: "Remove", exact: true }).click();
  await mcpRow.waitFor({ state: "detached", timeout: 10_000 });
  await page.getByRole("button", { name: "Close panel" }).click();
  await page.waitForFunction(() => {
    const label = document.activeElement?.getAttribute("aria-label");
    return label === "Open Settings" || label === "MCP";
  });
  await page.getByLabel("Select model").selectOption(defaultModelValue);
  await page.waitForFunction(async ({ threadId, provider, modelId }) => {
    const snapshot = await window.zomi.app.snapshot();
    const thread = snapshot.threads.find((candidate) => candidate.id === threadId);
    return thread?.selectedProvider === provider && thread.selectedModel === modelId;
  }, { threadId: thread.id, provider: defaultProvider, modelId: defaultModel });
  await page.reload();
  await switchProject("project", "E2E Thread");
  if (await page.getByLabel("Select model").inputValue() !== defaultModelValue) throw new Error("Default Pi model did not survive reload into the composer");
  await page.locator(".app-shell.theme-light").waitFor({ state: "visible", timeout: 10_000 });
  await page.getByRole("button", { name: /Diff/ }).click();
  await page.locator(".diff-panel").waitFor({ state: "visible", timeout: 10_000 });
  await page.locator(".commit-box").waitFor({ state: "visible", timeout: 10_000 });
  await page.locator(".git-file-row").filter({ hasText: "fixture.txt" }).waitFor({ state: "visible", timeout: 10_000 });
  await page.locator(".git-file-row").filter({ hasText: "fixture.txt" }).click();
  await page.locator(".git-file-row").filter({ hasText: "unstaged modified" }).waitFor({ state: "visible", timeout: 10_000 });
  const untrackedRow = page.locator(".git-file-row").filter({ hasText: "untracked.txt" });
  await untrackedRow.waitFor({ state: "visible", timeout: 10_000 });
  await untrackedRow.locator("small").getByText("untracked", { exact: true }).waitFor({ state: "visible", timeout: 10_000 });
  await page.locator(".diff-view").getByText("fixture content changed", { exact: false }).waitFor({ state: "visible", timeout: 10_000 });
  execFileSync("git", ["-C", projectDir, "add", "fixture.txt"]);
  await page.locator(".diff-panel").getByRole("button", { name: "Refresh", exact: true }).click();
  await page.locator(".git-file-row").filter({ hasText: "staged modified" }).waitFor({ state: "visible", timeout: 10_000 });
  await page.getByLabel("Commit message").fill("E2E explicit commit");
  const reviewCommitButton = page.getByRole("button", { name: "Review commit", exact: true });
  await reviewCommitButton.click();
  await page.getByRole("heading", { name: "Commit staged changes", exact: true }).waitFor({ state: "visible", timeout: 10_000 });
  await expectActiveElementInside(page, ".confirm-dialog");
  await page.keyboard.press("Tab");
  await expectActiveElementInside(page, ".confirm-dialog");
  await page.keyboard.press("Tab");
  await expectActiveElementInside(page, ".confirm-dialog");
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.waitForFunction(() => document.activeElement?.textContent?.trim() === "Review commit");
  const unchangedCommit = execFileSync("git", ["-C", projectDir, "log", "-1", "--pretty=%s"], { encoding: "utf8" }).trim();
  if (unchangedCommit !== "E2E baseline") throw new Error("Cancelling commit confirmation changed Git history");
  await page.getByRole("button", { name: "Review commit", exact: true }).click();
  await page.getByRole("button", { name: "Confirm commit", exact: true }).click();
  await page.getByRole("status").filter({ hasText: "Committed staged changes" }).waitFor({ state: "visible", timeout: 10_000 });
  const committed = execFileSync("git", ["-C", projectDir, "log", "-1", "--pretty=%s"], { encoding: "utf8" }).trim();
  if (committed !== "E2E explicit commit") throw new Error("Confirmed commit did not reach the local Git repository");
  await page.getByRole("button", { name: "Close panel" }).click();
  await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Diff");
  await page.getByRole("button", { name: /Files/ }).click();
  const contextPanel = page.locator(".context-panel");
  await contextPanel.waitFor({ state: "visible", timeout: 10_000 });
  const panelBox = await contextPanel.boundingBox();
  const shellBox = await page.locator(".app-shell").boundingBox();
  if (!panelBox || !shellBox || panelBox.y > 2 || panelBox.height < shellBox.height - 4) {
    throw new Error("Context panel is not aligned to the full-height right workspace grid");
  }
  const sidebarResizer = page.getByRole("separator", { name: "Resize sidebar" });
  const sidebarWidthBefore = Number(await sidebarResizer.getAttribute("aria-valuenow"));
  await sidebarResizer.focus();
  await page.keyboard.press("ArrowRight");
  const sidebarWidthAfter = Number(await sidebarResizer.getAttribute("aria-valuenow"));
  if (!(sidebarWidthAfter > sidebarWidthBefore)) throw new Error("Sidebar splitter did not resize with the keyboard");
  const resizer = page.getByRole("separator", { name: "Resize context panel" });
  const widthBefore = Number(await resizer.getAttribute("aria-valuenow"));
  await resizer.focus();
  await page.keyboard.press("ArrowLeft");
  const widthAfter = Number(await resizer.getAttribute("aria-valuenow"));
  if (!(widthAfter > widthBefore)) throw new Error("Context panel splitter did not resize with the keyboard");
  const fileSearch = page.getByLabel("Search filenames");
  if (await page.locator('.tree-row[aria-expanded]').count() < 1) throw new Error("File tree directory controls did not expose aria-expanded");
  await fileSearch.fill("fixture");
  await page.getByText("fixture.txt", { exact: true }).waitFor({ state: "visible", timeout: 10_000 });
  if (await page.getByText("other.txt", { exact: true }).isVisible().catch(() => false)) throw new Error("Filename search did not filter the file tree");
  if (await page.locator(".tree-node-icon").count() < 1) throw new Error("File tree did not render the platform-stable SVG affordance");
  await page.getByRole("button", { name: "Open file fixture.txt", exact: true }).click();
  await page.locator(".file-preview-code code").waitFor({ state: "visible", timeout: 10_000 });
  await page.getByRole("button", { name: "Reveal selected file", exact: true }).click();
  const rejectedReveal = await page.evaluate((projectId) => window.zomi.files.reveal(projectId, "../outside.txt").then(() => false).catch(() => true), project.id);
  if (!rejectedReveal) throw new Error("File reveal IPC accepted a path outside the active Project");
  await switchProject("second-project", "Second Project Thread");
  await page.getByText("second.txt", { exact: true }).waitFor({ state: "visible", timeout: 10_000 });
  if (await page.locator(".file-preview").count() !== 0) throw new Error("Files panel retained a preview from the previous Project");
  await switchProject("project", "E2E Thread");
  await page.getByRole("button", { name: "Close panel" }).click();
  await page.getByRole("button", { name: /Terminal/ }).click();
  await page.getByRole("button", { name: "Start", exact: true }).evaluate((button) => {
    (button as HTMLButtonElement).click();
    (button as HTMLButtonElement).click();
  });
  await page.getByRole("button", { name: "Restart", exact: true }).waitFor({ state: "visible", timeout: 10_000 });
  await page.getByRole("button", { name: "Restart", exact: true }).click();
  const terminalInput = page.getByLabel("Terminal command");
  await terminalInput.waitFor({ state: "visible", timeout: 10_000 });
  await terminalInput.fill(process.platform === "win32" ? "echo e2e-terminal" : "printf e2e-terminal");
  await terminalInput.press("Enter");
  await page.getByText("e2e-terminal", { exact: false }).waitFor({ state: "visible", timeout: 10_000 });
  if (await page.getByRole("button", { name: "Copy", exact: true }).isDisabled()) throw new Error("Terminal output copy control stayed disabled after output");
  await switchProject("second-project", "Second Project Thread");
  await page.getByRole("button", { name: "Start", exact: true }).waitFor({ state: "visible", timeout: 10_000 });
  if (await page.getByLabel("Terminal command").count() !== 0) throw new Error("Terminal session remained attached to the previous Project");
  const bridgeTerminal = await page.evaluate((projectId) => window.zomi.terminal.start(projectId), project.id);
  const crossProjectTerminalRejections = await page.evaluate(async ({ projectId, sessionId }) => {
    let writeRejected = false;
    try { await window.zomi.terminal.write(projectId, sessionId, "cross-project"); } catch { writeRejected = true; }
    let resizeRejected = false;
    try { await window.zomi.terminal.resize(projectId, sessionId, 80, 24); } catch { resizeRejected = true; }
    let stopRejected = false;
    try { await window.zomi.terminal.stop(projectId, sessionId); } catch { stopRejected = true; }
    return {
      write: writeRejected,
      resize: resizeRejected,
      stop: stopRejected,
    };
  }, { projectId: secondProject.id, sessionId: bridgeTerminal.sessionId });
  if (!crossProjectTerminalRejections.write || !crossProjectTerminalRejections.resize || !crossProjectTerminalRejections.stop) {
    throw new Error("Electron IPC allowed a Terminal operation from the wrong Project owner");
  }
  await page.evaluate(({ projectId, sessionId }) => window.zomi.terminal.stop(projectId, sessionId), { projectId: project.id, sessionId: bridgeTerminal.sessionId });
  await switchProject("project", "E2E Thread");
  await page.getByRole("button", { name: "Clear", exact: true }).click();
  const reloadTerminal = await page.evaluate((projectId) => window.zomi.terminal.start(projectId), project.id);
  await page.reload();
  await switchProject("project", "E2E Thread");
  const reloadTerminalStopped = await page.evaluate(async ({ projectId, sessionId }) => {
    try {
      await window.zomi.terminal.write(projectId, sessionId, "must-not-run\n");
      return false;
    } catch {
      return true;
    }
  }, { projectId: project.id, sessionId: reloadTerminal.sessionId });
  if (!reloadTerminalStopped) throw new Error("Renderer reload left a User Terminal PTY session alive");
  const archivedThread = await page.evaluate((projectId) => window.zomi.projects.createThread(projectId, "Archive E2E Thread"), project.id);
  if (!archivedThread.id) throw new Error("Could not create archive fixture thread");
  await page.reload();
  await switchProject("project", "Archive E2E Thread");
  await page.getByRole("button", { name: "Rename Archive E2E Thread", exact: true }).click();
  await page.locator(".text-entry-dialog").waitFor({ state: "visible", timeout: 10_000 });
  await page.getByRole("textbox", { name: "Thread title", exact: true }).fill("Renamed Archive E2E Thread");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.getByText("Renamed Archive E2E Thread", { exact: true }).waitFor({ state: "visible", timeout: 10_000 });
  await page.getByRole("button", { name: "Archive Renamed Archive E2E Thread", exact: true }).click();
  const archiveDialog = page.locator(".confirm-dialog");
  await archiveDialog.waitFor({ state: "visible", timeout: 10_000 });
  await archiveDialog.getByRole("button", { name: "Archive", exact: true }).click();
  await page.getByRole("button", { name: "Restore Renamed Archive E2E Thread", exact: true }).waitFor({ state: "visible", timeout: 10_000 });
  await page.getByRole("button", { name: "Restore Renamed Archive E2E Thread", exact: true }).click();
  await page.getByRole("button", { name: "Open Renamed Archive E2E Thread", exact: true }).waitFor({ state: "visible", timeout: 10_000 });
  await page.evaluate((projectId) => window.zomi.projects.createThread(projectId, "Delete E2E Thread"), project.id);
  await page.reload();
  await switchProject("project", "Delete E2E Thread");
  const deletedThreadDraft = "draft is released with the deleted Thread";
  await page.getByLabel("Message Pi").fill(deletedThreadDraft);
  await page.getByRole("button", { name: "Delete Delete E2E Thread", exact: true }).click();
  const deleteDialog = page.locator(".confirm-dialog");
  await deleteDialog.waitFor({ state: "visible", timeout: 10_000 });
  await deleteDialog.getByRole("button", { name: "Delete Thread", exact: true }).click();
  await page.getByRole("button", { name: "Open Delete E2E Thread", exact: true }).waitFor({ state: "detached", timeout: 10_000 });
  if (await page.getByLabel("Message Pi").inputValue() === deletedThreadDraft) {
    throw new Error("Deleted Thread composer draft remained in renderer memory");
  }
  await switchProject("project", "E2E Thread");
  await page.getByRole("button", { name: "Open E2E Thread", exact: true }).click();
  const opened = await page.evaluate((threadId) => window.zomi.agent.open(threadId), thread.id);
  if (!opened.sessionFile) throw new Error("Pi did not create a persistent session file");
  const thinkingLevel = opened.thinking.available[0] ?? "off";
  const selectedThinking = await page.evaluate(({ threadId, level }) => window.zomi.agent.setThinkingLevel(threadId, level), { threadId: thread.id, level: thinkingLevel });
  if (selectedThinking.current !== thinkingLevel) throw new Error("Pi thinking level did not persist through the typed bridge");
  await page.evaluate(async (threadId) => {
    await window.zomi.goals.create(threadId, "E2E restart-safe Goal");
  }, thread.id);
  await page.getByRole("button", { name: /Goal/ }).click();
  await page.locator(".goal-panel").waitFor({ state: "visible", timeout: 10_000 });
  await page.getByText("E2E restart-safe Goal", { exact: true }).waitFor({ state: "visible", timeout: 10_000 });
  await page.getByText("Edit goal", { exact: true }).click();
  await page.getByRole("textbox", { name: "Goal objective" }).fill("E2E restart-safe Goal (edited)");
  await page.getByRole("textbox", { name: "Goal acceptance criteria" }).fill("E2E edited acceptance check");
  await page.getByRole("button", { name: "Save Goal changes", exact: true }).click();
  await page.getByText("E2E restart-safe Goal (edited)", { exact: true }).waitFor({ state: "visible", timeout: 10_000 });
  await page.evaluate(async (threadId) => {
    await window.zomi.goals.dispatch(threadId, { type: "start", objective: "E2E restart-safe Goal (edited)" });
  }, thread.id);
  const goalProgress = page.locator('[role="progressbar"]');
  await goalProgress.waitFor({ state: "visible", timeout: 10_000 });
  if (await goalProgress.getAttribute("aria-valuenow") !== "0") throw new Error("Goal progress UI reported progress without completed evidence");
  await page.getByText("Update ledger", { exact: true }).click();
  await page.getByRole("combobox", { name: "Goal note type" }).selectOption("decision");
  await page.getByRole("textbox", { name: "Goal note", exact: true }).fill("Use local Pi sessions");
  await page.getByRole("textbox", { name: "Goal note rationale" }).fill("Keep the durable state independent of compaction");
  await page.getByRole("button", { name: "Record decision", exact: true }).click();
  await page.getByText("Use local Pi sessions", { exact: true }).waitFor({ state: "visible", timeout: 10_000 });
  await page.getByRole("button", { name: "Close panel" }).click();
  const cancelledVerificationPromise = page.evaluate(async (threadId) => {
    await window.zomi.goals.dispatch(threadId, { type: "begin_verification" });
    return window.zomi.goals.verify(threadId, "rm -f e2e-protected.txt");
  }, thread.id);
  const permissionDialog = page.getByRole("dialog", { name: "Allow bash?" });
  await permissionDialog.waitFor({ state: "visible", timeout: 10_000 });
  await permissionDialog.getByText(/requires (approval|confirmation)/i).waitFor({ state: "visible", timeout: 10_000 });
  // The approval backdrop intentionally blocks pointer navigation. Trigger
  // the existing Project button handler directly to exercise the renderer's
  // stale-request cancellation path after a state transition.
  await page.locator('button[aria-label="Open project second-project"]').evaluate((button) => (button as HTMLElement).click());
  await page.waitForFunction(() => document.querySelector(".crumb-title")?.textContent === "second-project");
  await page.getByText("Second Project Thread", { exact: true }).waitFor({ state: "visible", timeout: 10_000 });
  await permissionDialog.waitFor({ state: "hidden", timeout: 10_000 });
  const cancelledVerification = await cancelledVerificationPromise;
  if (cancelledVerification.status !== "skipped") throw new Error("Cancelled permission did not skip the dangerous verification command");
  await switchProject("project", "E2E Thread");

  const safeVerificationCommand = process.platform === "win32" ? "echo zomi-verification" : "printf zomi-verification";
  const verification = await page.evaluate(async ({ threadId, command }) => {
    await window.zomi.goals.dispatch(threadId, { type: "resume" });
    await window.zomi.goals.dispatch(threadId, { type: "begin_verification" });
    return window.zomi.goals.verify(threadId, command);
  }, { threadId: thread.id, command: safeVerificationCommand });
  if (verification.status !== "passed") throw new Error("Goal verification command did not produce passing evidence");
  const completedGoal = await page.evaluate((threadId) => window.zomi.goals.get(threadId), thread.id);
  if (completedGoal?.status !== "completed") throw new Error("Passing verification did not complete the Goal through main-process evaluation");
  const multiCriteriaThread = await page.evaluate((projectId) => window.zomi.projects.createThread(projectId, "Multi Criteria E2E Thread"), project.id);
  await page.evaluate(async (threadId) => {
    await window.zomi.goals.create(threadId, "E2E multi-criteria Goal");
    await window.zomi.goals.dispatch(threadId, {
      type: "start",
      objective: "E2E multi-criteria Goal",
      criteria: [
        { id: "first", description: "The first check passes", required: true, status: "pending", evidence: [] },
        { id: "second", description: "The second check passes", required: true, status: "pending", evidence: [] },
      ],
    });
  }, multiCriteriaThread.id);
  await page.reload();
  await switchProject("project", "Multi Criteria E2E Thread");
  await page.getByRole("button", { name: "Open Multi Criteria E2E Thread", exact: true }).click();
  await page.getByRole("button", { name: /Goal/ }).click();
  await page.locator(".goal-panel").waitFor({ state: "visible", timeout: 10_000 });
  const restoredMultiCriteriaGoal = await page.evaluate((threadId) => window.zomi.goals.get(threadId), multiCriteriaThread.id);
  if (restoredMultiCriteriaGoal?.status !== "paused") throw new Error("Executing multi-criteria Goal did not enter explicit-resume state after reload");
  await page.evaluate((threadId) => window.zomi.goals.dispatch(threadId, { type: "resume" }), multiCriteriaThread.id);
  await page.evaluate((threadId) => window.zomi.goals.dispatch(threadId, { type: "begin_verification" }), multiCriteriaThread.id);
  await page.locator("summary").filter({ hasText: "Run verification" }).click();
  await page.getByText("Criteria covered by this command", { exact: true }).waitFor({ state: "visible", timeout: 10_000 });
  const criterionCheckboxes = page.locator(".goal-criteria-picker input[type=checkbox]");
  if (await criterionCheckboxes.count() !== 2) throw new Error("Goal UI did not expose every pending acceptance criterion");
  if (!(await criterionCheckboxes.nth(0).isChecked()) || !(await criterionCheckboxes.nth(1).isChecked())) throw new Error("Goal UI did not default pending criteria to selected");
  await page.getByLabel("Goal verification command").fill(process.platform === "win32" ? "echo zomi-multi-criteria" : "printf zomi-multi-criteria");
  await page.getByRole("button", { name: "Run verification", exact: true }).click();
  await page.waitForFunction(() => document.querySelector(".goal-status")?.textContent?.trim() === "completed");
  const completedMultiCriteriaGoal = await page.evaluate((threadId) => window.zomi.goals.get(threadId), multiCriteriaThread.id);
  if (completedMultiCriteriaGoal?.status !== "completed" || completedMultiCriteriaGoal.acceptanceCriteria.some((criterion) => criterion.status !== "satisfied")) {
    throw new Error("Goal UI verification did not persist all selected criteria");
  }
  await page.getByRole("button", { name: /Preview/ }).click();
  await page.locator(".preview-panel").waitFor({ state: "visible", timeout: 10_000 });
  const previewUrlInput = page.locator(".panel-preview-url input");
  await previewUrlInput.fill(previewUrl);
  await page.getByRole("button", { name: "Load Preview", exact: true }).click();
  await page.waitForFunction(() => document.querySelector(".preview-status")?.textContent?.trim() === "loaded");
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
  if (previewRequestCount <= previewRequestsBeforeReload) throw new Error("Preview Refresh did not reload the embedded page");
  const rejectedFilePreview = await page.evaluate(() => window.zomi.preview.open("file:///not-allowed").then(() => false).catch(() => true));
  if (!rejectedFilePreview) throw new Error("Preview accepted a non-HTTP(S) URL");
  await page.evaluate(async ({ slowUrl, finalUrl }) => {
    const slow = window.zomi.preview.open(slowUrl);
    await new Promise((resolve) => setTimeout(resolve, 25));
    const final = window.zomi.preview.open(finalUrl);
    await Promise.all([slow, final]);
  }, { slowUrl: previewSlowUrl, finalUrl: previewSecondUrl });
  await page.waitForFunction((expected) => (document.querySelector(".panel-preview-url input") as HTMLInputElement | null)?.value === expected, previewSecondUrl);
  await page.waitForFunction(() => document.querySelector(".preview-status")?.textContent?.trim() === "loaded");
  const restartGoalThread = await page.evaluate((projectId) => window.zomi.projects.createThread(projectId, "Restart Goal E2E Thread"), project.id);
  await page.evaluate(async ({ threadId }) => {
    await window.zomi.goals.create(threadId, "E2E shutdown-safe Goal");
    await window.zomi.goals.dispatch(threadId, { type: "start", objective: "E2E shutdown-safe Goal" });
  }, { threadId: restartGoalThread.id });
  await app.close();
  const restarted = await electron.launch({
    args: [resolve("out/main/index.js"), "--no-sandbox", "--disable-gpu", "--user-data-dir=" + userDataDir],
    env: { ...process.env, ELECTRON_NO_ATTACH_CONSOLE: "1", PI_CODING_AGENT_DIR: piAgentDir },
  });
  try {
    const restartedPage = await restarted.firstWindow();
    await restartedPage.waitForLoadState("domcontentloaded");
    const restartedProjectButton = restartedPage.locator('button[aria-label="Open project project"]');
    if (await restartedProjectButton.count() !== 1) throw new Error("Restarted app did not render the original Project");
    await restartedProjectButton.click();
    await restartedPage.waitForFunction(() => document.querySelector(".crumb-title")?.textContent === "project");
    await restartedPage.getByText("E2E Thread", { exact: true }).waitFor({ state: "visible", timeout: 10_000 });
    const resumed = await restartedPage.evaluate((threadId) => window.zomi.agent.open(threadId), thread.id);
    if (resumed.sessionFile !== opened.sessionFile) throw new Error("Pi session reference did not survive app restart");
    const restoredAuth = await restartedPage.evaluate(() => window.zomi.agent.listAuth());
    if (!restoredAuth.some((entry) => entry.providerId === "deepseek" && entry.type === "api_key")) {
      throw new Error("Locally saved provider API key did not survive app restart");
    }
    await restartedPage.getByRole("button", { name: "Open Settings" }).click();
    const preferredProvider = await restartedPage.locator(".auth-provider-select").first().inputValue();
    if (preferredProvider !== defaultProvider) throw new Error("Settings did not preserve the selected default provider after restart");
    await restartedPage.getByRole("button", { name: "Close panel" }).click();
    const restoredGoal = await restartedPage.evaluate((threadId) => window.zomi.goals.get(threadId), restartGoalThread.id);
    if (restoredGoal?.status !== "paused") throw new Error("Executing Goal was not paused for explicit resume after app restart");
    await restartedPage.keyboard.press(primaryShortcut + "+n");
    await restartedPage.getByRole("button", { name: "Open New Thread", exact: true }).waitFor({ state: "visible", timeout: 10_000 });
  } finally {
    await restarted.close();
  }
  console.log("Electron E2E passed: renderer loaded, secure bridge is present, Project/Thread and Pi context persisted, Goal restart safety and session resume passed.");
} catch (error) {
  console.error("E2E page URL:", page.url());
  console.error("E2E page title:", await page.title().catch(() => "<unavailable>"));
  console.error("E2E page text:", (await page.locator("body").innerText().catch(() => "<unavailable>")).slice(0, 4_000));
  throw error;
} finally {
  await app.close().catch(() => undefined);
  await new Promise<void>((resolveClose) => previewServer.close(() => resolveClose()));
  rmSync(userDataDir, { recursive: true, force: true });
}
