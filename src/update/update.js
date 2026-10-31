/**
 * Self-update from GitHub Releases, modelled on Magpie's updater.
 *
 *   check    GET the latest release of REPO (override: AP_UPDATE_FEED, a URL serving the same JSON),
 *            pick the DMG/zip for this CPU, find its SHA-256 (the asset `digest`, a `<asset>.sha256`
 *            sibling asset, or a `sha256: <hex>` line in the notes). No checksum, no update.
 *   install  download -> verify SHA-256 -> unpack beside the running bundle -> check the bundle
 *            id, the version and the code signature (a Developer ID app may only be replaced by
 *            the same team) -> swap the bundle (old one kept as `.old`, rolled back on error) ->
 *            hand a detached shell script the job of reopening the app once it has quit.
 *
 * Only the installed app can update itself (`paths.bundle`); a checkout reports why it cannot.
 * Nothing here publishes anything: a release is something the maintainer creates by hand.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import { paths } from "../core/paths.js";
import { log } from "../core/log.js";
import { VERSION } from "../core/version.js";

const run = promisify(execFile);

export const REPO = "shrekcg/agent-pigeon";
const CHECK_EVERY_MS = 6 * 60 * 60_000;
const UA = `AgentPigeon/${VERSION}`;

// ——— pure helpers (unit-tested) ——————————————————————————————————————————————————————————

/** Compares "v1.2.3" / "1.2.3-beta.1" style versions; a pre-release sorts below its release. */
export function compareVersions(a, b) {
  const parse = (v) => {
    const m = /^v?(\d+(?:\.\d+)*)(?:-([0-9A-Za-z.-]+))?/.exec(String(v ?? "").trim());
    return m ? { nums: m[1].split(".").map(Number), pre: m[2] ?? null } : { nums: [0], pre: null };
  };
  const x = parse(a);
  const y = parse(b);
  for (let i = 0; i < Math.max(x.nums.length, y.nums.length); i += 1) {
    const d = (x.nums[i] ?? 0) - (y.nums[i] ?? 0);
    if (d !== 0) return d > 0 ? 1 : -1;
  }
  if (x.pre === y.pre) return 0;
  if (x.pre === null) return 1;
  if (y.pre === null) return -1;
  return x.pre < y.pre ? -1 : 1;
}

export function cpuToken(arch = process.arch) {
  return arch === "arm64" ? ["arm64"] : ["x86_64", "x64", "amd64"];
}

/** The release asset to install: a zip or DMG whose name carries this CPU; zip first. */
export function pickAsset(assets, arch = process.arch) {
  const tokens = cpuToken(arch);
  const fits = (assets ?? []).filter((a) => /\.(zip|dmg)$/i.test(a.name ?? "") && tokens.some((t) => a.name.toLowerCase().includes(t)));
  return fits.find((a) => /\.zip$/i.test(a.name)) ?? fits[0] ?? null;
}

