/**
 * The CLI adapter's run queue with real child processes (`/bin/sh -c "sleep …"`): one session
 * never runs two processes at once, even when input lands while a run hands over to its
 * queued follow-up (issue #1), and an offline binding's queue is dropped.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.AP_HOME = fs.mkdtempSync(path.join(os.tmpdir(), "ap-cliq-"));
const { CliAdapter } = await import("../src/agents/cli.js");

class ShAdapter extends CliAdapter {
  constructor() {
    super("codex", { binary: "/bin/sh" });
    this.prompts = [];
  }
  buildRun(link, prompt) {
    this.prompts.push(prompt);
    return { args: ["-c", "sleep 0.15"], stdin: "" };
  }
}

const text = (t) => [{ type: "text", text: t }];

function watch(onEvent = () => {}) {
  const state = { active: 0, maxActive: 0, ends: 0 };
  const link = {
    threadId: `b-${Math.random()}`,
    sessionId: "s1",
    cwd: os.tmpdir(),
    emit: (ev) => {
      if (ev.type === "run_start") state.maxActive = Math.max(state.maxActive, ++state.active);
      if (ev.type === "run_end") {
        state.active -= 1;
        state.ends += 1;
      }
      onEvent(ev, link);
    },
  };
  return { link, state };
}

async function until(fn, ms = 5000) {
  const deadline = Date.now() + ms;
  while (!fn()) {
    if (Date.now() > deadline) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 20));
  }
}

test("input arriving as a run hands over to its queued follow-up waits its turn (issue #1)", async () => {
  const a = new ShAdapter();
  let injected = false;
  const { link, state } = watch((ev, l) => {
    // The very moment the first run reports its end, a new message comes in.
    if (ev.type === "run_end" && !injected) {
      injected = true;
      void a.send(l, text("C"));
    }
  });
  assert.deepEqual(await a.send(link, text("A")), { started: true });
  assert.deepEqual(await a.send(link, text("B")), { queued: true, ahead: 0 });
  await until(() => state.ends === 3);
  assert.equal(state.maxActive, 1);
  assert.deepEqual(a.prompts, ["A", "B", "C"]);
  assert.equal(a.isRunning(link), false);
});

test("releasing a link drops its queue and lets the current run finish", async () => {
  const a = new ShAdapter();
  const { link, state } = watch();
  await a.send(link, text("A"));
  await a.send(link, text("B"));
  a.release(link);
  await until(() => state.ends === 1);
  await new Promise((r) => setTimeout(r, 250));
  assert.deepEqual(a.prompts, ["A"]);
  assert.equal(a.runs.size, 1); // the entry of the finished run; nothing queued in it
  assert.equal(a.runs.values().next().value.queue.length, 0);
});
