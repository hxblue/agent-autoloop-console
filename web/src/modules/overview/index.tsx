import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../../api.ts";
import { agentName, ago, count, cronText, money, ruleName, runState, when } from "../../format.ts";
import { useHub } from "../../hub.tsx";
import type { ConsoleModule } from "../../registry.ts";
import type { HubState } from "../../types.ts";
import { Dot, Empty, PageHead, Panel, Pill } from "../../ui.tsx";

function Stat({ label, value, note, tone }: { label: string; value: string; note?: string; tone?: "warn" | "bad" }) {
  return (
    <div className={`stat${tone ? ` stat-${tone}` : ""}`}>
      <div className="label">{label}</div>
      <div className="stat-value">{value}</div>
      {note && <div className="stat-note">{note}</div>}
    </div>
  );
}

function Stats({ state }: { state: HubState }) {
  const { totals, spending, cards } = state;
  const active = totals.running + totals.queued + totals.retrying;
  const week = spending?.week;
  return (
    <div className="stats">
      <Stat label="今天完成" value={count(totals.doneToday)} note={`累计 ${count(totals.done)} 轮`} />
      <Stat
        label="进行中 / 排队"
        value={`${totals.running} / ${totals.queued + totals.retrying}`}
        note={totals.unknown ? `${totals.unknown} 轮状态不确定` : active ? "正在处理" : "空闲"}
        tone={totals.unknown ? "bad" : undefined}
      />
      <Stat
        label="等你处理"
        value={count(cards.length)}
        note={cards.length ? "张卡片" : "没有待办"}
        tone={cards.length ? "warn" : undefined}
      />
      <Stat
        label="近 7 天花费"
        value={money(week?.cost)}
        note={week ? `${count(week.rounds)} 轮，其中 ${count(week.missingCost)} 轮没报用量` : undefined}
      />
    </div>
  );
}

