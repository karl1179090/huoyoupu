# 订单与打印改版验收

2026-12-28，四份增量规范共 12 项要求、29 个场景，均已对照实现和测试。隔离数据库专项 23/23、浏览器专项 16/16 通过，均无跳过。另用临时夹具核对规范原金额与改名后的历史打印数据，1/1 通过。未发现阻断本次软件验收的问题。实体出纸与手机真机仍未验证。

`openspec validate redesign-order-list-and-printing --strict` 返回 `Change 'redesign-order-list-and-printing' is valid`，退出码 0。该命令只校验规范结构。下表列出业务证据，金额单位均为元。测试名按文件名缩写，后端见 [apps/api/test](../../../apps/api/test/) 下的 `名称.db.test.ts`，浏览器见 [apps/web/test](../../../apps/web/test/) 下的 `名称-browser.test.ts`。设备指 [6.3 实测记录](../../printing-verification.md)。

## [销售订单](../../../openspec/changes/archive/2026-12-28-redesign-order-list-and-printing/specs/sales-orders/spec.md) · 9 个场景

实现入口为 [分页和合计](../../../apps/api/src/modules/sales/order-search.ts)、[版本数据](../../../apps/api/src/modules/sales/model.ts)、[订单列表](../../../apps/web/src/pages/sales/OrderListPage.tsx)及[详情](../../../apps/web/src/pages/sales/OrderDetailPage.tsx)。另见[双角色实测截图](../../ui/redesign-order-list-and-printing/actual/order-center.md)和[执行计划](order-search.md)。

| 场景 | 验收结果 | 测试 |
| --- | --- | --- |
| 同商品跨仓 | 仓库命中一行时整单仍计 90，明细只计 54。撤销限制后两行分别计 54、36。 | order-search、order-center |
| 查商品去向 | 名称、编码和上海自然日边界可查，按编码查到的行能打开整单核对其他商品。 | order-search、order-list、order-center |
| 订单含优惠且跨页 | 60 和 40 减免 10 后每页合计均为 90，首行筛选合计 54。多次退货、核销和补打未放大成交额，作废和草稿不计成交。 | order-search |
| 清空结果 | 条件变更后回到起始页，空结果金额为零，批打清空并禁用。迟到响应不覆盖新查询。 | order-list、order-search |
| 连续核单 | 关闭抽屉恢复焦点、滚动和筛选，订单页保留原勾选。相同查询下跨页勾选保序，切换视图后清空。 | order-list、order-center |
| 处理后退出筛选范围 | 90 元订单收 20、抵 10 后全收 60。抽屉已结清，部分结清筛选剩 0 单、0 元。另用分页响应验证第 2 页清空后回第 1 页。 | order-center、order-list |
| 编辑与作废 | 取消未改版本，保存后可回看只读快照。作废二次确认，已配送拒绝，旧版本冲突不能覆盖新版本。 | order-center、order-actions、order-returns-actions、[旧版编辑回归](regression.md) |
| 员工直接访问 | 员工可看成交、历史和打印，页面不请求资金或管理接口。直接查询资金筛选、结算、操作流水或提交收款返回 403。 | order-search、order-settlement-read、order-settlement-write、order-returns-actions、order-detail、order-center |
| 修改商品资料或人员名称 | 改名、更换客户及拆行保留原编码前导零和开单人，迁移旧单缺失资料保持空值。另核对两个角色读取的历史打印数据。 | order-snapshots、print-batches、补充核对 |

## [客户结算](../../../openspec/changes/archive/2026-12-28-redesign-order-list-and-printing/specs/customer-settlements/spec.md) · 6 个场景

列表和结算详情共用[核销汇总](../../../apps/api/src/modules/finance/order-settlement-read.ts)，[定向提交](../../../apps/api/src/modules/finance/order-settlement.ts)在同一事务锁定订单和账户。[收款面板](../../../apps/web/src/pages/sales/components/OrderSettlementPanel.tsx)在回执未知时保留原请求和幂等键。

| 场景 | 验收结果 | 测试 |
| --- | --- | --- |
| 一笔实收结算多单 | 100 分给甲 40、乙 60。乙未收 40 且部分结清，两单列表和详情一致，记录可追溯原款，冲正后保留释放记录。 | order-settlement-read、order-search、补充核对 |
| 实收和余额抵扣并存 | 1000 抵 200、开单实收 300、再收 100 后，累计实收 400、抵扣 200、未收 400，开单实收仍为 300。 | order-settlement-read、补充核对 |
| 收齐后发生退货 | 全收 100 后退 30，当前应收与有效实收均 70，保留原款和释放轨迹，不生成退款。继续退至零应收仍算结清。 | order-settlement-read |
| 客户另有更早未结单 | 本单 500 抵 100 收 400，早单未收 40 不动。同键重放不重复入账。 | order-settlement-write、order-settlement |
| 仅抵扣与并发收款 | 50 仅抵 20 后未收 30，无新增现金。旧状态收 50 被拒，并发两笔同版本请求只成功一笔。 | order-settlement-write、order-settlement |
| 结算对象已变化 | 作废、客户不匹配、过期版本、超额、余额不足及全零被拒。模拟抵扣后现金写入失败，资金、库存、核销均无残留。前端冲突后刷新。 | order-settlement-write、order-settlement |

## [销售退货](../../../openspec/changes/archive/2026-12-28-redesign-order-list-and-printing/specs/sales-returns/spec.md) · 3 个场景

[退货服务](../../../apps/api/src/modules/sales/returns.ts)复核基础量和原批次，[退货弹窗](../../../apps/web/src/pages/sales/components/OrderReturnModal.tsx)及[处理记录](../../../apps/web/src/pages/sales/components/OrderReturnHistory.tsx)分别呈现退货、返库与退款。

