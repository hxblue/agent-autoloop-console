// 时间、金额、状态的显示方式。所有页面共用，改一处全站生效。
const TIME_ZONE = "Asia/Shanghai";

// 只翻译界面文字，筛选、匹配和接口仍使用原规则 ID。
const RULE_NAMES: Record<string, string> = {
  "wxp-bd-intake": "工单进场",
  "wxp-dev": "Devin 开发",
  "wxp-dev-claude": "Claude 开发",
  "wxp-dev-zcode": "ZCode 开发",
  "wxp-dev-codex-terra": "Codex Terra 开发",
  "wxp-dev-codex-sol": "Codex Sol 开发",
  "wxp-qa": "开发复核",
  "wxp-qa-codex": "Codex 开发复核",
  "wxp-merge": "合并收尾",
  "wxp-rework": "退回复修",
  "wxp-accept": "合并后终验",
  "wxp-live-accept": "真机验收",
  "wxp-live-soak": "真机持续运行检查",
  "wxp-curate": "工单策展",
  "wxp-pr-cleanup": "合并请求清理",
  "wxp-wt-hygiene-watch": "工作树卫生巡检",
  "wxp-wt-disposable-clean": "可清理工作树处理",
  "wxp-wt-safe-clean": "安全工作树处理",
  "wxp-wt-stale-clean": "过期工作树处理",
  "wxp-wt-clean-verify": "工作树清理复核",
  "wxp-wt-hygiene-surface-decision": "工作树清理决策",
  "wxp-wt-hygiene-handle": "工作树卫生处理",
  "wxp-plan-devin": "Devin 方案（历史）",
  "wxp-plan-zcode": "ZCode 方案（历史）",
  "wxp-plan-pi": "Pi 方案（历史）",
  "wxp-plan-synth": "方案合成（历史）",
};
export const ruleName = (id: string) => RULE_NAMES[id] ?? id;

const AGENT_NAMES: Record<string, string> = {
  "claude": "Claude 总控",
  "claude-dev": "Claude 开发",
  "claude-qa": "Claude 复核",
  "claude-accept": "Claude 终验",
  "devin": "Devin 开发",
  "devin-liveaccept": "Devin 真机验收",
  "zcode": "ZCode 开发",
  "zcode-qa": "ZCode 复核",
  "zcode-merge": "ZCode 合并与返修",
  "codex-terra": "Codex Terra 开发",
  "codex-sol": "Codex Sol 开发",
  "pi-1": "π 一号",
  "pi-2": "π 二号",
  "pi-3": "π 三号",
  "pi-4": "π 四号",
  "wxp-bd-intake-poll": "工单进场轮询",
  "wxp-wt-hygiene-audit": "工作树卫生审计",
  "wxp-wt-disposable-cleaner": "可清理工作树处理",
  "wxp-wt-hygiene-claude": "工作树卫生处理",
  "wxp-wt-safe-cleaner": "安全工作树处理",
  "wxp-wt-stale-cleaner": "过期工作树处理",
};
export const agentName = (id: string, fallback = id) => AGENT_NAMES[id] ?? fallback;

const clock = new Intl.DateTimeFormat("zh-CN", {
  timeZone: TIME_ZONE,
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false,
});

export function when(value: string | number | null | undefined) {
  if (value === null || value === undefined || value === "") return "—";
  return clock.format(new Date(value)).replace(/\//g, "-");
}

export function ago(value: string | number | null | undefined, now = Date.now()) {
  if (value === null || value === undefined || value === "") return "—";
  const seconds = Math.round((now - new Date(value).getTime()) / 1000);
  if (seconds < -5) return `${until(value, now)}后`;
  if (seconds < 10) return "刚刚";
  if (seconds < 60) return `${seconds} 秒前`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)} 分钟前`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} 小时前`;
  return `${Math.floor(seconds / 86400)} 天前`;
}

function until(value: string | number, now: number) {
  const seconds = Math.round((new Date(value).getTime() - now) / 1000);
  if (seconds < 60) return `${seconds} 秒`;
  if (seconds < 3600) return `${Math.ceil(seconds / 60)} 分钟`;
  return `${Math.round(seconds / 3600)} 小时`;
}

export function duration(from: string | null, to: string | null) {
  if (!from || !to) return "—";
  const ms = new Date(to).getTime() - new Date(from).getTime();
  if (ms < 1000) return `${ms} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} 秒`;
  return `${Math.floor(ms / 60_000)} 分 ${Math.round((ms % 60_000) / 1000)} 秒`;
}

export const money = (value: number | undefined) => `$${(value ?? 0).toFixed(value && value < 1 ? 3 : 2)}`;
export const count = (value: number | undefined) => (value ?? 0).toLocaleString("zh-CN");

export type Tone = "ok" | "warn" | "bad" | "info" | "dim";

export const RUN_STATES: Record<string, { label: string; tone: Tone }> = {
  queued: { label: "排队", tone: "info" },
  claimed: { label: "进行中", tone: "warn" },
  done: { label: "完成", tone: "ok" },
  nothing: { label: "无事可做", tone: "dim" },
  failed: { label: "失败", tone: "bad" },
  cancelled: { label: "已停止", tone: "dim" },
  unknown: { label: "不确定", tone: "bad" },
};

export const runState = (state: string) => RUN_STATES[state] ?? { label: state, tone: "dim" as Tone };

/** 还没结束、可以停止的状态 */
export const STOPPABLE = new Set(["queued", "claimed", "unknown"]);

/** cron 写法翻成人话，只认常见的几种，认不出来就原样显示 */
export function cronText(cron: string | null) {
  if (!cron) return null;
  const every = /^\*\/(\d+) \* \* \* \*$/.exec(cron);
  if (every) return `每 ${every[1]} 分钟`;
  const hourly = /^(\d+) \* \* \* \*$/.exec(cron);
  if (hourly) return `每小时第 ${hourly[1]} 分`;
  const daily = /^(\d+) (\d+) \* \* \*$/.exec(cron);
  if (daily) return `每天 ${daily[2].padStart(2, "0")}:${daily[1].padStart(2, "0")}`;
  return cron;
}
