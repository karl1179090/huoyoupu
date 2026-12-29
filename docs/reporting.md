# 统一报表与快照

接口实现位于 `apps/api/src/modules/reporting`，报表迁移为 `006_reporting.sql` 和 `020_reporting_coverage.sql`。`registerReporting(app,deps,options)` 由应用入口统一注册，所有请求每次复核管理员；查询POST校验Cookie、Origin和CSRF，不写业务账、不要求业务幂等键。

`queryReport(pool,actorId,input,options)` 是打印/AI可复用的统一查询入口；`getReportRun`、`getReportSources`只读取原快照，永远不重新统计。options默认为30日保留期、单来源集合100000条、每条SQL15秒；超来源数422 UNSUPPORTED_QUERY，SQL超时503 QUERY_TIMEOUT，过期410 SNAPSHOT_EXPIRED。返回快照不会自动替换为新结果。保留期控制读取有效性，当前迁移保留不可变历史行，清理归运维归档策略，不提供业务删除接口。

## 时间与查询

业务时区始终Asia/Shanghai，Intl解析墙上时钟，不依赖主机TZ。期间左闭右开；本月同期默认从上海月初至查询时刻，上月映射相同日时，短月截至其完整月末。自然月区间必须为上海月初至紧接的下月月初，拒绝多个月对比单个月；自定义比较必须给完整本期和基期。结果同时保留实际区间、未完结标记、当前视图asOf。normalizedQuery为可重放的显式custom区间；刚到月初时可出现零长度同期区间，结果为零而不产生未来数据。

分组与过滤严格按规划白名单，未支持参数不忽略。实体ID去重、转小写、排序；显式空ID数组表示无匹配，不等同省略过滤。quantityBasis只在客户商品比较中接受，缺省ordered；其他类型不填无意义默认值。余额/库存只接受pointAsOf，默认当前且不能未来；发生额类型只接受period。

## 指标

- 正式销售按sales_orders固定confirmed_at归期，只采用confirmed订单current_revision_id的revision_lines。金额累加持久化net_amount/cost_amount，含已分摊整单优惠和抹零，不按显示单价重估。return_history行仍是原销售的一部分，不能再扣returned计数；订单数量按order_id去重。
- 正式原单退货按sales_returns.confirmed_at独立进入期间，只有confirmed信用，absorbed_by_void和作废订单排除。返库不再扣销售。商品仓库来自source_revision_line_id；客户按订单当前customer_id归属，与资金重分类一致，原客户确认事实不覆盖。
- grossSalesAmount为优惠后的有效销售额，returnAmount为本期退货信用，netSalesAmount为两者之差。可计算范围内的毛利等于净销售额减销售成本、加原成本信用。盘点和报损损益单独列示。
- 客户商品比较按两期组合并集，基础单位整数分别展示下单、退货、净量。不同商品从不混成一种数量。只按product时客户为null；基期数量非正时百分比为null，零基期正本期为new，其他非正基期为no_baseline。百分比用整数有理数四舍五入至两位，不使用浮点金额。
- 当前客户现金只取active cash_events，按实际occurred_at，登记时间另列；核销与历史余额抵扣不新增现金。销售按商品或仓库筛选时收退款列为null，避免机械分摊。
- 截止库存累计stock_movements.recorded_at<=pointAsOf，不能用补录received_at让历史库存倒生。批次组另显示实际入库和登记时间；汇总组批次及其时间为null。
- 库存损益逐笔按effective_at。API金额非负，以kind区分收益/损失/冲回。底层已有两种signed来源习惯：盘盈正、盘亏负；退货不返库费用正、恢复负。需要净收益时必须按kind归一（gain/loss_reversal正，stocktake_loss/return_loss负），不得直接全表sum金额当净收益。
- 客户余额按当前已知ledger的effective_at<=pointAsOf净和；正数为应收、负数为信用。历史unallocated为同业务截止负receipt/opening来源，排除同截止已冲正来源，再减截至该时点已登记核销；核销无业务日期，使用recorded_at。这是当前账视图的业务截止和已登记核销组合，不声称还原当时尚未知的补录事实；asOf明确当前视图时间。version为纳入该截止分录数+1。

