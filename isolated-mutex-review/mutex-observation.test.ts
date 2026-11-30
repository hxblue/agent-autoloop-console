// Isolated reproduction against a copied kernel; no server, worker, or real rules are used.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { decide } from "./kernel/decide.ts";
import { empty, evolve, rows } from "./kernel/evolve.ts";
import { parseRules } from "./protocol/rules.ts";

const env = { secret: "isolated-test-secret", publicUrl: "https://example.test" };
function fixture() {
  const rules = parseRules(readFileSync(new URL("./rules.fixture.json", import.meta.url), "utf8"), 0, "UTC");
  rules.rules = rules.rules.slice(0, 2);
  for (const rule of rules.rules) { rule.group = "repair"; rule.parallel = 3; }
  let view = empty();
  let now = 1;
  function act(type: string, ...args: unknown[]) {
    const result = decide(view, { type, args }, now++, env);
    view = evolve(view, result.facts);
    return result.value;
  }
  act("rules", rules);
  return { act, view: () => view, at: (time: number) => { now = time; } };
}

test("相同 group 和 lane 的已领取返修会挡住另一条规则", () => {
  const f = fixture();
  f.act("runRule", "意见", "test", { subject: "T-1" });
  f.act("runRule", "告警", "test", { subject: "T-1" });
  assert.ok(f.act("claimNext", "w1", "a"));
  assert.equal(f.act("claimNext", "w2", "b"), null);
});

test("不同 lane 即使指向同一个 PR 也会同时领取", () => {
  const f = fixture();
  f.act("runRule", "意见", "test", { subject: "T-1", reason: "PR 42" });
  f.act("runRule", "告警", "test", { subject: "T-2", reason: "PR 42" });
  assert.ok(f.act("claimNext", "w1", "a"));
  assert.ok(f.act("claimNext", "w2", "b"));
});

test("旧返修排队时另一规则仍能排队，单纯检查排队前的快照无法原子占用", () => {
  const f = fixture();
  f.act("runRule", "意见", "test", { subject: "T-1" });
  f.act("runRule", "告警", "test", { subject: "T-1" });
  assert.equal(rows(f.view(), "runs", { state: "queued" }).length, 2);
});

test("返修失联变 unknown 后，同组同 lane 的另一轮可以领取", () => {
  const f = fixture();
  f.act("runRule", "意见", "test", { subject: "T-1" });
  const first = f.act("claimNext", "w1", "a");
  f.act("runRule", "告警", "test", { subject: "T-1" });
  f.at(6 * 60 * 1000);
  f.act("heartbeat", "w1", []);
  f.act("sweep");
  assert.equal(f.view().get("runs", first.run)?.state, "unknown");
  assert.ok(f.act("claimNext", "w2", "b"));
});
