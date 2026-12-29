# 五项 OpenSpec 变更验收

本次在 `main` 的 `22124f3` 上实施。使用合成业务资料、临时 PostgreSQL 和本机浏览器。独立验收中的逐单金额、库存、往来和权限断言见[后端联调报告](acceptance.md)。汇总结果以本页的最终复测为准。

2026 年 12 月 29 日完成 71 项任务并归档。同步时新增 43 条要求、修改 7 条，新增 6 份主规范，保留原场景。完成后 `openspec list --json` 的活动变更为零。归档文件已与拉取的原提案、设计及增量规范逐份比对。下表第一列可打开各变更的归档任务清单。

## 模块与交付物

| 变更 | 接口与操作说明 | 可复核的页面 |
| --- | --- | --- |
| [商品单位及定价](../../../openspec/changes/archive/2026-12-29-enhance-product-units-pricing/tasks.md) 13/13 | [分类和报价](../../contracts/catalog-pricing.md) · [销售与退货](../../sales-transactions.md) | [2.5 件开单](../../ui/enhance-product-units-pricing/actual/sales-entry-desktop.png) · [手机核价](../../ui/enhance-product-units-pricing/actual/sales-entry-mobile.png) · [小数打印](../../ui/enhance-product-units-pricing/actual/print-decimal-desktop.png) |
| [采购与供应商往来](../../../openspec/changes/archive/2026-12-29-add-purchase-management/tasks.md) 14/14 | [采购、退供、费用和付款](../../purchase.md) | [入库](../../ui/add-purchase-management/actual/purchase-entry-desktop.png) · [供应商往来](../../ui/add-purchase-management/actual/supplier-finance-desktop.png) · [手机](../../ui/add-purchase-management/actual/purchase-mobile.png) |
| [历史业务](../../../openspec/changes/archive/2026-12-29-support-legacy-business-records/tasks.md) 16/16 | [旧单](../../legacy-documents.md) · [核销及返库](../../finance.md) · [报表](../../reporting.md) · [AI](../../ai.md) | [历史详情](../../ui/support-legacy-business-records/actual/legacy-detail-desktop.png) · [毛利覆盖](../../ui/support-legacy-business-records/actual/reports-coverage-desktop.png) · [手机](../../ui/support-legacy-business-records/actual/legacy-mobile.png) |
| [日常表格](../../../openspec/changes/archive/2026-12-29-add-spreadsheet-data-transfer/tasks.md) 14/14 | [三种业务模式和文件边界](../../transfer.md) | [正式销售](../../ui/add-spreadsheet-data-transfer/actual/transfer-sales-preview-desktop.png) · [普通留档](../../ui/add-spreadsheet-data-transfer/actual/transfer-archived-desktop.png) · [手机](../../ui/add-spreadsheet-data-transfer/actual/transfer-mobile.png) |
| [旧系统年度迁移](../../../openspec/changes/archive/2026-12-29-migrate-legacy-system-data/tasks.md) 14/14 | [运行、复核和恢复手册](../../legacy-migration.md) | 后端命令行工具，执行 `npm run legacy:migrate -- --help` 可查看参数 |

页面由 Antigravity 实现，使用[生成的设计参考](../../ui/enhance-product-units-pricing/README.md)与实际页面截图对照。机器契约、生成类型和权限投影以[OpenAPI](../../contracts/api-contract.openapi.json)为准。[接口索引](../../contracts/api-contract.md)涵盖全部 138 个操作。数据库按原顺序追加 013 至 021。升级测试保留 001 至 012 校验值、原订单编号、历史打印和旧报表快照。

## 数据和边界

- 2.5 件按每件 12 瓶折合 30 瓶。商业退货、实物返库和现金退款各自记账。销售与退供争抢同一末批库存时仅一方可以成功。
- 旧销售 100 元和新销售 50 元，旧单切换后退 40 元，跨期净销售 110 元。新销售成本 30 元，毛利 20 元，40% 只对应可计算的 50 元。已核实与未核实的数量分别展示。缺少基线的历史余额不会显示为零。
- [报表核对](../../../apps/api/test/report-history.db.test.ts)覆盖不连续比较期、重复行、加权进销价格和单头金额。历史资金与库存来源见[流水测试](../../../apps/api/test/report-activity.db.test.ts)及[余额测试](../../../apps/api/test/report-balances-history.db.test.ts)。
- 表格导出回读 CSV 和 XLSX，每种格式核对 18,250 张销售单和 54,750 行。年度迁移按 15 张工作表、多个年度测试，工作表范围误报 A1 时仍读入 32,001 行。日常导入和年度迁移的限额不同。
- 迁移演练使用隔离库验证审批绑定、备份恢复、停写、提交中断、响应丢失和已有后续业务时拒绝整批撤销。[迁移测试](../../../apps/api/test/legacy-migration.db.test.ts)会输出本轮恢复耗时及集成测试进程的峰值内存。实际资源和停机时间须用最终数据另行测定。
- 未接触真实年度工作簿、生产库或真实模型账号。AI 测试使用本地模拟模型，浏览器打印检查覆盖预览、任务和版面，未使用实体打印机。正式停录、最终导出、生产备份、发布、解除停写和外部连接切回均须另行授权。未实现业务映射的其它入库、其它出库、生产组装、转仓调拨和库存调整工作表若有数据，会阻止切换。

## 复测命令

在项目根目录运行。使用自建临时测试库时取消外部 `TEST_DATABASE_URL`。浏览器场景使用各自创建的隔离 API、Vite 和 PostgreSQL，需要本机安装 Edge 或 Chrome。

