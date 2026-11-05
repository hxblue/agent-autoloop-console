# 中台工作台

agent-autoloop 中台的本机网页工作台。在浏览器里看中台状态、运行记录、卡片和实时日志，可以回答卡片、结案、停止任务。

工作台是独立的项目，只通过中台的 HTTP 接口工作，不改中台的代码，中台升级不影响它。

## 用法

打开 WSL 后服务自动启动，在 Windows 浏览器里打开 <http://127.0.0.1:4000>。

```bash
systemctl --user status agent-autoloop-console   # 看状态
journalctl --user -u agent-autoloop-console -f   # 看日志
systemctl --user restart agent-autoloop-console  # 改完代码后重启
```

## 结构

```
server/            后端，Node 24 直接运行 .ts，没有第三方依赖
  config.ts        从 ~/.agent-autoloop/config.json 读中台地址和本人密钥
  hub.ts           调中台本人接口的客户端
  feed.ts          订阅中台日志，翻译成一句话，内存里留最近 500 条
  timeline.ts      借用中台的 cli/why.ts 显示一轮任务的时间线
  routes.ts        /api 接口列表
  security.ts      只接受本机地址；修改请求要带 x-console 头
  app.ts、main.ts  HTTP 外壳和启动入口
web/               前端，Vite + React + TypeScript
  src/registry.ts  页面模块的约定
  src/hub.tsx      所有页面共用的中台数据（每 15 秒拉一次，日志有变化时立即刷新）
  src/modules/*    每个页面一个文件夹
deploy/            systemd 用户服务
```

本人密钥只留在后端，浏览器拿不到。后端只监听 `127.0.0.1`。

## 加一个页面

新建 `web/src/modules/<名字>/index.tsx`，默认导出一个 `ConsoleModule`：

```tsx
import type { ConsoleModule } from "../../registry.ts";
import { useHub } from "../../hub.tsx";

function Page() {
  const { state } = useHub();
  return <div className="page">…</div>;
}

export default { id: "demo", path: "/demo", title: "示例", glyph: "□", order: 50, Page } satisfies ConsoleModule;
```

框架会自动扫描这个目录，生成菜单和路由，不用改别的文件。要新的后端接口，就在 `server/routes.ts` 的 `routes` 里加一行。

## 开发

```bash
npm install
npm test            # 后端测试
npm run typecheck
npm run dev:server  # 后端，改了自动重启（先停掉服务，否则端口冲突）
npm run dev:web     # 前端，http://127.0.0.1:5173，/api 转给后端
npm run build       # 构建前端到 web/dist，后端直接提供
```

## 安装服务

```bash
npm install && npm run build
cp deploy/agent-autoloop-console.service ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable --now agent-autoloop-console
```

服务文件里写死了 Node 的路径，**升级 Node 后要改 `deploy/agent-autoloop-console.service` 和 `~/.config/systemd/user/` 里的那份**。

## 设置

| 环境变量 | 默认 | 说明 |
|---|---|---|
| `AGENT_AUTOLOOP_HOME` | `~/.agent-autoloop` | 中台的安装目录 |
| `CONSOLE_PORT` | `4000` | 工作台端口 |
| `CONSOLE_HUB_URL` | config.json 里的 `url` | 中台地址 |
