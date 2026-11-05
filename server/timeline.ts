// 一轮任务的时间线：借用中台自带的 cli/why.ts，显示和 `agent-autoloop why <编号>` 一样的内容。
// 中台升级后如果这个文件改名或改了导出，就退回到只给原始事实，网页上会提示。
import path from "node:path";
import { pathToFileURL } from "node:url";

type Formatter = (id: number, facts: unknown[]) => string;
let loading: Promise<Formatter | null> | undefined;

function loadFormatter(home: string) {
  loading ??= import(pathToFileURL(path.join(home, "app", "cli", "why.ts")).href)
    .then((module) => (typeof module.formatWhy === "function" ? (module.formatWhy as Formatter) : null))
    .catch((error) => {
      console.error(`[timeline] 用不了中台的 why.ts：${(error as Error).message}`);
      return null;
    });
  return loading;
}

export async function timeline(home: string, id: number, facts: unknown[]) {
  const format = await loadFormatter(home);
  if (!format) return { text: null, facts };
  try {
    return { text: format(id, facts), facts };
  } catch (error) {
    console.error(`[timeline] 第 ${id} 轮整理失败：${(error as Error).message}`);
    return { text: null, facts };
  }
}
