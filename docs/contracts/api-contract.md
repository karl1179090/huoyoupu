# API 契约

后端实现与验证见 [交付索引](../backend-delivery.md) 和 [共享生成契约](../../packages/contracts/src/generated/openapi.json)。机器字段、required、枚举及响应类型见 [OpenAPI JSON](api-contract.openapi.json)，业务保护条件以本说明和各 specs 为准。机器契约采用 [OpenAPI 3.1.1](https://spec.openapis.org/oas/v3.1.1.html)。

## 传输、权限和通用约定

- 基址 `/api/v1`，JSON UTF-8，同源网页部署。路径标识为 UUID；成功直接返回所列 DTO，不额外包一层 `data`；无正文为 204。
- 货币金额为固定两位字符串，如 `"100.00"`；单价及成本最多六位，如 `"1.500000"`。基础数量和版本为安全整数。包装数量接受正安全整数或正十进制字符串，如 2 或 `"2.5"`。按所选单位倍率换算后必须恰好是正安全整数基础量，禁止取整。毫米尺寸可为小数。不能把字符串金额转为原生浮点后做业务记账。
- `GET /auth/session` 在未登录时也能取得 `user:null` 及 CSRF 挑战；登录后返回角色和新令牌。会话 Cookie 使用 `__Host-huoyoupu_session`、HttpOnly、Secure、Path=/、SameSite；写请求校验同源及 `X-CSRF-Token`。令牌轮换、过期和状态由后端处理，前端不读取会话秘密。防护设计参考 [OWASP CSRF 指南](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html)。
- 员工只可访问正式和历史销售只读投影、打印数据与日志、打印所需的公司/模板只读投影；不开放商品库存、采购、表格传输、客户往来、报表或 AI。直接请求管理接口返回 403。
- `OrderPublic / OrderSummaryPublic / OrderLinePublic` 不存在成本毛利字段；管理员使用对应 Admin 类型。`PrintData` 无论角色均不包含成本毛利。版本列表不能成为绕过字段授权的入口。
- OpenAPI 的 `x-response-schema-by-role` 指定按角色校验的响应 schema。不能仅验证通用 union 就断言员工字段安全，因为管理员响应也能通过 union；角色投影须有独立负向校验。
- 所有业务关键写入都要求 `Idempotency-Key`（16–128 字符）；同一意图重试沿用原键，修正正文或开始新意图换新键。相同键不同正文 409；已完成重放返回原状态与正文，并可带 `Idempotency-Replayed:true`。先检查当前权限再重放缓存。
- 幂等失败也按该键重放已记录错误；修正缺货选择或重试新的业务机会使用新键。登记阶段的未完成请求有租约，恢复前必须查询是否已提交。
- `expectedVersion` 是目标实体当前写版本；过期 409。首次专属价 upsert 使用 0，已有规则使用其版本。订单退货创建的版本是父订单版本，实际返库使用退货版本；余额应用使用客户账户版本。
- 列表 `limit` 默认 50、最大 200，`nextCursor:null` 表示结束；游标不透明。普通资料列表的 `asOf` 为当页查询时刻，稳定排序不等于冻结整个资料库；报表和对账分页严格绑定各自快照。
- 时间是带时区 ISO 8601；业务展示默认 Asia/Shanghai。区间左闭右开，`end` 不包含。实际发生时间和登记时间分别返回，不能拿登记日替换已输入的实际日。
- 基础资料启停用通过版本化修改；已引用资料不硬删除。输入空名称、非法归属、整数溢出、额外未定义字段或没有实际变更的命令返回校验错误。

## 核心 DTO 与语义

| DTO | 关键字段及含义 |
| --- | --- |
| `ProductCreate / Product` | 编码、名称、规格、品牌、基础单位、单位与条码。`mnemonicCode` 为生效助记码，`generatedMnemonicCode` 为自动值，`mnemonicCodeOverride` 为可选校正；名称变动未给新覆盖时清除旧覆盖。`500ml酱油` 必须得到 `500mljy` |
| `UnitCreate / Unit` | `multiplierBase`、独立的零售、批发、大客户价及默认进价，零售未设用 `defaultSalePriceSet=false` 区分显式零价；基础倍率 1，交易引用后不得改义。条码按字符串处理，初次商品创建的条码以单位名称关联，之后用单位标识 |
| `Customer / Address` | 客户等级 `priceTier`、统一账户、多配送地址；订单保存 `deliverySnapshot`，缺少地址时可显式输入快照，资料改名不回写旧单 |
| `PriceQuote` | `unitPrice`、`source` 和历史订单/版本/明细标识；依次取本系统有效成交、已核实旧成交、客户专属价、客户等级价、该单位零售价，最后由管理员填写。同日多价顺序不明时用 `selection_required` 提示人工选择，缺价用 `manual_required`，两者都不能当零价。历史价按折扣后净额换算到同单位并给出原净额；单价最多六位，来源净额保持分 |
| `ReceiptInput / Receipt` | 新建仅接受 `kind:opening`，按仓库、实际入库时间、包装数量和单位成本形成期初批次。旧采购记录可查，继续用 `purchase` 新建返回 409，采购须走采购确认 |
| `Batch` | 商品仓库、原成本单位及倍率、实际/登记时间、基础余量、剩余成本和版本；输入成本不以当前默认进价替代 |
| `Stocktake` | 创建时捕获批次账面数量和版本；PATCH 实盘、盘盈成本；confirm 再校验快照。空 `batchId` 表示账面为零的新库存；正差创建新批，负差扣指定批次 |
| `OrderDraftInput` | 客户、地址或快照、逐行商品/仓库/单位/包装数量/明确成交价、自动或手动选批、整单优惠和抹零；输入成交价由管理员选择，不在确认时被服务器静默改成另一建议价 |
| `OrderAdmin / OrderPublic` | `version` 为当前写版本，`revisionId / revisionNo` 指定内容快照；商业金额、返回明细和打印状态明确。历史读取带 `isCurrentRevision:false`，历史内容不可直接覆盖 |
| `OrderQuote` | `calculation` 返回规范化金额、成本、分批预估及账户影响；不创建销售、资金或库存预留，`stockReserved:false`。新增报价没有虚假的已持久化订单标识 |
| `OrderReviseInput` | 原订单版本、原因、可选头字段和按行 `add / set / remove` 命令；保留稳定 `lineId`，不要求前端拷贝历史后整单覆盖 |
| `SalesReturn` | 原订单版本、退货输入二选一（`quantityBase` 或 `unitId + quantity`）、原消耗段、销售信用额、成本信用额、实际返库量与已关联实退额；无成本的员工订单摘要不复用此管理 DTO |
| `RestockInput` | 按 `returnAllocationId` 指定实际返库基础数量，记录实际时间，累计不能超过确认退货来源；返库返回新的退货版本 |
| `CustomerBalance` | `netBalance` 正为净欠款、负为净余额；`receivableBalance=max(net,0)`、`creditBalance=max(-net,0)`；`unallocatedAmount` 是尚未核销的款，不自动等同于可退款净余额 |
| `CashInput / CashEvent` | `receipt/refund`、客户、金额、实际时间、方式与备注；收款可自动或手动分配多单，退款可关联退货。只登记真实发生，不发起第三方支付 |
| `Statement` | 期初、销售、退货、实收实退、期末、生成时点、来源版本、`stale` 和固定快照分页；不覆盖旧版本 |
| `PrintConfig / PrintData` | 纸型、字段白名单、列宽、最小行高；选定订单及模板版本，公开公司与配送字段。未知字段、成本字段或超出纸面宽度均拒绝 |
| `ReportQuery / ReportResult` | 固定类型、期间、筛选及分组；`quantityBasis` 默认 ordered，也可明确 net；各类型有固定行 DTO，不返回由模型临时发明的列 |
| `AiResult` | `answered` 返回结构化报表、摘要及证据；`needs_clarification` 返回问题和候选。超时/超限用标准错误，不返回虚构答案 |

完整字段、空值和数组上限以机器契约为准。包装数量返回时去掉小数末尾的零，整数仍返回数字。基础量、批次分配和库存流水保持整数。自动报价回传 `priceOrigin=auto` 与 `priceVersion`，版本过期返回 409。手工价与明确赠品零价须保留原意。

分模块说明见[商品包装与报价](catalog-pricing.md)、[采购和供应商](../purchase.md)、[历史单据](../legacy-documents.md)、[客户往来](../finance.md)、[表格导入导出](../transfer.md)、[报表口径](../reporting.md)及[年度迁移命令](../legacy-migration.md)。历史单据通过独立 ID 引用，不能以旧单号修改或作废正式单。普通表格留档不进入报价、库存、往来或报表。

## 查单、结算和退货

新建草稿时分配 `orderNo`，如 `XC000001`。流水全局递增，至少六位，允许跳号。原有单号、重试、确认和后续修改均不重新编号。

订单详情与版本摘要的 `isDraftRevision` 标识所选版本是否为草稿。历史打印传原任务的 `revisionId` 和 `templateVersionId`。草稿不能获取打印数据或发起打印，返回 409。

### 两种查询

`GET /orders` 可传 `selectedIds`（最多 200 个 UUID，以逗号分隔），此时 `matchingSelectedIds` 返回全部匹配页中仍已确认的已选订单 ID，不影响查询、合计和分页。

| 调用示例 | 返回口径 |
| --- | --- |
| `GET /orders?limit=50&q=样例&cursor=opaque` | 旧客户端继续使用上一页的 `nextCursor`，此处 `opaque` 仅作占位 |
| `GET /orders?page=1&limit=20&status=confirmed&paymentStatus=partial` | 管理员查询部分结清的整单。仓库只需命中一行，返回整单金额和全部仓库 |
| `GET /order-lines?page=2&limit=20&product=00102&printStatus=unprinted` | 在当前版本按商品名称或编码查未打印明细。仅返回匹配仓库和商品的行，也可用 `productId` 精确选商品 |

两种视图共用 `customerId`、`warehouseId`、`customerName`、`warehouseName`、`orderNo`、`q`、`status`、`printStatus`、`from`、`to`。客户名称（最多 200 字）和仓库名称（最多 100 字）模糊匹配订单和商品行的名称快照。员工无需读取客户或仓库档案即可按名称查单。仓库条件命中任一行即返回整单，商品明细只返回命中行。

例如上海 12 月 28 日传 `2026-12-28T00:00:00+08:00` 至 `2026-12-29T00:00:00+08:00`，URL 中加号编码为 `%2B`。业务时间 `businessAt` 按确认时间倒序，草稿使用创建时间，`dateSource` 分别为 `confirmed` 和 `created`。时间相同按订单 ID 和行序稳定排序。

页码从 1 开始，沿用 `limit`。订单不可同时传 `cursor` 与 `page`，由 `x-exclusive-query` 和共享校验器约束。商品明细只用页码。页码响应返回 `page / limit / total / totals / items / asOf`，订单页保留 `nextCursor`。同一快照下先过滤再分页，`total` 为全部命中单数或行数，`totals.totalAmount` 仅加总已确认单的原成交额或命中行分摊后净额，`totals.returnAmount` 单列退货冲减。无结果时数量和合计都为零。管理员整单页另有应收、实收、抵扣、未收合计。商品行页只合计行金额，不重复加总整单核销。

订单详情的 `customerPhone` 和 `issuerName` 分别为客户电话与首次确认人，配送电话仍取 `deliverySnapshot`。明细 `productCode` 保留前导零。历史缺失快照返回 null。旧响应可省略这些新增字段、分页统计和 `printSummary`。打印摘要按跨版本有效人工确认计数，当前版本已确认是 `printed`，仅旧版确认是 `reprint_required`，从未确认是 `unprinted`。未打印筛选同时包含待重打，最近一次尝试 `lastAttemptStatus` 单独展示。

### 管理员查询与定向收款

- 两种视图的 `paymentStatus` 为 `unpaid / partial / settled`，零应收算已结清。管理员行内 `settlement` 取当前整单口径，草稿和作废单为 null 且不参与收款筛选。员工传资金筛选或访问以下接口返回 403，公开 DTO 不含资金、成本、毛利和内部操作记录。
- `GET /orders/{orderId}/settlement` 返回当前订单和账户版本、客户、`summary`、可抵扣上限 `availableBalance` 及 `records`。当前应收为销售与退货账项净额。当前未收取应收减有效实收及抵扣后的非负值。记录中 `receiptAmount` 为来源收款总额，`amount` 为本单本次分配或释放金额，`fundType` 区分新收与已有余额，`atConfirmation` 区分开单和后续，`reversesAllocationId` 关联释放来源，`reversed` 标记原收款已冲正。无现金来源的余额记录允许收款标识、金额和实际收款时间为 null。历史版本不显示为当时的结算。
- `POST /orders/{orderId}/settlements` 同时提交 `expectedVersion / expectedAccountVersion / customerId / receiptAmount / balanceAmount / method` 及可选 `note`，附 CSRF 与幂等键。先定向抵扣余额，再定向收款，仅对本单生效。两项金额都非负且合计大于零，不超过当前未收。抵扣还受净余额和可分配原资金限制。成功返回 201 和更新后的 `OrderSettlementDetail`。客户或版本变化、金额越界时整次回滚。版本冲突用 409 和 `details.expectedVersion / actualVersion`。
- `GET /orders/{orderId}/operations` 按游标分页，仅返回操作标识、动作、操作者和时间，排除原始审计快照。`GET /orders/{orderId}/returns` 返回原退货原因和商品、单位、仓库等来源信息。当前订单管理明细提供剩余可退基础量 `returnableQuantityBase` 和已退净额 `returnedNetAmount`。超退返回 422 和 `RETURN_EXCEEDS_SOURCE`，`details.relatedIds` 标识冲突行。

## 关键写入流程与保护条件

### 销售确认与修改

1. 创建草稿并取得当前版本；草稿保存可产生内容快照，但没有销售、成本或库存预留。
2. 可先调用 quote 预估；confirm 使用实时库存、指定版本及新幂等键。手动选批必须完整覆盖需求；自动模式按同仓最早实际入库批次分配。
3. `PATCH /orders/{id}` 只修改 draft；confirmed 必须 `POST .../revisions`。只改售价不动原成本，增减或改仓仅调整影响部分。
4. 每条 `set/remove` 指向当前逻辑行。已退部分成为只读历史段，价格和优惠保持原快照；命令只影响其余部分，必要时后端拆为基础整数单位段并返回新行标识。不能把数量改到已退量以下；不能用减少销售再返库同一数量。
5. `discountAmount + roundOffAmount` 为总减免，按行金额比例分摊到分，不能超过可减免金额或抹除已退部分锁定优惠。少付现金不会自动写优惠。
6. 配送标记仅作业务元数据，不产生出库；已配送仍可修改，直接作废只限未配送。作废合并已有退货商业信用，恢复尚未回补部分并关闭其待返库任务，保留既有返库和现金事实。
7. 更换客户时，quote 和提交结果包含两个账户影响；商业应收/退货信用按原日期重分类，旧客户实际款项不迁移，非法旧核销解除。版本或库存冲突时整次不生效。

### 退货、返库与资金

1. 原单退货每行传 `quantityBase`，或以 `unitId` 和 `quantity` 成对提交包装量，不得混用；可指定原 `saleAllocationId`，否则后扣先退。累计不能超过可退量，退货金额使用原优惠后成交，成本使用原批次来源。
2. 确认退货立即产生商业调整，实际返库通过 `restocks` 单独提交；实际退款通过 `cash-events` 单独登记。不同步时分别显示，不自动连做三步。
3. 同一退货可分次返库，必须按原仓原批；`not_returning` 部分成本单列损失，后续实际返库时关联原损失冲正而不是再获一笔盘盈。
4. 收款 auto 优先最早欠款，manual 指定的分配合计不得超过收款且目标同客户；余款留账户。余额应用只是核销，不写新的实收。
5. 退款校验该客户净可用余额与资金来源；已有真实记录的纠错走 reverse 保留审计，不能删除现金。若存在无法一并解除的下游引用，返回 `RELATED_RECORD_CONFLICT`，不静默篡改事实。
6. 期初正额为欠款、负额为信用余额，不计本期新销售或实际收款；同客户同切换基准不重复登记。月结及报表使用相同业务时间口径。

### 统计和打印

- `sales_summary` 返回期间销售、退货、净销售、销售/退货成本及毛利、订单数和实收实退；`customer_product_comparison` 同时返回两期下单量、退货量、净量和趋势；金额字符串不能交由模型重新计算。
- 比较默认 mtd_previous，完整月使用 calendar_months 并提供具体月份区间，自定义需完整 start/end。本期无购买也补零，基期非正值时百分比为空；不同商品基础单位不混加。
- `inventory` 是截止时点库存，`customer_balances` 是截止时点账户；现金和损失为期间发生。报表结果 ID 与来源版本绑定，后续分页及 sources 沿用同一快照；过期明确返回 410，不自动转为新数据。
- 打印数据 GET 没有记账；用户点击打印时登记 print-job，再调用系统打印。人工取消/确认或客户端错误只改打印日志。非管理员只能填写自己发起的状态，管理员可管理记录。
- 打印需给明确订单及模板版本；GET 默认当前订单和默认模板，响应给出确定版本。旧版打印记录不能标记新版已请求，浏览器回调不能标记物理出纸成功。
- 单张 `createPrintJob` 使用预览的 `order.revisionId` 作为 `orderRevisionId`，允许明确选择历史版本。新客户端同时提交 `expectedVersion`（预览时的 `order.version`）和布尔值 `reprintConfirmed`（已提示且用户确认重打时才为 true）。服务端锁定订单后核对版本，若预览后改单则返回 409，需刷新预览。旧客户端可省略版本，首次打印可省略重打确认。幂等重放时只恢复任务，不再次调用系统打印。

#### 出货单配置和数据

- `PrintConfig.layout` 可选 `standard` 或 `dispatch`，省略时保留旧版解释和默认模板。字号 `fontSizePt` 为 6–36 pt。纸张保留统一 `marginMm`，设置 `marginsMm` 时必须同时提供 `top/right/bottom/left`，各为 0–50 mm，覆盖统一边距。可用尺寸按方向换算后再扣四边，列宽合计和最小行高由服务端复核。
- 240 × 93 mm 出货单用 `custom` 横向纸，统一边距 0，四边下 2、其余 0，最小行高 6 mm。默认列依次为 `lineNo/productCode/productName/quantity/unitName/specification/unitPrice/netAmount/remark`，宽度依次为 10、26、60、10、12、13、18、22、40 mm。`showRemark` 控制整单备注，`footerFields` 允许客户签名、配送签名、开单人、商行电话。
- `PrintData.order` 对所有角色均为 `OrderPublic`。单头 `customerPhone` 取客户电话快照，`phone` 取配送电话。`issuerName` 为首次确认人，`productCode` 是保留前导零的字符串。历史缺失值留空。数量合计 `quantityTotal` 按销售行精确相加，历史拆分行数量为空时使用已标明单位的基础量。总价取分摊后的行净额，整单优惠及抹零只扣一次。禁止配置或返回内部资金、成本和毛利字段。

#### 批量打印与结果恢复

1. `previewPrintBatch` 为只读 POST，带 CSRF，按有序且去重的 `orderIds` 和同一 `templateVersionId` 一次预览 1–200 单，按原序返回含 `order.printSummary` 的 `PrintData`。预览不创建任务。发现已确认打印的单据先提示并获取确认。
2. `createPrintBatch` 带 CSRF 和幂等键，提交 `templateVersionId`、`clientPlatform` 和按预览顺序排列的 `items`。每项传 `orderId`、`orderRevisionId`、`reprintConfirmed`。批次按订单 ID 检查重复并复核版本、确认状态、模板和重打风险。任一冲突则整批回滚，409 的 `details.relatedIds` 和提示指明冲突订单，刷新预览后再提交。
3. 创建结果 `PrintBatch.jobs` 按原序返回，每项都有 `batchId` 和从 1 起的 `batchPosition`，单张省略这两个字段。新批次只调用一次系统打印。遇到 `Idempotency-Replayed:true` 或需从订单打印历史恢复时，由发起人或管理员调用 `getPrintBatch` 读取最新状态，不自动再次打印。
4. 统一登记也按任务调用 `setPrintJobStatus`，每个任务使用独立幂等键，失败只重试未完成项。未确认无需提交。每个最终为 `user_confirmed` 的任务只计一次。`PrintSummary.confirmedCount` 和 `lastConfirmedAt` 跨版本汇总，当前版有确认即 `printed`，仅旧版有确认是 `reprint_required`，否则为 `unprinted`。未打印筛选包含待重打。`lastAttemptStatus` 单独显示最近一次尝试，保留原 `currentRevisionPrintStatus` 语义。补打取消不会抹去其他任务的确认记录。

### 报表查询组合

结构 schema 定义参数形状，下表定义业务上允许的组合。未列出的分组、过滤或指标组合返回 `UNSUPPORTED_QUERY`，不能悄悄忽略参数。`groupBy` 省略时采用表中默认；显式数组按集合解释。

| kind | 默认/允许 groupBy | 允许的实体过滤 | 行类型 |
| --- | --- | --- | --- |
| sales_summary | 默认不分组；或 day、month 二选一 | customerIds、productIds、warehouseIds | SalesSummaryRow |
| customer_product_comparison | 默认 customer + product；或只按 product 汇总客户 | customerIds、productIds、warehouseIds；下降阈值 | CustomerProductRow |
| inventory | 默认 product + warehouse + batch；或 product + warehouse、仅 product | productIds、warehouseIds、batchIds | InventoryRow |
| customer_balances | customer | customerIds | CustomerBalanceRow |
| cash_flow | 不分组，逐笔 | customerIds | CashFlowRow |
| inventory_loss | 不分组，逐笔 | productIds、warehouseIds、batchIds | InventoryLossRow |
| purchase_summary | 默认不分组，或 supplier | supplierIds、productIds、warehouseIds | PurchaseSummaryRow |
| sales_ranking | 默认 customer，或 product | customerIds、productIds、warehouseIds | SalesRankingRow |
| price_trend | 默认 product + month，或 product + day | productIds、warehouseIds | PriceTrendRow |
| inventory_movements | 不分组，逐笔 | productIds、warehouseIds、batchIds | InventoryMovementRow |
| supplier_cash_flow | 不分组，逐笔 | supplierIds | SupplierCashFlowRow |

`coverage` 随快照保存历史来源、批次、区间、切换时刻和覆盖缺口。销售行的 `profitCoverage` 区分 full、partial、unavailable。毛利率仅用有原始成本的切换后净销售额 `profitSalesAmount` 作分母，分母为零时返回 null。纯历史的成本、毛利和毛利率均为 null。未核实的包装量计入 `unconvertedLines`，已知金额仍计入相应的合计。

只按 product 比较时，CustomerProductRow 的 customerId/customerName 为 null；库存仅按 product 汇总时 warehouseId/warehouseName 为 null，未按批次分组时 batchId 和批次时间为 null。每行仍有确定商品与基础单位，不能按仓库把不同单位数量直接合成一项。

销售概览按商品或仓库过滤时，收退款列为 null，表示资金不能按这些维度机械分摊；需要实际资金流应另查 cash_flow。客户过滤和期间本身仍适用于实际收退款。现金行及客户余额行直接提供客户名称，不要求页面推测标识含义。

`mtd_previous` 由后端决定本月及上月同期，不接受矛盾的显式日期；`calendar_months` 需给月初 start 和下月月初 end，基期省略则用上一个完整自然月；`custom` 必须给 start/end，比较类型还需完整 baselineStart/baselineEnd。库存及客户余额使用 pointAsOf（默认当前），不接受期间发生额参数。quantityBasis 仅比较类型适用，默认 ordered，可明确 net；基期净量非正时 changePercent 为 null。

结果的 asOf 是本次数据视图截止点，pointAsOf 是查询的状态截止点；切换前客户余额取已核实快照及后续净变动，缺少分配证据时 `CustomerBalanceRow.unallocatedAmount` 返回 null。正式账户按业务分录日期求截至值，库存按库存记账流水截止，不能混同这两个时间轴或把后来发生的改单库存倒记。旧结果的同 ID 分页仍读取原来源，不重新解释当前参数。

## 标准错误

错误形状：`{ code, message, requestId, retryable, details? }`。`details` 只允许契约内字段，禁止原始 SQL、栈、凭据或员工不可见的成本。客户端按 code 处理，未知 code 展示 message 并保留 requestId。

| HTTP | 典型 code | 含义与客户端处理 |
| --- | --- | --- |
| 400 | `INVALID_REQUEST` | 结构或 JSON 不合法，按字段提示修正 |
| 401 | `UNAUTHENTICATED` | 会话无效，重新登录 |
| 403 | `FORBIDDEN`, `CSRF_INVALID` | 无权限或令牌/来源不符；不自动重放业务 |
| 404 | `NOT_FOUND` | 标识不存在或不属于请求的父实体 |
| 409 | `VERSION_CONFLICT`, `IDEMPOTENCY_CONFLICT`, `OPERATION_IN_PROGRESS` | 刷新版本；不同正文换键；未完成请求按提示重试 |
| 409 | `INSUFFICIENT_STOCK`, `BATCH_SELECTION_REQUIRED`, `STOCKTAKE_STALE` | 展示 shortages 或字段错误，重新选批/核对，不部分提交 |
| 409 | `ORDER_STATE_CONFLICT`, `RELATED_RECORD_CONFLICT`, `OPENING_EXISTS` | 状态或来源不适用；处理关联记录，不能覆盖旧数据 |
| 410 | `SNAPSHOT_EXPIRED` | 旧结果超过保留期，明确重新生成，不伪装为同一快照 |
| 422 | `INVALID_QUANTITY`, `UNIT_REFERENCED`, `DISCOUNT_EXCEEDS_AMOUNT`, `RETURN_EXCEEDS_SOURCE`, `INVALID_CUSTOMER_ALLOCATION`, `INSUFFICIENT_CUSTOMER_CREDIT`, `PRINT_LAYOUT_INVALID`, `UNSUPPORTED_QUERY` | 业务约束不满足，修正后用新幂等意图提交 |
| 429 | `RATE_LIMITED` | 按 retryAfterMs 有限重试 |
| 503 | `RETRYABLE_CONFLICT`, `AI_PROVIDER_UNAVAILABLE`, `QUERY_TIMEOUT` | 保持同一意图重试或使用普通报表，不生成虚假成功 |

## 请求示例

以下标识均是示意 UUID，不是现有业务数据。所有写请求带 Cookie 与 CSRF，关键写请求另带新幂等键。

创建草稿 `POST /orders`：

```json
{
  "customerId": "00000000-0000-4000-8000-000000000001",
  "lines": [{
    "clientLineId": "line-1",
    "productId": "00000000-0000-4000-8000-000000000002",
    "warehouseId": "00000000-0000-4000-8000-000000000003",
    "unitId": "00000000-0000-4000-8000-000000000004",
    "quantity": 5,
    "unitPrice": "15.000000",
    "allocationMode": "auto"
  }],
  "discountAmount": "0.00",
  "roundOffAmount": "0.00"
}
```

确认 `POST /orders/{orderId}/confirm`：

```json
{ "expectedVersion": 1 }
```

改单 `POST /orders/{orderId}/revisions`：

```json
{
  "expectedVersion": 2,
  "reason": "更正成交单价",
  "lineChanges": [{
    "op": "set",
    "lineId": "00000000-0000-4000-8000-000000000005",
    "unitPrice": "16.000000"
  }]
}
```

自然语言 `POST /ai/queries`：

```json
{ "question": "哪些客户本月500ml酱油下单量比上月同期少？" }
```

创建报价使用 `OrderDraftInput`；修改报价使用 `{ orderId, revision: OrderReviseInput }`。报价只输出计算结果，无库存预留或虚构单据编号。返回的版本和 lineId 必须使用实际前序响应，不应把本例中的数字写死。

## 全部接口索引

下面索引由同目录机器契约生成。请求和响应列是组件 schema 名；完整 required、枚举和空值定义见 OpenAPI，204 不返回正文。列表 cursor/limit 及具体过滤参数在对应 operation 定义，不能自行猜字段。

| 方法与路径 | 权限 | 请求 | 成功响应 |
| --- | --- | --- | --- |
| `GET /auth/session` | 公开 | — | 200 Session |
| `POST /auth/login` | 公开 | LoginInput | 200 Session |
| `POST /auth/logout` | 管理员/员工 | — | 204 无正文 |
| `GET /users` | 管理员 | — | 200 UserPage |
| `POST /users` | 管理员 | UserCreate | 201 User |
| `PATCH /users/{userId}` | 管理员 | UserPatch | 200 User |
| `GET /products` | 管理员 | — | 200 ProductPage |
| `POST /products` | 管理员 | ProductCreate | 201 Product |
| `GET /products/{productId}` | 管理员 | — | 200 Product |
| `PATCH /products/{productId}` | 管理员 | ProductPatch | 200 Product |
| `POST /products/{productId}/units` | 管理员 | UnitCreate | 201 Unit |
| `PATCH /products/{productId}/units/{unitId}` | 管理员 | UnitPatch | 200 Unit |
| `PUT /products/{productId}/barcodes` | 管理员 | BarcodeUpdate | 200 Product |
| `GET /customers` | 管理员 | — | 200 CustomerPage |
| `POST /customers` | 管理员 | CustomerInput | 201 Customer |
| `GET /customers/{customerId}` | 管理员 | — | 200 Customer |
| `PATCH /customers/{customerId}` | 管理员 | CustomerPatch | 200 Customer |
| `POST /customers/{customerId}/addresses` | 管理员 | AddressInput | 201 Address |
| `PATCH /customers/{customerId}/addresses/{addressId}` | 管理员 | AddressPatch | 200 Address |
| `GET /customers/{customerId}/price-quote` | 管理员 | — | 200 PriceQuote |
| `GET /customers/{customerId}/price-rules` | 管理员 | — | 200 PriceRulePage |
| `PUT /customers/{customerId}/price-rules/{productId}/{unitId}` | 管理员 | PriceRuleInput | 200 PriceRule |
| `DELETE /customers/{customerId}/price-rules/{productId}/{unitId}` | 管理员 | — | 204 无正文 |
| `GET /warehouses` | 管理员 | — | 200 WarehousePage |
| `POST /warehouses` | 管理员 | WarehouseInput | 201 Warehouse |
| `PATCH /warehouses/{warehouseId}` | 管理员 | WarehousePatch | 200 Warehouse |
| `GET /receipts` | 管理员 | — | 200 ReceiptPage |
| `POST /receipts` | 管理员 | ReceiptInput | 201 Receipt |
| `GET /receipts/{receiptId}` | 管理员 | — | 200 Receipt |
| `GET /inventory/balances` | 管理员 | — | 200 StockBalancePage |
| `GET /inventory/batches` | 管理员 | — | 200 BatchPage |
| `GET /inventory/movements` | 管理员 | — | 200 StockMovementPage |
| `GET /stocktakes` | 管理员 | — | 200 StocktakePage |
| `POST /stocktakes` | 管理员 | StocktakeCreate | 201 Stocktake |
| `GET /stocktakes/{stocktakeId}` | 管理员 | — | 200 Stocktake |
| `PATCH /stocktakes/{stocktakeId}` | 管理员 | StocktakePatch | 200 Stocktake |
| `POST /stocktakes/{stocktakeId}/confirm` | 管理员 | VersionInput | 200 Stocktake |
| `GET /orders` | 管理员/员工 | — | 200 OrderPage |
| `POST /orders` | 管理员 | OrderDraftInput | 201 OrderAdmin |
| `POST /orders/quote` | 管理员 | OrderQuoteInput | 200 OrderQuote |
| `GET /orders/{orderId}` | 管理员/员工 | — | 200 OrderRead |
| `PATCH /orders/{orderId}` | 管理员 | OrderDraftPatch | 200 OrderAdmin |
| `POST /orders/{orderId}/confirm` | 管理员 | OrderConfirmInput | 200 OrderAdmin |
| `GET /orders/{orderId}/revisions` | 管理员/员工 | — | 200 OrderRevisionPage |
| `POST /orders/{orderId}/revisions` | 管理员 | OrderReviseInput | 201 OrderAdmin |
| `GET /orders/{orderId}/revisions/{revisionId}` | 管理员/员工 | — | 200 OrderRead |
| `POST /orders/{orderId}/void` | 管理员 | ReasonInput | 200 OrderAdmin |
| `POST /orders/{orderId}/delivery` | 管理员 | DeliveryInput | 200 OrderAdmin |
| `GET /orders/{orderId}/returns` | 管理员 | — | 200 ReturnPage |
| `POST /orders/{orderId}/returns` | 管理员 | ReturnInput | 201 SalesReturn |
| `GET /returns/{returnId}` | 管理员 | — | 200 SalesReturn |
| `POST /returns/{returnId}/restocks` | 管理员 | RestockInput | 201 Restock |
| `GET /customers/{customerId}/balance` | 管理员 | — | 200 CustomerBalance |
| `GET /customers/{customerId}/ledger` | 管理员 | — | 200 LedgerPage |
| `POST /customers/{customerId}/opening-balance` | 管理员 | OpeningBalanceInput | 201 CustomerBalance |
| `POST /customers/{customerId}/balance-applications` | 管理员 | BalanceApplyInput | 201 CustomerBalance |
| `GET /cash-events` | 管理员 | — | 200 CashEventPage |
| `POST /cash-events` | 管理员 | CashInput | 201 CashEvent |
| `GET /cash-events/{cashEventId}` | 管理员 | — | 200 CashEvent |
| `POST /cash-events/{cashEventId}/reverse` | 管理员 | ReasonInput | 200 CashEvent |
| `POST /customers/{customerId}/statements` | 管理员 | StatementInput | 201 Statement |
| `GET /customers/{customerId}/statements` | 管理员 | — | 200 StatementPage |
| `GET /statements/{statementId}` | 管理员 | — | 200 Statement |
| `GET /company` | 管理员/员工 | — | 200 Company |
| `PATCH /company` | 管理员 | CompanyPatch | 200 Company |
| `GET /print-templates` | 管理员/员工 | — | 200 TemplatePage |
| `POST /print-templates` | 管理员 | TemplateCreate | 201 PrintTemplate |
| `PATCH /print-templates/{templateId}` | 管理员 | TemplatePatch | 200 PrintTemplate |
| `POST /print-templates/{templateId}/versions` | 管理员 | TemplateVersionInput | 201 PrintTemplate |
| `GET /print-templates/{templateId}/versions` | 管理员/员工 | — | 200 TemplateVersionPage |
| `GET /orders/{orderId}/print-data` | 管理员/员工 | — | 200 PrintData |
| `GET /orders/{orderId}/print-jobs` | 管理员/员工 | — | 200 PrintJobPage |
| `POST /orders/{orderId}/print-jobs` | 管理员/员工 | PrintJobInput | 201 PrintJob |
| `PATCH /print-jobs/{printJobId}/status` | 管理员/员工 | PrintStatusInput | 200 PrintJob |
| `POST /reports/query` | 管理员 | ReportQuery | 200 ReportResult |
| `GET /report-runs/{reportRunId}` | 管理员 | — | 200 ReportResult |
| `GET /report-runs/{reportRunId}/sources` | 管理员 | — | 200 SourcePage |
| `POST /ai/queries` | 管理员 | AiInput | 200 AiResult |
| `GET /print-templates/{templateId}/versions/{templateVersionId}` | 管理员/员工 | — | 200 PrintTemplateVersion |
| `GET /orders/{orderId}/operations` | 管理员 | — | 200 OrderOperationPage |
| `GET /orders/{orderId}/settlement` | 管理员 | — | 200 OrderSettlementDetail |
| `POST /orders/{orderId}/settlements` | 管理员 | OrderSettlementInput | 201 OrderSettlementDetail |
| `GET /order-lines` | 管理员/员工 | — | 200 OrderLinePage |
| `POST /print-batches/preview` | 管理员/员工 | PrintBatchPreviewInput | 200 PrintBatchPreview |
| `POST /print-batches` | 管理员/员工 | PrintBatchInput | 201 PrintBatch |
| `GET /print-batches/{batchId}` | 管理员/发起人 | — | 200 PrintBatch |
| `GET /products/{productId}/packaging-candidates` | 管理员 | — | 200 PackagingCandidates |
| `POST /products/{productId}/packaging-candidates` | 管理员 | PackagingCandidateInput | 201 PackagingCandidate |
| `POST /products/{productId}/packaging-candidates/{candidateId}/approve` | 管理员 | PackagingApproval | 200 PackagingCandidate |
| `GET /suppliers` | 管理员 | — | 200 SupplierPage |
| `POST /suppliers` | 管理员 | SupplierCreate | 201 Supplier |
| `GET /suppliers/{supplierId}` | 管理员 | — | 200 Supplier |
| `PATCH /suppliers/{supplierId}` | 管理员 | SupplierUpdate | 200 Supplier |
| `GET /suppliers/{supplierId}/purchase-quote` | 管理员 | — | 200 PurchaseQuote |
| `GET /purchases` | 管理员 | — | 200 PurchasePage |
| `POST /purchases` | 管理员 | PurchaseInput | 201 Purchase |
| `GET /purchases/{purchaseId}` | 管理员 | — | 200 Purchase |
| `PATCH /purchases/{purchaseId}` | 管理员 | PurchaseUpdate | 200 Purchase |
| `POST /purchases/{purchaseId}/confirm` | 管理员 | PurchaseConfirm | 201 Purchase |
| `POST /purchases/{purchaseId}/copy` | 管理员 | VersionInput | 201 Purchase |
| `POST /purchases/{purchaseId}/returns` | 管理员 | PurchaseReturnInput | 201 PurchaseReturn |
| `POST /purchase-returns` | 管理员 | PurchaseReturnInput | 201 PurchaseReturn |
| `GET /purchase-returns` | 管理员 | — | 200 PurchaseReturnPage |
| `GET /purchase-returns/{returnId}` | 管理员 | — | 200 PurchaseReturn |
| `GET /suppliers/{supplierId}/balance` | 管理员 | — | 200 SupplierBalance |
| `GET /suppliers/{supplierId}/unpaid` | 管理员 | — | 200 SupplierLedger |
| `GET /suppliers/{supplierId}/ledger` | 管理员 | — | 200 SupplierLedger |
| `POST /suppliers/{supplierId}/opening` | 管理员 | SupplierOpening | 201 SupplierBalance |
| `POST /suppliers/{supplierId}/payments` | 管理员 | SupplierPayment | 201 SupplierBalance |
| `POST /suppliers/{supplierId}/refunds` | 管理员 | SupplierRefund | 201 SupplierBalance |
| `POST /suppliers/{supplierId}/allocations` | 管理员 | SupplierApply | 201 SupplierBalance |
| `POST /suppliers/{supplierId}/entries/{entryId}/reverse` | 管理员 | SupplierReverse | 201 SupplierBalance |
| `POST /suppliers/{supplierId}/statements` | 管理员 | SupplierStatementInput | 201 SupplierStatement |
| `GET /suppliers/{supplierId}/statements` | 管理员 | — | 200 SupplierStatements |
| `GET /legacy-documents` | 管理员/员工 | — | 200 LegacyPageAdmin / LegacyPagePublic |
| `GET /legacy-documents/{legacyDocumentId}` | 管理员/员工 | — | 200 LegacyDocumentAdmin / LegacyDocumentPublic |
| `POST /legacy-documents/{legacyDocumentId}/lines/{lineId}/reviews` | 管理员 | LegacyReviewInput | 201 LegacyLineAdmin |
| `GET /legacy-documents/{legacyDocumentId}/copy` | 管理员 | — | 200 LegacyCopy |
| `GET /legacy-documents/{legacyDocumentId}/print-data` | 管理员/员工 | — | 200 LegacyPrintData |
| `GET /legacy-documents/{legacyDocumentId}/print-jobs` | 管理员/员工 | — | 200 LegacyPrintPage |
| `POST /legacy-documents/{legacyDocumentId}/print-jobs` | 管理员/员工 | LegacyPrintInput | 201 LegacyPrintJob |
| `PATCH /legacy-print-jobs/{jobId}/status` | 管理员/员工 | PrintStatusInput | 200 LegacyPrintJob |
| `GET /customers/{customerId}/opening-items` | 管理员 | — | 200 CustomerOpeningItemPage |
| `POST /independent-returns` | 管理员 | IndependentReturnInput | 201 IndependentReturn |
| `GET /independent-returns/{returnId}` | 管理员 | — | 200 IndependentReturn |
| `POST /independent-returns/{returnId}/dispositions` | 管理员 | IndependentDispositionInput | 201 IndependentReturn |
| `GET /transfer/templates/{kind}` | 管理员 | — | 200 CSV / XLSX |
| `POST /transfer/imports` | 管理员 | PreviewTransferImportInput | 201 TransferImportBatch |
| `GET /transfer/imports` | 管理员 | — | 200 TransferBatchPage |
| `GET /transfer/imports/{batchId}` | 管理员 | — | 200 TransferImportBatch |
| `POST /transfer/imports/{batchId}/commit` | 管理员 | TransferVersionInput | 200 TransferImportBatch |
| `PATCH /transfer/imports/{batchId}/items/{itemId}` | 管理员 | EditTransferOrderInput | 200 TransferImportItem |
| `POST /transfer/imports/{batchId}/items/{itemId}/confirm` | 管理员 | TransferVersionInput | 200 TransferImportItem |
| `GET /archived-bills` | 管理员 | — | 200 ArchivedBillPage |
| `GET /archived-bills/{id}` | 管理员 | — | 200 ArchivedBillDetail |
| `GET /products/export` | 管理员 | — | 200 CSV / XLSX |
| `GET /orders/export` | 管理员 | — | 200 CSV / XLSX |
| `GET /archived-bills/export` | 管理员 | — | 200 CSV / XLSX |

## 实施与契约演进

修改 `api-contract.openapi.json` 后运行 `npm run generate -w @huoyoupu/contracts` 和 `npm run check:generated -w @huoyoupu/contracts`。前后端共用生成类型及运行时校验。权限、金额、库存和报表口径还需通过对应的 HTTP 和数据库测试。

## 销售开单快捷录入

- `GET /customers` 支持 `activeOnly=true`。q 可匹配名称、编码、名称拼音首字母、联系人、电话及启用地址的联系人和电话。
- `GET /products` 的 q 增加规格匹配。传 warehouseId 后每项含 stockQuantityBase（基础单位，未入库为零）。inStockOnly=true 必须指定仓库。historyCustomerId 限该客户当前有效成交，barcode 精确匹配启用的商品和条码所绑定的启用单位。仅管理核对时用 includeInactive=true 查看停用记录，扫码不可回退为其他包装。可组合筛选，变更条件须重置游标。
- `POST /orders/{orderId}/confirm` 的 OrderConfirmInput 保留 expectedVersion，可选 settlement 含 receiptAmount、balanceAmount（两位非负金额）、method（沿用收款方式）、expectedAccountVersion（确认前 CustomerBalance.version）。无资金操作时省略 settlement。合计应大于零且不超过本单 totalAmount。余额上限取确认前 creditBalance 和 unallocatedAmount 较小值。先抵扣再按确认时间登记实际收款，均仅核销本单，同事务失败回滚。返回 OrderAdmin.accountChanges 的 afterNetBalance 包含本次收款。草稿与报价不接收 settlement。
