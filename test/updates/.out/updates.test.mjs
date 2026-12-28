// test/updates/updates.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";

// shared/update-state.ts
var STALLED_MS = 5 * 6e4;
function nextUpdateStatus(s, e) {
  const { checkedAt, version } = s;
  switch (e.kind) {
    // The hourly check must not hide a download that is running or finished.
    case "check":
      return s.state === "downloading" || s.state === "ready" ? s : { state: "checking", checkedAt };
    case "none":
      return s.state === "downloading" || s.state === "ready" ? s : { state: "latest", checkedAt: e.at };
    case "found":
      if (s.state === "ready" && version === e.version) return { ...s, checkedAt: e.at };
      if (s.state === "downloading" && version === e.version) {
        return e.at - (s.movedAt ?? e.at) < STALLED_MS ? { ...s, checkedAt: e.at } : { state: "available", version, checkedAt: e.at };
      }
      return e.autoDownload ? { state: "downloading", version: e.version, percent: 0, checkedAt: e.at, movedAt: e.at } : { state: "available", version: e.version, checkedAt: e.at };
    case "progress": {
      const percent = Math.max(0, Math.min(100, Math.round(e.percent) || 0));
      return { state: "downloading", version, percent, checkedAt, movedAt: e.at };
    }
    case "install-failed":
      return { state: "failed", version, checkedAt, install: true };
    case "downloaded":
      return { state: "ready", version: e.version, checkedAt };
    case "error":
      return s.state === "ready" ? s : { state: "failed", version, checkedAt };
    case "unsupported":
      return { state: "unsupported" };
  }
}

// shared/release-notes.ts
var plain = (s) => s.replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/(\*\*|__|`)/g, "").trim();
function noteLines(body) {
  const out = [];
  for (const raw of body.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || /^(-{3,}|<!--.*-->)$/.test(line)) continue;
    if (!out.length && /^#+\s*(what'?s new|voidlog(\.gg)?\s+v?\d)/i.test(line)) continue;
    const heading = /^#+\s+(.*)$/.exec(line) ?? /^\*\*([^*]+)\*\*:?$/.exec(line);
    const item = /^[-*+]\s+(.*)$/.exec(line);
    const text = plain((heading ?? item)?.[1] ?? line);
    if (text) out.push({ kind: heading ? "heading" : item ? "item" : "text", text });
  }
  return out;
}
function releasesFrom(list) {
  if (!Array.isArray(list)) return [];
  return list.filter((r) => r && !r.draft && typeof r.tag_name === "string" && typeof r.body === "string").map((r) => ({ version: r.tag_name.replace(/^v/, ""), publishedAt: String(r.published_at ?? ""), lines: noteLines(r.body) })).filter((r) => r.lines.length).sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
}

// test/updates/updates.test.ts
var run = (...e) => e.reduce(nextUpdateStatus, { state: "idle" });
var found = { kind: "found", version: "1.2.0", at: 5, autoDownload: true };
test("nothing newer", () => assert.deepEqual(run({ kind: "check" }, { kind: "none", at: 5 }), { state: "latest", checkedAt: 5 }));
test("found, downloaded, ready", () => {
  assert.deepEqual(run({ kind: "check" }, found), { state: "downloading", version: "1.2.0", percent: 0, checkedAt: 5, movedAt: 5 });
  assert.equal(run(found, { kind: "progress", percent: 41.7 }).percent, 42);
  assert.deepEqual(run(found, { kind: "downloaded", version: "1.2.0" }), { state: "ready", version: "1.2.0", checkedAt: 5 });
});
test("asks first when downloads are not automatic", () => assert.equal(run({ ...found, autoDownload: false }).state, "available"));
test("the hourly check never hides a finished or running download", () => {
  const ready = run(found, { kind: "downloaded", version: "1.2.0" });
  for (const e of [{ kind: "check" }, { kind: "none", at: 9 }, { kind: "error" }, { ...found, at: 9 }]) assert.equal(nextUpdateStatus(ready, e).state, "ready");
  assert.equal(run(found, { kind: "progress", percent: 50 }, { kind: "check" }).percent, 50);
});
test("a newer version replaces one that was ready", () => {
  const s = run(found, { kind: "downloaded", version: "1.2.0" }, { ...found, version: "1.3.0" });
  assert.equal(s.state, "downloading");
  assert.equal(s.version, "1.3.0");
});
test("after a failure the player can check again", () => assert.equal(run({ kind: "check" }, { kind: "error" }, { kind: "check" }).state, "checking"));
test("release notes: headings, items and text, no Markdown marks, no repeated title", () => {
  assert.deepEqual(noteLines("## VOIDLOG.GG 1.2.0\r\n\r\n### Map\r\n- **Pop out:** the [button](https://example.test) moved\r\n\r\n**Linux**\r\nNothing else changes."), [
    { kind: "heading", text: "Map" },
    { kind: "item", text: "Pop out: the button moved" },
    { kind: "heading", text: "Linux" },
    { kind: "text", text: "Nothing else changes." }
  ]);
  assert.deepEqual(noteLines("## What's new\n- One"), [{ kind: "item", text: "One" }]);
});
test("release list: newest first, drafts and empty notes left out, a bad answer is empty", () => {
  const r = (tag_name, published_at, extra = {}) => ({ tag_name, published_at, body: "- x", ...extra });
  const list = releasesFrom([r("v1.0.0", "2026-01-01"), r("v1.2.0", "2026-03-01"), r("v1.3.0", "2026-04-01", { draft: true }), r("v1.1.0", "2026-02-01", { body: "" })]);
  assert.deepEqual(list.map((x) => x.version), ["1.2.0", "1.0.0"]);
  assert.deepEqual(releasesFrom({ message: "rate limited" }), []);
});
