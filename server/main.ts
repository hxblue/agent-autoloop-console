// 启动工作台：读中台配置，开始订阅日志，在 127.0.0.1 上提供网页和接口。
import { createApp } from "./app.ts";
import { loadSettings } from "./config.ts";
import { LogFeed } from "./feed.ts";
import { createHub } from "./hub.ts";

const settings = loadSettings();
const hub = createHub(settings);
const feed = new LogFeed(hub);
const server = createApp({ settings, hub, feed });

void feed.run();
server.listen(settings.port, settings.host, () => {
  console.log(`工作台已启动：http://${settings.host}:${settings.port}（中台 ${settings.hubUrl}）`);
});

function shutdown() {
  feed.stop();
  server.close();
  server.closeAllConnections();
  // SSE 连接关掉后 close 会很快完成；保险起见 3 秒后强制退出。
  setTimeout(() => process.exit(0), 3_000).unref();
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
