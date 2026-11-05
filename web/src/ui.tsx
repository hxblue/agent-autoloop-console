// 各页面共用的小部件。
import { Component, useState, type ReactNode } from "react";

/** 一个页面出错时只让这一页显示错误，菜单和别的页面照常能用。 */
export class PageBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  componentDidCatch(error: Error) {
    console.error(error);
  }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="page">
        <Banner>
          这个页面出错了：{this.state.error.message}
          {"\n"}换到别的页面再回来会重新加载。请把这段话发给维护工作台的人。
        </Banner>
      </div>
    );
  }
}
import type { Tone } from "./format.ts";

export function Dot({ tone, pulse = false, label }: { tone: Tone; pulse?: boolean; label?: string }) {
  return <span className={`dot dot-${tone}${pulse ? " dot-pulse" : ""}`} role="img" aria-label={label} title={label} />;
}

export function Pill({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <span className={`pill pill-${tone}`}>{children}</span>;
}

export function Panel({
  title,
  aside,
  children,
  className = "",
}: {
  title?: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`panel ${className}`}>
      {(title || aside) && (
        <header className="panel-head">
          {title && <h2 className="label">{title}</h2>}
          {aside && <div className="panel-aside">{aside}</div>}
        </header>
      )}
      {children}
    </section>
  );
}

export function PageHead({ title, sub, aside }: { title: string; sub?: ReactNode; aside?: ReactNode }) {
  return (
    <header className="page-head">
      <div>
        <h1>{title}</h1>
        {sub && <p className="page-sub">{sub}</p>}
      </div>
      {aside && <div className="page-aside">{aside}</div>}
    </header>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="empty">{children}</p>;
}

export function Banner({ tone = "bad", children }: { tone?: Tone; children: ReactNode }) {
  return (
    <div className={`banner banner-${tone}`} role="alert">
      {children}
    </div>
  );
}

/** 按钮点下去之后的「处理中 / 出错」状态。run 抛错时把错误留在 error 里。 */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function run(task: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await task();
      return true;
    } catch (failure) {
      setError((failure as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, run, clear: () => setError(null) };
}
