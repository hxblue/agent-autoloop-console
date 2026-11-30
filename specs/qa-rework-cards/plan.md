# plan：QA 退回提醒迁入卡片页（wxp-xgp5）

## 唯一实施计划

1. 基线提交：上一会话未提交的 qa-rework 功能存量（服务端接口 + overview 平铺组件 +
   名称显示映射 + ADR/隔离复现材料）原样入库为 commit 1e8525e，不改一行代码。
2. overview/index.tsx：删除 QaResult 类型、QaRework 组件与 <QaRework /> 挂载，
   回退为它新增的 react/api 两个 import。
3. cards/index.tsx：新增 QaRework 组件（同一数据形状与拉取逻辑：60 秒可见性轮询 +
   手动刷新），Panel「QA 退回复核」插在「等你处理」与「最近处理过的」之间。
4. 渲染映射：error→Banner(bad)；result.reason 与扫描不完整→Banner(warn)；
   空结果→Empty；alert→.card.card-open（Pill「退回 N 次」+ card-meta + card-title +
   .qa-failures 限高滚动区 + card-outcome muted 转派说明含 wxp-t7mj）。
5. styles.css：新增一个 .qa-failures 工具类（max-height 12em + overflow-y auto）。
6. 验证：typecheck/build/test + 本地实例真实数据截图。

## Faithful port map

| 原版行为 | 落点 | 验收 |
|---|---|---|
| QaResult 类型与 60s 可见性轮询拉取 | cards/index.tsx QaRework，逐字保留 | V1 |
| 「第 N 次：原因」逐轮列表 | .qa-failures 限高滚动 | V2/V3 |
| 禁用按钮提示转派不可用 | card-outcome muted 文字 + 指向 wxp-t7mj | V3 |
| 扫描不完整警告 | Banner tone="warn" | V2 |
