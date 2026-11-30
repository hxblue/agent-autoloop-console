import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { api } from "../../api.ts";
import { ago, ruleName, when, type Tone } from "../../format.ts";
import { useHub } from "../../hub.tsx";
import type { ConsoleModule } from "../../registry.ts";
import type { Card } from "../../types.ts";
import { Banner, Empty, PageHead, Panel, Pill, useAction } from "../../ui.tsx";

// 中台卡片的四种状态（protocol/schema.json）。done：回答后，接着处理的那一轮也做完了。
const STATES: Record<string, { label: string; tone: Tone }> = {
  open: { label: "待处理", tone: "warn" },
  decided: { label: "已回答", tone: "info" },
  done: { label: "已完成", tone: "ok" },
  closed: { label: "已结案", tone: "dim" },
};
const cardState = (state: string) => STATES[state] ?? { label: state, tone: "dim" as Tone };

function answerText(card: Card) {
  if (card.answer) return card.answer;
  if (card.choice !== null) return card.options[card.choice] ?? `第 ${card.choice + 1} 项`;
  return null;
}

/** 回答（选一项或写一句）和结案（写处理结果）。回答后中台会把答案交回给提问的那条规则继续处理。 */
function Actions({ card }: { card: Card }) {
  const { refresh } = useHub();
  const action = useAction();
  const [mode, setMode] = useState<"none" | "text" | "resolve">("none");
  const [words, setWords] = useState("");
  const canAnswer = card.kind === "ask" && card.state === "open";
  const canResolve = card.state === "open" || card.state === "decided";

  async function send(path: string, body: unknown) {
    if (await action.run(() => api.post(path, body))) {
      setMode("none");
      setWords("");
      await refresh();
    }
  }

  if (!canAnswer && !canResolve) return null;
  return (
    <div className="card-actions">
      {canAnswer && (
        <div className="options">
          {card.options.map((option, index) => (
            <button
              key={index}
              className={`btn ${index === card.recommend ? "btn-primary" : ""}`}
              disabled={action.busy}
              onClick={() => void send(`/api/cards/${card.id}/answer`, { choice: index })}
            >
              {option}
              {index === card.recommend && <span className="btn-tag">推荐</span>}
            </button>
          ))}
          <button className="btn btn-ghost" disabled={action.busy} onClick={() => setMode(mode === "text" ? "none" : "text")}>
            写别的回答
          </button>
        </div>
      )}
      {canResolve && (
        <div className="options">
          {card.kind === "notice" && (
            <button
              className="btn btn-primary"
              disabled={action.busy}
              onClick={() => void send(`/api/cards/${card.id}/resolve`, { reason: "已处理" })}
            >
              已处理
            </button>
          )}
          <button
            className="btn btn-ghost"
            disabled={action.busy}
            onClick={() => setMode(mode === "resolve" ? "none" : "resolve")}
          >
            {card.kind === "ask" ? "不用决定了，直接结案" : "写处理结果再结案"}
          </button>
        </div>
      )}
      {mode !== "none" && (
        <form
          className="reply"
          onSubmit={(event) => {
            event.preventDefault();
            if (mode === "text") void send(`/api/cards/${card.id}/answer`, { text: words });
            else void send(`/api/cards/${card.id}/resolve`, { reason: words });
          }}
        >
          <textarea
            autoFocus
            rows={3}
            maxLength={mode === "text" ? 2000 : 1000}
            value={words}
            onChange={(event) => setWords(event.target.value)}
            placeholder={mode === "text" ? "你的回答，会交给提问的 Agent 继续处理" : "处理结果，比如：已经登录服务器重启了服务"}
          />
          <div className="options">
            <button className="btn btn-primary" type="submit" disabled={action.busy || !words.trim()}>
              {action.busy ? "提交中…" : mode === "text" ? "提交回答" : "结案"}
            </button>
            <button className="btn btn-ghost" type="button" onClick={() => setMode("none")}>
              取消
            </button>
          </div>
        </form>
      )}
      {action.error && <Banner>{action.error}</Banner>}
    </div>
  );
}

