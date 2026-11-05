import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { when } from "../../format.ts";
import { useHub } from "../../hub.tsx";
import type { ConsoleModule } from "../../registry.ts";
import type { LogEntry } from "../../types.ts";
import { Dot, Empty, PageHead, Panel } from "../../ui.tsx";

const TONES: Record<string, string> = {
  finish: "ok",
  answer: "info",
  resolve: "info",
  failed: "bad",
  cancel: "bad",
  rules: "warn",
  key: "warn",
  removeKey: "warn",
};

function Row({ entry }: { entry: LogEntry }) {
  return (
    <li className={`log-row log-${TONES[entry.type] ?? "plain"}${entry.noise ? " log-noise" : ""}`}>
      <span className="log-seq mono">{entry.seq}</span>
      <span className="log-time mono">{when(entry.at)}</span>
      <span className="log-type">{entry.label}</span>
      <span className="log-text">{entry.text}</span>
      <span className="log-links">
        {entry.runs.map((id) => (
          <Link key={`r${id}`} to={`/runs/${id}`} className="chip">
            轮 {id}
          </Link>
        ))}
        {entry.cards.map((id) => (
          <Link key={`c${id}`} to={`/cards#card-${id}`} className="chip">
            卡 {id}
          </Link>
        ))}
      </span>
    </li>
  );
}

function Log() {
  const { log, feed } = useHub();
  const [showNoise, setShowNoise] = useState(false);
  const [type, setType] = useState("");
  const [search, setSearch] = useState("");
  const [frozen, setFrozen] = useState<LogEntry[] | null>(null);
  const source = frozen ?? log;
  const types = useMemo(() => {
    const seen = new Map<string, string>();
    for (const entry of log) seen.set(entry.type, entry.label);
    return [...seen].sort((a, b) => a[1].localeCompare(b[1], "zh-CN"));
  }, [log]);
  const needle = search.trim().toLowerCase();
  const shown = source
    .filter(
      (entry) =>
        (showNoise || !entry.noise || entry.type === type) &&
        (!type || entry.type === type) &&
        (!needle || entry.text.toLowerCase().includes(needle)),
    )
    .reverse();
  const hidden = source.filter((entry) => entry.noise).length;
  const frozenAt = frozen?.at(-1)?.seq ?? 0;
  const waiting = frozen ? log.filter((entry) => entry.seq > frozenAt && !entry.noise).length : 0;
  return (
    <div className="page">
      <PageHead
        title="实时日志"
        sub="中台每接受一次输入就记一条，这里显示最近的 1000 条，最新的在最上面。"
        aside={
          <span className="live">
            <Dot tone={feed === "live" ? "ok" : feed === "connecting" ? "warn" : "bad"} pulse={feed === "live" && !frozen} />
            {frozen ? "已暂停" : feed === "live" ? "实时" : feed === "connecting" ? "连接中" : "断开，正在重连"}
          </span>
        }
      />
      <Panel
        title={`${shown.length} 条`}
        aside={
          <div className="filters">
            <input
              type="search"
              placeholder="搜索内容"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              aria-label="搜索日志"
            />
            <select value={type} onChange={(event) => setType(event.target.value)} aria-label="按类型筛选">
              <option value="">全部类型</option>
              {types.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
            <label className="check">
              <input type="checkbox" checked={showNoise} onChange={(event) => setShowNoise(event.target.checked)} />
              显示心跳（{hidden}）
            </label>
            <button className="btn btn-ghost" onClick={() => setFrozen(frozen ? null : log)}>
              {frozen ? `继续${waiting > 0 ? `（新 ${waiting} 条）` : ""}` : "暂停"}
            </button>
          </div>
        }
      >
        {shown.length === 0 ? (
          <Empty>{log.length ? "没有符合条件的记录。" : "还没收到日志。"}</Empty>
        ) : (
          <ol className="log">
            {shown.map((entry) => (
              <Row key={entry.seq} entry={entry} />
            ))}
          </ol>
        )}
      </Panel>
    </div>
  );
}

const module: ConsoleModule = { id: "log", path: "/log", title: "实时日志", glyph: "∿", order: 40, Page: Log };
export default module;
