// 外框：左边菜单，右边当前页面。菜单和路由都来自 registry.ts 扫描到的模块。
import { NavLink, Route, Routes } from "react-router-dom";
import { ago } from "./format.ts";
import { useHub } from "./hub.tsx";
import { modules } from "./registry.ts";
import { Banner, Dot, PageBoundary } from "./ui.tsx";

function Connection() {
  const { state, error, feed, updatedAt } = useHub();
  const hubUp = !error && !!state;
  return (
    <div className="conn">
      <div className="conn-row">
        <Dot tone={hubUp ? "ok" : "bad"} pulse={hubUp} label={hubUp ? "中台在线" : "中台连不上"} />
        <span>中台</span>
        <span className="conn-val">{hubUp ? "在线" : "离线"}</span>
      </div>
      <div className="conn-row">
        <Dot tone={feed === "live" ? "ok" : feed === "connecting" ? "warn" : "bad"} label="实时日志" />
        <span>日志</span>
        <span className="conn-val">{feed === "live" ? "实时" : feed === "connecting" ? "连接中" : "断开"}</span>
      </div>
      <div className="conn-foot">更新于 {updatedAt ? ago(updatedAt) : "—"}</div>
    </div>
  );
}

export function App() {
  const { state, error } = useHub();
  return (
    <div className="shell">
      <aside className="rail">
        <div className="brand">
          <span className="brand-mark" aria-hidden />
          <div>
            <div className="brand-name">中台工作台</div>
            <div className="brand-sub">agent-autoloop</div>
          </div>
        </div>
        <nav className="nav">
          {modules.map((module) => {
            const badge = state && module.badge ? module.badge(state) : 0;
            return (
              <NavLink key={module.id} to={module.path} end={module.path === "/"} className="nav-item">
                <span className="nav-glyph">{module.glyph}</span>
                <span className="nav-title">{module.title}</span>
                {badge > 0 && <span className="nav-badge">{badge}</span>}
              </NavLink>
            );
          })}
        </nav>
        <Connection />
      </aside>
      <main className="stage">
        {error && <Banner>{error}。工作台会每 15 秒重试一次。</Banner>}
        <Routes>
          {modules.map((module) => (
            <Route
              key={module.id}
              path={module.nested ? `${module.path.replace(/\/$/, "")}/*` : module.path}
              element={
                <PageBoundary key={module.id}>
                  <module.Page />
                </PageBoundary>
              }
            />
          ))}
          <Route path="*" element={<p className="empty">没有这个页面。</p>} />
        </Routes>
      </main>
    </div>
  );
}