## 快照与来源

一次REPEATABLE READ事务读取全部来源、计算结果、保存rows及source manifest；数据变化不会污染后续页。来源带实体ID、当时版本、登记时间及可用API跳转；订单商业版本自身不可变。batch来源跳转至按商品仓过滤的批次列表并带ID锚点，损益跳转至原盘点/退货单，ledger跳转至原客户分录列表。结果保存当时数量金额及名称，不拿当前实体重新组装旧行。

游标绑定快照ID与rows/sources视图，禁止跨结果或跨视图使用；limit可更改但不改变原排序/数据。sourceWatermark是排序来源清单与结果行的SHA256，来源枚举去重；每页沿用同一ID、asOf和watermark。表触发器拒绝覆盖或删除旧快照。

## 跨切换日口径

历史交易取自导入的来源单据。正式交易和切换后的旧单退货各按发生期入账。原单明细即使相同也各算一行，单数和来源按单据身份去重。普通留档、期初余额、核销及释放不增加销售、采购或现金。历史来源可按 `source / batchId / originalNo / businessDate` 及独立 ID 查回。原名称缺失时，报表优先显示已核实的档案编码。未映射项显示原单号，保留原凭据空值。

只有日期的旧单按上海业务日归期。若该日有已核准的切换时点，旧系统的有效范围截至切换时刻。查询只覆盖其中部分时段时，保留来源并从该期间的统计中排除这些行，返回 `coverage.historyGaps=true` 和 `impreciseDateLines`。例如旧单只记了 12 月 31 日，分别查上午和下午都不能把整张单算入，查询全天才计入一次。本期和基期分别判断，覆盖不全时不计算可比涨跌、不进下降筛选。历史客户资金、供应商资金和库存流水存在 `businessDate` 时，只显示该日期。`at` 或 `occurredAt` 只是排序用的日界，不能当作真实发生时刻。

- `coverage.legacyIntervals` 给出各来源和批次的覆盖区间及切换点。遇到区间空缺、行金额或主体缺失、包装未核实以及成本缺失时，要同时展示 `historyGaps / missingAmounts / unconvertedLines / missingCosts`。不能把缺失量显示成实际零销量。
- 纯历史期的成本、毛利和毛利率不可用。跨期仅计算切换后有原始成本的行，`profitCoverage=partial` 时展示 `profitSalesAmount` 和 `excludedCostLines`。旧销售 100 元和新销售 50 元（成本 30 元）合计销售 150 元，毛利 20 元，毛利率 40% 仅覆盖新销售的 50 元。分母为零时毛利率为空。后续返库成本不可用作历史成本。
- `sales_ranking` 按净销售额排序。按客户汇总时不同商品不合计数量。商品比较仅在已核实倍率的基础量上进行，未换算行单列，不给出误导性的降幅。
- `purchase_summary` 统计采购货款减退供，可按供应商分组。预付、付款、收到退款与冲正查 `supplier_cash_flow`。进销价格走势 `price_trend` 按商品和天或月分列，正向交易的已知金额除以对应基础量，四舍五入至六位，缺少任一项都排除该行。
- `inventory_movements` 展示可追溯的历史变化与正式库存变动。未核实数量和缺失的原成本返回空值，不能依现行单位或默认成本推算。截止库存只累计已登记的库存流水。

切换前查询客户余额时，以当时已生效的最近一份客户余额为起点，叠加其后有完整覆盖的净销售和净收款。仅有日期的期末快照到上海当日结束才生效。若无法证明该客户有完整基线、日内前后顺序或连续覆盖，省略该行并标记 `historyGaps`。旧期间未分配金额 `unallocatedAmount` 不可核实时返回 null。切换起点使用正式账，账上期初只计一次。

某些原单只有总额或部分行金额。按整单、客户或供应商统计时，缺明细的单头总额仅计一次。按商品、仓库过滤或计算加权价时不把单头金额分派给未知行，同时返回缺失行数。
