# verification：QA 退回提醒迁入卡片页（wxp-xgp5）

实测日期：2026-11-30（Windows 侧，CONSOLE_PORT=4100 本地实例连真实中台 http://127.0.0.1:3350）

## V1 构建与测试

- `npm run typecheck`（tsc --noEmit）：exit 0，无输出。
- `npm run build`（vite build）：✓ built in 1.37s，产物 index-g9GUI56Y.js 294.94 kB。
- `npm test`（node --test server/*.test.ts）：18 tests / 18 pass / 0 fail，285ms。

## V2 接口与页面实测

- `GET http://127.0.0.1:4100/api/qa-rework`：alerts=2（wxp-1cgp PR#300 退回 2 次、
  wxp-nz6j PR#302 退回 2 次），complete=false，pages=5，skipped=6。
- 截图 evidence/wxp-xgp5/cards-qa-rework.png（整页 1425x4774）：
  「QA 退回复核」Panel 位于「等你处理」与「最近处理过的」之间；两条 warn Banner；
  两张 .card 卡片各带「退回 2 次」Pill、「连续 QA 未通过」meta、标题 ticket·PR#n、
  第 1/2 次退回原因限高滚动区、「转派 Sol …禁用中（观察单 wxp-t7mj）」muted 行。
  局部放大 evidence/wxp-xgp5/cards-qa-zoom.png。
- 截图 evidence/wxp-xgp5/overview-removed.png（整页 1425x2370）：总览页无 QA Panel。

## V3 总览移除复核

- ego-browser page.evaluate：总览页 innerText 不含「重复 QA 退回」「QA 退回复核」，
  返回 overviewHasQaPanel=false。
- 视觉对比：alert 卡片与中台卡片同用 .card/.card-head/Pill/Banner/btn 体系，截图可对比。

## 未做

- WSL 侧 systemctl --user restart agent-autoloop-console：本执行体无 WSL，重启由 jc/devin 手工补（工单原文允许）。
