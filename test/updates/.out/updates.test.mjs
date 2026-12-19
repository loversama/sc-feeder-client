// test/updates/updates.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";

// shared/update-state.ts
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
      if (s.state === "downloading" && version === e.version) return { ...s, checkedAt: e.at };
      return e.autoDownload ? { state: "downloading", version: e.version, percent: 0, checkedAt: e.at } : { state: "available", version: e.version, checkedAt: e.at };
    case "progress":
      return { state: "downloading", version, percent: Math.max(0, Math.min(100, Math.round(e.percent) || 0)), checkedAt };
    case "downloaded":
      return { state: "ready", version: e.version, checkedAt };
    case "error":
      return s.state === "ready" ? s : { state: "failed", version, checkedAt };
    case "unsupported":
      return { state: "unsupported" };
  }
}

// test/updates/updates.test.ts
var run = (...e) => e.reduce(nextUpdateStatus, { state: "idle" });
var found = { kind: "found", version: "1.2.0", at: 5, autoDownload: true };
test("nothing newer", () => assert.deepEqual(run({ kind: "check" }, { kind: "none", at: 5 }), { state: "latest", checkedAt: 5 }));
test("found, downloaded, ready", () => {
  assert.deepEqual(run({ kind: "check" }, found), { state: "downloading", version: "1.2.0", percent: 0, checkedAt: 5 });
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
