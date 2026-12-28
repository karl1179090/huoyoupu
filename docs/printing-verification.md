# 打印设备联调验收

2026-12-28，`redesign-order-list-and-printing` 任务 6.3 通过。使用 macOS 27.2.1（Apple Silicon）和 Microsoft Edge 159.0.4402.72 有界面模式。桌面视口为 1440 × 960，手机布局用同一台电脑的 390 × 844 视口验证。所有订单、客户、仓库、联系方式及收款均为临时 PostgreSQL 18 夹具中的虚拟数据。

### 实测结果

| 检查项 | 观察与核对 |
| --- | --- |
| [桌面预览](ui/redesign-order-list-and-printing/actual/print-desktop.png)和[手机视口](ui/redesign-order-list-and-printing/actual/print-mobile.png) | 从订单管理依次勾选三单，两个视口均为 240 × 93 mm、四页，九列表头逐页重复，表格适配屏宽。直接返回后，三单均无打印任务。 |
| [Edge 批量打印窗口](ui/redesign-order-list-and-printing/actual/print-edge-batch.png)和[四页样张](ui/redesign-order-list-and-printing/actual/print-batch.pdf) | 一次点击“调起打印机”，Edge 实际预览显示 4 页。首单 3.00 元。第二单同品分两仓，长名称换行，第二页列 1 至 5 行、第三页续 6 至 8 行，仅第三页有合计 36 瓶、108.00 元及签收区。已收 12.00 元未进入纸面。第四页第三单从 1 重新编号，合计 9.00 元，无空白尾页。 |
| [部分登记](ui/redesign-order-list-and-printing/actual/print-partial.png) | 在 Edge 中取消后，三单均为待确认，计次均为 0。在隔离环境模拟人工登记前两单确认、第三单取消，次数变为 1、1、0，第三单无最后确认时间。 |
| [改单提示](ui/redesign-order-list-and-printing/actual/print-revision.png)和[新版打印窗口](ui/redesign-order-list-and-printing/actual/print-edge-revision.png) | 通过真实 API 仅修改首单送达备注，新版显示待重打并保留原确认时间，勾选重打确认后才能发起。Edge 显示新版一页，取消后仍待重打。模拟人工确认后累计 2 次，任务分别对应新旧版本。同版再次补打、关闭预览并登记取消，已打印状态、次数和最后确认时间均保持。 |
| 业务副作用 | 比较预览返回、原生窗口取消、部分登记和两次重打前后的真实 API 响应。库存余额、批次、库存流水、客户往来与余额、现金及分配、三单结算和销售详情一致。仅忽略余额查询时点及订单的打印状态字段。备注修改产生新销售版本，重打与修改后数据比较，另核对仅改备注前后的库存和资金记录一致。 |

### 范围与复跑

测试使用全新 Edge 进程，从项目页面触发原有 `window.print()`，通过浏览器调试协议检查该进程的 `edge://print/` 窗口、页数和“另存为 PDF”目标，三次均点击窗口的“取消”。未调用 macOS 额外的系统对话框，未连接实体打印机、未实际出纸，未测试手机真机。人工登记只验证软件状态。样张由同一批数据通过 Edge 单独导出，`pdfinfo` 显示 4 页、679.92 × 264 pt，`pdftotext -layout` 核对了分单及合计。

在仓库根目录以 `npm run dev:web` 启动本地 Vite 后执行以下命令。脚本在指定开关开启时运行设备测试，默认跳过，所有业务请求转发到单独启动的隔离 API。需安装 Edge 及 PostgreSQL 18，并使用可显示窗口的桌面会话。

```sh
HYP_EDGE_DEVICE=1 HYP_UI_EVIDENCE=.scratch/qa-device \
  node --conditions=development --import tsx --test apps/web/test/order-printing-device.test.ts
npm run typecheck:web
```

本次设备测试 1/1 通过，跳过 0 项，前端类型检查通过。

# 打印10.1–10.3作者验证

2026-11-10，contracts/printing Agent；不改任务勾选，不包含前端和物理出纸完成声明。

| 任务 | 实现及证据 |
| --- | --- |
| 10.1 | 007/schema/printing、config.ts、templates.ts；四项配置、十进制宽度累计、合法尺寸/边距/最小高度、cost/未知字段拒绝；真实HTTP公司维护、模板首版/默认/另建第2版，旧第1版配置保持，超宽422不发布。 |
| 10.2 | jobs.printData只读repeatable-read且总是OrderPublic；真实确认一单同商品两仓1件12瓶+2瓶，保留两行及28.00总额和完整长名；admin/employee输出都无costAmount/grossProfit/inputUnitCost/allocations。改单后旧订单+旧模板版本仍读28.00且isCurrentOrderRevision=false。 |
| 10.3 | jobs/index/state + security公共allowedRoles；员工发起/重打3次，重放只1次记录，商业订单/所有版本/库存汇总与流水/客户ledger逐字段不变；本人状态允许，管理写员工403；原管理员修改他人job后被降为employee，相同key重放403且不带replayed。销售读模型已接state，旧job不标新revision，当前版请求/人工取消只更新状态不改订单version。 |

实际命令：

- `node --conditions=development --import tsx --test apps/api/test/printing.test.ts apps/api/test/reporting.test.ts`：7/7通过，exit0。
- `TMPDIR=/tmp npm run test:db -- apps/api/test/printing.db.test.ts apps/api/test/reporting.db.test.ts`：2/2通过，exit0，真实PG和HTTP，无skip。
- `npm run typecheck -w @huoyoupu/api`：exit0。

设备要求已记录于docs/printing.md，由后续真实环境补证据；模板排版和UI属于前端任务，未由Codex编写。