function Lines({ state }: { state: HubState }) {
  const latest = new Map<string, HubState["runs"][number]>();
  for (const run of state.runs) if (!latest.has(run.rule)) latest.set(run.rule, run);
  return (
    <Panel title="任务线" aside={<span className="muted">{state.lines.length} 条规则</span>}>
      <table className="table">
        <thead>
          <tr>
            <th>名字</th>
            <th>触发</th>
            <th>交给</th>
            <th>最近一轮</th>
            <th className="num">今天</th>
            <th className="num">累计</th>
          </tr>
        </thead>
        <tbody>
          {state.lines.map((line) => {
            const last = latest.get(line.name);
            const busy = line.totals.running + line.totals.queued + line.totals.retrying;
            return (
              <tr key={line.id}>
                <td>
                  <span className="strong" title={line.name}>{ruleName(line.name)}</span>
                  {busy > 0 && <Pill tone="warn">进行中 {busy}</Pill>}
                </td>
                <td className="muted">
                  {line.every ? (
                    <>
                      {cronText(line.every)}
                      {line.next && <span className="sub"> · 下次 {ago(line.next)}</span>}
                    </>
                  ) : (
                    <span className="mono">
                      {line.source}/{line.types.join(", ") || "*"}
                    </span>
                  )}
                </td>
                <td title={line.agent}>{agentName(line.agent)}</td>
                <td>
                  {last ? (
                    <Link to={`/runs/${last.id}`} className="run-link">
                      <Pill tone={runState(last.state).tone}>{runState(last.state).label}</Pill>
                      <span className="muted">{ago(last.finishedAt ?? last.createdAt)}</span>
                    </Link>
                  ) : (
                    <span className="muted">—</span>
                  )}
                </td>
                <td className="num">{count(line.totals.doneToday)}</td>
                <td className="num muted">{count(line.totals.done)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Panel>
  );
}

function Agents({ state }: { state: HubState }) {
  return (
    <Panel title="Agent">
      <ul className="list">
        {state.agents.map((agent) => (
          <li key={agent.id} className="list-row">
            <Dot tone={agent.online ? "ok" : "dim"} label={agent.online ? "在线" : "离线"} />
            <div className="list-main">
              <div className="strong">{agentName(agent.id, agent.name)}</div>
              <div className="sub mono">
                {agent.id} · {agent.worker}
              </div>
            </div>
            <div className="list-side">
              <div className="num">{count(agent.totals.done)}</div>
              <div className="sub">{agent.online ? "在线" : `最后 ${ago(agent.seenAt)}`}</div>
            </div>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function Reach({ state }: { state: HubState }) {
  return (
    <Panel title="通道与来源">
      <ul className="list">
        {state.channels.map((channel) => (
          <li key={channel.id} className="list-row">
            <Dot tone={channel.online ? "ok" : "dim"} label={channel.online ? "在线" : "离线"} />
            <div className="list-main">
              <div className="strong">{channel.name}</div>
              <div className="sub mono">通道 · {channel.id}</div>
            </div>
            <div className="list-side sub">{channel.online ? "在线" : `最后 ${ago(channel.seenAt)}`}</div>
          </li>
        ))}
        {state.sources.map((source) => (
          <li key={source.id} className="list-row">
            <Dot tone="info" label="来源" />
            <div className="list-main">
              <div className="strong">{source.name}</div>
              <div className="sub mono">来源 · {source.id}</div>
            </div>
            <div className="list-side">
              <div className="num">{count(source.events)}</div>
              <div className="sub">个事件</div>
            </div>
          </li>
        ))}
      </ul>
      {state.unrouted.length > 0 && (
        <p className="note warn">有 {state.unrouted.length} 个事件没有规则接，中台只记下了它们。</p>
      )}
    </Panel>
  );
}

function Attention({ state }: { state: HubState }) {
  if (!state.cards.length) return null;
  const oldest = [...state.cards].sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0];
  return (
    <Link to={`/cards#card-${oldest.id}`} className="attention">
      <span className="attention-mark">!</span>
      <span>
        <span className="strong">{oldest.title}</span>
        <span className="sub">
          {" "}
          · {oldest.rule ? ruleName(oldest.rule) : "中台"} · {when(oldest.createdAt)}
          {state.cards.length > 1 && ` · 还有 ${state.cards.length - 1} 张`}
        </span>
      </span>
      <span className="attention-go">去处理 →</span>
    </Link>
  );
}

type QaResult = {
  alerts: { ticket: string; pr: number; failures: { eventId: number; reasons: string[] }[] }[];
  complete: boolean; pages: number; skipped: number; reason: string;
};

function QaRework() {
  const [result, setResult] = useState<QaResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let active = true;
    let loading = false;
    setResult(null);
    setError(null);
    const load = async () => {
      if (loading) return;
      loading = true;
      try {
        const data = await api.get<QaResult>("/api/qa-rework");
        if (active) { setResult(data); setError(null); }
      } catch (failure) {
        if (active) { setResult(null); setError(failure instanceof Error ? failure.message : "未知错误"); }
      } finally { loading = false; }
    };
    void load();
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") void load(); }, 60_000);
    return () => { active = false; window.clearInterval(timer); };
  }, [reload]);
  return <Panel title="重复 QA 退回" aside={<button type="button" onClick={() => setReload((n) => n + 1)}>刷新</button>}>
    {error && <p className="note warn">读取失败：{error}</p>}
    {!result && !error && <p className="muted">正在核对 QA 运行记录…</p>}
    {result && <>
      <p className="note warn">{result.reason}</p>
      {!result.complete && <p className="note warn">历史扫描不完整：已检查 {result.pages} 页，{result.skipped} 条记录无法核验；以下提醒可能遗漏或已被较早运行中的通过记录重置。</p>}
      {!result.alerts.length && <p className="muted">本次扫描未发现可核验的重复退回。</p>}
      {result.alerts.map((alert) => <div className="list-row" key={`${alert.ticket}:${alert.pr}`}>
        <div className="list-main"><div className="strong">{alert.ticket} · PR #{alert.pr}</div>
          {alert.failures.map((failure, i) => <div className="sub" key={failure.eventId}>第 {i + 1} 次：{failure.reasons.join("；") || "回执未提供原因"}</div>)}
        </div>
        <button type="button" disabled title={result.reason}>手动转给 Sol（不可用）</button>
      </div>)}
    </>}
  </Panel>;
}

function Overview() {
  const { state } = useHub();
  if (!state) return <Empty>正在读取中台状态…</Empty>;
  return (
    <div className="page">
      <PageHead title="总览" sub={`中台时间 ${when(state.now)} · ${state.timezone}`} />
      <Attention state={state} />
      <Stats state={state} />
      <QaRework />
      <div className="grid-main">
        <Lines state={state} />
        <div className="stack">
          <Agents state={state} />
          <Reach state={state} />
        </div>
      </div>
    </div>
  );
}

const module: ConsoleModule = { id: "overview", path: "/", title: "总览", glyph: "◎", order: 10, Page: Overview };
export default module;