```sh
npm run check:generated -w @huoyoupu/contracts
npm run typecheck
env -u TEST_DATABASE_URL npm test
npm run build
openspec validate --all --strict
env -u TEST_DATABASE_URL node --conditions=development --import tsx --test --test-concurrency=1 \
  apps/web/test/enhance-units-pricing-browser.test.ts \
  apps/web/test/purchase-management-browser.test.ts \
  apps/web/test/spreadsheet-transfer-browser.test.ts \
  apps/web/test/legacy-business-records-browser.test.ts
```

## 最终复测

本轮在 2026 年 12 月 29 日执行。契约测试和跨模块验收已分别包含在单元测试和数据库测试中，不重复计数。

| 范围 | 实测结果 |
| --- | --- |
| 生成物与契约 | `check:generated` 通过，契约测试 22/22，266 个模型和 138 个操作。Fastify 路由与契约一致 |
| 根目录检查 | `npm run typecheck`、`npm test`、`npm run build` 通过，68/68 项单元测试、211/211 项 PostgreSQL 测试通过，均无跳过 |
| 空库与升级 | 从零部署 21 份迁移，重启后指纹未变。再次迁移无重复写入。74 张基础表中 66 张业务表为空 |
| 隔离迁移演练 | 两轮恢复分别用时 498 和 717 毫秒，集成测试进程峰值 RSS 分别为 222 和 217 MiB。实际切换须按最终资料量另行实测 |
| 前端逻辑 | 15 份独立测试文件 111/111 通过，另选客户分页及乱序询价、打印版式等 9/9 通过 |
| 真实浏览器 | 新增场景 4/4 通过，覆盖桌面与手机、管理员与员工。原有 11 份隔离回归 26/26 通过，含三单四页、20 单批量预览、缺纸回执重试及 PDF 版式 |
| 规范检查 | 同步前五项变更和十份原规范严格校验 15/15。归档后 `openspec validate --all --strict` 和 `openspec validate --specs --strict` 均通过，16 份主规范合计 115 条要求 |

在本机使用 Node.js 26.13.1、PostgreSQL 18 和 Microsoft Edge 159 复测。销售草稿手选批次重开后改量再确认，读取成交明细核对实际出库成本。采购修改草稿前模拟断网，两次修改沿用原幂等键，按新数量入库。切换供应商后核对对应供应商的空流水。表格确认只处理勾选项，已成功项不再扣库。历史旧单按原模板重打，核对原量合计和客户联字段。无原单退货响应丢失后原键重试，核对服务器重放标记。

前端回归中，草稿创建响应丢失时，重发创建使用原请求和原幂等键。创建已成功、确认响应丢失时，只重发对同一订单的确认，路径、请求体与幂等键相同。两条路径各核对了订单数、库存和应收。此处验证的是在同一页面内直接重试。页面关闭后先查回订单状态再继续操作。

财务复核中，较晚年度的签认差额单列在对应期间，不能反推到更早月份。缺历史期末依据时拒绝生成无依据的月结。旧凭据仅有日期时，跨日内边界的行会保留来源、标明未计入范围，并停止判断同期涨跌。详见[跨年往来用例](../../../apps/api/test/legacy-finance.db.test.ts)和[升级兼容用例](../../../apps/api/test/legacy-finance-upgrade.db.test.ts)。

### 其他复测入口

下方命令使用 Bash，在仓库根目录执行。旧浏览器场景需要另启本地 Vite 开发服务，测试会拦截 API 并转发到各自创建的隔离实例，或直接使用合成响应。填写的 `HYP_BASE_URL` 须与该服务的实际来源完全一致。打印版面检查依赖本机浏览器和 Poppler。当前 Vite 构建的主资源约 1,774 kB，gzip 后约 525 kB，触发 500 kB 分包提示。独立设备打印用例未启用，未计入通过数量。

```bash
npm run test -w @huoyoupu/contracts
unset TEST_DATABASE_URL
node --conditions=development --import tsx --test --test-concurrency=3 \
  apps/web/test/{agent-a-workflow,batch-session-regression,enhance-units-pricing,entry-payment,finance-logic,inventory-logic,legacy-business-records,money-input,order-print-api,order-settlement,print-config-editor,print-recovery-pages,printing-loaders,purchase-management,spreadsheet-transfer}.test.ts
node --conditions=development --import tsx --test \
  --test-name-pattern='Production CustomerListPage Helpers|Print Config Validation|Paper Dimensions & Custom|Printable Width & Column|Field Whitelists & Forbidden|Row height bounds|C1 Requirement & V1|Needle Printer Custom Paper|Compact Paper Layout' \
  apps/web/test/{catalog-logic-workflow,printing-workflow}.test.ts
# 独立终端启动开发服务，使用未占用的本机端口
# npm run dev:web -- --host 127.0.0.1 --port 42819 --strictPort
HYP_BASE_URL=http://127.0.0.1:42819 HYP_UI_EVIDENCE="$(mktemp -d)" \
  node --conditions=development --import tsx --test --test-concurrency=1 \
  apps/web/test/{order-actions,order-center,order-detail,order-list,order-settlement,order-write-flows,print-config-editor,print-document,print-preview,print-results,report-comparison}-browser.test.ts
```

未整包运行 Web 工作区的测试命令。部分旧脚本要求既有共享服务、指定临时目录中的登录资料、独立部署或实体设备。本次未读取这些凭据，也未对这类环境执行测试。
