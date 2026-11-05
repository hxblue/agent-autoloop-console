// 所有页面共用的中台数据：每 15 秒拉一次状态；实时日志里出现任务、卡片的变化时，隔 0.8 秒再拉一次。
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api } from "./api.ts";
import type { FeedStatus, HubState, LogEntry } from "./types.ts";

const POLL_MS = 15_000;
const LOG_LIMIT = 1000;

type HubValue = {
  state: HubState | null;
  error: string | null;
  updatedAt: number | null;
  refresh: () => Promise<void>;
  log: LogEntry[];
  /** 工作台后端到中台的日志订阅状态；后端本身连不上时是 offline */
  feed: FeedStatus;
};

const HubContext = createContext<HubValue | null>(null);

export function HubProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<HubState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const [log, setLog] = useState<LogEntry[]>([]);
  const [feed, setFeed] = useState<FeedStatus>("connecting");
  const pending = useRef<number | undefined>(undefined);

  const refresh = useCallback(async () => {
    try {
      setState(await api.get<HubState>("/api/state"));
      setError(null);
      setUpdatedAt(Date.now());
    } catch (failure) {
      setError((failure as Error).message);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, POLL_MS);
    const onVisible = () => document.visibilityState === "visible" && void refresh();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refresh]);

  useEffect(() => {
    // EventSource 断线会自己重连，并带上 Last-Event-ID，后端从那之后接着发。
    const source = new EventSource("/api/log");
    source.addEventListener("status", (event) => setFeed(JSON.parse((event as MessageEvent).data).status));
    source.addEventListener("entry", (event) => {
      const entry = JSON.parse((event as MessageEvent).data) as LogEntry;
      setLog((current) => {
        if (current.length && current[current.length - 1].seq >= entry.seq) return current;
        const next = [...current, entry];
        return next.length > LOG_LIMIT ? next.slice(next.length - LOG_LIMIT) : next;
      });
      if (!entry.noise && (entry.runs.length || entry.cards.length)) {
        window.clearTimeout(pending.current);
        pending.current = window.setTimeout(() => void refresh(), 800);
      }
    });
    source.onerror = () => setFeed("offline");
    return () => {
      source.close();
      window.clearTimeout(pending.current);
    };
  }, [refresh]);

  const value = useMemo(
    () => ({ state, error, updatedAt, refresh, log, feed }),
    [state, error, updatedAt, refresh, log, feed],
  );
  return <HubContext.Provider value={value}>{children}</HubContext.Provider>;
}

export function useHub() {
  const value = useContext(HubContext);
  if (!value) throw new Error("useHub 要在 HubProvider 里面用");
  return value;
}
