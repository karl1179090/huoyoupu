# 日常表格导入导出

管理员使用三种模板分别新增商品、确认销售、留存外部账单。年度工作簿请交给独立迁移工具处理。留档账单只保留原始凭据，不能转成历史交易、用于报价、扣库、核销、退货、正式打印或经营统计。

## 文件约定

选择多个文件时，每个文件单独选择类型、单独预检并保存返回的批次 ID。一天内同一客户的多张同金额订单仍是独立凭据。

| 模板 kind | 必填列 | 可选列 |
| --- | --- | --- |
| `products` | 商品名称、基础单位 | 商品编码、基础单位条码、规格、品牌、分类、零售价、批发价、大客户价、进价 |
| `salesOrders` | 表内订单编号、客户编码、商品编码、数量 | 仓库编码、单位、单价、配送地址ID、整单优惠、抹零、单据备注、行备注、原单号 |
| `archivedBills` | 客户名称、账单日期、总金额 | 表内订单编号、原单号、单据备注、商品名称、单位、数量、单价、行金额 |

- 只收 UTF-8 CSV 和 XLSX。上传前单文件最多 4 MiB，XLSX 展开后最多 32 MiB、256 个压缩项。每份表最多 5,000 个非空数据行、32 列，每格最多 32,767 个字符。XLSX 模板在“导入数据”页填写，保留“说明”“示例”两页即可。外部单页工作簿也接受其他页名。CSV 请替换示例行。
- 第一条非空行是表头。可删去选填列、调整列顺序。重复或未知表头、超限文件、公式和数值格式的编号需要先修复。编号和条码用文本输入，含前导零时推荐 XLSX。金额最多两位小数，单价最多六位。账单日期推荐 YYYY-MM-DD。
- 商品兼容“默认售价”和“默认进价”两个旧列名。同一价格不要同时给新旧列。缺编码预检生成候选，保存时再次查重。缺零售价显示待定，显式零另行保留。按目录生成助记码和基础单位。同名同单位只提示，编码和条码冲突会阻塞整批。
- 销售和留档在文件内按表内订单编号组单，留档未填时每行一单。同组非空单头应一致，客户编码可只填一次。留档缺商品明细仍可保存，按原总额记录一次，明细行金额齐全却对不上时提示核对。原单号用于跨文件防重。
- 销售没填仓库时按批次默认仓库或唯一启用仓库补全，单位只能自动选择唯一有效项。缺有效默认地址时需选地址或填配送快照。数量可填 0.5 箱等十进制值，必须能精确换成整数基础量。整单优惠和抹零默认零。单价留空走现行报价规则，缺价或多候选须人工核价。文件明确的零价及手工价均保留。确认时自动选批。

## 接口与重试

以 [OpenAPI](contracts/api-contract.openapi.json) 为准。下表路径统一加 `/api/v1`。所有操作需要管理员会话，写请求还需合法 Origin、`X-CSRF-Token` 和 `Idempotency-Key`。同一操作网络重试复用原键和原请求，用户修改、复核或再次发起提交时用新键。

| 请求 | 含义 |
| --- | --- |
| GET `/transfer/templates/{kind}?format=xlsx` | 下载模板，格式可选 csv、xlsx |
| POST `/transfer/imports` | 单文件预检，返回 201 和批次首屏。错误见文件和条目两级 issues |
| GET `/transfer/imports` | 按创建时间倒序恢复批次 |
| GET `/transfer/imports/{batchId}` | 读取条目、汇总计数及 nextCursor。两种分页都支持 limit 和 cursor，默认 50、最多 200 |
| POST `/transfer/imports/{batchId}/commit` | 商品或留档整份提交，正文传批次 version |
| PATCH `/transfer/imports/{batchId}/items/{itemId}` | 修改尚未成功的销售候选，正文传条目 version。行修改按 sourceRow 定位 |
| POST `/transfer/imports/{batchId}/items/{itemId}/confirm` | 正文传条目 version。仅对勾选项逐张调用，每张独立提交 |
| GET `/archived-bills` 和 `/archived-bills/{id}` | 按 customerName、originalNumber、dateFrom、dateTo 查询及查看详情，日期含首尾 |
| GET `/products/export` | 指定 format，沿用商品筛选 |
| GET `/orders/export` 和 `/archived-bills/export` | 指定 format 及 view，summary 导出单头，lines 导出明细 |

