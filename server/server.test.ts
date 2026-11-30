import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { createApp } from "./app.ts";
import type { Settings } from "./config.ts";
import { describe, LogFeed, parseSse } from "./feed.ts";
import { createHub } from "./hub.ts";
import { answerBody, resolveReason } from "./routes.ts";
import { hostAllowed, writeAllowed } from "./security.ts";

test("SSE 按空行切分，没读完的留到下次", () => {
  const { messages, rest } = parseSse('id: 1\nevent: fact\ndata: {"a":1}\n\nid: 2\ndata: {"b"');
  assert.deepEqual(messages, ['{"a":1}']);
  assert.equal(rest, 'id: 2\ndata: {"b"');
});

test("把一轮任务的变化翻译成一句话", () => {
  const entry = describe({
    version: 1,
    seq: 9,
    at: 1,
    type: "finish",
    changes: [
      { table: "runs", key: "152", row: { rule: "检查云图库", state: "done", summary: "巡检完成" } },
      { table: "due", key: "retry:152", row: null },
    ],
  });
  assert.equal(entry.text, "第 152 轮「检查云图库」完成：巡检完成");
  assert.deepEqual(entry.runs, [152]);
  assert.equal(entry.noise, false);
});

test("同一行改了几次只说最后的样子", () => {
  const entry = describe({
    version: 1,
    seq: 10,
    at: 1,
    type: "claimNext",
    changes: [
      { table: "runs", key: "166", row: { rule: "检查云图库", state: "queued" } },
      { table: "runs", key: "166", row: { rule: "检查云图库", state: "claimed" } },
    ],
  });
  assert.equal(entry.text, "第 166 轮「检查云图库」已领取");
});

test("心跳标成刷屏记录，没有可读变化时用类型名", () => {
  assert.equal(describe({ version: 1, seq: 1, at: 1, type: "heartbeat", changes: [] }).noise, true);
  assert.equal(describe({ version: 1, seq: 2, at: 1, type: "key", changes: [] }).text, "密钥变更");
});

test("日志只留最近的若干条，重复的序号不收", () => {
  const feed = new LogFeed(createHub({ hubUrl: "http://x", ownerKey: "k" }), 2);
  for (const seq of [1, 2, 3, 3, 2]) feed.push({ version: 1, seq, at: 1, type: "tick", changes: [] });
  assert.deepEqual(
    feed.entries.map((entry) => entry.seq),
    [2, 3],
  );
  assert.deepEqual(
    feed.since(2).map((entry) => entry.seq),
    [3],
  );
});

test("只接受本机地址和本端口", () => {
  assert.equal(hostAllowed("127.0.0.1:4000", 4000), true);
  assert.equal(hostAllowed("localhost:4000", 4000), true);
  assert.equal(hostAllowed("[::1]:4000", 4000), true);
  assert.equal(hostAllowed("evil.example:4000", 4000), false);
  assert.equal(hostAllowed("127.0.0.1:4001", 4000), false);
  assert.equal(hostAllowed("127.0.0.1", 4000), false);
  assert.equal(hostAllowed(undefined, 4000), false);
});

test("修改请求要带 x-console，且不能来自别的网站", () => {
  assert.equal(writeAllowed({ headers: {} }), false);
  assert.equal(writeAllowed({ headers: { "x-console": "1" } }), true);
  assert.equal(writeAllowed({ headers: { "x-console": "1", origin: "http://localhost:5173" } }), true);
  assert.equal(writeAllowed({ headers: { "x-console": "1", origin: "https://evil.example" } }), false);
});

test("回答卡片只能选一项或写一段话", () => {
  assert.deepEqual(answerBody({ choice: 0 }), { choice: 0 });
  assert.deepEqual(answerBody({ text: "  我来查  " }), { text: "我来查" });
  assert.throws(() => answerBody({ choice: -1 }));
  assert.throws(() => answerBody({ choice: 1, text: "两个都给" }));
  assert.throws(() => answerBody({ text: "   " }));
  assert.throws(() => resolveReason({ reason: "" }));
  assert.equal(resolveReason({ reason: " 已处理 " }), "已处理");
});

