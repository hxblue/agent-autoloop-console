// 工作台只给本机的浏览器用。这里挡住两类请求：
// 1. Host 不是本机地址的（防 DNS 重绑定：恶意网站把自己的域名解析到 127.0.0.1 再来读数据）；
// 2. 别的网站借你的浏览器发来的修改请求（要求带自定义头 x-console，跨站请求带这个头必须先过 CORS 预检，
//    而工作台从不回应预检，所以浏览器不会放行）。
import type { IncomingMessage } from "node:http";

const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);

export function hostAllowed(host: string | undefined, port: number) {
  if (!host) return false;
  try {
    const url = new URL(`http://${host}`);
    // 开发时 Vite 代理会把 Host 改成后端地址，所以也只认这一个端口。
    return LOCAL_HOSTS.has(url.hostname) && (url.port || "80") === String(port);
  } catch {
    return false;
  }
}

export function writeAllowed(request: Pick<IncomingMessage, "headers">) {
  if (request.headers["x-console"] !== "1") return false;
  const origin = request.headers.origin;
  if (!origin) return true;
  try {
    return LOCAL_HOSTS.has(new URL(origin).hostname);
  } catch {
    return false;
  }
}

export const POSITIVE_ID = /^[1-9][0-9]{0,15}$/;
