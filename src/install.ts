import { mkdir, rename, rm } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { adHocEntitlements } from "./entitlements";
import { libraries, patchLibrary } from "./adapter";

const app = "/Applications/NIIMBOT.app";
const stateDirectory = join(homedir(), "Library/Application Support/NIIMBOT B1 Helper");
const staged = join(stateDirectory, "NIIMBOT Prepared.app");
const manifestPath = join(stateDirectory, "installation.json");
const library = "Contents/Frameworks/libjcPrinterSdk.dylib";
const restoring = process.argv.includes("--restore");

async function run(args: string[]) {
  const child = Bun.spawn(args, { stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  if (code) throw new Error(`${args[0]} failed: ${err || out}`);
  return out;
}
// App Store installs are owned by root, so moving them needs admin rights. Try a plain rename first, then
// sudo /bin/mv, which asks for the password in this terminal. -n never overwrites an existing destination.
async function move(from: string, to: string) {
  try {
    await rename(from, to);
    return;
  } catch (error: any) {
    if (error?.code !== "EACCES" && error?.code !== "EPERM") throw error;
  }
  console.log(`Administrator rights are needed to move ${from}. Enter your Mac password if asked.`);
  const child = Bun.spawn(["/usr/bin/sudo", "/bin/mv", "-n", from, to], { stdin: "inherit", stdout: "inherit", stderr: "inherit" });
  if (await child.exited || await Bun.file(join(from, "Contents/Info.plist")).exists() || !await Bun.file(join(to, "Contents/Info.plist")).exists()) {
    throw new Error(`Could not move ${from} to ${to}. If macOS blocked it, allow your terminal app under System Settings > Privacy & Security > App Management.`);
  }
}
async function hash(path: string) {
  return new Bun.CryptoHasher("sha256").update(await Bun.file(path).arrayBuffer()).digest("hex");
}
async function assertClosed() {
  const processes = await run(["/bin/ps", "-axo", "command"]);
  if (processes.includes(join(app, "Contents/MacOS/NIIMBOT"))) throw new Error("Quit the original NIIMBOT app first");
}

if (process.platform !== "darwin" || process.arch !== "arm64") throw new Error("Apple silicon Mac required");
await assertClosed();
await mkdir(stateDirectory, { recursive: true });
const manifest = await Bun.file(manifestPath).exists() ? await Bun.file(manifestPath).json() : null;
const currentHash = await hash(join(app, library));

if (restoring) {
  if (!manifest || manifest.status !== "installed") throw new Error("No active installation to restore");
  if (currentHash !== manifest.installedLibraryHash) throw new Error("The app has changed since installation. Restore stopped to preserve that change.");
  const backup: string = manifest.backup;
  const backupHash = await hash(join(backup, library));
  if (!libraries[backupHash] || (manifest.sourceLibraryHash && backupHash !== manifest.sourceLibraryHash)) throw new Error("Backup library does not match the supported original");
  await run(["/usr/bin/codesign", "--verify", "--deep", "--strict", backup]);
  const retained = join(stateDirectory, `NIIMBOT Adapter Removed ${Date.now()}.app`);
  await move(app, retained);
  try {
    await move(backup, app);
  } catch (error) {
    await move(retained, app);
    throw error;
  }
  await Bun.write(manifestPath, JSON.stringify({ ...manifest, status: "restored", retainedCopy: retained }, null, 2) + "\n");
  console.log("Original NIIMBOT app restored. Its account and label data were not changed.");
  process.exit(0);
}

if (manifest?.status === "installed" && currentHash === manifest.installedLibraryHash) {
  await run(["/usr/bin/codesign", "--verify", "--deep", "--strict", app]);
  console.log("The B1 adapter is already installed.");
  process.exit(0);
}
const supported = libraries[currentHash];
if (!supported) throw new Error("Unsupported app library. Nothing was changed.");
const version = (await run(["/usr/libexec/PlistBuddy", "-c", "Print :CFBundleShortVersionString", join(app, "Contents/Info.plist")])).trim();
if (version !== supported.version) throw new Error(`Unsupported app version: ${version}`);
const backup = join(stateDirectory, `NIIMBOT ${version} Original.app`);
await run(["/usr/bin/codesign", "--verify", "--deep", "--strict", app]);
if (await Bun.file(join(backup, "Contents/Info.plist")).exists()) throw new Error("An original-app backup already exists. It will not be overwritten.");
// The prepared copy is only ever made by this script, so a leftover from a failed run is rebuilt.
await rm(staged, { recursive: true, force: true });

const patched = patchLibrary(Buffer.from(await Bun.file(join(app, library)).arrayBuffer()));
await run(["/usr/bin/ditto", app, staged]); // keeps relative framework symlinks; fs.cp makes them absolute
await Bun.write(join(staged, library), patched);
const entitlements = join(stateDirectory, "original-entitlements.plist");
await Bun.write(entitlements, adHocEntitlements(await run(["/usr/bin/codesign", "-d", "--entitlements", ":-", app])));
await run(["/usr/bin/codesign", "--force", "--sign", "-", join(staged, library)]);
await run(["/usr/bin/codesign", "--force", "--sign", "-", "--options", "0", "--entitlements", entitlements, staged]);
await run(["/usr/bin/codesign", "--verify", "--deep", "--strict", staged]);
const installedLibraryHash = await hash(join(staged, library));
await assertClosed();
await move(app, backup);
try {
  await move(staged, app);
} catch (error) {
  await move(backup, app);
  throw error;
}
await Bun.write(manifestPath, JSON.stringify({ status: "installed", version, sourceLibraryHash: currentHash, installedLibraryHash, backup }, null, 2) + "\n");
console.log(`B1 Bluetooth adapter installed in ${app}`);
console.log(`Unchanged original app: ${backup}`);
console.log("Restore with: bun run restore");