function CardView({ card, highlight }: { card: Card; highlight: boolean }) {
  const look = cardState(card.state);
  const answer = answerText(card);
  return (
    <article id={`card-${card.id}`} className={`card card-${card.state}${highlight ? " card-highlight" : ""}`}>
      <header className="card-head">
        <span className="mono sub">#{card.id}</span>
        <Pill tone={card.kind === "ask" ? "warn" : "info"}>{card.kind === "ask" ? "等你决定" : "要你留意"}</Pill>
        <Pill tone={look.tone}>{look.label}</Pill>
        <span className="card-meta sub">
          {card.rule ? ruleName(card.rule) : "中台"} · <span title={when(card.createdAt)}>{ago(card.createdAt)}</span>
        </span>
      </header>
      <h3 className="card-title">{card.title}</h3>
      {card.text && <p className="card-text">{card.text}</p>}
      {card.kind === "ask" && card.state === "open" && card.options.length === 0 && (
        <p className="sub">这个问题没有给选项，写一句回答即可。</p>
      )}
      {answer && (
        <p className="card-outcome">
          <span className="label">回答</span> {answer}
          {card.by && <span className="sub"> · {card.by}</span>}
          {card.decidedAt && <span className="sub"> · {when(card.decidedAt)}</span>}
        </p>
      )}
      {card.result && (
        <p className="card-outcome">
          <span className="label">结果</span> {card.result}
          {card.closedAt && <span className="sub"> · {when(card.closedAt)}</span>}
        </p>
      )}
      <Actions card={card} />
    </article>
  );
}

type QaResult = {
  alerts: { ticket: string; pr: number; failures: { eventId: number; reasons: string[] }[] }[];
  complete: boolean; pages: number; skipped: number; reason: string;
};

// 同票同 PR 连续被独立 QA 退回的提醒（GET /api/qa-rework）。只读展示，转派 Sol 在原子占用落地前禁用（观察单 wxp-t7mj）。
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
  return (
    <Panel
      title="QA 退回复核"
      aside={
        <button type="button" className="btn btn-ghost" onClick={() => setReload((n) => n + 1)}>
          刷新
        </button>
      }
    >
      {error && <Banner>读取失败：{error}</Banner>}
      {!result && !error && <Empty>正在核对 QA 运行记录…</Empty>}
      {result && (
        <>
          <Banner tone="warn">{result.reason}</Banner>
          {!result.complete && (
            <Banner tone="warn">
              历史扫描不完整：已检查 {result.pages} 页，{result.skipped} 条记录无法核验；以下提醒可能遗漏或已被较早运行中的通过记录重置。
            </Banner>
          )}
          {result.alerts.length === 0 ? (
            <Empty>本次扫描未发现可核验的重复退回。</Empty>
          ) : (
            <div className="cards">
              {result.alerts.map((alert) => (
                <article className="card card-open" key={`${alert.ticket}:${alert.pr}`}>
                  <header className="card-head">
                    <Pill tone="warn">退回 {alert.failures.length} 次</Pill>
                    <span className="card-meta sub">连续 QA 未通过</span>
                  </header>
                  <h3 className="card-title">
                    {alert.ticket} · PR #{alert.pr}
                  </h3>
                  <div className="qa-failures">
                    {alert.failures.map((failure, i) => (
                      <p className="sub" key={failure.eventId}>
                        第 {i + 1} 次：{failure.reasons.join("；") || "回执未提供原因"}
                      </p>
                    ))}
                  </div>
                  <p className="card-outcome sub">
                    <span className="label">转派 Sol</span>跨规则原子占用缺失，禁用中（观察单 wxp-t7mj）
                  </p>
                </article>
              ))}
            </div>
          )}
        </>
      )}
    </Panel>
  );
}

function Cards() {
  const { state } = useHub();
  const { hash } = useLocation();
  const target = /^#card-(\d+)$/.exec(hash)?.[1];
  useEffect(() => {
    if (target) document.getElementById(`card-${target}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [target, !!state]);
  if (!state) return <Empty>正在读取中台状态…</Empty>;
  const openIds = new Set(state.cards.map((card) => card.id));
  const recent = state.recentCards.filter((card) => !openIds.has(card.id));
  return (
    <div className="page">
      <PageHead
        title="卡片"
        sub="Agent 需要你决定或留意的事情。在这里回答和在飞书里点按钮效果一样，只算第一次。"
      />
      <Panel title={`等你处理 · ${state.cards.length}`}>
        {state.cards.length === 0 ? (
          <Empty>现在没有要你处理的事。</Empty>
        ) : (
          <div className="cards">
            {state.cards.map((card) => (
              <CardView key={card.id} card={card} highlight={String(card.id) === target} />
            ))}
          </div>
        )}
      </Panel>
      <QaRework />
      <Panel title="最近处理过的" aside={<Link to="/log" className="muted">在日志里看全部 →</Link>}>
        {recent.length === 0 ? (
          <Empty>最近没有处理过的卡片。</Empty>
        ) : (
          <div className="cards">
            {recent.map((card) => (
              <CardView key={card.id} card={card} highlight={String(card.id) === target} />
            ))}
          </div>
        )}
      </Panel>
    </div>
  );
}

const module: ConsoleModule = {
  id: "cards",
  path: "/cards",
  title: "卡片",
  glyph: "◆",
  order: 30,
  Page: Cards,
  badge: (state) => state.cards.length,
};
export default module;
