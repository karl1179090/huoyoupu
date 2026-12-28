# 6.1 构建与业务回归

2026-12-28 在 macOS 上验收，使用 Node.js 26.13.1、npm 11.20.0、PostgreSQL 18.7、Microsoft Edge 159.0.4402.72。所测开单、库存和资金路径未发现回归。测试使用临时数据库与虚拟数据，前端按用例使用随机端口 API 或拦截请求。

| 范围 | 实测结果 |
| --- | --- |
| `npm run typecheck` | 完整构建和 API、Web、contracts、database、money 五个工作区类型检查通过 |
| `npm test` | 再次构建通过，单元测试 48/48，数据库测试 139/139 |
| 契约生成物检查 | `check:generated` 通过，生成物与 OpenAPI 一致 |
| 前端订单、打印专项 | 14 个测试文件，38/38，含旧开单写入流程 8 项、打印恢复翻页及 20 单中 2 单重打 |
| 前端既有逻辑 | 7 个独立文件 75/75，另从 3 个混合文件按名称选取 11/11 |

以上按 Node 测试运行器计数，各组均为 0 失败、0 取消、0 跳过、0 待办。补齐打印恢复翻页后重新构建并复测，Vite 提示主 JS 压缩后 1,600.89 kB（gzip 481.94 kB），超过 500 kB 提示阈值。

## 重点核对

- 开单和改单。Edge 复跑连续开单、键盘选货、扫码、折扣、余额全抵与全收。创建或确认回执丢失后，原键重试不会重复开单或扣库存。换客户后原收款保留，外部改单触发 409，刷新后可继续。
- 库存和资金。草稿及报价不占库存，跨仓缺货整单回滚，争抢最后库存不超卖。退货冲减应收，返库与退款独立。作废恢复库存和应收，保留实际现金及历史。另核对盘点、分摊尾差、一款多单、并发收款、余额抵扣、退款、冲正与对账快照。
- 查单和打印。覆盖双视图合计、管理员与员工权限、旧单升级及旧模板、三单四页 PDF、过期订单整批拒绝、部分确认重试、补打取消和改单待重打。历史单张打印与重复请求回归检查了订单商业字段、库存和资金不变。

## 复跑

从仓库根目录执行，适用 zsh 或 bash。安装项目依赖、PostgreSQL、ripgrep、Edge 和 Poppler（`pdfinfo`、`pdftotext`）。浏览器测试前在另一终端运行 `npm run dev:web`，确认 Vite 在 `http://localhost:5173`。以下命令将截图写入临时目录。

```sh
env -u TEST_DATABASE_URL TMPDIR=/tmp npm run typecheck
env -u TEST_DATABASE_URL TMPDIR=/tmp npm test
npm run check:generated -w @huoyoupu/contracts

(
  unset TEST_DATABASE_URL HYP_PAPER_SAMPLE
  export TMPDIR=/tmp HYP_BASE_URL=http://localhost:5173
  out=$(mktemp -d)
  export HYP_ENTRY_SCREENSHOTS="$out/entry" HYP_UI_EVIDENCE="$out/ui"
  mkdir -p "$HYP_ENTRY_SCREENSHOTS" "$HYP_UI_EVIDENCE"
  files=()
  for file in apps/web/test/{order-*,print-*}.test.ts ; do
    if [[ "$file" != apps/web/test/order-printing-device.test.ts ]] ; then
      files+=("$file")
    fi
  done
  node --conditions=development --import tsx --test --test-concurrency=2 "${files[@]}"
  node --conditions=development --import tsx --test \
    apps/web/test/{agent-a-workflow,batch-session-regression,entry-payment,finance-logic,inventory-logic,money-input,printing-loaders}.test.ts
  node --conditions=development --import tsx --test \
    --test-name-pattern='Print Config Validation|Paper Dimensions|Printable Width|Field Whitelists|Row height bounds|getPageSizeRule|Needle Printer|Compact Paper Layout|Production CustomerListPage Helpers|Form Field Initialization|True Asia/Shanghai Date' \
    apps/web/test/{printing-workflow,catalog-logic-workflow,reports-workflow}.test.ts
)
```

根目录 `npm test` 不含前端测试。以上前端共 124 项，按列出的范围运行。浏览器专项使用无头 Edge、模拟打印调用和 PDF 核对。另见[真实打印窗口验收](../../printing-verification.md)和[旧版流程回归](legacy-ui.md)。旧版打印工作流也包含上方按名称选取的部分配置测试，两份记录不可直接相加。
