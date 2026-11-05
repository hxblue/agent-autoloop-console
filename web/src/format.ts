// 时间、金额、状态的显示方式。所有页面共用，改一处全站生效。
const TIME_ZONE = "Asia/Shanghai";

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