/** SHA-256 hex from what a release publishes without extra requests, or null. */
export function inlineSha(release, asset) {
  const digest = /^sha256:([0-9a-f]{64})$/i.exec(asset?.digest ?? "");
  if (digest) return digest[1].toLowerCase();
  const escaped = String(asset?.name ?? "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const line = new RegExp(`([0-9a-f]{64})\\s+\\*?${escaped}`, "i").exec(release?.body ?? "") ?? /sha-?256[:\s]+([0-9a-f]{64})/i.exec(release?.body ?? "");
  return line ? line[1].toLowerCase() : null;
}

export function releaseInfo(release, arch = process.arch) {
  const version = String(release?.tag_name ?? "").replace(/^v/, "");
  const asset = pickAsset(release?.assets, arch);
  return {
    version,
    notes: String(release?.body ?? "").trim(),
    page: release?.html_url ?? `https://github.com/${REPO}/releases`,
    publishedAt: release?.published_at ?? null,
    asset: asset ? { name: asset.name, url: asset.browser_download_url, size: asset.size ?? null, sha256: inlineSha(release, asset) } : null,
    sidecar: asset ? ((release.assets ?? []).find((a) => a.name === `${asset.name}.sha256`)?.browser_download_url ?? null) : null,
  };
}

// ——— state ———————————————————————————————————————————————————————————————————————————————

const state = {
  phase: "idle", // idle | checking | downloading | verifying | installing | restarting | error
  progress: null, // 0..1 while downloading
  checkedAt: null,
  latest: null, // { version, notes, page, publishedAt, size, installable }
  available: false,
  error: null,
};

export function updateStatus() {
  return {
    current: VERSION,
    canInstall: Boolean(paths.bundle),
    installBlocked: paths.bundle ? null : "只有安装好的 App 能自更新；从源码运行请 git pull。",
    ...state,
  };
}

function fail(message) {
  state.phase = "error";
  state.error = message;
  state.progress = null;
  log("更新失败", message);
  return new Error(message);
}

// ——— check ———————————————————————————————————————————————————————————————————————————————

async function getJson(url) {
  const res = await fetch(url, { headers: { Accept: "application/vnd.github+json", "User-Agent": UA }, signal: AbortSignal.timeout(15_000) });
  if (res.status === 404) return null; // no release published yet
  if (!res.ok) throw new Error(`GitHub 返回 ${res.status}`);
  return await res.json();
}

let pending = null;

export async function checkForUpdate() {
  if (pending) return pending;
  if (["downloading", "verifying", "installing", "restarting"].includes(state.phase)) return updateStatus();
  pending = (async () => {
    state.phase = "checking";
    state.error = null;
    try {
      const release = await getJson(process.env.AP_UPDATE_FEED || `https://api.github.com/repos/${REPO}/releases/latest`);
      state.checkedAt = new Date().toISOString();
      const info = release ? releaseInfo(release) : null;
      if (info && !info.asset?.sha256 && info.sidecar) {
        const text = await (await fetch(info.sidecar, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(15_000) })).text().catch(() => "");
        info.asset.sha256 = /[0-9a-f]{64}/i.exec(text)?.[0]?.toLowerCase() ?? null;
      }
      lastInfo = info;
      state.available = Boolean(info && info.version && compareVersions(info.version, VERSION) > 0);
      state.latest = info ? { version: info.version, notes: info.notes, page: info.page, publishedAt: info.publishedAt, size: info.asset?.size ?? null, installable: Boolean(info.asset?.sha256) } : null;
      state.phase = "idle";
    } catch (err) {
      state.checkedAt = new Date().toISOString();
      state.phase = "error";
      state.error = `检查更新失败：${err?.message ?? err}`;
    }
    return updateStatus();
  })().finally(() => {
    pending = null;
  });
  return pending;
}

let lastInfo = null;

export function startUpdateChecks() {
  const tick = () => void checkForUpdate().catch(() => {});
  setTimeout(tick, 15_000).unref?.();
  setInterval(tick, CHECK_EVERY_MS).unref?.();
}

// ——— install —————————————————————————————————————————————————————————————————————————————

async function download(url, file, expectedSize) {
  const res = await fetch(url, { headers: { "User-Agent": UA }, redirect: "follow" });
  if (!res.ok || !res.body) throw new Error(`下载失败：HTTP ${res.status}`);
  const total = Number(res.headers.get("content-length")) || expectedSize || 0;
  const hash = crypto.createHash("sha256");
  const out = fs.createWriteStream(file);
  let got = 0;
  try {
    for await (const chunk of res.body) {
      hash.update(chunk);
      got += chunk.length;
      if (total) state.progress = Math.min(1, got / total);
      if (!out.write(chunk)) await new Promise((r) => out.once("drain", r));
    }
  } finally {
    await new Promise((r) => out.end(r));
  }
  return hash.digest("hex");
}

async function plistValue(app, key) {
  const { stdout } = await run("/usr/bin/plutil", ["-extract", key, "raw", "-o", "-", path.join(app, "Contents", "Info.plist")]);
  return stdout.trim();
}

async function teamOf(app) {
  try {
    const { stderr } = await run("/usr/bin/codesign", ["-dv", "--verbose=2", app]);
    const m = /TeamIdentifier=(\S+)/.exec(stderr);
    return m && m[1] !== "not" ? m[1] : null;
  } catch {
    return null;
  }
}

function findApp(dir) {
  const hit = fs.readdirSync(dir).find((n) => n.endsWith(".app"));
  return hit ? path.join(dir, hit) : null;
}

/** Unpacks the asset into `dest` and returns the .app inside it. */
async function unpack(file, dest) {
  fs.mkdirSync(dest, { recursive: true });
  if (/\.zip$/i.test(file)) {
    await run("/usr/bin/ditto", ["-x", "-k", file, dest]);
    const app = findApp(dest);
    if (!app) throw new Error("压缩包里没有 .app");
    return app;
  }
  const mount = fs.mkdtempSync(path.join(paths.appHome, "updates", "mnt-"));
  try {
    await run("/usr/bin/hdiutil", ["attach", "-nobrowse", "-readonly", "-noverify", "-mountpoint", mount, file]);
    const src = findApp(mount);
    if (!src) throw new Error("磁盘映像里没有 .app");
    const app = path.join(dest, path.basename(src));
    await run("/usr/bin/ditto", [src, app]);
    return app;
  } finally {
    await run("/usr/bin/hdiutil", ["detach", mount, "-force"]).catch(() => {});
    fs.rmSync(mount, { recursive: true, force: true });
  }
}

