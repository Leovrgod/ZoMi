import { access, chmod } from "node:fs/promises";
import { join } from "node:path";

export default async function afterPack(context) {
  if (context.electronPlatformName === "win32") {
    await verifyWindowsNativePayload(context);
    return;
  }
  if (context.electronPlatformName !== "darwin") return;

  const archName = ["ia32", "x64", "armv7l", "arm64", "universal"][context.arch];
  if (!archName) throw new Error("Unknown electron-builder architecture enum: " + context.arch);

  const spawnHelper = join(
    context.appOutDir,
    context.packager.appInfo.productFilename + ".app",
    "Contents",
    "Resources",
    "app.asar.unpacked",
    "node_modules",
    "node-pty",
    "prebuilds",
    "darwin-" + archName,
    "spawn-helper",
  );
  try {
    await access(spawnHelper);
    await chmod(spawnHelper, 0o755);
  } catch (error) {
    throw new Error("Packaged node-pty spawn-helper is missing or could not be made executable: " + spawnHelper, { cause: error });
  }
}

async function verifyWindowsNativePayload(context) {
  const archName = ["ia32", "x64", "armv7l", "arm64", "universal"][context.arch];
  if (!archName) throw new Error("Unknown electron-builder architecture enum: " + context.arch);

  const unpackedModules = join(context.appOutDir, "resources", "app.asar.unpacked", "node_modules");
  const nodePty = join(unpackedModules, "node-pty", "prebuilds", "win32-" + archName);
  const requiredFiles = [
    join(unpackedModules, "better-sqlite3", "prebuilds", "win32-" + archName + ".node"),
    join(nodePty, "pty.node"),
    join(nodePty, "winpty-agent.exe"),
    join(nodePty, "conpty", "OpenConsole.exe"),
  ];
  try {
    await Promise.all(requiredFiles.map((file) => access(file)));
  } catch (error) {
    throw new Error("Packaged Windows native payload is incomplete for " + archName + ": " + requiredFiles.join(", "), { cause: error });
  }
}
