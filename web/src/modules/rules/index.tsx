// 规则可视化：rules.json 的规则与执行体配置 + 中台实时占用。
// 数据两条线：/api/rules 读配置文件（静态绑定）；useHub() 的中台状态给实时占用与暂停。
import { useEffect, useState } from "react";
import { api } from "../../api.ts";
import { agentName, cronText, ruleName } from "../../format.ts";
import { useHub } from "../../hub.tsx";
import type { ConsoleModule } from "../../registry.ts";
import { Empty, PageHead, Panel, Pill } from "../../ui.tsx";

type RuleConfig = {
  name: string;
  when?: { cron?: string; source?: string; types?: string[] };
  to?: string;
  title?: string;
  group?: string;
  parallel?: number;
  maxActive?: number;
  tell?: string;
  emits?: { source?: string; types?: string[] };
  prompt?: string;
};

type AgentConfig = {
  name?: string;
  worker?: string;
  use?: string;
  access?: string;
  maxActive?: number;
  model?: string;
  effort?: string;
  timeout?: number;
};

type RulesData = {
  rules: RuleConfig[];
  agents: Record<string, AgentConfig>;
};

function triggerOf(rule: RuleConfig) {
  if (rule.when?.cron) return cronText(rule.when.cron);
  if (rule.when?.types) return `${rule.when.source ?? "local"}/${rule.when.types.join(", ")}`;
  return "—";
}

function Page() {
  const { state } = useHub();
  const [data, setData] = useState<RulesData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .get<RulesData>("/api/rules")
      .then((next) => {
        setData(next);
        setError(null);
      })
      .catch((failure: Error) => setError(failure.message));
  }, []);

  if (error) return <Empty>读规则配置失败：{error}</Empty>;
  if (!data) return <Empty>正在读规则配置……</Empty>;

  // 实时占用：中台在跑的轮次按 agent/规则统计。
  const busyByAgent = new Map<string, number>();
  const busyByRule = new Map<string, number>();
  for (const run of state?.runs ?? []) {
    if (run.state !== "claimed" && run.state !== "queued") continue;
    busyByAgent.set(run.agent, (busyByAgent.get(run.agent) ?? 0) + 1);
    busyByRule.set(run.rule, (busyByRule.get(run.rule) ?? 0) + 1);
  }
  const lineByName = new Map((state?.lines ?? []).map((line) => [line.name, line]));
  const agentKeys = Object.keys(data.agents);

  return (
    <div>
      <PageHead
        title="规则可视化"
        sub={`rules.json · ${data.rules.length} 条规则 · ${agentKeys.length} 个执行体`}
        aside={<span className="muted">{state?.now ? `中台时间 ${state.now}` : ""}</span>}
      />

      <Panel title="执行体产能池" aside={<span className="muted">占用为实时在跑数</span>}>
        <table className="table">
          <thead>
            <tr>
              <th>执行体</th>
              <th>方式</th>
              <th>模型</th>
              <th className="num">产能上限</th>
              <th className="num">占用</th>
              <th>绑定的规则</th>
            </tr>
          </thead>
          <tbody>
            {agentKeys.map((key) => {
              const agent = data.agents[key];
              const bound = data.rules.filter((rule) => rule.to === key).map((rule) => rule.name);
              const busy = busyByAgent.get(key) ?? 0;
              const cap = agent.maxActive;
              const full = cap !== undefined && busy >= cap;
              return (
                <tr key={key}>
                  <td>
                    <span className="strong">{agentName(key, agent.name ?? key)}</span>
                    <div className="sub mono">{key}</div>
                  </td>
                  <td className="muted">{agent.use ?? "—"}</td>
                  <td className="muted">{agent.model ?? "—"}</td>
                  <td className="num">{cap ?? "不限"}</td>
                  <td className="num">
                    {busy}
                    {full && <Pill tone="warn">满</Pill>}
                    {busy === 0 && cap !== undefined && <span className="sub"> 空闲</span>}
                  </td>
                  <td className="muted">{bound.length ? bound.map(ruleName).join("、") : "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Panel>

      <Panel title="规则绑定" aside={<span className="muted">{data.rules.length} 条</span>}>
        <table className="table">
          <thead>
            <tr>
              <th>规则</th>
              <th>触发</th>
              <th>交给</th>
              <th>并发</th>
              <th>发出事件</th>
              <th>在跑</th>
            </tr>
          </thead>
          <tbody>
            {data.rules.map((rule) => {
              const busy = busyByRule.get(rule.name) ?? 0;
              const line = lineByName.get(rule.name);
              const dedicated = rule.to && data.agents[rule.to] && Object.keys(data.agents).filter((k) => data.rules.some((r2) => r2.to === k) && k === rule.to).length === 1 && data.rules.filter((r2) => r2.to === rule.to).length === 1;
              return (
                <tr key={rule.name}>
                  <td>
                    <span className="strong" title={rule.name}>{ruleName(rule.name)}</span>
                    {line?.totals ? <div className="sub">累计 {line.totals.done} 轮</div> : null}
                  </td>
                  <td className="muted mono">{triggerOf(rule)}</td>
                  <td>
                    <span title={rule.to}>{rule.to ? agentName(rule.to) : "—"}</span>
                    {dedicated && <Pill tone="ok">专机</Pill>}
                  </td>
                  <td className="muted">
                    {rule.maxActive !== undefined ? `max ${rule.maxActive}` : "—"}
                    {rule.parallel !== undefined ? ` / 组 ${rule.parallel}` : ""}
                  </td>
                  <td className="muted">{(rule.emits?.types ?? []).join(", ") || "—"}</td>
                  <td>{busy > 0 ? <Pill tone="warn">{busy}</Pill> : <span className="muted">—</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Panel>
    </div>
  );
}

const module_: ConsoleModule = {
  id: "rules",
  path: "/rules",
  title: "规则",
  glyph: "规",
  order: 15,
  Page,
};

export default module_;
