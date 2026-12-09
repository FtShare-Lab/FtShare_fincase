# 筹码分布热图

本地审核入口为 `/chips/`。按 FtShare 日线估算沪深300ETF、上证50ETF、中证500ETF、创业板ETF、科创50ETF、贵州茅台、中芯国际、英伟达及腾讯控股的成交密度。模型使用 80 个等宽价档，每根日线保留 98% 历史权重。区间为 P10 至 P90，集中度为两端之差除以两端之和。分单净流入独立展示，覆盖五只 ETF 和两只 A 股。

在仓库根目录运行以下命令。构建与算法测试可离线运行。采集使用维护者自行配置的 `FTSHARE_API_KEY` 或 `FTSHARE_API_KEY_FILE`，复用仓库的 FtShare 客户端。

```sh
node --test cases/chips/scripts/engine.test.mjs
node cases/chips/scripts/build-preview.mjs
node cases/chips/scripts/extend-history.mjs
python3 -m http.server 8859 --bind 127.0.0.1 --directory cases/chips/.local/preview
```

打开 [本地预览](http://127.0.0.1:8859/chips/)。已有授权快照时，可直接把下表的五份文件放入 `cases/chips/.local/preview/chips/`，跳过采集。采集器将带摘要的归档写入同级预览目录之外的 `cases/chips/.local/archive/`。两处均由 Git 忽略。

| 文件 | FtShare 接口 | 口径 |
|---|---|---|
| snapshot.json | ft_v2_etf_candlesticks_batch | 内地 ETF，未复权 |
| a-example.json | ft_v2_stock_candlesticks_batch | 沪深个股，未复权 |
| hk-example.json | ft_v2_hk_hk_candlesticks | 腾讯控股，未复权 |
| us-example.json | ft_v1_eastmoney_us_stock_daily_ohlc | 英伟达，前复权 |
| order-flow.json | ft_v1_eastmoney_etf_flow、ft_v1_eastmoney_stock_flow | 大单、小单每日净流入，单位为人民币元 |

单独更新时，在采集命令后追加上表文件名。初次生成分单文件前先准备两份内地行情。各市场以实际返回的完整交易日为准。日更时间由运行环境调度，测试分支只提供手动执行入口。
