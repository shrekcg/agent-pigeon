/** Offline lifecycle (record + idle auto-offline) and the skill auto-install. */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const home = fs.mkdtempSync(path.join(os.tmpdir(), "ap-life-"));
process.env.AP_HOME = path.join(home, "data");
process.env.HOME = path.join(home, "home");
fs.mkdirSync(process.env.HOME, { recursive: true });
fs.mkdirSync(process.env.AP_HOME, { recursive: true });
const { Store } = await import("../src/core/store.js");
const { Hub } = await import("../src/hub/hub.js");
const { ensureSkills, skillStatus, uninstallSkill, setSkillOptOut } = await import("../src/skills/install.js");

const binding = (id, over = {}) => ({ id, channel: "fake", agent: "codex", sessionId: `s-${id}`, cwd: "/tmp", title: id, createdAt: "2026-01-01T00:00:00Z", address: { threadId: id }, ...over });

test("offline keeps a record, re-attaching the session retires it", () => {
  const store = new Store(path.join(home, "s1.json"));
  store.putBinding(binding("a"));
  store.markOffline(store.binding("a"), "手动下线");
  store.removeBinding("a");
  assert.equal(store.bindings().length, 0);
  const [rec] = store.offlineBindings();
  assert.equal(rec.offlineReason, "手动下线");
  assert.equal(rec.address, undefined);
  store.putBinding(binding("b", { sessionId: "s-a" })); // same session, new binding
  assert.equal(store.offlineBindings().length, 0);
});

test("touch is throttled and lastActive falls back to createdAt", () => {
  const store = new Store(path.join(home, "s2.json"));
  store.putBinding(binding("a"));
  assert.equal(store.lastActive(store.binding("a")), Date.parse("2026-01-01T00:00:00Z"));
  store.touch("a", 1_000_000_000_000);
  const first = store.binding("a").lastActiveAt;
  store.touch("a", 1_000_000_000_000 + 10_000);
  assert.equal(store.binding("a").lastActiveAt, first);
  store.touch("a", 1_000_000_000_000 + 120_000);
  assert.notEqual(store.binding("a").lastActiveAt, first);
});

test("idle sweep takes offline only bindings idle past the limit", async () => {
  const store = new Store(path.join(home, "s3.json"));
  const day = 24 * 3600_000;
  const now = Date.now();
  store.putBinding(binding("old", { lastActiveAt: new Date(now - 31 * day).toISOString() }));
  store.putBinding(binding("fresh", { lastActiveAt: new Date(now - 2 * day).toISOString() }));
  const hub = new Hub({ cfg: { autoOfflineDays: 30 }, agents: new Map(), store });
  assert.equal(await hub.sweepIdle(now), 1);
  assert.deepEqual(store.bindings().map((b) => b.id), ["fresh"]);
  assert.match(store.offlineBindings()[0].offlineReason, /30 天无活动/);
  hub.cfg.autoOfflineDays = 0;
  assert.equal(await hub.sweepIdle(now + 365 * day), 0);
});

test("skills install themselves where an agent exists and respect a manual removal", () => {
  assert.deepEqual(ensureSkills(), []); // no agent installed on this fake home
  fs.mkdirSync(path.join(process.env.HOME, ".claude"), { recursive: true });
  fs.mkdirSync(path.join(process.env.HOME, ".codex"), { recursive: true });
  assert.deepEqual(ensureSkills({ disabled: ["codex"] }), ["claude"]);
  assert.equal(skillStatus().find((s) => s.agent === "claude").installed, true);
  assert.deepEqual(ensureSkills({ disabled: ["codex"] }), []); // already there
  uninstallSkill("claude");
  setSkillOptOut("claude", true);
  assert.deepEqual(ensureSkills({ disabled: ["codex"] }), []); // user removed it: leave it
  setSkillOptOut("claude", false);
  assert.deepEqual(ensureSkills({ disabled: ["codex"] }), ["claude"]);
});

test("a hand-written skill of the same name is never overwritten automatically", () => {
  const file = path.join(process.env.HOME, ".codex", "skills", "feishu-topic", "SKILL.md");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, "mine");
  assert.deepEqual(ensureSkills(), []);
  assert.equal(fs.readFileSync(file, "utf8"), "mine");
});
