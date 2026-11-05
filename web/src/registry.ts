// 页面模块的约定。web/src/modules/<名字>/index.tsx 默认导出一个 ConsoleModule，
// 框架自动扫描这个目录，生成菜单和路由。加新页面只要新建一个文件夹。
import type { ComponentType } from "react";
import type { HubState } from "./types.ts";

export type ConsoleModule = {
  /** 唯一名字，也用作 React key */
  id: string;
  /** 路由路径，比如 "/runs"；"/" 是首页 */
  path: string;
  /** 菜单上的名字 */
  title: string;
  /** 菜单上的短标记，一两个字符 */
  glyph: string;
  /** 菜单排序，小的在前 */
  order: number;
  /** 页面组件。可以用 useHub() 拿中台状态 */
  Page: ComponentType;
  /** 菜单角标，比如待处理的数量；返回 0 或不写就不显示 */
  badge?: (state: HubState) => number;
  /** 子路由，比如 "/runs/:id" 也由这个页面处理 */
  nested?: boolean;
};

const found = import.meta.glob<{ default: ConsoleModule }>("./modules/*/index.tsx", { eager: true });

export const modules: ConsoleModule[] = Object.values(found)
  .map((module) => module.default)
  .sort((a, b) => a.order - b.order);
