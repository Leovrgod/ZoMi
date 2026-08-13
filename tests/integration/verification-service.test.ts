import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { VerificationService } from "../../src/main/services/verification-service";

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("Goal verification service", () => {
  it("records a passing command only when the process exits successfully", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-verification-"));
    roots.push(root);
    mkdirSync(join(root, "src"));
    const service = new VerificationService();
    try {
      const command = process.platform === "win32" ? "echo zomi-verification" : "printf zomi-verification";
      const result = await service.run(root, command);
      expect(result.status).toBe("passed");
      expect(result.output).toContain("zomi-verification");
    } finally {
      service.dispose();
    }
  });

  it("records failure, timeout output, and redacts credential-shaped output", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-verification-"));
    roots.push(root);
    const service = new VerificationService();
    try {
      const failed = await service.run(root, "node -e \"process.exit(7)\"");
      expect(failed.status).toBe("failed");
      expect(failed.output).toContain("exitCode=7");

      const redacted = await service.run(root, "node -e \"console.log('api_key=sk-test-secret-value')\"");
      expect(redacted.status).toBe("passed");
      expect(redacted.output).toContain("api_key=[redacted]");
      expect(redacted.output).not.toContain("sk-test-secret-value");

      const timedOut = await service.run(root, "node -e \"setTimeout(() => {}, 5000)\"", 25);
      expect(timedOut.status).toBe("failed");
      expect(timedOut.description).toContain("timed out");
    } finally {
      service.dispose();
    }
  });

  it("does not expose inherited credential variables to verification commands", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-verification-"));
    roots.push(root);
    const previous = process.env.ZOMI_TEST_API_KEY;
    process.env.ZOMI_TEST_API_KEY = "verification-test-secret";
    const service = new VerificationService();
    try {
      const result = await service.run(root, "node -e \"console.log(process.env.ZOMI_TEST_API_KEY || 'missing')\"");
      expect(result.status).toBe("passed");
      expect(result.output).toContain("missing");
      expect(result.output).not.toContain("verification-test-secret");
    } finally {
      service.dispose();
      if (previous === undefined) delete process.env.ZOMI_TEST_API_KEY;
      else process.env.ZOMI_TEST_API_KEY = previous;
    }
  });

  it("does not expose Git redirection or askpass hooks to verification commands", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-verification-git-env-"));
    roots.push(root);
    const previousDir = process.env.GIT_DIR;
    const previousConfigCount = process.env.GIT_CONFIG_COUNT;
    const previousAskpass = process.env.SSH_ASKPASS;
    process.env.GIT_DIR = "/tmp/verification-redirected.git";
    process.env.GIT_CONFIG_COUNT = "1";
    process.env.SSH_ASKPASS = "/tmp/verification-askpass";
    const service = new VerificationService();
    try {
      const result = await service.run(root, "node -e \"console.log([process.env.GIT_DIR, process.env.GIT_CONFIG_COUNT, process.env.SSH_ASKPASS].map((value) => value || 'missing').join('|'))\"");
      expect(result.status).toBe("passed");
      expect(result.output).toContain("missing|missing|missing");
      expect(result.output).not.toContain("verification-redirected.git");
      expect(result.output).not.toContain("verification-askpass");
    } finally {
      service.dispose();
      if (previousDir === undefined) delete process.env.GIT_DIR;
      else process.env.GIT_DIR = previousDir;
      if (previousConfigCount === undefined) delete process.env.GIT_CONFIG_COUNT;
      else process.env.GIT_CONFIG_COUNT = previousConfigCount;
      if (previousAskpass === undefined) delete process.env.SSH_ASKPASS;
      else process.env.SSH_ASKPASS = previousAskpass;
    }
  });

  it("rechecks the Project root before starting a verification process", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-verification-root-validator-"));
    roots.push(root);
    const service = new VerificationService();
    try {
      await expect(service.run(root, "printf should-not-run", 1_000, () => { throw new Error("Project workspace changed; re-select the workspace"); })).rejects.toThrow(/workspace changed/);
    } finally {
      service.dispose();
    }
  });

  it("rejects verification evidence when the Project root changes during the process", async () => {
    const root = mkdtempSync(join(tmpdir(), "zomi-verification-root-after-"));
    roots.push(root);
    const service = new VerificationService();
    let validations = 0;
    try {
      const command = process.platform === "win32" ? "echo zomi-verification" : "printf zomi-verification";
      const result = await service.run(root, command, 1_000, () => {
        validations += 1;
        if (validations > 1) throw new Error("Project workspace changed; re-select the workspace");
        return root;
      });
      expect(validations).toBeGreaterThanOrEqual(2);
      expect(result.status).toBe("failed");
      expect(result.failureReason).toBe("workspace-changed");
      expect(result.description).toContain("Project workspace changed");
      expect(result.output).toContain("Workspace validation failed");
    } finally {
      service.dispose();
    }
  });
});
