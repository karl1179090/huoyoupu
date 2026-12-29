# 客户往来与资金边界

净往来以分为 bigint 运算，数据库 numeric(20,2) 字符串读写。正数为净欠款，负数为余额；客户下多个地址共用一套账户。customer_accounts 是事务内汇总/锁锚，customer_ledger_entries 是不可变来源账。期初是 opening，不计销售或实际收款。

订单/退货只调用 `modules/finance/port.ts` 的 FinancePort，必须沿用同一 PoolClient。锁序为正式订单或历史来源行 → 期初项稳定 id → 全部新旧客户账户稳定 id → 库存商品仓锚点 → 批次/原来源。`lockAccounts` 先创建不存在的锚点，再锁行；`applyCommercial` 更新商业分录和账户并释放本订单已经失效的核销，不接触现金主体。更换客户逐条冲正原客户商业来源，再向新客户重分类，保留 sourceId/sourceVersion/effectiveAt；不得把历史净额统一记入改单日。

实收/实退只有 cash_events；多单分配仅追加 settlement_allocations，不增加现金。收款默认按原确认时间及稳定 id，从最早未结清订单分配；人工核销拒绝跨客户及超额，余款保留原资金来源。余额应用不新增现金或往来净额。资金可来自客户原实收、核实的负期初，或旧单及无原单退货中有独立已付依据的额度。退货本身不构成实收。

退款同时检查账户净可用余额和真实资金来源，并锁同一客户账户串行处理。改单、作废、退货后超过有效应收的分配按原来源释放回客户。原现金客户、金额、实际时间保持不变。冲正是 cash_reversals 加原日期反向账，并释放原核销；原 cash_events 保留且标记 reversed，不创建伪造退款。已用于实际退款的收款不能直接冲正：返回 RELATED_RECORD_CONFLICT，需先处理其退款来源。余额不足为 INSUFFICIENT_CUSTOMER_CREDIT；跨客户/超订单金额为 INVALID_CUSTOMER_ALLOCATION；旧版本为 VERSION_CONFLICT。

月结期间左闭右开，保存 query_snapshot、不可变 rows_snapshot、分项合计及来源 watermark；分页绑定快照 id。期初 + 销售 - 退货 - 实收 + 实退 + 当期对账差额 = 期末。普通月结的差额为零。普通期初计入 opening 分量。已接管历史的客户按下文规则衔接余额。新跨期更正追加账，旧快照内容不覆盖，stale 标记变化；区间后新资金不使旧区间失效。SQL分页游标保留微秒精度，避免JS日期毫秒截断造成重复行。

## 期初资料核对

当前只有虚构测试数据，未导入真实期初。真实切换前须先取得客户唯一编码、切换时点（明确 Asia/Shanghai 到UTC换算）、正欠款/负余额及来源说明；按客户去重，核对逐客合计与原账总额。确认现金来源、未结单据和期初是否重叠，避免把同一欠款或已收款再次导入。用隔离库预检外键、精度、重复切换时点，出具逐客差异后再执行生产导入；真实资料、规模和容量验证属于任务14.4，未执行。

## 已确认订单的定向结算

管理员先用 `GET /api/v1/orders/{orderId}/settlement` 读取最新的订单版本、客户、账户版本及未收金额。可抵扣额度 `availableBalance` 取本单未收、客户净余额和可分配原资金三者中的最小值。未收按销售净额扣除已确认退货及仍有效的核销计算，冲正或释放的部分不计入已收。每笔记录的 `amount` 是分配给本单或从本单释放的金额，`receiptAmount` 是来源收款的整笔金额。

例如，客户的早单尚欠 40.00 元，本单尚欠 500.00 元，另有 640.00 元未分配预收款。客户净余额为 100.00 元。本单选择抵扣 100.00 元后全收，向 `POST /api/v1/orders/{orderId}/settlements` 发送以下请求体，带上当前会话的 CSRF 令牌和本次操作的 `Idempotency-Key`。示例中的客户和版本应取自上一步的响应。

```json
{
  "expectedVersion": 2,
  "expectedAccountVersion": 4,
  "customerId": "bcd00637-ac5d-4bda-b678-fd8f67160262",
  "receiptAmount": "400.00",
  "balanceAmount": "100.00",
  "method": "wechat",
  "note": "门店结算"
}
```

