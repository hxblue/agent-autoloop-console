// 工作台的设置：中台地址和本人密钥来自中台自己的 config.json，工作台只读不写。
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

export type Settings = {
  /** 中台的安装目录，默认 ~/.agent-autoloop */
  home: string;
  /** 中台地址，比如 http://127.0.0.1:3350 */
  hubUrl: string;
  /** 本人的密钥，只留在后端 */
  ownerKey: string;
  /** 来源 dsh 的密钥，只用来发派任务的事件；没配置就不能派任务 */
  dispatchKey?: string;
  /** 工作台监听的地址和端口 */
  host: string;
  port: number;
  /** 构建好的前端 */
  webDir: string;
};

/** dispatch.json 是 { "key": "..." }。文件不存在是正常的（还没开通派任务），其他错误照常抛出。 */
function readDispatchKey(file: string) {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
  const key = JSON.parse(text)?.key;
  if (typeof key !== "string" || !key) throw new Error(`${file} 里没有 key`);
  return key;
}

export function loadSettings(env = process.env): Settings {
  const home = path.resolve(env.AGENT_AUTOLOOP_HOME ?? path.join(homedir(), ".agent-autoloop"));
  const file = path.join(home, "config.json");
  let config: { url?: unknown; owner?: unknown };
  try {
    config = JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    throw new Error(`读不到中台的配置 ${file}：${(error as Error).message}`);
  }
  if (typeof config.owner !== "string" || !config.owner) throw new Error(`${file} 里没有本人的密钥（owner）`);
  const hubUrl = env.CONSOLE_HUB_URL ?? (typeof config.url === "string" ? config.url : "http://127.0.0.1:3350");
  const port = Number(env.CONSOLE_PORT ?? 4000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error(`CONSOLE_PORT 不对：${env.CONSOLE_PORT}`);
  return {
    home,
    hubUrl: hubUrl.replace(/\/+$/, ""),
    ownerKey: config.owner,
    dispatchKey: readDispatchKey(path.join(home, "dispatch.json")),
    // 只给本机用，不开放到局域网。
    host: "127.0.0.1",
    port,
    webDir: path.resolve(import.meta.dirname, "../web/dist"),
  };
}