预检正文示例。示例的 contentBase64 是“商品名称,基础单位”及一行“茶,杯”的 UTF-8 数据。

```json
{
  "kind": "products",
  "format": "csv",
  "fileName": "商品.csv",
  "source": "daily",
  "contentBase64": "5ZWG5ZOB5ZCN56ewLOWfuuehgOWNleS9jQrojLYs5p2vCg=="
}
```

只在销售模式允许传 defaultWarehouseId。source 是稳定的外部来源标识，默认 daily，建议每个外部系统固定一个。相同来源、业务类型和原单号只允许一次成功写入。无原单号时按文件内容摘要及组位置防止原文件重复提交，编辑过的文件需自行核对是否重复。内容相同且已完成的文件会返回原批次。销售批次已有部分订单成功时，在相同来源和默认仓库下重传原文件也会恢复该批次，保留所有人工修正和失败状态。冲突时核对原批次和条目 ID。未提交的候选不会创建销售草稿或预占库存。

复核第 3 行的数量、重新取得自动报价时可向条目发送以下 PATCH 正文。

```json
{"version":1,"lines":[{"sourceRow":3,"quantity":"0.5","unitPrice":null}]}
```

提交时使用返回的新版本。确认返回 200 仍需看 status，failed 表示已回滚该单，可根据 lastError 复核后重试，committed 的 result 保存正式单 ID、XC 编号及确认时的版本。库存不足不会留下草稿。销售预检行包含单位版本 unitVersion、包装倍率 multiplierBase 和可换算时的基础量 quantityBase。客户、包装或报价变化须重新复核，文件已填单价时也须核对倍率。正式销售后续按常规改单，原导入结果保持不变。商品或留档提交遇错时整批回滚，修正源文件后重新预检。

导出始终按一次一致性快照读取所有匹配记录，忽略页面展示范围。销售沿用订单及明细筛选，时间范围左闭右开，商品名称、仓库等取当前订单版本快照。销售汇总和明细同时保留正式单号与导入原单号。销售明细附加商品编码快照、包装倍率、基础量，不重复写单头金额，纯总额留档无虚构明细。CSV 给有公式风险的文本加单引号，原始负数按数值导出。XLSX 标识按文本写，超出 Excel 精度的数值按十进制文本保留，超出工作表行数自动续页并重复表头。

## 升级与验证

从旧模块选择性复用 spreadsheet 和 spreadsheet-xlsx 的模板、CSV、压缩包、XML 解析和流式写入，batch、storage、archives 的批次与留档结构，以及 products、sales-import、sales-review、exports 和相关测试。旧实现的缺价补零、重复留档、整数数量、独立销售查询和旧编号断言已按当前规则调整。旧工程的 009 迁移与当前订单快照迁移重号，改为增量 018，并增加原行、来源摘要、确认版本与唯一成功映射。保留既有 009 至 012 和 XC 序列。

应用只使用当前仓库和锁文件。CSV 使用 csv-parse，ZIP 使用 yauzl 和 yazl，三者均为 MIT 许可。XML 使用 ISC 许可的 saxes。按仓库流程安装依赖、更新数据库并部署后端。需要回退功能时先关闭导入入口并保留批次、来源及关联，已确认销售按正常业务纠错。

```sh
npm run check:generated -w @huoyoupu/contracts
npm run typecheck -w @huoyoupu/api
node --conditions=development --import tsx --test apps/api/test/transfer-spreadsheet.test.ts
env -u TEST_DATABASE_URL TMPDIR=/tmp npm run test:db -- apps/api/test/transfer-*.db.test.ts
```
