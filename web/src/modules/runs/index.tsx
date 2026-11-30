import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, Route, Routes } from "react-router-dom";
import { api } from "../../api.ts";
import { agentName, ago, duration, ruleName, runState, STOPPABLE, when } from "../../format.ts";
import { useHub } from "../../hub.tsx";
import type { ConsoleModule } from "../../registry.ts";
import type { HubState, Run } from "../../types.ts";
import { Banner, Empty, PageHead, Panel, Pill, useAction } from "../../ui.tsx";

/** 中台一次给 60 轮，更早的要用 before 翻页。翻出来的放在这里，和最新的合并显示。 */
function useRuns() {
  const { state } = useHub();
  const [older, setOlder] = useState<Run[]>([]);
  const [cursor, setCursor] = useState<number | null | undefined>(undefined);
  const loading = useAction();
  const latest = state?.runs ?? [];
  const runs = useMemo(() => {
    const byId = new Map<number, Run>();
    for (const run of [...older, ...latest]) byId.set(run.id, run);
    return [...byId.values()].sort((a, b) => b.id - a.id);
  }, [latest, older]);
  const next = cursor === undefined ? (state?.hasMore ? state.nextBefore : null) : cursor;
  async function loadMore() {
    if (!next) return;
    await loading.run(async () => {
      const page = await api.get<HubState>(`/api/state?before=${next}`);
      setOlder((current) => [...current, ...page.runs]);
      setCursor(page.hasMore ? page.nextBefore : null);
    });
  }
  return { runs, canLoadMore: !!next, loadMore, loading };
}

