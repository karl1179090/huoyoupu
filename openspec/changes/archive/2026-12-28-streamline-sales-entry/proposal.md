## Why

现有开单先打开客户弹窗、再进入批量选品，连续录入时需要来回切换。日常销售出库习惯是选好客户和仓库，直接在明细末行连续检索、扫码、核对库存和价格。

## What Changes

- 客户联想选择、带出地址、预选启用仓库，保留手填配送信息。
- 支持末行快速添加与扫码，保留多选和逐行拆仓、自动或手选批次。候选可见分仓库存，可筛历史成交和有货商品。
- 使用成熟组件库实现紧凑表格与固定结算操作区，保留手机操作和现有服务端报价。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `sales-orders` 连续录单、批量选品及保存边界。
- `product-catalog` 规格与精确条码检索，按仓库和历史成交筛选。
- `customers-pricing` 扩展客户搜索，保留原报价优先级。
- `customer-settlements` 开单时支持本次收款、设为全收和抵扣余额，仅核销当前订单。

## Impact

扩展现有管理员 GET /products 、GET /customers 和 POST /orders/{orderId}/confirm，更新共享契约、后端查询和测试。前端范围为新建销售订单及其复用的选品控件。保留现有草稿、确认、库存与资金事务边界。
