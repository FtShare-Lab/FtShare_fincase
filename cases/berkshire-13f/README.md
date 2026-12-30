# 巴菲特持仓跟踪

伯克希尔每季向美国证监会披露 13F 持仓。选择一个季度，可以回看前十五大持仓、集中度及增减持，并比较这组股票与伯克希尔 B 类普通股（BRK.B）的收益。[打开看板](https://etf.jtxaionline.com/cases/berkshire-13f/?utm_source=ftshare_fincase&utm_medium=referral&utm_campaign=ftshare-ecosystem) · [查阅原始披露](https://www.sec.gov/edgar/browse/?CIK=1067983&owner=exclude)

## 数据口径

本页使用已验收的持仓与行情快照。FtShare 已提供[美股日行情](https://ftai.chat/ftshare-gateway/doc/p/q4fuvuxi?utm_source=ftshare_fincase&utm_medium=referral&utm_campaign=ftshare-ecosystem)，可查询个股日线价格。组合收益按上季末的申报市值加权估算，缺少期初价格的持仓剔除后重新分配权重。两条收益曲线均不含分红。调仓金额按季末持股数的变化估算。

## 界面源码

[前端](frontend/)包含季度切换、持仓热图和播放。持仓与变动明细在卡片内滚动，接近底部时加载下一批记录。仓库的案例库构建会生成这个页面。页面通过同源服务读取所选季度的展示结果。授权部署通过只读缓存提供季度视图，时间轴事件可随季度目录提供。未连接服务时，页面显示数据暂不可用。

头像取自美国国际贸易管理局的公开影像。[图片出处](https://commons.wikimedia.org/wiki/File:Warren_Buffett_at_the_2015_SelectUSA_Investment_Summit.jpg)