const RELAUNCH = `#!/bin/sh
# Waits for the old app to quit, opens the new one, rolls back if it does not come up.
PID="$1"; APP="$2"; OLD="$3"; LOG="$4"
exec >>"$LOG" 2>&1
OPEN="\${AP_OPEN:-/usr/bin/open}"
echo "$(date) update: waiting for pid $PID"
i=0
while [ "$PID" -gt 1 ] && kill -0 "$PID" 2>/dev/null && [ $i -lt 150 ]; do sleep 0.2; i=$((i+1)); done
n=0
while [ $n -lt 5 ]; do "$OPEN" "$APP" && break; n=$((n+1)); sleep 1; done
sleep 15
if pgrep -f -- "$APP/Contents/MacOS/AgentPigeon" >/dev/null; then
  echo "$(date) update: new version is up, removing the old bundle"
  rm -rf "$OLD"
else
  echo "$(date) update: new version did not start, rolling back"
  rm -rf "$APP"; mv "$OLD" "$APP"; "$OPEN" "$APP"
fi
`;

/**
 * Runs the whole update. `quit` is called once the new bundle is in place and the relaunch
 * script is running; it should end the engine in a way that makes the app quit too.
 */
export async function installUpdate({ quit }) {
  if (!paths.bundle) throw fail("只有安装好的 App 能自更新；从源码运行请 git pull。");
  if (["downloading", "verifying", "installing", "restarting"].includes(state.phase)) throw new Error("更新已在进行中");
  if (!lastInfo || !state.available) await checkForUpdate();
  const info = lastInfo;
  if (!info || !state.available) throw fail("现在没有可用的更新");
  if (!info.asset) throw fail("这个发布里没有适合本机 CPU 的安装包");
  if (!info.asset.sha256) throw fail("这个发布没有提供 SHA-256 校验值，为安全起见不自动安装；请到发布页手动下载");
  const bundle = paths.bundle;
  const parent = path.dirname(bundle);
  try {
    fs.accessSync(parent, fs.constants.W_OK);
  } catch {
    throw fail(`没有权限写入 ${parent}，请到发布页手动下载安装`);
  }

  const work = path.join(paths.appHome, "updates");
  const stage = path.join(parent, `.agent-pigeon-update-${process.pid}`);
  const file = path.join(work, info.asset.name);
  try {
    fs.mkdirSync(work, { recursive: true });
    state.phase = "downloading";
    state.progress = 0;
    state.error = null;
    log("开始下载更新", info.version, info.asset.name);
    const got = await download(info.asset.url, file, info.asset.size);

    state.phase = "verifying";
    state.progress = null;
    if (got !== info.asset.sha256) throw new Error("下载内容的 SHA-256 与发布页不一致，已丢弃");
    fs.rmSync(stage, { recursive: true, force: true });
    const staged = await unpack(file, stage);
    if ((await plistValue(staged, "CFBundleIdentifier")) !== (await plistValue(bundle, "CFBundleIdentifier"))) throw new Error("新版本的 Bundle ID 与当前不一致");
    const stagedVersion = await plistValue(staged, "CFBundleShortVersionString");
    if (compareVersions(stagedVersion, VERSION) <= 0) throw new Error(`安装包里的版本是 ${stagedVersion}，并不比当前新`);
    await run("/usr/bin/codesign", ["--verify", "--deep", "--strict", staged]);
    const [currentTeam, stagedTeam] = await Promise.all([teamOf(bundle), teamOf(staged)]);
    if (currentTeam && currentTeam !== stagedTeam) throw new Error("新版本的开发者签名与当前不同，已拒绝");

    state.phase = "installing";
    const old = `${bundle}.old`;
    fs.rmSync(old, { recursive: true, force: true });
    fs.renameSync(bundle, old);
    try {
      fs.renameSync(staged, bundle);
    } catch (err) {
      fs.renameSync(old, bundle);
      throw err;
    }
    fs.rmSync(stage, { recursive: true, force: true });
    fs.rmSync(file, { force: true });

    const script = path.join(work, "relaunch.sh");
    fs.writeFileSync(script, RELAUNCH, { mode: 0o755 });
    const appPid = process.env.AP_PARENT_WATCH === "1" ? process.ppid : 0;
    const child = spawn("/bin/sh", [script, String(appPid), bundle, old, path.join(work, "relaunch.log")], { detached: true, stdio: "ignore" });
    child.unref();
    state.phase = "restarting";
    log("新版本已就位，重启 App", info.version);
    setTimeout(() => quit(), 400);
    return updateStatus();
  } catch (err) {
    fs.rmSync(stage, { recursive: true, force: true });
    fs.rmSync(file, { force: true });
    throw fail(String(err?.message ?? err));
  }
}