服务端在单一事务中依次锁订单与账户，校验客户、状态和两个版本，先定向分配原有资金，再将新实收全部分配给本单。成功返回 201 和最新结算详情。本例只增加 400.00 元实收，早单仍欠 40.00 元，本单已结清，订单版本和库存不变。只抵扣时将 `receiptAmount` 设为 `"0.00"`，仍传 `method`，不会创建现金记录。部分收款时两项合计可以小于未收，但必须大于零。备注随本次结算审计保存，原资金的备注保持不变。

网络中断、结果未知时，沿用原请求和原幂等键重试。若已完成，会返回原结果并带 `Idempotency-Replayed: true`。遇到 409 版本冲突时重新查询结算，核对剩余未收和可用额度后，用新幂等键提交修订后的请求。任一环节失败时抵扣、现金登记、往来分录和业务审计一起回滚。

## 历史交易与切换余额

以下接口只允许管理员调用。请求示例均使用虚构数据。写操作携带当前会话的 CSRF 令牌和独立的 `Idempotency-Key`，网络重试复用原键与原请求。

### 期初与跨来源收款

`POST /api/v1/customers/{customerId}/opening-balance` 可提交已核准的分项。每项使用原业务日，关联旧销售时传历史单据 UUID。无法对应单据的差额必须给出原因，预存负项必须有可核实的资金依据。下面的客户有一笔旧单未收 80 元、独立差额 10 元及预存 20 元，账户只增加 70 元净欠款。

```json
{
  "amount": "70.00",
  "effectiveAt": "2026-01-01T00:00:00+08:00",
  "reason": "年末客户对账确认",
  "items": [
    {"legacyDocumentId": "ecd40f6d-01f0-4b72-9899-1a3311bd507a", "businessDate": "2025-12-12", "amount": "80.00", "reason": "原单余额核对"},
    {"businessDate": "2025-12-20", "amount": "10.00", "reason": "旧账对账差额，经签字确认"},
    {"businessDate": "2025-12-28", "amount": "-20.00", "reason": "已核对预存凭证 Y001"}
  ]
}
```

分项有符号合计必须等于 `amount`，允许合计为零。每个客户最多一个接管分组，不能再叠加普通期初。原有普通正期初升级后取得独立核销目标，负期初和原分配仍沿用原来源。迁移工具与管理员接口使用同一事务函数 `recordOpeningItems`。该函数只写一次净额，分项本身不生成现金或交易。迁移工具可以为已核准且无未结项的零余额客户保留空分组。

`GET /api/v1/customers/{customerId}/opening-items` 按原业务时间和稳定 ID 返回期初项。使用 `originalStatus` 查看旧标志，使用 `outstandingAmount` 查看当前未收，使用 `availableAmount` 查看预存项剩余额度。`allocations` 中的 `sourceEntryId` 和可选的 `sourceOpeningItemId` 指向资金来源，释放记录通过 `reversesAllocationId` 指向原核销。

`POST /api/v1/cash-events` 的 `auto` 模式将正式订单、旧单和独立应收一起按日期分配。使用 `manual` 可只收指定旧单，或与正式订单共同分配。下例分别核销 30 元和 20 元，实收合计 50 元。旧单的 `openingItemId` 和 `expectedVersion` 必须取自期初项列表。

```json
{
  "kind": "receipt",
  "customerId": "bcd00637-ac5d-4bda-b678-fd8f67160262",
  "amount": "50.00",
  "occurredAt": "2026-01-10T10:00:00+08:00",
  "method": "cash",
  "allocationMode": "manual",
  "allocations": [
    {"openingItemId": "951ac5af-25c9-43dc-9647-0337c88f00fb", "expectedVersion": 1, "amount": "30.00"},
    {"orderId": "adaafeed-f8c5-4895-9a84-958053adb249", "amount": "20.00"}
  ]
}
```

余额应用接口 `POST /api/v1/customers/{customerId}/balance-applications` 支持相同的分配结构，还需提供账户版本。抵扣与退款同时受净余额和可用来源限制。原收款冲正使用 `POST /api/v1/cash-events/{cashEventId}/reverse`，同一事务按原目标释放核销并追加反向账。过期版本、跨客户、超额等错误会回滚整笔操作。

