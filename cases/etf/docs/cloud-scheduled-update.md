# 盘中共享缓存与本机日度归档

项目目录为 `cases/etf`，下方命令在该目录执行。托管平台的项目根目录同样设为 `cases/etf`。

盘中分钟行情由 Cloudflare Worker 统一采集并写入共享 KV。日频行情由本机定时任务采集和归档。网页读取已发布的数据。

## 更新周期

| 任务 | 北京时间 | 内容 |
|---|---|---|
| 盘中后台 | 交易日09:30—11:30、13:00—15:02，每分钟 | 统一采集20只ETF与指数行情；收盘后多取两分钟 |
| 网页轮询 | 盘中60秒，非交易时段300秒 | 读取已发布缓存并更新图表、雷达；新打开页面首轮60秒 |
| 日度归档 | 每天08:00、12:30、18:00 | 采集近期重叠窗口、合并历史、校验并写入本机归档 |

本机任务需要用户已登录、设备唤醒并联网。实际归属日取决于份额和净值是否已可用。日度净申赎按独立归属日发布。页面选中时点回放时保留所选时点，点击“跟随最新快照”恢复最新观察。

## 盘中采集与凭据

1. 在Cloudflare账号创建专用KV。
2. 复制`config/intraday-worker.example.jsonc`为忽略的本地配置，填写自己的采集Worker名称和KV编号；配置路径变化时同步调整`main`相对路径。
3. 将同一个KV以`FTSHARE_CACHE`绑定到采集Worker，以及网页Pages的production／preview或网页Worker。
4. **只在采集Worker配置`FTSHARE_API_KEY` Secret**。网页Pages／Worker不需要该访问凭据。
5. 发布采集Worker，确认定时任务、行情日期与缓存覆盖数正确。

示例命令中的配置路径应替换为自己的文件；Secret由交互输入，不写入命令参数：

```sh
npx wrangler secret put FTSHARE_API_KEY --config config/intraday-worker.local.jsonc
npx wrangler deploy --config config/intraday-worker.local.jsonc
```

本地配置应放在Git忽略路径，或加入本地排除列表，不提交实际账号身份。示例Cron为UTC `* 1-3,5-7 * * MON-FRI`，程序再依据北京时间和交易日历筛选；午休、周末和节假日不采集。`VALIDATION_UNTIL`只用于限时验收，常规部署不设置。定时表达式见[Cloudflare Cron Triggers](https://developers.cloudflare.com/workers/configuration/cron-triggers/)。

采集器没有HTTP更新入口，示例中`workers_dev=false`且不绑定公开路由。`live:snapshot`保存最近成功行情，另缓存交易日历和前收盘。缺失分钟优先保留同日先前完整记录；上游失败或限速时保留旧成功结果和错误状态。

## 网页读取

`/api/live`只读共享KV；KV不可用时可回退构建内的`live_snapshot`，没有成功缓存则显示等待。浏览器和边缘缓存减少重复读取，刷新参数不改变采集策略。

- `/api/board`：已发布历史及日度资金快照。
- `/api/live`：共享分钟行情；雷达复用此响应，不单独查询供应商。
- `/api/history`、`/api/cumulative`：已有历史，不触发补采。
- `/api/daily`：live模式返回410；网页不能启动日度采集。
- 修改阈值、回放时点、多人访问均不启动FtShare请求。

后台统一采集仍使用数据额度，KV和托管平台另有自身额度。KV传播具有延迟，以页面标注的实际行情时点为准。

## 日度归档与恢复

日频任务在本机读取 FtShare 访问凭据，校验日期、覆盖范围和分类合计，再保存压缩快照和 SHA-256 清单。恢复时先核对清单和数据结构，再构建本机预览。采集失败时保留最近一次通过校验的归档。收到内网导出后，记录接口或数据来源与交易日，原文件留在本机。

部署独立 ETF 看板时，可按 [Mac 配置](macmini.md) 导入获授权的快照并配置后台采集。官方案例的本机验收、公开源码合并和正式站发布分别进行。日频采集成功不会自动发布新页面。

[Pages 部署](cloudflare-pages.md) · [雷达规则](radar-preview.md)
