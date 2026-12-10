# 筹码分布热图

本地审核入口为 `/chips/`。按 FtShare 日线估算沪深300ETF、上证50ETF、中证500ETF、创业板ETF、科创50ETF、贵州茅台、中芯国际、英伟达及腾讯控股的成交密度。模型使用 80 个等宽价档，每根日线保留 98% 历史权重。区间为 P10 至 P90，集中度为两端之差除以两端之和。分单净流入独立展示，覆盖五只 ETF 和两只 A 股。

在仓库根目录运行以下命令。构建与算法测试可离线运行。采集使用维护者自行配置的 `FTSHARE_API_KEY` 或 `FTSHARE_API_KEY_FILE`，复用仓库的 FtShare 客户端。

```sh
node --test cases/chips/scripts/*.test.mjs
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

单独更新时，在采集命令后追加上表文件名。初次生成分单文件前先准备两份内地行情。各市场以实际返回的完整交易日为准。系统调度入口为 `node cases/chips/scripts/scheduled-update.mjs`。当前 Mac 由登录用户的 launchd 直接调用。北京时间周一至周五 17:30 更新内地日线和分单，18:30 更新港股，21:30 补查缺失文件。周二至周六 07:30 更新美股，09:30 补查。程序按时段记录进度，登录或唤醒后可补查最近到期的时段。

成交量按 ETF 份数、股票股数展示。分单读数与图轴统一使用万元，某个交易日缺数时显示暂无。各市场按当地时间 17:00 确定可查询的最近收盘日期上限，以接口实际返回日期为准。已有完整快照时，新一轮查询复核最近五根日线；只有发现重叠日期的行情修订才回补整段历史。

本机采集任务可选同步到 Cloudflare 的筹码测试分支。运行目录的 `.local/review-publish.json` 指定 Wrangler 的 JavaScript 入口（`wrangler` 字段），`.local/review-assets/` 保存已验收的页面与导航资源。任务核对归档摘要和历史日期，只投影九只标的的日线及七只标的的分单。远端内容一致时跳过部署，发布后从测试域名逐文件校验。

测试站代码从干净的 `test` 提交构建。构建时将完整提交 SHA 传给 `CHIPS_REVIEW_REVISION`，页面会记录为 `ftshare-source-revision`，可与测试站实际资源一起核对。

### ETF 日线共享归档（测试环境）

测试运行目录的 `.local/shared-etf-daily.json` 配置共享归档的绝对路径 `path` 和历史起始日 `from`。筹码定时任务从 FtShare 批量取得 20 只核心 ETF 的未复权日线，将开高低收、成交量和成交额校验后原子写入同一份归档。筹码快照读取其中 5 只并沿用原有历史起点；同一交易日已采集时直接复用。归档留在受限目录。

ETF 看板的测试采集可设置 `FTSHARE_ETF_DAILY_ARCHIVE` 指向同一归档，用同一批数据计算成交额。该变量只配置在独立测试进程；正式采集例程继续使用原配置。共享归档落后时保留上一份有效快照，不补零。大小单、分钟行情和申赎数据各自按原口径更新。

### 正式站发布

从当前正式 Pages 部署对应的已验收副本开始，使用 `node cases/chips/scripts/stage-live.mjs <站点副本> <筹码运行目录> <提交 SHA>` 加入筹码页面、归档校验后的五份数据和导航入口。完成验收后按现有正式站发布流程部署该副本。
