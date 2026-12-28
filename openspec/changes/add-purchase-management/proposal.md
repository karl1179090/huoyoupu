# Proposal

采购及供应商往来

## Why

现有入库仅有供应商参考文本，无法按供应商追踪采购欠款、退款和多单付款。替换旧系统前需要接管从到货到结清的流程。

## What Changes

- 管理员维护供应商，到货后直接录入采购，支持草稿、复制、打印、赠品、费用及分仓。
- 确认时一次生成实际成本批次和应付，支持关联原采购或无原单退货。
- 支持预付款、多单分次付款、退款、期初未付及月结对账。不增加订货和分批到货跟踪。

## Capabilities

### New Capabilities

- `purchase-management` 供应商档案、采购入库单及采购退货。
- `supplier-settlements` 应付、付款分配、预付、退款和月结。

### Modified Capabilities

- `inventory-batches` 采购费用分摊、来源及退货出库成本。

## Impact

依赖 enhance-product-units-pricing。扩展库存服务、采购与供应商账务接口、权限、打印和管理页面。**BREAKING** 新采购确认必须绑定供应商，原仅提供参考文本的采购写入方需升级。保留旧入库记录，历史接管由第三、五阶段负责。
