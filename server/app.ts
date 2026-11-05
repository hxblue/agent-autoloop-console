// HTTP 外壳：安全检查 → /api 交给 routes.ts → 其他路径给构建好的前端。
import { existsSync, readFileSync, statSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import path from "node:path";
import type { Settings } from "./config.ts";
import type { LogFeed } from "./feed.ts";
import { HubError, type Hub } from "./hub.ts";
import { match, readJson } from "./routes.ts";
import { hostAllowed, writeAllowed } from "./security.ts";

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".json": "application/json",
};

function sendJson(response: ServerResponse, status: number, value: unknown) {
  response.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  response.end(JSON.stringify(value));
}

function serveStatic(webDir: string, pathname: string, response: ServerResponse) {
  const index = path.join(webDir, "index.html");
  if (!existsSync(index)) {
    response.writeHead(503, { "content-type": "text/plain; charset=utf-8" });
    return void response.end("前端还没构建：在项目目录运行 npm run build");
  }
  let decoded = "/";
  try {
    decoded = decodeURIComponent(pathname);
  } catch {}
  let file = path.normalize(path.join(webDir, decoded));
  // 不许跳出 web/dist；找不到的路径都给 index.html，让前端自己的路由处理。
  if (!file.startsWith(webDir + path.sep) || !existsSync(file) || statSync(file).isDirectory()) file = index;
  const hashed = file.includes(`${path.sep}assets${path.sep}`);
  response.writeHead(200, {
    "content-type": TYPES[path.extname(file)] ?? "application/octet-stream",
    "cache-control": hashed ? "public, max-age=31536000, immutable" : "no-cache",
    "x-content-type-options": "nosniff",
  });
  response.end(readFileSync(file));
}

export function createApp({ settings, hub, feed }: { settings: Settings; hub: Hub; feed: LogFeed }) {
  async function handle(request: IncomingMessage, response: ServerResponse) {
    if (!hostAllowed(request.headers.host, settings.port)) return sendJson(response, 421, { error: "只接受本机地址" });
    const url = new URL(request.url ?? "/", "http://local");
    const method = request.method ?? "GET";
    if (!url.pathname.startsWith("/api/")) {
      if (method !== "GET" && method !== "HEAD") return sendJson(response, 405, { error: "不支持" });
      return serveStatic(settings.webDir, url.pathname, response);
    }
    const found = match(method, url.pathname);
    if (!found) return sendJson(response, 404, { error: "没有这个接口" });
    if (method !== "GET" && !writeAllowed(request)) return sendJson(response, 403, { error: "请从工作台页面操作" });
    try {
      const result = await found.route.handle({
        request,
        response,
        params: found.params,
        query: url.searchParams,
        body: () => readJson(request),
        hub,
        feed,
        settings,
      });
      if (result !== undefined) sendJson(response, 200, result);
    } catch (error) {
      if (response.headersSent) return void response.end();
      if (error instanceof HubError) return sendJson(response, error.status, { error: error.message });
      console.error(error);
      sendJson(response, 500, { error: "工作台出错了" });
    }
  }
  return createServer((request, response) => void handle(request, response));
}
