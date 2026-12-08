# FtShare · 波动与资金观察台

在同一页面观察六类指数的恐慌指数（VIX）、ETF价格和净申赎，比较波动与资金变化。

[在线体验](https://etf.jtxaionline.com/vix/?utm_source=ftshare_fincase&utm_medium=referral&utm_campaign=ftshare-ecosystem) · [了解 FtShare](https://ftai.chat/?utm_source=ftshare_fincase&utm_medium=referral&utm_campaign=ftshare-ecosystem)

## 可视化源码

[页面与样式](frontend/index.html)组织六组指数图表。[绘图与交互](frontend/app.js)使用 ECharts 展示 VIX、ETF 价格和净申赎，支持切换日期、图例和缩放。[图表辅助函数](frontend/math.js)计算展示用的价格归一化和日涨跌幅。[状态文案](frontend/data-status.js)按指标显示有效日期和覆盖提示。

页面从同源的 `/api/vix/charts` 读取已验收的图表结果，ECharts 和导航由案例库提供。构建步骤见[案例库 README](../../README.md#生成案例库-pages-候选包)。
