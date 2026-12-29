# FtShare 金融案例灵感库

<a id="cases" name="cases"></a>

<div align="center">

| 案例导航 | 效果图 | HTML |
| :---: | :---: | :---: |
| [01 · 宽基 ETF 盘中异动雷达](#etf-intraday-radar) | [查看大图](./etf-intraday-radar/preview.jpg) | [打开 HTML](./etf-intraday-radar/index.html) |
| [02 · 贵州茅台筹码分布热图](#maotai-chip-density) | [查看大图](./maotai-chip-density/preview.jpg) | [打开 HTML](./maotai-chip-density/index.html) |
| [03 · A 股行业资金轮动热力图](#sector-rotation) | [查看大图](./sector-rotation/preview.jpg) | [打开 HTML](./sector-rotation/index.html) |

</div>

<a id="etf-intraday-radar" name="etf-intraday-radar"></a>

## [01 · 宽基 ETF 盘中异动雷达](./etf-intraday-radar/)

### WorkBuddy 提示词

```text
用 FtShare 连接器帮我做一个宽基 ETF 盘中异动雷达，分析沪深300、上证50、中证500、创业板和科创50这五只代表性 ETF。
对比今天和过去5个交易日相同时刻的累计成交额，看看哪些 ETF 明显放量或缩量，结合涨跌幅分析量价关系，找出盘中成交最活跃的品种和异动开始的时间。
生成一个美观的交互式 HTML 看板，包含放量倍数排行榜、分钟成交对比曲线和量价分布图。支持点击切换 ETF、拖动时间轴和动态回放，让我直观看到全天成交热点的变化。
使用真实分钟行情，非交易日取最近一个交易日。生成后直接打开给我看。
```

本次使用 WorkBuddy、DeepSeek-V4.1-Flash 和 FtShare MCP。实际耗时23分20秒。

**[打开单文件 HTML](./etf-intraday-radar/index.html)**

[![宽基 ETF 盘中异动雷达 · 11:02 回放](./etf-intraday-radar/preview.jpg)](./etf-intraday-radar/preview.jpg)

[↑ 返回目录](#cases)

<a id="maotai-chip-density" name="maotai-chip-density"></a>

## [02 · 贵州茅台筹码分布热图](./maotai-chip-density/)

### WorkBuddy 提示词

```text
贵州茅台最近的成交密集区在往上移还是往下移？用 FtShare 取最近 250 个已收盘交易日的未复权日线，比较最新和 20 个交易日前的筹码峰，看看股价在峰值上方还是下方。
把全期价格范围等分 80 档，每天以高、低、收盘价的均值为中心，按高斯权重分配成交量，标准差取半个高低价差与档宽中的较大值。每天保留昨天各档的 98%，最大档中心就是筹码峰。
做成一张能拖动回放的紫色热图，叠加 K 线，右边同步显示所选日分布、峰值和平均成本。标明这是日线估算，除权可能影响结果。只用真实数据，生成并打开一个手机也能看的离线单文件 HTML。
```

本次使用 WorkBuddy、DeepSeek-V4.1-Flash 和 FtShare MCP。实际耗时22分24秒。

**[打开单文件 HTML](./maotai-chip-density/index.html)**

[![贵州茅台筹码分布热图 · 2026 年 12 月 29 日](./maotai-chip-density/preview.jpg)](./maotai-chip-density/preview.jpg)

[↑ 返回目录](#cases)

<a id="sector-rotation" name="sector-rotation"></a>

## [03 · A 股行业资金轮动热力图](./sector-rotation/)

### WorkBuddy 提示词

```text
最近 10 个交易日，A 股主力资金在往哪些行业轮动？用 FtShare 连接器查最近 10 个已收盘交易日的行业板块主力净流入，取全分页，排除概念和地域板块。金额用亿元，缺数留空，标明日期和覆盖范围。
做一张适合录屏的交互热力图，红色净流入、绿色净流出。支持逐日播放、暂停和拖动时间轴，联动显示当日净流入、净流出各前五名。点击行业看截至当天的净额走势和连续净流入天数，回放时隐藏后续数据。
只用真实数据，生成并打开一个手机也能看的离线单文件 HTML，不用 CDN。
```

本次使用 WorkBuddy、DeepSeek-V4.1-Flash 和 FtShare MCP。实际耗时17分22秒。

**[打开单文件 HTML](./sector-rotation/index.html)**

[![A 股行业资金轮动热力图 · 2026 年 12 月 29 日](./sector-rotation/preview.jpg)](./sector-rotation/preview.jpg)

[↑ 返回目录](#cases)
