import assert from "node:assert/strict";
import { test } from "node:test";
import { factsFromWhy, reviewAlerts, type ReviewFact } from "./qa-rework-draft.ts";
import { qaAlerts, routes } from "./routes.ts";
import type { Hub } from "./hub.ts";

function fact(implementationId: number, overrides: Partial<ReviewFact> = {}): ReviewFact {
  return { eventId: implementationId + 1, ticket: "test-1", pr: 42, implementationId,
    producerRule: "wxp-qa", producerAgent: "claude-qa", inputType: "ticket.impl-done",
    inputSource: "wxp-dev-receipt", source: "wxp-qa-receipt", step: "qa", verdict: "fail",
    type: "ticket.review-failed", reasons: [`原因 ${implementationId}`], uniquelyLinked: true, ...overrides };
}

test("同票同 PR 两轮独立实现的可信退回只形成一个提醒并保留两次原因", () => {
  const alerts = reviewAlerts([fact(10), fact(20), fact(30)]);
  assert.equal(alerts.length, 1);
  assert.deepEqual(alerts[0].failures.map((item) => item.reasons), [["原因 10"], ["原因 20"]]);
});

test("重复实现回执、合并退回、不可信来源和其他票或 PR 不合并计数", () => {
  assert.deepEqual(reviewAlerts([
    fact(10), fact(10, { eventId: 12 }), fact(20, { producerRule: "wxp-merge", producerAgent: "zcode-merge" }),
    fact(30, { uniquelyLinked: false }), fact(40, { ticket: "test-2" }), fact(50, { pr: 43 }),
  ]), []);
});

test("可信通过清零，旧轮次迟到的退回不能重新计入", () => {
  const pass = fact(30, { type: "ticket.review-passed", verdict: "pass" });
  assert.deepEqual(reviewAlerts([fact(10), fact(20), pass, fact(20, { eventId: 40 }), fact(50)]), []);
  assert.equal(reviewAlerts([fact(10), fact(20), pass, fact(50), fact(60)]).length, 1);
});

test("Hub why 记录按实际输入和输出关联，歧义输入拒绝", () => {
  const run = { id: 7, rule: "wxp-qa", agent: "claude-qa", state: "done" };
  const event = (id: number, type: string, source: string) => ({ id, type, source, subject: "test-1", summary: "问题", detail: JSON.stringify({ ticket_id: "test-1", pr: 42, step: "qa", verdict: "fail" }) });
  const history = [{ type: "finish", changes: [
    { table: "events", row: event(10, "ticket.impl-done", "wxp-dev-receipt") },
    { table: "run_events", key: "7:10", row: { run_id: 7, event_id: 10 } },
    { table: "events", row: event(11, "ticket.review-failed", "wxp-qa-receipt") },
    { table: "runs", row: { id: 7, state: "done", emitted: "[11]" } },
  ] }];
  assert.equal(factsFromWhy(run, history)[0].implementationId, 10);
  history[0].changes.push({ table: "events", row: event(9, "ticket.impl-done", "wxp-dev-receipt") }, { table: "run_events", key: "7:9", row: { run_id: 7, event_id: 9 } });
  assert.throws(() => factsFromWhy(run, history), /无法唯一关联/);
});

test("提醒扫描不完整时明确标记，转派接口始终拒绝且不访问 Hub", async () => {
  const hub = { state: async () => ({ runs: [], hasMore: true, nextBefore: 1 }) } as unknown as Hub;
  await assert.rejects(() => qaAlerts(hub), /分页游标/);
  const route = routes.find((item) => item.method === "POST" && item.path.test("/api/qa-rework/dispatch"))!;
  assert.throws(() => route.handle({} as never), /原子互斥/);
});

test("真实形态的分页和 why 事实贯通，坏记录不会静默显示完整", async () => {
  const run = (id: number) => ({ id, rule: "wxp-qa", agent: "claude-qa", state: "done" });
  const why = (id: number, input: number) => {
    const event = (eventId: number, type: string, source: string) => ({ id: eventId, type, source, subject: "test-1", detail: JSON.stringify({ ticket_id: "test-1", pr: 42, step: "qa", verdict: "fail" }) });
    return [
      { type: "ingest", changes: [{ table: "events", row: event(input, "ticket.impl-done", "wxp-dev-receipt") }, { table: "run_events", key: `${id}:${input}`, row: { run_id: id, event_id: input } }] },
      { type: "finish", changes: [{ table: "runs", row: { id, state: "done", emitted: JSON.stringify([input + 1]) } }, { table: "events", row: event(input + 1, "ticket.review-failed", "wxp-qa-receipt") }] },
    ];
  };
  const calls: (number | undefined)[] = [];
  const hub = {
    state: async (before?: number) => { calls.push(before); return before === undefined
      ? { runs: [run(2)], hasMore: true, nextBefore: 2 }
      : { runs: [run(1)], hasMore: false, nextBefore: null }; },
    why: async (id: number) => why(id, id * 10),
  } as unknown as Hub;
  const result = await qaAlerts(hub);
  assert.deepEqual(calls, [undefined, 2]);
  assert.equal(result.complete, true);
  assert.equal(result.alerts.length, 1);
  const bad = { ...hub, why: async () => ({ facts: [] }) } as Hub;
  const incomplete = await qaAlerts(bad);
  assert.equal(incomplete.complete, false);
  assert.equal(incomplete.skipped, 2);
  assert.deepEqual(incomplete.alerts, []);
});

test("扫描达到页数上限时不能标记完整", async () => {
  const hub = { state: async (before?: number) => {
    const id = (before ?? 7) - 1;
    return { runs: [{ id, rule: "other", agent: "a", state: "done" }], hasMore: true, nextBefore: id };
  } } as unknown as Hub;
  const result = await qaAlerts(hub);
  assert.equal(result.pages, 5);
  assert.equal(result.complete, false);
});

test("Codex QA 是独立可信生产者，错误搭配不计", () => {
  const codex = fact(20, { producerRule: "wxp-qa-codex", producerAgent: "zcode-qa", inputType: "ticket.impl-done-codex" });
  assert.equal(reviewAlerts([fact(10), codex]).length, 1);
  assert.equal(reviewAlerts([fact(10), { ...codex, producerAgent: "codex-sol" }]).length, 0);
});