### 旧单与无原单退货

`POST /api/v1/independent-returns` 以基础数量确认当期退货。对同一历史行，`expectedVersion` 为 1 加管理员详情里的 `reviewVersion` 和该行切换后已确认退货笔数。服务端锁定来源行，以原成交净额扣除已核实旧退和新退，对剩余金额按数量分摊到分。旧单缺少核实映射、价格、原数量或金额时先补核对。

```json
{
  "kind": "legacy",
  "customerId": "bcd00637-ac5d-4bda-b678-fd8f67160262",
  "legacyLineId": "083a3a1d-7f3d-4fec-805e-e5bc5f7849f3",
  "expectedVersion": 1,
  "quantityBase": 2,
  "reason": "客户退回两件",
  "verification": "核对旧销售明细与历史退货清单",
  "paymentEvidence": "已付款退货凭证 T001",
  "paidAmount": "60.00"
}
```

无可靠原单时使用 `kind: "unlinked"`，传入 `productId`、`unitId`、`quantityBase`、所选单位的 `unitPrice`，省略 `legacyLineId` 和 `expectedVersion`。两种方式都要填写原因和核对结果。`paymentEvidence` 与 `paidAmount` 成对提供，凭据唯一。缺少依据时仅冲减往来，独立资金资格为零。已冲减期初应收的部分只释放原分配，不能重复取得额度。

使用 `GET /api/v1/independent-returns/{returnId}` 核对待返量、已返量、不返库量、资金分配和处置版本。向 `POST /api/v1/independent-returns/{returnId}/dispositions` 提交以下请求，以实际仓库和每基础单位确认成本建立新批次。可分次登记，每次取最新版本。确定不返库时用 `"skipRestock": true` 取代仓库与成本。原销售成本始终为 `null`。

```json
{
  "expectedVersion": 1,
  "quantityBase": 1,
  "warehouseId": "3fe96eaf-f078-4a2f-ada1-ae40a6e9ae54",
  "unitCost": "12.345600",
  "reason": "验收合格一件"
}
```

实际退款另用 `POST /api/v1/cash-events` 的 `refund` 类型，按同一客户已有来源顺序分配。`relatedReturnId` 只接受正式销售退货的标识。独立退货的 `creditLimit` 和 `availableAmount` 仅记录经核实的额外资格，原资金释放另见 `allocations`。

### 切换期间对账

月结快照的 `cutover` 提供切换时间、核准结转、历史覆盖起点、期间历史销售与退货、历史收退款、核销缺口和差额。历史期初和期末与客户余额报表共用取数逻辑。取边界前最后一份有效的客户余额快照，叠加此后至该边界前的销售、退货、收款和退款。只有日期的余额快照按上海业务日结束时计。期末恰好到达切换点或跨过切换点时，用签认的结转衔接后续正式账。原期初行保留供追溯，只计一次。

例如上年末快照为 100 元，本年销售 80 元，收款 50 元。本年年中期末为 130 元。若本年末签认 160 元，差额 30 元单列在本年 `reconciliationDifference`，上年期末仍为 100 元。差额不生成账务流水，不计入销售或收付款。切换后的月结从核准结转开始累计正式账，差额归零。

历史区间缺少可靠的期末余额且尚未到切换点时，生成对账单返回 422。若期末可确认，但期初缺少可信快照或期间凭据不完整，`historyGaps` 为真。缺少期初时，期初字段只累计可证实部分，未能解释的余额归入对账差额，不能将零值视为已核实期初。`historicalAllocationGap` 单独表示历史逐单核销资料不完整。升级前已保存的快照没有 `historyGaps` 字段，仍按原口径读取，差额已包含在期初，不得再加一次。

已导入历史覆盖或有分项期初时，正式收款、退款和按原日期冲正均受切换日约束。全局封账适用于没有分项期初的客户，普通手工期初自身不触发封账。

例如旧销售 100 元、旧收款 25 元、旧退款 5 元，核准结转 80 元。切换后收旧单 30 元，跨期实收为 55 元，切换后单独查询实收为 30 元，两张对账单期末均为 50 元。分配和释放记录不改变实收。冲正后已生成快照保留原金额并标为 `stale`。
