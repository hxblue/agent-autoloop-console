// 从 Hub 运行记录提取可核验的 QA 事实；本模块不发事件。
export type ReviewFact = {
  eventId: number;
  ticket: string;
  pr: number;
  implementationId: number;
  producerRule: string;
  producerAgent: string;
  inputType: string;
  inputSource: string;
  source: string;
  step: string;
  verdict: string;
  type: string;
  reasons: string[];
  uniquelyLinked: boolean;
};

export type ReviewAlert = {
  ticket: string;
  pr: number;
  failures: [ReviewFact, ReviewFact];
};

type Change = { table: string; row?: any };

/** why 返回的 run_events 是输入关系，finish 事实中包含本次实际产生的事件。 */
export function factsFromWhy(run: { id: number; rule: string; agent: string; state: string }, history: any): ReviewFact[] {
  if (run.state !== "done") return [];
  if (!Array.isArray(history) || history.some((fact: any) => !Array.isArray(fact?.changes))) throw new Error("中台运行事实格式不完整");
  const changes: Change[] = history.flatMap((fact: any) => fact.changes);
  const relations = new Map<string, any>();
  for (const c of changes as (Change & { key?: string })[]) {
    if (c.table !== "run_events" || typeof c.key !== "string") continue;
    if (c.row) relations.set(c.key, c.row); else relations.delete(c.key);
  }
  const inputs = new Set([...relations.values()].filter((row) => row.run_id === run.id).map((row) => row.event_id));
  const events = new Map<number, any>();
  for (const c of changes) if (c.table === "events" && Number.isSafeInteger(c.row?.id)) events.set(c.row.id, c.row);
  const emitted = new Set<number>();
  const finishes = history.filter((fact: any) => fact.type === "finish" && fact.changes.some((c: Change) => c.table === "runs" && c.row?.id === run.id && c.row.state === "done"));
  if (!finishes.length) throw new Error("中台运行缺少完成事实");
  for (const finish of finishes) {
    for (const c of finish.changes as Change[]) {
      if (c.table !== "runs" || c.row?.id !== run.id || !c.row.emitted) continue;
      let ids: unknown;
      try { ids = JSON.parse(c.row.emitted); } catch { throw new Error("中台输出事件格式不完整"); }
      if (!Array.isArray(ids) || ids.some((n) => !Number.isSafeInteger(n) || n <= 0)) throw new Error("中台输出事件格式不完整");
      for (const n of ids) emitted.add(n);
    }
  }
  const payload = (event: any) => { try { return JSON.parse(event.detail); } catch { return null; } };
  const pr = (event: any) => {
    const p = payload(event);
    if (!p || p.ticket_id !== event.subject || !/^(?:#?[1-9][0-9]*)$/.test(String(p.pr))) return 0;
    const n = Number(String(p.pr).replace(/^#/, ""));
    return Number.isSafeInteger(n) ? n : 0;
  };
  const result: ReviewFact[] = [];
  for (const outputId of emitted) {
    const output = events.get(outputId);
    if (!output) throw new Error("中台输出事件缺失");
    if (!["ticket.review-failed", "ticket.review-passed"].includes(output.type)) continue;
    const data = payload(output);
    const matches = [...inputs].map((id) => events.get(id)).filter((input) => input && input.subject === output.subject && pr(input) && pr(input) === pr(output));
    if (matches.length !== 1) throw new Error("中台评审事件无法唯一关联实现回执");
    const input = matches[0];
    const reasons = Array.isArray(data?.reasons) ? data.reasons.filter((x: unknown): x is string => typeof x === "string") : [];
    if (!reasons.length && typeof output.summary === "string" && output.summary) reasons.push(output.summary);
    result.push({ eventId: output.id, ticket: output.subject, pr: pr(output), implementationId: input.id,
      producerRule: run.rule, producerAgent: run.agent, inputType: input.type, inputSource: input.source,
      source: output.source, step: data?.step, verdict: typeof data?.verdict === "string" ? data.verdict : "",
      type: output.type, reasons, uniquelyLinked: true });
  }
  return result;
}

function trusted(fact: ReviewFact) {
  const qa = fact.producerRule === "wxp-qa" && fact.producerAgent === "claude-qa" && fact.inputType === "ticket.impl-done";
  const codex = fact.producerRule === "wxp-qa-codex" && fact.producerAgent === "zcode-qa" && fact.inputType === "ticket.impl-done-codex";
  const fail = fact.type === "ticket.review-failed" && ["fail", "failed", "review-failed"].includes(fact.verdict.toLowerCase());
  const pass = fact.type === "ticket.review-passed" && ["pass", "passed", "review-passed"].includes(fact.verdict.toLowerCase());
  return fact.uniquelyLinked && (qa || codex) && (fail || pass) && fact.source === "wxp-qa-receipt" &&
    fact.inputSource === "wxp-dev-receipt" && fact.step === "qa" && !!fact.ticket &&
    Number.isSafeInteger(fact.pr) && fact.pr > 0 && Number.isSafeInteger(fact.implementationId) &&
    fact.implementationId > 0 && Number.isSafeInteger(fact.eventId) && fact.eventId > fact.implementationId;
}

/** 每个票和 PR 的当前周期最多呈现一项提醒；实现回执相同的重复评审只算一次。 */
export function reviewAlerts(facts: ReviewFact[]): ReviewAlert[] {
  const groups = new Map<string, { ticket: string; pr: number; seen: Set<number>; passed: number; failures: ReviewFact[] }>();
  for (const fact of [...facts].sort((a, b) => a.eventId - b.eventId)) {
    if (!trusted(fact)) continue;
    const key = JSON.stringify([fact.ticket, fact.pr]);
    const group = groups.get(key) ?? { ticket: fact.ticket, pr: fact.pr, seen: new Set<number>(), passed: 0, failures: [] };
    groups.set(key, group);
    if (fact.type === "ticket.review-passed") {
      if (fact.implementationId > group.passed) {
        group.passed = fact.implementationId;
        group.failures = group.failures.filter((item) => item.implementationId > fact.implementationId);
      }
    } else if (fact.implementationId > group.passed && !group.seen.has(fact.implementationId)) {
      group.seen.add(fact.implementationId);
      group.failures.push(fact);
    }
  }
  return [...groups.values()].filter((group) => group.failures.length >= 2).map((group) => ({
    ticket: group.ticket, pr: group.pr, failures: [group.failures[0], group.failures[1]],
  }));
}
