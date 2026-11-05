// 实时日志：只向中台订阅一次 /v1/stream，把每条事实翻译成一句话，内存里留最近的若干条，再分发给所有打开的网页。
import type { Hub } from "./hub.ts";

type Change = { table: string; key: string; row: Record<string, any> | null };
export type Fact = { version: number; seq: number; at: number; type: string; changes: Change[] };

export type Entry = {
  seq: number;
  at: number;
  type: string;
  /** 类型的中文名 */
  label: string;
  /** 心跳、通道上线这类每分钟都有的记录，网页默认不显示 */
  noise: boolean;
  text: string;
  /** 涉及的轮次和卡片，网页用来跳转 */
  runs: number[];
  cards: number[];
};

const NOISE = new Set(["heartbeat", "channelSeen", "nextCard"]);

const TYPE_NAMES: Record<string, string> = {
  rules: "规则更新",
  key: "密钥变更",
  heartbeat: "接单程序心跳",
  channelSeen: "通道在线",
  ingest: "收到事件",
  claimNext: "领取任务",
  started: "开始处理",
  finish: "交回结果",
  tick: "定时触发",
  nextCard: "通道领取卡片",
  delivered: "卡片已送达",
  failed: "卡片发送失败",
  answer: "回答卡片",
  resolve: "卡片结案",
  cancel: "停止任务",
  removeKey: "删除密钥",
  tell: "补充消息",
};

const RUN_STATES: Record<string, string> = {
  queued: "排队",
  claimed: "已领取",
  done: "完成",
  nothing: "无事可做",
  failed: "失败",
  cancelled: "已停止",
  unknown: "不确定",
};

const clip = (text: unknown, size = 80) => {
  const value = String(text ?? "").replace(/\s+/g, " ").trim();
  return value.length > size ? `${value.slice(0, size)}…` : value;
};

export function describe(fact: Fact): Entry {
  const parts: string[] = [];
  const runs = new Set<number>();
  const cards = new Set<number>();
  // 一条事实里同一行可能改了好几次（比如先排队再领取），只看最后的样子。
  const latest = new Map<string, Change>();
  for (const change of fact.changes) latest.set(`${change.table}:${change.key}`, change);
  for (const { table, key, row } of latest.values()) {
    if (!row) continue;
    if (table === "runs") {
      const id = Number(key);
      runs.add(id);
      const state = RUN_STATES[row.state] ?? row.state;
      const tail = row.summary ? `：${clip(row.summary)}` : row.error ? `：${clip(row.error)}` : "";
      parts.push(`第 ${id} 轮「${row.rule}」${state}${tail}`);
    } else if (table === "cards") {
      const id = Number(key);
      cards.add(id);
      const state = row.state === "open" ? "待处理" : row.state === "decided" ? "已回答" : "已结案";
      parts.push(`卡片 #${id}「${clip(row.title, 40)}」${state}${row.result ? `：${clip(row.result, 40)}` : ""}`);
    } else if (table === "events") {
      parts.push(`事件 ${row.source}/${row.type}${row.summary ? `：${clip(row.summary, 40)}` : ""}`);
    } else if (table === "deliveries") {
      if (row.card_id) cards.add(Number(row.card_id));
      parts.push(`卡片 #${row.card_id} → ${row.channel}${row.error ? `，失败：${clip(row.error, 60)}` : row.ref ? "，已送达" : ""}`);
    } else if (table === "seen") {
      parts.push(`${row.kind === "worker" ? "接单程序" : "通道"} ${row.name} 在线`);
    }
  }
  const unique = [...new Set(parts)];
  return {
    seq: fact.seq,
    at: fact.at,
    type: fact.type,
    label: typeName(fact.type),
    noise: NOISE.has(fact.type),
    text: unique.length ? unique.join("；") : (TYPE_NAMES[fact.type] ?? fact.type),
    runs: [...runs],
    cards: [...cards],
  };
}

export const typeName = (type: string) => TYPE_NAMES[type] ?? type;

/** 把 SSE 文本切成一条条 data。返回解析出的数据和没读完的剩余部分。 */
export function parseSse(buffer: string): { messages: string[]; rest: string } {
  const messages: string[] = [];
  const blocks = buffer.replace(/\r\n/g, "\n").split("\n\n");
  const rest = blocks.pop() ?? "";
  for (const block of blocks) {
    const data = block
      .split("\n")
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).replace(/^ /, ""));
    if (data.length) messages.push(data.join("\n"));
  }
  return { messages, rest };
}

export type FeedStatus = "connecting" | "live" | "offline";
type Listener = (event: { entry?: Entry; status?: FeedStatus }) => void;

export class LogFeed {
  hub: Hub;
  limit: number;
  entries: Entry[] = [];
  lastSeq = 0;
  status: FeedStatus = "connecting";
  private listeners = new Set<Listener>();
  private stopper = new AbortController();

  constructor(hub: Hub, limit = 500) {
    this.hub = hub;
    this.limit = limit;
  }

  subscribe(listener: Listener) {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  /** seq 之后的记录，网页断线重连时用 */
  since(seq: number) {
    return this.entries.filter((entry) => entry.seq > seq);
  }

  push(fact: Fact) {
    if (fact.seq <= this.lastSeq) return;
    this.lastSeq = fact.seq;
    const entry = describe(fact);
    this.entries.push(entry);
    if (this.entries.length > this.limit) this.entries.splice(0, this.entries.length - this.limit);
    for (const listener of this.listeners) listener({ entry });
  }

  private setStatus(status: FeedStatus) {
    if (status === this.status) return;
    this.status = status;
    for (const listener of this.listeners) listener({ status });
  }

  /** 一直读下去；中台断了就 3 秒后从上次读到的位置接着读。 */
  async run() {
    const { signal } = this.stopper;
    while (!signal.aborted) {
      try {
        const response = await this.hub.stream(this.lastSeq, signal);
        if (!response.ok || !response.body) throw new Error(`中台返回 ${response.status}`);
        this.setStatus("live");
        const decoder = new TextDecoder();
        let buffer = "";
        const reader = response.body.getReader();
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const { messages, rest } = parseSse(buffer);
          buffer = rest;
          for (const message of messages) this.push(JSON.parse(message));
        }
      } catch (error) {
        if (signal.aborted) return;
        console.error(`[feed] ${(error as Error).message}`);
      }
      this.setStatus("offline");
      await new Promise((resolve) => setTimeout(resolve, 3_000));
    }
  }

  stop() {
    this.stopper.abort();
  }
}