test("接口：转发到中台并带上本人密钥，拦住不合规的请求", async (t) => {
  const seen: { url: string; auth: string | null; method: string }[] = [];
  const fakeFetch = (async (url: string, init: RequestInit = {}) => {
    seen.push({ url, auth: new Headers(init.headers).get("authorization"), method: init.method ?? "GET" });
    if (url.endsWith("/v1/runs/999/cancel")) return Response.json({ error: "没有这一轮" }, { status: 404 });
    return Response.json({ ok: true });
  }) as typeof fetch;
  const webDir = mkdtempSync(path.join(tmpdir(), "console-web-"));
  mkdirSync(path.join(webDir, "assets"));
  writeFileSync(path.join(webDir, "index.html"), "<!doctype html><title>工作台</title>");
  const settings: Settings = {
    home: "/nowhere",
    hubUrl: "http://hub",
    ownerKey: "secret",
    host: "127.0.0.1",
    port: 0,
    webDir,
  };
  const hub = createHub(settings, fakeFetch);
  const server = createApp({ settings, hub, feed: new LogFeed(hub) });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  settings.port = (server.address() as AddressInfo).port;
  t.after(() => server.close());
  const base = `http://127.0.0.1:${settings.port}`;

  const state = await fetch(`${base}/api/state`);
  assert.equal(state.status, 200);
  assert.deepEqual(seen.at(-1), { url: "http://hub/v1/state", auth: "Bearer secret", method: "GET" });

  const beforeRework = seen.length;
  const attempts = await Promise.all(Array.from({ length: 8 }, () => fetch(`${base}/api/qa-rework/dispatch`, {
    method: "POST", headers: { "x-console": "1", "content-type": "application/json" }, body: JSON.stringify({ ticket: "test-1", pr: 42 }),
  })));
  assert.ok(attempts.every((response) => response.status === 503));
  assert.equal(seen.length, beforeRework);

  const noHeader = await fetch(`${base}/api/runs/5/cancel`, { method: "POST" });
  assert.equal(noHeader.status, 403);

  const cancel = await fetch(`${base}/api/runs/5/cancel`, { method: "POST", headers: { "x-console": "1" } });
  assert.equal(cancel.status, 200);
  assert.equal(seen.at(-1)!.url, "http://hub/v1/runs/5/cancel");

  const missing = await fetch(`${base}/api/runs/999/cancel`, { method: "POST", headers: { "x-console": "1" } });
  assert.equal(missing.status, 404);
  assert.deepEqual(await missing.json(), { error: "没有这一轮" });

  const badId = await fetch(`${base}/api/runs/abc/cancel`, { method: "POST", headers: { "x-console": "1" } });
  assert.equal(badId.status, 400);

  const page = await fetch(`${base}/runs/12`);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /工作台/);

  const escape = await fetch(`${base}/..%2f..%2fetc%2fpasswd`);
  assert.match(await escape.text(), /工作台/);
});

// 防的失败：派任务接口被用来发白名单之外的事件、拿本人密钥发事件，或者没配密钥时悄悄放行。
test("接口：派任务只认白名单，用来源密钥发事件，没配密钥就拒绝", async (t) => {
  const seen: { url: string; auth: string | null; method: string; body: any }[] = [];
  const fakeFetch = (async (url: string, init: RequestInit = {}) => {
    seen.push({
      url,
      auth: new Headers(init.headers).get("authorization"),
      method: init.method ?? "GET",
      body: init.body ? JSON.parse(String(init.body)) : null,
    });
    return Response.json({ event: 7, duplicate: false, routed: ["排查网站异常"] });
  }) as typeof fetch;
  const webDir = mkdtempSync(path.join(tmpdir(), "console-web-"));
  writeFileSync(path.join(webDir, "index.html"), "<!doctype html><title>工作台</title>");

  async function start(extra: Partial<Settings>) {
    const settings: Settings = { home: "/nowhere", hubUrl: "http://hub", ownerKey: "owner-secret", host: "127.0.0.1", port: 0, webDir, ...extra };
    const hub = createHub(settings, fakeFetch);
    const server = createApp({ settings, hub, feed: new LogFeed(hub) });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    settings.port = (server.address() as AddressInfo).port;
    t.after(() => server.close());
    return `http://127.0.0.1:${settings.port}`;
  }
  const post = (base: string, body: unknown, headers: Record<string, string> = { "x-console": "1" }) =>
    fetch(`${base}/api/dispatch`, { method: "POST", headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify(body) });

  const base = await start({ dispatchKey: "dispatch-secret" });

  assert.equal((await post(base, { task: "investigate.website" }, {})).status, 403);
  assert.equal(seen.length, 0);

  const unknown = await post(base, { task: "drop.database" });
  assert.equal(unknown.status, 400);
  assert.equal(seen.length, 0);

  const first = await post(base, { task: "investigate.website" });
  assert.equal(first.status, 200);
  assert.deepEqual(await first.json(), { event: 7, duplicate: false, routed: ["排查网站异常"] });
  const sent = seen.at(-1)!;
  assert.equal(sent.url, "http://hub/v1/events");
  assert.equal(sent.method, "POST");
  assert.equal(sent.auth, "Bearer dispatch-secret");
  assert.equal(sent.body.type, "investigate.website");
  assert.equal(sent.body.subject, "website");
  assert.match(sent.body.id, /^dsh:/);

  await post(base, { task: "investigate.picture" });
  assert.equal(seen.at(-1)!.body.subject, "picture");
  await post(base, { task: "investigate.website" });
  assert.notEqual(seen.at(-1)!.body.id, sent.body.id);

  const before = seen.length;
  const unconfigured = await start({});
  const refused = await post(unconfigured, { task: "investigate.website" });
  assert.equal(refused.status, 503);
  assert.equal(seen.length, before);
});
