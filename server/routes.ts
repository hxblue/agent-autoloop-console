// 工作台的接口列表。加功能就在 routes 里加一行：方法、路径、处理函数。
// 处理函数返回的值会作为 JSON 回给网页；要自己写响应（比如 SSE）就返回 undefined。
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Settings } from "./config.ts";
import type { LogFeed } from "./feed.ts";
import { HubError, type Hub } from "./hub.ts";
import { POSITIVE_ID } from "./security.ts";
import { timeline } from "./timeline.ts";
import { factsFromWhy, reviewAlerts, type ReviewFact } from "./qa-rework-draft.ts";

export class InputError extends HubError {
  constructor(message: string) {
    super(400, message);
  }
}

export type Context = {
  request: IncomingMessage;
  response: ServerResponse;
  params: string[];
  query: URLSearchParams;
  body: () => Promise<any>;
  hub: Hub;
  feed: LogFeed;
  settings: Settings;
};

type Route = { method: "GET" | "POST"; path: RegExp; handle: (context: Context) => Promise<unknown> | unknown };

const MAX_BODY = 64 * 1024;

export async function readJson(request: IncomingMessage) {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY) throw new HubError(413, "请求最多 64 KB");
    chunks.push(chunk as Buffer);
  }
  const text = Buffer.concat(chunks).toString("utf8");
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw new InputError("不是 JSON");
  }
}

/** 能派的任务，写死在这里。事件的 subject 会进 Agent 的提示词，所以只能是这里列的标识符。 */
export const DISPATCH_TASKS: Record<string, string> = {
  "investigate.website": "website",
  "investigate.picture": "picture",
};

function id(value: string) {
  if (!POSITIVE_ID.test(value)) throw new InputError("编号不正确");
  return Number(value);
}

/** 回答卡片：要么选一项（choice），要么写一段话（text）。 */
export function answerBody(given: any) {
  if (!given || typeof given !== "object") throw new InputError("要选一项或写一句回答");
  if (Number.isInteger(given.choice) && given.choice >= 0 && given.text === undefined) return { choice: given.choice };
  if (typeof given.text === "string" && given.choice === undefined) {
    const text = given.text.trim();
    if (text && text.length <= 2000) return { text };
  }
  throw new InputError("要选一项，或写一句不超过 2000 字的回答");
}

export function resolveReason(given: any) {
  const reason = typeof given?.reason === "string" ? given.reason.trim() : "";
  if (!reason || reason.length > 1000) throw new InputError("写一句处理结果，最多 1000 字");
  return reason;
}

