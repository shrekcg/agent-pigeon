/** The updater's pure parts: version order, asset choice, checksum discovery. */
import test from "node:test";
import assert from "node:assert/strict";

const { compareVersions, pickAsset, inlineSha, releaseInfo } = await import("../src/update/update.js");

test("versions compare numerically, pre-releases below releases", () => {
  assert.equal(compareVersions("v0.10.0", "0.9.9"), 1);
  assert.equal(compareVersions("0.4.0", "0.4.0"), 0);
  assert.equal(compareVersions("0.4", "0.4.0"), 0);
  assert.equal(compareVersions("0.4.0-beta.1", "0.4.0"), -1);
  assert.equal(compareVersions("1.0.0", "0.99.99"), 1);
});

const SHA = "a".repeat(64);
const assets = [
  { name: "AgentPigeon-0.4.0-x86_64.dmg", browser_download_url: "u/x.dmg" },
  { name: "AgentPigeon-0.4.0-arm64.dmg", browser_download_url: "u/a.dmg", digest: `sha256:${SHA}`, size: 5 },
  { name: "AgentPigeon-0.4.0-arm64.zip", browser_download_url: "u/a.zip" },
];

test("the asset matches the CPU, zip preferred over dmg", () => {
  assert.equal(pickAsset(assets, "arm64").name, "AgentPigeon-0.4.0-arm64.zip");
  assert.equal(pickAsset(assets, "x64").name, "AgentPigeon-0.4.0-x86_64.dmg");
  assert.equal(pickAsset([{ name: "notes.txt" }], "arm64"), null);
});

test("the checksum comes from the asset digest or the release notes", () => {
  assert.equal(inlineSha({}, assets[1]), SHA);
  assert.equal(inlineSha({ body: `${"b".repeat(64)}  AgentPigeon-0.4.0-arm64.zip` }, assets[2]), "b".repeat(64));
  assert.equal(inlineSha({ body: "no hash here" }, assets[2]), null);
});

test("releaseInfo strips the v and reports a missing checksum as null", () => {
  const info = releaseInfo({ tag_name: "v0.4.0", body: "新增更新", assets, html_url: "p" }, "arm64");
  assert.equal(info.version, "0.4.0");
  assert.equal(info.asset.name, "AgentPigeon-0.4.0-arm64.zip");
  assert.equal(info.asset.sha256, null);
});
