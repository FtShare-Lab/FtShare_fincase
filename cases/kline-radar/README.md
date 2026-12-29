# K 线形态雷达

作者 · FtShare

按股票代码或简称查找 A 股形态标注。默认展示最近三个有数据的交易日。当前日期搜不到时，页面会列出有匹配标注的其他日期。点击日期保留搜索词并清除筛选条件。若当日有标注但被筛选排除，页面会提示哪些条件正在生效。未能读取的日期会单独提示。

[在线体验](https://etf.jtxaionline.com/cases/kline-radar/?utm_source=ftshare_fincase&utm_medium=referral&utm_campaign=ftshare-ecosystem) · [获取 FtShare API Key](https://ftai.chat/api-keys?utm_source=ftshare_fincase&utm_medium=referral&utm_campaign=ftshare-ecosystem)

## 本地运行

使用 Node.js 24 或以上版本，从仓库根目录执行。只运行预览无需配置凭据。首次打开且尚未采集时，页面会提示缺少快照。

```sh
node cases/kline-radar/server.mjs
```

访问 [本机预览](http://127.0.0.1:8832/cases/kline-radar/)。端口由环境变量 `PORT` 指定。预览只监听本机回环地址，搜索、切换日期和查看图表均读取已保存的展示数据。

## 按需采集

在单独的终端为采集进程设置环境变量 `FTSHARE_API_KEY`，确保账户具备对应的数据权限。将下列日期和股票代码替换为需要查看的交易日和标的。采集结束后重启预览。

```sh
node cases/kline-radar/collect.mjs 2026-12-28 603799
node cases/kline-radar/collect.mjs 2026-12-29 002249 002906
```

每个日期保存一份全日形态列表，仅为指定且有标注的股票下载 15 分钟行情和原图。重复执行会复用已保存的列表、图表和图片。可用 `--all` 替代股票代码，逐只获取当日有标注的股票，可能消耗较多请求额度。列表为空、分页不完整时不生成新快照。输出保存在 Git 忽略的 `.local/kline-radar/display/`，不会随案例库构建发布。

自托管时，前端使用同源只读接口 `/api/kline-radar/snapshot`、`/api/kline-radar/candles` 和 `/api/kline-radar/annotation`。请求与返回结构可参照 [本地服务](server.mjs)。静态构建只复制网页资源，独立部署还需提供这些接口。

## 读图说明

按北京时间交易日统计，一只股票可以有多条标注。方向、状态和置信度来自 FtShare。置信度反映形态识别的把握，不代表涨跌概率。未采集图表的股票仍可查看标注。后续涨跌只使用有收盘行情的日期，缺数留空。

图表使用不复权的 15 分钟 K 线。默认视图从标注图匹配蜡烛的位置、时间和价格，只显示可以核对的点。原图可能包含多个形态，无法唯一匹配的点会跳过。点击编号可查看原图局部。聚焦和全景模式提供均线、点间连线和颈线参考。
