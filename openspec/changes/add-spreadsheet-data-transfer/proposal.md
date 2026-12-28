# Proposal

日常表格导入导出

## Why

当前工程尚未合入另一份工程的批量导入能力。管理员需要用表格新增商品、核对销售、保存外部凭据并下载完整查询结果。

## What Changes

- 选择性移植固定模板、按文件选模式、预检修正和安全重试，支持多文件、CSV 和 XLSX。
- 商品仅新增，参与计算的订单按单核对后确认，普通留档独立查询导出。
- 保留当前开单、订单编号、结算及打印逻辑，不提供年度迁移或重置期初入口。

## Capabilities

### New Capabilities

- `spreadsheet-data-transfer` 日常模板、批次、预检、重试和导出。
- `archived-bills` 仅留档账单的分组、快照与业务隔离。

### Modified Capabilities

- `product-catalog` 按表格批量新增和冲突校验。
- `sales-orders` 待确认导入订单的编辑和逐单提交。

## Impact

依赖第一阶段及当前销售确认接口，与第三阶段明确划分历史来源。新增服务端解析、批次存储、契约及前端入口。旧工程仅作行为和实现参考。
