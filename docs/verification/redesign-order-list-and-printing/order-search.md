# 订单与商品明细查询执行计划

在独立的 PostgreSQL 18 测试库中写入 1 张多仓订单，再生成 5,000 张单行订单。每张生成的订单间隔一小时，成交 54 元，分配实收 20 元，附 1 个已确认的打印任务与确认事件。执行 `ANALYZE` 后，对 [订单查询](../../../apps/api/src/modules/sales/order-search.ts) 的参数化 SQL 执行 `EXPLAIN (ANALYZE, BUFFERS, FORMAT TEXT)`。

| 查询 | 全部命中 | 单次 SQL 执行时间 |
| --- | ---: | ---: |
| 管理员查最近 24 小时内部分结清且已打印的订单 | 23 单 | 1.992 ms |
| 员工按副仓查商品明细 | 1 行 | 0.076 ms |
| 管理员查全部订单，取前 20 单与全量合计 | 5,001 单 | 24.073 ms |
| 管理员查部分结清且已打印的商品明细，取前 50 行与全量合计 | 5,000 行 | 31.021 ms |

[迁移 011](../../../packages/database/migrations/011_order_search_indexes.sql) 的三个索引在上述计划中均有使用。时间范围扫描命中 `sales_orders_business_time`，按仓查明细命中 `revision_lines_warehouse_revision`，有效打印确认时间查询命中 `print_events_last_confirmation`。核销和客户账项继续使用原有的订单索引。

数据均为本地虚构样本。表中记录单次数据库执行时间，未计入 HTTP、权限校验、响应序列化和页面渲染，也未做并发压测。功能与金额断言见 [查询测试](../../../apps/api/test/order-search.db.test.ts)。