function RunList({ selected, list }: { selected: number | null; list: ReturnType<typeof useRuns> }) {
  const { runs, canLoadMore, loadMore, loading } = list;
  const [rule, setRule] = useState("");
  const [state, setState] = useState("");
  const [hideIdle, setHideIdle] = useState(false);
  const rules = useMemo(() => [...new Set(runs.map((run) => run.rule))].sort(), [runs]);
  const shown = runs.filter(
    (run) => (!rule || run.rule === rule) && (!state || run.state === state) && !(hideIdle && run.state === "nothing"),
  );
  return (
    <Panel
      className="run-list"
      title={`最近 ${runs.length} 轮`}
      aside={
        <div className="filters">
          <select value={rule} onChange={(event) => setRule(event.target.value)} aria-label="按任务线筛选">
            <option value="">全部任务线</option>
            {rules.map((name) => (
              <option key={name} value={name}>{ruleName(name)}</option>
            ))}
          </select>
          <select value={state} onChange={(event) => setState(event.target.value)} aria-label="按状态筛选">
            <option value="">全部状态</option>
            {["claimed", "queued", "done", "nothing", "failed", "cancelled", "unknown"].map((value) => (
              <option key={value} value={value}>
                {runState(value).label}
              </option>
            ))}
          </select>
          <label className="check">
            <input type="checkbox" checked={hideIdle} onChange={(event) => setHideIdle(event.target.checked)} />
            隐藏无事可做
          </label>
        </div>
      }
    >
      {shown.length === 0 ? (
        <Empty>没有符合条件的记录。</Empty>
      ) : (
        <table className="table table-click">
          <thead>
            <tr>
              <th className="num">#</th>
              <th>任务线</th>
              <th>状态</th>
              <th>结论</th>
              <th>时间</th>
              <th className="num">用时</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((run) => {
              const look = runState(run.state);
              return (
                <tr key={run.id} className={run.id === selected ? "selected" : ""}>
                  <td className="num mono">
                    <Link to={`/runs/${run.id}`} className="row-link">
                      {run.id}
                    </Link>
                  </td>
                  <td className="strong" title={run.rule}>{ruleName(run.rule)}</td>
                  <td>
                    <Pill tone={look.tone}>{run.stopping ? "正在停止" : look.label}</Pill>
                    {run.attempts > 0 && <span className="sub"> · 第 {run.attempts + 1} 次</span>}
                  </td>
                  <td className="clip muted" title={run.summary || run.error || ""}>
                    {run.summary || run.error || "—"}
                  </td>
                  <td className="muted nowrap" title={when(run.createdAt)}>
                    {ago(run.createdAt)}
                  </td>
                  <td className="num muted">{duration(run.claimedAt, run.finishedAt)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {loading.error && <Banner>{loading.error}</Banner>}
      {canLoadMore && (
        <button className="btn btn-ghost more" onClick={() => void loadMore()} disabled={loading.busy}>
          {loading.busy ? "读取中…" : "看更早的"}
        </button>
      )}
    </Panel>
  );
}

function Timeline({ id, stamp }: { id: number; stamp: string }) {
  const [text, setText] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    setNote(null);
    api
      .get<{ text: string | null }>(`/api/runs/${id}/timeline`)
      .then((result) => {
        if (!alive) return;
        setText(result.text);
        if (result.text === null) setNote("中台的 why.ts 用不了（可能升级后改了），只能在命令行运行 agent-autoloop why 查看。");
      })
      .catch((error: Error) => alive && setNote(error.message));
    return () => {
      alive = false;
    };
    // stamp 变了（这一轮有新进展）就重新拉。
  }, [id, stamp]);
  if (note) return <p className="note">{note}</p>;
  if (text === null) return <p className="muted">正在读取…</p>;
  return <pre className="timeline">{text}</pre>;
}

function RunDetail({ run }: { run: Run }) {
  const { refresh } = useHub();
  const stop = useAction();
  const look = runState(run.state);
  const stamp = `${run.state}|${run.finishedAt}|${run.attempts}|${run.stopping}`;
  async function cancel() {
    if (!window.confirm(`停止第 ${run.id} 轮「${ruleName(run.rule)}」？`)) return;
    if (await stop.run(() => api.post(`/api/runs/${run.id}/cancel`))) await refresh();
  }
  return (
    <Panel
      className="run-detail"
      title={`第 ${run.id} 轮`}
      aside={
        STOPPABLE.has(run.state) &&
        !run.stopping && (
          <button className="btn btn-danger" onClick={() => void cancel()} disabled={stop.busy}>
            {stop.busy ? "正在停止…" : "停止这一轮"}
          </button>
        )
      }
    >
      <h3 className="detail-title" title={run.rule}>{ruleName(run.rule)}</h3>
      <dl className="facts">
        <dt>状态</dt>
        <dd>
          <Pill tone={look.tone}>{run.stopping ? "正在停止" : look.label}</Pill>
          {run.attempts > 0 && <span className="sub"> 已重试 {run.attempts} 次</span>}
        </dd>
        <dt>交给</dt>
        <dd title={run.agent}>{agentName(run.agent)}</dd>
        <dt>创建</dt>
        <dd>{when(run.createdAt)}</dd>
        <dt>领取</dt>
        <dd>{when(run.claimedAt)}</dd>
        <dt>结束</dt>
        <dd>
          {when(run.finishedAt)}
          {run.finishedAt && <span className="sub"> · 用时 {duration(run.claimedAt, run.finishedAt)}</span>}
        </dd>
        {run.usage && (
          <>
            <dt>用量</dt>
            <dd className="mono">
              {run.usage.input ?? 0} 入 / {run.usage.output ?? 0} 出
              {run.usage.cost ? ` · $${run.usage.cost.toFixed(4)}` : ""}
            </dd>
          </>
        )}
        {run.link && (
          <>
            <dt>会话</dt>
            <dd className="mono clip" title={run.link}>
              {run.link}
            </dd>
          </>
        )}
      </dl>
      {run.summary && <p className="summary">{run.summary}</p>}
      {run.error && <Banner>{run.error}</Banner>}
      {stop.error && <Banner>{stop.error}</Banner>}
      {run.events.length > 0 && (
        <>
          <h4 className="label">触发它的事件</h4>
          <ul className="events">
            {run.events.map((event, index) => (
              <li key={index} className="mono">
                {event.source}/{event.type}
                {event.subject && <span className="sub"> {event.subject}</span>}
                {event.summary && <span className="sub"> · {event.summary}</span>}
              </li>
            ))}
          </ul>
        </>
      )}
      <h4 className="label">时间线</h4>
      <Timeline id={run.id} stamp={stamp} />
    </Panel>
  );
}

function RunsPage() {
  const params = useParams();
  const navigate = useNavigate();
  const list = useRuns();
  const { runs } = list;
  const selected = params["*"] && /^\d+$/.test(params["*"]) ? Number(params["*"]) : null;
  const run = selected === null ? null : (runs.find((item) => item.id === selected) ?? null);
  return (
    <div className="page">
      <PageHead
        title="运行记录"
        sub="每一轮任务的状态和结论。点编号看时间线，没结束的可以停止。"
        aside={
          selected !== null && (
            <button className="btn btn-ghost" onClick={() => navigate("/runs")}>
              关闭详情
            </button>
          )
        }
      />
      <div className={selected !== null ? "split" : ""}>
        <RunList selected={selected} list={list} />
        {selected !== null &&
          (run ? (
            <RunDetail run={run} />
          ) : (
            <Panel className="run-detail" title={`第 ${selected} 轮`}>
              <Empty>最近的记录里没有这一轮。可以在左边点「看更早的」翻找。</Empty>
              <Timeline id={selected} stamp="" />
            </Panel>
          ))}
      </div>
    </div>
  );
}

function Runs() {
  return (
    <Routes>
      <Route path="*" element={<RunsPage />} />
    </Routes>
  );
}

const module: ConsoleModule = {
  id: "runs",
  path: "/runs",
  title: "运行记录",
  glyph: "≡",
  order: 20,
  nested: true,
  Page: Runs,
  badge: (state) => state.totals.unknown,
};
export default module;
