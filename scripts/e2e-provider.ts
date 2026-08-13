import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { _electron as electron } from "@playwright/test";
import type { PiModelInfo } from "../src/shared/domain";

const provider = requiredEnv("ZOMI_E2E_PROVIDER");
const apiKey = requiredEnv("ZOMI_E2E_API_KEY");
const requestedModel = process.env.ZOMI_E2E_MODEL?.trim();
const textPrompt = process.env.ZOMI_E2E_PROMPT?.trim() || "Reply with exactly: ZOMI_PROVIDER_E2E_OK";
const expectedText = process.env.ZOMI_E2E_EXPECT?.trim() || "ZOMI_PROVIDER_E2E_OK";
const expectedTool = process.env.ZOMI_E2E_EXPECT_TOOL?.trim();
const imagePath = process.env.ZOMI_E2E_IMAGE?.trim();
const compactExpectation = process.env.ZOMI_E2E_COMPACT?.trim().toLowerCase() || undefined;
const compactInstructions = process.env.ZOMI_E2E_COMPACT_INSTRUCTIONS?.trim() || "Preserve the durable Goal Ledger context";
if (compactExpectation && compactExpectation !== "success" && compactExpectation !== "failure") {
  throw new Error("ZOMI_E2E_COMPACT must be success or failure");
}
if (imagePath && !existsSync(imagePath)) throw new Error("ZOMI_E2E_IMAGE does not point to an existing file");

const userDataDir = mkdtempSync(join(tmpdir(), "zomi-provider-e2e-"));
const projectDir = join(userDataDir, "project");
const piAgentDir = join(userDataDir, "pi-agent");
mkdirSync(projectDir);
mkdirSync(piAgentDir);
writeFileSync(join(projectDir, "provider-e2e.txt"), "provider e2e fixture\n");
const childEnv: Record<string, string> = Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
childEnv.ELECTRON_NO_ATTACH_CONSOLE = "1";
childEnv.PI_CODING_AGENT_DIR = piAgentDir;
delete childEnv.ZOMI_E2E_API_KEY;

let app: Awaited<ReturnType<typeof electron.launch>> | undefined;
try {
  app = await electron.launch({
    args: [resolve("out/main/index.js"), "--no-sandbox", "--disable-gpu", "--user-data-dir=" + userDataDir],
    env: childEnv,
  });
  const page = await app.firstWindow();
  await page.waitForLoadState("domcontentloaded");
  const project = await page.evaluate((path) => window.zomi.app.addProject(path), projectDir);
  const thread = await page.evaluate((projectId) => window.zomi.projects.createThread(projectId, "Provider E2E Thread"), project.id);
  await page.reload();
  await page.getByText("Provider E2E Thread", { exact: true }).waitFor({ state: "visible", timeout: 15_000 });

  await page.evaluate(({ providerId, key }) => window.zomi.agent.setApiKey(providerId, key), { providerId: provider, key: apiKey });
  const models = await page.evaluate(() => window.zomi.agent.listModels());
  const model = chooseModel(models, provider, requestedModel, Boolean(imagePath));
  await page.evaluate(async ({ threadId, providerId, modelId }) => {
    await window.zomi.agent.open(threadId);
    await window.zomi.agent.setModel(threadId, providerId, modelId);
  }, { threadId: thread.id, providerId: provider, modelId: model.id });
  await page.reload();
  await page.getByText("Provider E2E Thread", { exact: true }).waitFor({ state: "visible", timeout: 15_000 });

  if (imagePath) {
    const fileChooserPromise = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "Attach image" }).click();
    const fileChooser = await fileChooserPromise;
    await fileChooser.setFiles(imagePath);
    await page.locator('img[alt="Attached image"]').waitFor({ state: "visible", timeout: 10_000 });
    await page.locator("textarea").fill(process.env.ZOMI_E2E_IMAGE_PROMPT?.trim() || "Describe the attached image in one sentence.");
  } else {
    await page.locator("textarea").fill(textPrompt);
  }
  await page.locator(".send-button").click();

  if (imagePath) {
    await page.waitForFunction(() => [...document.querySelectorAll("article.message-assistant .markdown")].some((element) => Boolean(element.textContent?.trim())), undefined, { timeout: 120_000 });
  } else {
    await page.waitForFunction((expected) => [...document.querySelectorAll("article.message-assistant .markdown")].some((element) => element.textContent?.includes(expected)), expectedText, { timeout: 120_000 });
  }
  if (expectedTool) {
    await page.waitForFunction((toolName) => [...document.querySelectorAll(".tool-card")].some((card) => {
      const completed = [...card.querySelectorAll(".tool-state")].some((state) => state.textContent?.trim() === "Completed");
      return completed && card.textContent?.includes(toolName);
    }), expectedTool, { timeout: 120_000 });
    console.log("Credentialed Electron E2E passed: structured " + expectedTool + " tool card completed.");
  }
  if (compactExpectation) {
    let compactCallFailed = false;
    try {
      await page.evaluate(({ threadId, instructions }) => window.zomi.agent.compact(threadId, instructions), { threadId: thread.id, instructions: compactInstructions });
    } catch {
      // Pi can reject a manual compact for a short session; the UI event still explains that outcome.
      compactCallFailed = true;
    }
    await page.waitForFunction(() => [...document.querySelectorAll(".system-message")].some((element) => {
      const text = element.textContent ?? "";
      return text.includes("Context compacted successfully.") || text.includes("Compaction failed:") || text.includes("Compaction cancelled;");
    }), undefined, { timeout: 120_000 });
    const compactText = (await page.locator(".system-message").allTextContents()).find((text) => text.includes("Context compacted successfully.") || text.includes("Compaction failed:") || text.includes("Compaction cancelled;")) ?? "";
    const observedSuccess = compactText.includes("Context compacted successfully.");
    if (compactExpectation === "success" && (!observedSuccess || compactCallFailed)) {
      throw new Error("Credentialed compaction E2E expected success but the UI did not report successful compaction");
    }
    if (compactExpectation === "failure" && (observedSuccess || !compactCallFailed)) {
      throw new Error("Credentialed compaction E2E expected a rejected compact call but the UI reported success");
    }
    console.log("Credentialed Electron E2E passed: Pi compaction UI reported the requested " + compactExpectation + " outcome.");
  }
  console.log("Credentialed Electron E2E passed: composer stream completed for " + provider + " / " + model.id + (imagePath ? " with image input." : "."));
} finally {
  if (app) {
    try {
      const page = await app.firstWindow();
      await page.evaluate((providerId) => window.zomi.agent.removeAuth(providerId), provider);
    } catch {
      // Cleanup is best effort after a provider test failure; no error text is logged.
    }
    await app.close().catch(() => undefined);
  }
  rmSync(userDataDir, { recursive: true, force: true });
}

function requiredEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(name + " is required for credentialed provider E2E");
  return value;
}

function chooseModel(models: PiModelInfo[], providerId: string, modelId: string | undefined, requiresImage: boolean): PiModelInfo {
  const candidates = models.filter((model) => model.provider === providerId && (!requiresImage || model.input.includes("image")));
  const selected = modelId ? candidates.find((model) => model.id === modelId) : candidates.find((model) => model.input.includes("text"));
  if (!selected) {
    const capability = requiresImage ? "image-capable " : "";
    throw new Error("No " + capability + "model found for provider " + providerId + (modelId ? ": " + modelId : "; set ZOMI_E2E_MODEL"));
  }
  if (!selected.authConfigured) throw new Error("Pi did not report configured auth for provider " + providerId);
  return selected;
}
