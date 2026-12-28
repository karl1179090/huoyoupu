# Proposal

历史业务查询、结算与联合报表

## Why

切换前的订单仍会发生收款和退货。直接重放会重复扣库及记账，普通留档又无法追踪逐单欠款。

## What Changes

- 保存不可改写的历史交易及来源，支持查询、打印、复制、历史取价和核对。
- 将期初往来拆到单据与独立差额，支持新旧单共同结算，区分商业退货、实物返库和退款。
- 固定报表和 AI 按同一口径合并新旧期间，历史毛利无数据，跨期说明覆盖范围。

## Capabilities

### New Capabilities

- `legacy-business-records` 历史快照、关联、只读查询和复制。

### Modified Capabilities

- `customer-settlements` 期初未收、跨来源核销与资金追溯。
- `sales-returns` 旧单和无原单退货、独立返库成本。
- `delivery-printing` 历史出货单标识和快照打印。
- `business-reporting` 历史与正式期间合并、去重及毛利范围。
- `ai-reporting` 历史范围、可追溯结果与缺失数据说明。

## Impact

依赖前两阶段的报价及供应商往来。扩展查询、报表、打印、退货与结算。由第五阶段灌入历史，第四阶段的普通留档不得进入这些统计。
