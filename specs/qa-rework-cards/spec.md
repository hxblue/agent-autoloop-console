# spec：QA 重复退回扫描结果迁入卡片页（wxp-xgp5）

## problem

GET /api/qa-rework 的扫描结果（同票同 PR 连续被独立 QA 退回的提醒）在总览页
overview/index.tsx 以 list-row 裸文本平铺：长文无结构、无状态层级、每条 alert
尾部堆一个禁用按钮，污染总览页。

## desired behavior

提醒从总览页移出，在卡片页（cards/index.tsx）以独立 Panel「QA 退回复核」渲染；
每条 alert（ticket·PR 为单位）是一张卡片式单元，复用中台卡片现有视觉语言
（Panel/Pill/Banner/btn/.card 体系），不新造样式语言。

## requirements

- R1（observed，工单）：QaRework 从 overview 移除，在 cards 页加独立区块，与中台卡片同页但视觉分区。
- R2（observed，工单）：每张 alert = 卡片单元：标题行（ticket · PR #n）+ 状态 Pill + 正文分区；failures 逐轮列在卡片内，长文本限高滚动；警告走 Banner/warn，不裸文本。
- R3（observed，工单）：禁用按钮改为 muted 说明文字「跨规则原子占用缺失，转派禁用中」+ 指向 wxp-t7mj 观察单。
- R4（observed，工单）：总览页彻底移除该 Panel，不留入口残骸；GET /api/qa-rework 契约不变。

## acceptance

- V1：npm run typecheck 与 npm run build 绿；npm test 全过。
- V2：本地实例（CONSOLE_PORT=4100 连真实中台 127.0.0.1:3350）截图×2：卡片页「QA 退回复核」区块有 alert 卡片、总览页无该 Panel。证据 evidence/wxp-xgp5/。
- V3：DOM 实测总览页文本不含「重复 QA 退回/QA 退回复核」；卡片视觉与中台卡片同语言（.card/Pill/Banner/btn）。

## non-goals

- 不动中台内核、不生成真 hub 卡片（console 侧纯渲染）。
- 不改 /api/qa-rework 后端契约。
- 不动 overview 其他区块；不解禁转派 Sol。
