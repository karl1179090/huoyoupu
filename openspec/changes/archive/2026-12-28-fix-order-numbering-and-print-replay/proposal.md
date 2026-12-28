## Why

订单长编号难以口述和核对。筛选后刷新详情会丢失勾选，员工历史预览会套用新默认模板，历史草稿还可进入打印流程。

## What Changes

- 新销售单使用 XC 加至少六位流水，保留既有单号。
- 刷新时保留仍符合条件的跨页选择。
- 历史预览绑定原订单与模板版本，排除草稿，共用打印尺寸校验。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `sales-orders` 短流水编号和筛选后批量选择。
- `delivery-printing` 历史预览和可打印版本。

## Impact

涉及数据库迁移、订单查询契约、打印接口、订单中心和打印预览。
