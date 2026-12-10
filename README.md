# FtShare FinCases · 金融应用案例集

八个金融看板覆盖 A 股 ETF 成交与申赎、行业资金、波动率、股指期货基差、伯克希尔季度持仓、主播观点地图与筹码分布。盘中可对照历史同一分钟的成交节奏，盘后可回看资金流向和份额背离信号，跨季度可追踪伯克希尔的重仓股与调仓记录。看板使用 [FtShare 金融数据服务](https://ftai.chat/?utm_source=ftshare_fincase&utm_medium=referral&utm_campaign=ftshare-ecosystem)。

[![main 自动检查](https://github.com/FTShare-Lab/FtShare_fincase/actions/workflows/ci.yml/badge.svg?branch=main&event=push)](https://github.com/FTShare-Lab/FtShare_fincase/actions/workflows/ci.yml?query=branch%3Amain) [![最新发布版本](https://img.shields.io/github/v/release/FTShare-Lab/FtShare_fincase?label=Release)](https://github.com/FTShare-Lab/FtShare_fincase/releases/latest) [![官网浏览量，11 月 25 日至 12 月 1 日约 3,943 次](https://img.shields.io/static/v1?label=%E5%AE%98%E7%BD%91%E6%B5%8F%E8%A7%88%E9%87%8F&message=11/25%E2%80%9312/01%20%C2%B7%20%E7%BA%A6%203%2C943&color=007a78)](#浏览量口径) [![MIT 许可证](https://img.shields.io/github/license/FTShare-Lab/FtShare_fincase)](LICENSE)

**[打开在线案例库](https://etf.jtxaionline.com/?utm_source=ftshare_fincase&utm_medium=referral&utm_campaign=ftshare-ecosystem)** · [选择看板](#选择看板) · [本地运行](#运行-etf-看板) · [测试与发布](#测试与发布) · [参与贡献](#参与贡献)

## 选择看板

| 产品 | 用它观察 | 入口 |
|---|---|---|
| **ETF 成交与申赎** | 成交异动雷达、20／60日双基准、分钟成交与宽基净申赎 | [在线体验](https://etf.jtxaionline.com/etf/?utm_source=ftshare_fincase&utm_medium=referral&utm_campaign=ftshare-ecosystem#radar) · [源码与部署](cases/etf/) |
| **巴菲特持仓跟踪** | 13F 季度持仓、调仓变动及申报组合与伯克希尔股票（BRK.B）的收益比较 | [在线体验](https://etf.jtxaionline.com/cases/berkshire-13f/?utm_source=ftshare_fincase&utm_medium=referral&utm_campaign=ftshare-ecosystem) · [案例说明与界面源码](cases/berkshire-13f/) |
| **板块资金动向** | 沪深行业与概念板块的分钟净流入、成分股和交易日回放 | [在线体验](https://etf.jtxaionline.com/cases/sector-flow/?utm_source=ftshare_fincase&utm_medium=referral&utm_campaign=ftshare-ecosystem) · [数据与运行说明](cases/sector-flow/) |
| **VIX 波动与资金** | 六组 VIX 内测数据、ETF 价格与净申赎 | [在线体验](https://etf.jtxaionline.com/vix/?utm_source=ftshare_fincase&utm_medium=referral&utm_campaign=ftshare-ecosystem) · [可视化源码](cases/vix/frontend/) |
| **股指期货基差监测** | 四个股指的年化基差、期现点差与指数走势 | [在线体验](https://etf.jtxaionline.com/basis/?utm_source=ftshare_fincase&utm_medium=referral&utm_campaign=ftshare-ecosystem) · [源码与说明](cases/basis/) · 内测数据 · FtShare 数据接口即将上线，敬请期待 |
| **宽基 ETF 份额背离信号** | 62 只 ETF 的日频净申赎、资金流全景与背离信号检验 | [在线体验](https://etf.jtxaionline.com/cases/etf-divergence/?utm_source=ftshare_fincase&utm_medium=referral&utm_campaign=ftshare-ecosystem) · [数据与计算说明](cases/etf-divergence/) |
| **主播观点地图** | 当天话题级的多空人数、一致度与分歧度、热度与时段分布 | [在线体验](https://etf.jtxaionline.com/cases/kol-opinion-map/?utm_source=ftshare_fincase&utm_medium=referral&utm_campaign=ftshare-ecosystem) · [案例说明与界面源码](cases/kol-opinion-map/) |
| **筹码分布热图** | 9 只标的的日线筹码估算、历史回放和内地大小单资金流 | [在线体验](https://etf.jtxaionline.com/chips/?utm_source=ftshare_fincase&utm_medium=referral&utm_campaign=ftshare-ecosystem) · [数据与计算说明](cases/chips/) |

## v0.4.0 更新

v0.4.0 为「主播观点地图」预留了目录。后续社区 PR 提供页面、口径说明与每日展示快照。案例预览与数据验收独立于仓库发版。内网看板公开说明保留指标口径与有效日期，内部供应商、库表和字段标识仅在受限环境记录。

## v0.3.0 更新

- 巴菲特持仓热图支持 4 倍播放。时间轴上下两侧标记重要事件，持仓与季度变动明细可在卡片内连续滚动。
- 板块资金看板优先展示最近有分钟行情的交易日。当日数据到达后会自动切回，手动选中的历史日期会保留。
- ETF 成交与申赎看板可直接读取后台校验过的日频展示快照。价格和净申赎各自标注有效日期，访客打开页面只读取已发布结果。

## 盘中怎样读成交图

打开「ETF 成交与申赎」，先看异动雷达的 20 日、60 日同一时点对照，再看「盘中分钟观测」。蓝柱是 20 只核心 ETF 每分钟的合计成交额，读左轴。橙线是上证综指，读右轴。成交放大的那一分钟，指数走高还是回落，可以在同一张图上对照。

![20 只核心 ETF 分钟成交额与上证综指，2026 年 12 月 2 日正式站截图](cases/etf/docs/screenshots/minute-turnover-20261202.jpg)

按分钟统计的成交额与按日估算的净申赎各有观察日期。查看资金净流入时，以看板列出的份额、净值日期和覆盖范围为准。[数据口径](cases/etf/docs/data.md)

## 运行 ETF 看板

需要 Node.js 24+。

```sh
git clone https://github.com/FTShare-Lab/FtShare_fincase.git
cd FtShare_fincase/cases/etf
npm ci
npm run dev
```

打开 [http://127.0.0.1:8080](http://127.0.0.1:8080)。[获取 FtShare API Key](https://ftai.chat/api-keys?utm_source=ftshare_fincase&utm_medium=referral&utm_campaign=ftshare-ecosystem)，按 [部署指南](cases/etf/docs/deployment.md) 接入行情和自动更新。

ETF 看板打开即显示完整图框，数据在图内加载；支持历史对照、日期筛选、手机浏览和深浅主题。[查看功能与数据图](cases/etf/README.md)

## 项目目录

- `site/` 存放共享侧栏、贡献页和内置案例目录。
- `cases/etf/`：ETF 看板源码、示例、截图和部署说明。
- `cases/vix/` 存放 VIX 图表、交互、样式与展示口径。
- `cases/basis/` 存放股指期货基差看板与合成样例。
- `cases/etf-divergence/` 存放宽基 ETF 份额背离看板及数据核验脚本。
- `cases/sector-flow/` 存放板块看板的分钟采集、界面源码与接入说明。
- `cases/berkshire-13f/` 存放巴菲特看板的界面源码与计算口径。
- `cases/workbench/` 存放本地示例和 Agent API 实现。

ETF 项目由仓库根目录迁至 `cases/etf/`。已有部署请将项目根目录改为 `cases/etf`，构建命令与输出目录不变。

## 仓库来源

本仓库前身为 `FTShare-Lab/ftshare-dashboard-cases`。该仓库已整体并入本仓，原地址现已不可访问（返回 404），仓库不再单独维护。

- 原内容现位于 `cases/`：`etf`、`vix`、`basis`、`berkshire-13f`、`etf-divergence`、`sector-flow`、`kol-opinion-map`、`workbench`。其中 `workbench` 提供本地示例与 Agent API，不是独立看板。
- 线上入口不变：<https://etf.jtxaionline.com/>（七个看板入口见上方「选择看板」）。
- 旧仓的提交历史、issue 与 PR 未随迁；需要旧历史请向仓库维护者索取内部留档。

站点根路径直接展示 ETF 资金观测台，其他看板通过左侧案例导航切换。运行 `node scripts/build-case-library.mjs` 可以校验社区配置并生成案例目录。完整网站使用下方的 Pages 构建流程。

### 生成案例库 Pages 候选包

以下命令均从仓库根目录运行。两种构建都需要将 `VIX_STAGE_DIR` 设为已有 VIX 发布产物的目录，包含已验收的图表结果（`data/charts.json`）和公开状态文件。VIX 界面从本仓库构建。首次体验可直接按上文启动独立的 ETF 看板，无需准备 VIX 产物。

**本地演示**

首次构建在本机生成演示数据，供验证页面与打包使用。

```sh
npm --prefix cases/etf ci
DATA_MODE=demo npm --prefix cases/etf run build
FTSHARE_LOCAL_DEMO=1 node scripts/stage-case-library-pages.mjs --vix "$VIX_STAGE_DIR"
```

**正式构建**

使用经核验的 FtShare 实际数据。先导出环境变量 `FTSHARE_SEED_FILE`、`FTSHARE_DIVERGENCE_SNAPSHOT` 和 `FTSHARE_BASIS_PROJECTION`，依次指向从归档恢复的 ETF 快照（JSON）、ETF 背离行情投影和基差图表数据。板块看板使用仓库内的绘图与交互代码。请为这些输入和 `VIX_STAGE_DIR` 使用绝对路径。

```sh
npm --prefix cases/etf ci
DATA_MODE=live ENABLE_RADAR=1 npm --prefix cases/etf run build
FTSHARE_LOCAL_DEMO=0 node scripts/stage-case-library-pages.mjs --vix "$VIX_STAGE_DIR"
```

构建命令返回新生成的 `dist/case-library-pages-*` 目录。正式案例由 `site/cases.json` 登记，目录接口为 `/api/cases`。Agent API 入口为 `/api`。提交案例通过 GitHub Fork 和 PR 完成。

## 测试与发布

维护者日常改动统一提交到 [test 分支](https://github.com/FTShare-Lab/FtShare_fincase/tree/test)，推送后自动运行检查。准备发布时，从 `test` 向 `main` 提交 PR，检查通过后以合并提交（Create a merge commit）合入，再将 `test` 快进到 `main`，继续复用。

`main` 保存正式版源码。合并 PR 后，新页面和代码仍需在本机预览验收。维护者单独批准该预览版本后，正式站才采用它。FtShare 日频数据在本机自动采集和归档。内网数据按授权导入，在本机记录来源和交易日。ETF 成交与申赎的授权采集任务在快照通过校验后自动同步，再从正式站读回核对；失败会重试。各看板按自己的数据来源和出数时间更新。行情日期和覆盖范围以各看板标注为准。

## 参与贡献

欢迎外部用户改进文档、修复问题、完善图表或贡献新的金融应用案例。**不需要加入组织，也不需要原仓库写权限**：

1. 登录 GitHub，在本仓库右上角点击 **Fork**，创建自己的副本。
2. 在自己的 Fork 中创建分支，修改后运行对应检查。
3. 点击 **Contribute → Open pull request**，向 `FTShare-Lab/FtShare_fincase` 的 `test` 提交 PR。
4. 说明改动目的、测试结果；界面改动附截图，等待维护者审核。

PR 是合并建议，提交后不会直接修改主分支或正式网站。修正文档也可以直接在自己的 Fork 网页中编辑，不必先配置数据服务。

[完整贡献流程与命令示例](CONTRIBUTING.md) · [ETF 开发要求](cases/etf/CONTRIBUTING.md) · [报告问题或提出建议](https://github.com/FTShare-Lab/FtShare_fincase/issues)

## 浏览量口径

Cloudflare Web Analytics 估算，2026 年 11 月 25 日至 12 月 1 日（北京时间），案例库正式域名 `etf.jtxaionline.com` 共记录约 **3,943 次页面浏览**。同一人多次打开页面可分别计数。顶部徽章展示这七个完整自然日的统计快照。

## FtShare 数据服务

FtShare 为 AI Agent、量化研究和金融应用提供数据服务，支持 [Python SDK](https://github.com/FTShare-Lab/FTShare-python-sdk?utm_source=ftshare_fincase&utm_medium=referral&utm_campaign=ftshare-ecosystem)、[MCP](https://github.com/FTShare-Lab/FTShare-MCP?utm_source=ftshare_fincase&utm_medium=referral&utm_campaign=ftshare-ecosystem) 和 [Skill](https://github.com/FTShare-Lab/FTShare-skill?utm_source=ftshare_fincase&utm_medium=referral&utm_campaign=ftshare-ecosystem)。

[了解 FtShare](https://ftai.chat/?utm_source=ftshare_fincase&utm_medium=referral&utm_campaign=ftshare-ecosystem) · [贡献指南](CONTRIBUTING.md) · [安全反馈](SECURITY.md) · [MIT](LICENSE) · [第三方许可](cases/etf/THIRD_PARTY_NOTICES.md)