| 场景 | 验收结果 | 测试 |
| --- | --- | --- |
| 同品分仓且有历史退货 | 甲售 5、乙售 3，甲退 2 后两行各可退 3，再退甲 1 后剩 2 和 3。按原行净额计价，取消无写入。 | order-returns-actions、order-actions |
| 提交前另一人已经退完 | 并发导致余量不足时返回冲突行，整次失败不再影响另一仓或应收。原请求重放不重复退货。 | order-returns-actions、order-actions |
| 已确认退货但未实际返库 | 未收款单成交 100，退 30 后仍成交 100、未收 70，待返库，退款为零，库存不变。另在抽屉验证退货记录、合计及独立返库。 | order-actions、order-detail、order-center、补充核对 |

## [出货打印](../../../openspec/changes/archive/2026-12-28-redesign-order-list-and-printing/specs/delivery-printing/spec.md) · 11 个场景

[批次服务](../../../apps/api/src/modules/printing/batches.ts)复核订单及版本，[统计查询](../../../apps/api/src/modules/printing/state.ts)按有效确认聚合。[纸面组件](../../../apps/web/src/pages/printing/PrintDocument.tsx)供预览和输出共用，[预览](../../../apps/web/src/pages/printing/OrderPrintPreview.tsx)与[结果登记](../../../apps/web/src/pages/printing/PrintResults.tsx)分开处理。

| 场景 | 验收结果 | 测试 |
| --- | --- | --- |
| 部分收款订单 | 两个角色的历史打印数据均为成交 1000，无抵扣、实收、欠款和核算字段。另核对部分收款单的纸面、九列、签收和配送栏。 | print-document、order-center、补充核对、设备 |
| 混合单位与整单优惠 | 2 件和 3 瓶合计 5，净额 66.50 加 28.50 为 95，未再次扣减。另核对尾差与超长行。 | print-document |
| 调宽商品名称列 | 超宽实时预览并阻止保存，取消恢复原配置。修正列宽、顺序、字号、行高和边距后生成新版本，原版仍可查。 | print-config、print-config-editor |
| 旧模板 | A4、A5、241 × 93 mm 保留纸型、字段和统一边距。新增预设不替换原默认版本。 | print-config、print-config-editor、print-document |
| 多页订单夹在批次中 | 240 × 93 mm 三单四页，第二单跨仓长名称续页，重复单头表头，仅末页合计签收，第三单从 1 开始，无空白尾页。 | print-document、print-preview、[四页样张](../../ui/redesign-order-list-and-printing/actual/print-batch.pdf)、设备 |
| 批次中有已打印订单 | 20 单中第 4、17 单已确认，提示数量及两个单号准确。返回不新增任务，重新预览并同意重打后仅调用一次打印替身。逐单读回 20 个新任务，核对批次、位置、订单及模板版本和待确认状态。 | [print-preview](../../../apps/web/test/print-preview-browser.test.ts)、[print-batches](../../../apps/api/test/print-batches.db.test.ts) |
| 预览后被改单 | 明示冲突单号，刷新前不允许打印。改单、作废、停用模板和批中插入失败均不留下部分任务。 | print-preview、print-batches |
| 批量打印中途缺纸 | 仅确认前两单，计次 1、1、0。丢失登记回执后只重试未完成项，第三单单独登记错误。创建回执重放不自动重打。 | print-results、print-recovery、print-preview、设备 |
| 旧版已出纸后改单 | 改单后可按未打印或待重打找到，保留原次数和时间。打印旧版不会消除提醒，新版确认后归为已打印。 | order-search、print-recovery、print-results、设备 |
| 补打取消 | 新任务保留取消结果，当前版仍已打印，原确认次数和时间不变。 | print-recovery、print-results、设备 |
| 浏览器返回未确认 | 关闭预览窗口后仍待确认，计次为零，归入未打印，可恢复原任务。未改变销售版本、库存或资金。 | print-recovery、print-results、设备 |

## 验证边界与复跑

- 补充核对使用一次性隔离 API 测试，按表中金额新建订单，以真实核销记录比较列表和详情。将商品编码由 00034 改为 993，确认人改名并修订备注后，以管理员和员工分别读取原版本打印数据，仍保留原编码及开单人。这些原值检查未加入常规套件，浏览器和 PDF 另用独立订单验证。
- 20 单测试从真实预览组件启动，打印函数用替身计数。列表跨页选择另测，真实 Edge 打印窗口另用三单验证。缺纸和人工出纸结果由测试模拟，未向打印机发送任务。未覆盖手机真机、驱动不可打印区域、走纸误差或额外的 macOS 系统对话框。
- 以下命令复跑常设专项，使用本地 Vite、Edge、PostgreSQL 18、Poppler 和 zsh 或 bash。完整构建与回归另见 [6.1 记录](regression.md)，两组测试有重叠，不累加计数。

```sh
openspec validate --specs --strict
npm run typecheck:web
env -u TEST_DATABASE_URL TMPDIR=/tmp npm run test:db -- \
  apps/api/test/{order-returns-actions,order-search,order-settlement-read,order-settlement-write,order-snapshots,print-batches,print-config,print-recovery}.db.test.ts
# 另一终端运行 npm run dev:web
env -u TEST_DATABASE_URL -u HYP_PAPER_SAMPLE -u HYP_UI_EVIDENCE TMPDIR=/tmp HYP_BASE_URL=http://localhost:5173 \
  node --conditions=development --import tsx --test --test-concurrency=2 \
  apps/web/test/{order-actions,order-center,order-detail,order-list,order-settlement,print-config-editor,print-document,print-preview,print-results}-browser.test.ts
```
