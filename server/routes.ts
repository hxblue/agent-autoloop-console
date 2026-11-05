// 工作台的接口列表。加功能就在 routes 里加一行：方法、路径、处理函数。
// 处理函数返回的值会作为 JSON 回给网页；要自己写响应（比如 SSE）就返回 undefined。
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Settings } from "./config.ts";
import type { LogFeed } from "./feed.ts";
import { HubError, type Hub } from "./hub.ts";
import { POSITIVE_ID } from "./security.ts";
import { timeline } from "./timeline.ts";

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

export const routes: Route[] = [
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
