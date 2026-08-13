import { access, chmod, stat } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

if (process.platform === "win32") {
  process.stdout.write("Native runtime preparation complete: Windows does not use a Unix spawn-helper.\n");
  process.exit(0);
}

const require = createRequire(import.meta.url);
const nodePtyEntry = require.resolve("node-pty");
const nodePtyRoot = dirname(dirname(nodePtyEntry));
const candidates = [
  join(nodePtyRoot, "build", "Release", "spawn-helper"),
  join(nodePtyRoot, "build", "Debug", "spawn-helper"),
  join(nodePtyRoot, "prebuilds", process.platform + "-" + process.arch, "spawn-helper"),
];
const helpers = [];
for (const candidate of candidates) {
  try {
    await access(candidate);
    helpers.push(candidate);
  } catch {
    // The installed node-pty package normally exposes exactly one of these
    // paths; absent build variants are expected.
  }
}
if (helpers.length === 0) {
  throw new Error("node-pty spawn-helper is missing for " + process.platform + "-" + process.arch);
}

for (const helper of helpers) {
  await chmod(helper, 0o755);
  const permissions = (await stat(helper)).mode & 0o111;
  if (permissions === 0) throw new Error("node-pty spawn-helper is not executable: " + helper);
}
process.stdout.write("Native runtime preparation complete: " + helpers.length + " node-pty spawn-helper(s) ready.\n");