function streamLog({ request, response, feed }: Context) {
  const after = Number(request.headers["last-event-id"] ?? 0) || 0;
  response.writeHead(200, {
    "content-type": "text/event-stream; charset=utf-8",
    "cache-control": "no-store",
    "x-accel-buffering": "no",
  });
  const send = (event: string, data: unknown, seq?: number) =>
    response.write(`${seq ? `id: ${seq}\n` : ""}event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  send("status", { status: feed.status });
  for (const entry of feed.since(after)) send("entry", entry, entry.seq);
  const unsubscribe = feed.subscribe(({ entry, status }) => {
    if (entry) send("entry", entry, entry.seq);
    if (status) send("status", { status });
  });
  // 有些代理会掐掉长时间没动静的连接，隔一会儿发个注释保持住。
  const keepAlive = setInterval(() => response.write(": ping\n\n"), 25_000);
  request.on("close", () => {
    clearInterval(keepAlive);
    unsubscribe();
  });
  return undefined;
}

export async function qaAlerts(hub: Hub) {
  const facts: ReviewFact[] = [];
  let before: number | undefined;
  let hasMore = true;
  let pages = 0;
  let skipped = 0;
  while (hasMore && pages < 5) {
    const state = await hub.state(before);
    if (!Array.isArray(state?.runs) || typeof state.hasMore !== "boolean" || state.runs.some((run: any) =>
      !Number.isSafeInteger(run?.id) || run.id <= 0 || typeof run.rule !== "string" || typeof run.state !== "string" || typeof run.agent !== "string")) {
      throw new HubError(502, "中台运行记录格式不完整");
    }
    pages++;
    for (const run of state.runs) {
      if (run.state !== "done" || !["wxp-qa", "wxp-qa-codex"].includes(run.rule)) continue;
      try { facts.push(...factsFromWhy(run, await hub.why(run.id))); } catch { skipped++; }
    }
    hasMore = state.hasMore;
    if (hasMore) {
      if (!Number.isSafeInteger(state.nextBefore) || state.nextBefore <= 0 || (before !== undefined && state.nextBefore >= before) ||
        !state.runs.some((run: any) => run.id === state.nextBefore)) {
        throw new HubError(502, "中台分页游标不完整");
      }
      before = state.nextBefore;
    }
  }
  return { alerts: reviewAlerts(facts), complete: !hasMore && skipped === 0, pages, skipped,
    dispatchEnabled: false, reason: "中台未提供跨返修规则共享的原子占用，无法保证同工单同 PR 互斥，转派已禁用。" };
}

export const routes: Route[] = [
  {
    method: "GET",
    path: /^\/api\/qa-rework$/,
    handle: ({ hub }) => qaAlerts(hub),
  },
  {
    method: "POST",
    path: /^\/api\/qa-rework\/dispatch$/,
    handle: () => { throw new HubError(503, "缺少跨规则原子互斥，不能转派 Sol"); },
  },
  {
    method: "GET",
    path: /^\/api\/health$/,
    handle: async ({ hub, feed }) => {
      const hubHealth = await hub.health().catch((error: Error) => ({ ok: false, error: error.message }));
      return { ok: true, hub: hubHealth, feed: feed.status };
    },
  },
  {
    method: "GET",
    path: /^\/api\/state$/,
    handle: ({ hub, query }) => {
      const before = query.get("before");
      return hub.state(before === null ? undefined : id(before));
    },
  },
  {
    method: "GET",
    path: /^\/api\/runs\/([^/]+)\/timeline$/,
    handle: async ({ hub, params, settings }) => {
      const run = id(params[0]);
      const result = await timeline(settings.home, run, await hub.why(run));
      // 整理成功就不再把原始事实发给网页，里面有整份规则，没必要。
      return result.text === null ? result : { text: result.text };
    },
  },
  {
    method: "POST",
    path: /^\/api\/runs\/([^/]+)\/cancel$/,
    handle: ({ hub, params }) => hub.cancel(id(params[0])),
  },
  {
    method: "POST",
    path: /^\/api\/cards\/([^/]+)\/answer$/,
    handle: async ({ hub, params, body }) => hub.answer(id(params[0]), answerBody(await body())),
  },
  {
    method: "POST",
    path: /^\/api\/cards\/([^/]+)\/resolve$/,
    handle: async ({ hub, params, body }) => hub.resolve(id(params[0]), resolveReason(await body())),
  },
  {
    method: "POST",
    path: /^\/api\/dispatch$/,
    handle: async ({ hub, body }) => {
      const task = (await body())?.task;
      if (typeof task !== "string" || !Object.hasOwn(DISPATCH_TASKS, task)) throw new InputError("这个任务不在可派的任务里");
      // 每次派都是新事件：同一个 id 中台只记一次，重复点击要各自成事。
      return hub.emit({ id: `dsh:${randomUUID()}`, type: task, subject: DISPATCH_TASKS[task] });
    },
  },
  {
    method: "GET",
    path: /^\/api\/rules$/,
    handle: ({ settings }) => {
      // 直接读中台的 rules.json：规则与执行体配置没有密钥，可视化配置用。
      const file = path.join(settings.home, "rules.json");
      let parsed: any;
      try {
        parsed = JSON.parse(readFileSync(file, "utf8"));
      } catch (error) {
        throw new HubError(502, `读不到 rules.json：${(error as Error).message}`);
      }
      return {
        rules: parsed.rules ?? [],
        agents: parsed.agents ?? {},
        sources: parsed.sources ?? {},
        channels: parsed.channels ?? {},
      };
    },
  },
  {
    method: "GET",
    path: /^\/api\/log$/,
    handle: streamLog,
  },
];

export function match(method: string, pathname: string) {
  for (const route of routes) {
    if (route.method !== method) continue;
    const found = route.path.exec(pathname);
    if (found) return { route, params: found.slice(1) };
  }
  return null;
}
