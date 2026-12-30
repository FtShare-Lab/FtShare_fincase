# FtShare 股指期货基差监测

数据来自 FtShare。历史图表沿用已发布的数值。当前接口为[股指期货与指数深度行情](https://ftai.chat/ftshare-gateway/doc/p/7am2phuz?utm_source=ftshare_fincase&utm_medium=referral&utm_campaign=ftshare-ecosystem)，覆盖 IF、IH、IC、IM，自 2026-10-30 起提供行情。

每个交易日取各合约当天最后一份快照，再选成交量最大的合约，同量取近月。指数点位取正式点位，期现点差取合约基差，年化基差取含分红调整的百分比。两日变化比较两个交易日前的年化基差，单位为百分点。缺值留空。历史月度保留每月最后一个交易日。

在有 FtShare 访问权限的环境设置 `FTSHARE_API_KEY` 或 `FTSHARE_API_KEY_FILE`。以下命令分别生成构建用图表投影和指定交易日的核对文件。生成全量图表时，将 `FTSHARE_BASIS_HISTORY` 指向已验收的历史图表投影。月度保留全历史，日度滚动保留 252 个交易日。两日变化在新序列的前两个交易日留空。输出目录须已存在。

```sh
node cases/basis/collect.mjs projection /path/to/basis-projection.json
node cases/basis/collect.mjs daily /path/to/basis.json YYYY-MM-DD
```

将 `FTSHARE_BASIS_PROJECTION` 指向图表投影，然后按案例库构建流程预览。看板的日更由 Cloudflare 后台采集器执行。它在北京时间工作日 16:10 读取 FtShare 收盘数据，四个品种齐备后按交易日写入 D1，同日重复执行会跳过。上游延迟时，晚间每半小时复查，长时间中断后按日期补传。日文件用于离线核对。
