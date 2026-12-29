# FtShare FinCases · 金融应用案例集

用九个开源看板跟踪市场。盘中找成交异动和资金流向，盘后对照 ETF 净申赎与价格，跨季度追踪伯克希尔调仓。

[![main 自动检查](https://github.com/FTShare-Lab/FtShare_fincase/actions/workflows/ci.yml/badge.svg?branch=main&event=push)](https://github.com/FTShare-Lab/FtShare_fincase/actions/workflows/ci.yml?query=branch%3Amain) [![最新发布版本](https://img.shields.io/github/v/release/FTShare-Lab/FtShare_fincase?label=Release)](https://github.com/FTShare-Lab/FtShare_fincase/releases/latest) [![MIT 许可证](https://img.shields.io/github/license/FTShare-Lab/FtShare_fincase)](LICENSE)

**[打开在线案例库](https://etf.jtxaionline.com/?utm_source=ftshare_fincase&utm_medium=referral&utm_campaign=ftshare-ecosystem)** · [本地运行](#本地运行-etf-看板) · [正式站数据更新](#正式站数据更新) · [参与贡献](#参与贡献)

## 选择看板

| 看板 | 可以做什么 | 入口 |
|---|---|---|
| **ETF 成交与申赎** | 用近 20 日和 60 日的同一时点作对照，找盘中成交异动，回看宽基 ETF 净申赎 | [在线体验](https://etf.jtxaionline.com/etf/?utm_source=ftshare_fincase&utm_medium=referral&utm_campaign=ftshare-ecosystem#radar) · [源码与部署](cases/etf/) |
| **巴菲特持仓跟踪** | 回放 13F 季度调仓，比较申报组合与伯克希尔 B 股的长期收益 | [在线体验](https://etf.jtxaionline.com/cases/berkshire-13f/?utm_source=ftshare_fincase&utm_medium=referral&utm_campaign=ftshare-ecosystem) · [案例说明与界面源码](cases/berkshire-13f/) |
| **板块资金动向** | 追踪行业和概念板块的分钟资金流，回放排名变化并查看成分股 | [在线体验](https://etf.jtxaionline.com/cases/sector-flow/?utm_source=ftshare_fincase&utm_medium=referral&utm_campaign=ftshare-ecosystem) · [数据与运行说明](cases/sector-flow/) |
| **VIX 波动与资金** | 对照六组隐含波动率、ETF 价格与净申赎（内测） | [在线体验](https://etf.jtxaionline.com/vix/?utm_source=ftshare_fincase&utm_medium=referral&utm_campaign=ftshare-ecosystem) · [可视化源码](cases/vix/frontend/) |
| **股指期货基差监测** | 比较四个股指的期现价差、年化基差和指数走势（内测） | [在线体验](https://etf.jtxaionline.com/basis/?utm_source=ftshare_fincase&utm_medium=referral&utm_campaign=ftshare-ecosystem) · [源码与说明](cases/basis/) |
| **宽基 ETF 份额背离信号** | 对照 62 只 ETF 的资金流与指数走势，回看背离信号后的表现 | [在线体验](https://etf.jtxaionline.com/cases/etf-divergence/?utm_source=ftshare_fincase&utm_medium=referral&utm_campaign=ftshare-ecosystem) · [数据与计算说明](cases/etf-divergence/) |
| **主播观点地图** | 看当天哪些话题最热，哪些话题多空分歧最大，并切换日期回看 | [在线体验](https://etf.jtxaionline.com/cases/kol-opinion-map/?utm_source=ftshare_fincase&utm_medium=referral&utm_campaign=ftshare-ecosystem) · [案例说明与界面源码](cases/kol-opinion-map/) |
| **筹码分布热图** | 回放 9 只标的的估算成交密集价位，对照内地标的的大小单净流入 | [在线体验](https://etf.jtxaionline.com/chips/?utm_source=ftshare_fincase&utm_medium=referral&utm_campaign=ftshare-ecosystem) · [数据与计算说明](cases/chips/) |
| **K 线形态雷达** | 在 15 分钟 K 线上核对形态和原图，按股票代码或简称查找近三个交易日的标注 | [在线体验](https://etf.jtxaionline.com/cases/kline-radar/?utm_source=ftshare_fincase&utm_medium=referral&utm_campaign=ftshare-ecosystem) · [源码与运行说明](cases/kline-radar/) |

## 看板演示

### ETF 成交与申赎 · 历史资金

[![宽基 ETF 日度净流入与累计走势](docs/media/etf-historical-flows.png)](https://etf.jtxaionline.com/etf/?utm_source=ftshare_fincase&utm_medium=referral&utm_campaign=ftshare-ecosystem#part3)

### 板块资金动向 · 盘中回放

[![板块资金动向回放，查看分时走势和板块排名变化](docs/media/sector-flow-replay.gif)](https://etf.jtxaionline.com/cases/sector-flow/?utm_source=ftshare_fincase&utm_medium=referral&utm_campaign=ftshare-ecosystem)

<a id="运行-etf-看板"></a>

## 本地运行 ETF 看板

使用 Node.js 24+ 启动演示。

```sh
git clone https://github.com/FTShare-Lab/FtShare_fincase.git
cd FtShare_fincase/cases/etf
npm ci
DATA_MODE=demo npm run dev
```

打开 [http://127.0.0.1:8080](http://127.0.0.1:8080)。[获取 FtShare API Key](https://ftai.chat/api-keys?utm_source=ftshare_fincase&utm_medium=referral&utm_campaign=ftshare-ecosystem)，按[自托管指南](cases/etf/docs/deployment.md)接入行情。

## 正式站数据更新

- **ETF 成交与申赎** · Cloudflare 盘中每分钟采集，日频每两小时检查。日线齐了先发，净申赎等份额和净值齐了再发。 [核对数据日期](https://etf.jtxaionline.com/api/health?utm_source=ftshare_fincase&utm_medium=referral&utm_campaign=ftshare-ecosystem)
- **主播观点地图** · 社区快照合入官方 `test` 或 `main` 后，由 GitHub Actions 校验发布。 [查看发布记录](https://etf.jtxaionline.com/api/community/kol-publication?utm_source=ftshare_fincase&utm_medium=referral&utm_campaign=ftshare-ecosystem)
- **K 线形态雷达** · 收盘后更新。页面读取已保存的形态、K 线和原图，搜索与跨日跳转不会触发采集。

## 测试与发布

`test` 集成改动并运行 CI，`main` 保存正式版源码。 [维护流程](CONTRIBUTING.md#官方仓库的维护流程)

<a id="生成案例库-pages-候选包"></a>

<details>
<summary>构建案例库 Pages 候选包</summary>

从仓库根目录运行。将 `VIX_STAGE_DIR` 指向包含 `data/charts.json` 和公开状态文件的 VIX 发布目录。

**本地演示**

```sh
npm --prefix cases/etf ci
DATA_MODE=demo npm --prefix cases/etf run build
FTSHARE_LOCAL_DEMO=1 node scripts/stage-case-library-pages.mjs --vix "$VIX_STAGE_DIR"
```

**正式构建**

使用已验收的数据。将 `FTSHARE_SEED_FILE`、`FTSHARE_DIVERGENCE_SNAPSHOT` 和 `FTSHARE_BASIS_PROJECTION` 分别指向 ETF 快照、背离行情投影和基差图表数据。构建输入使用绝对路径。

```sh
npm --prefix cases/etf ci
DATA_MODE=live ENABLE_RADAR=1 npm --prefix cases/etf run build
FTSHARE_LOCAL_DEMO=0 node scripts/stage-case-library-pages.mjs --vix "$VIX_STAGE_DIR"
```

产物写入 `dist/case-library-pages-*`。筹码分布按[发布说明](cases/chips/README.md#正式站发布)加入快照。

</details>

## 参与贡献

欢迎改文档、优化图表或新增案例。Fork 后向 `test` 提交 PR，附改动说明与验证结果。

[贡献指南](CONTRIBUTING.md) · [提交问题或建议](https://github.com/FtShare-Lab/FtShare_fincase/issues)

## FtShare 数据服务

用 FtShare 数据构建自己的研究工具。 [Python SDK](https://github.com/FTShare-Lab/FTShare-python-sdk?utm_source=ftshare_fincase&utm_medium=referral&utm_campaign=ftshare-ecosystem) · [MCP](https://github.com/FTShare-Lab/FTShare-MCP?utm_source=ftshare_fincase&utm_medium=referral&utm_campaign=ftshare-ecosystem) · [Skill](https://github.com/FTShare-Lab/FTShare-skill?utm_source=ftshare_fincase&utm_medium=referral&utm_campaign=ftshare-ecosystem)

[了解 FtShare](https://ftai.chat/?utm_source=ftshare_fincase&utm_medium=referral&utm_campaign=ftshare-ecosystem) · [安全反馈](SECURITY.md) · [MIT](LICENSE) · [第三方许可](cases/etf/THIRD_PARTY_NOTICES.md)
