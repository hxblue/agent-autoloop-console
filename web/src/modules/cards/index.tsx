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
