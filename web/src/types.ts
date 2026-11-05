// 中台 /v1/state 返回的数据，只写了工作台用到的字段。中台以后加字段不影响这里。
export type Totals = {
  running: number;
  queued: number;
  retrying: number;
  unknown: number;
  done: number;
  doneToday: number;
  nothing: number;
  attention?: number;
  usage?: { input: number; output: number; cost: number };
};

export type Spend = { rounds: number; tokens: number; cost: number; missingTokens: number; missingCost: number };

export type Card = {
  id: number;
  version: number;
  kind: "ask" | "notice";
  state: "open" | "decided" | "done" | "closed";
  title: string;
  text: string;
  options: string[];
  recommend: number | null;
  choice: number | null;
  answer: string | null;
  by: string | null;
  result: string | null;
  rule: string | null;
  createdAt: string;
  decidedAt: string | null;
  closedAt: string | null;
};

export type RunEvent = { source: string; type: string; subject: string; summary: string; link: string };

export type Run = {
  id: number;
  rule: string;
  agent: string;
  state: string;
  attempts: number;
  createdAt: string;
  claimedAt: string | null;
  finishedAt: string | null;
  notBefore: string | null;
  summary: string | null;
  error: string | null;
  link: string | null;
  usage: { input?: number; output?: number; cost?: number } | null;
  stopping: boolean;
  events: RunEvent[];
};

export type Line = {
  id: string;
  name: string;
  group: string;
  agent: string;
  source: string;
  types: string[];
  every: string | null;
  next: string | null;
  totals: Totals;
};

export type Agent = {
  id: string;
  name: string;
  use: string;
  worker: string;
  seenAt: string | null;
  online: boolean;
  totals: Totals;
};

export type Channel = { id: string; name: string; seenAt: string | null; online: boolean };
export type Source = { id: string; name: string; events: number };

export type HubState = {
  now: string;
  timezone: string;
  spending?: { today: Spend; week: Spend };
  totals: Totals;
  cards: Card[];
  recentCards: Card[];
  sources: Source[];
  lines: Line[];
  agents: Agent[];
  channels: Channel[];
  runs: Run[];
  hasMore: boolean;
  nextBefore: number | null;
  unrouted: unknown[];
};

export type LogEntry = {
  seq: number;
  at: number;
  type: string;
  label: string;
  noise: boolean;
  text: string;
  runs: number[];
  cards: number[];
};

export type FeedStatus = "connecting" | "live" | "offline";
