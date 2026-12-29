# 采购入库与供应商往来

管理员在到货时开采购单。草稿只保存资料，确认后才建立仓库批次、应付和本次选定的付款。所有路径都以 `/api/v1` 开头。写请求使用管理员会话、`X-CSRF-Token` 和 `Idempotency-Key`。网络中断后原样重试，响应头 `Idempotency-Replayed: true` 表示服务端重放已完成的结果。改动内容或版本后须换键。

## 从旧入库接口升级

`POST /receipts` 继续接受 `kind=opening` 的整数期初入库。原 `kind=purchase` 写入返回 HTTP 409 和 `RELATED_RECORD_CONFLICT`。即使填入供应商参考文字也不能创建采购。历史收货仍可通过 `GET /receipts` 和 `GET /receipts/{receiptId}` 查询，不会自动生成债务。

1. 用 `GET /suppliers?q=关键字&active=true` 查找供应商，或用 `POST /suppliers` 提交编码、名称及选填的联系人、电话、地址和备注。编码按首尾空格清理及大小写归一判重。同名不同编码分开记账。
2. 用既有商品搜索及条码接口确定商品和单位，再查 `GET /suppliers/{supplierId}/purchase-quote?productId=…&unitId=…`。取最近有效的同单位非零采购价，依次检查正式交易、已核实历史和单位默认进价。无价时返回 `manual`，无法排序的多价返回 `ambiguous` 和候选。明确输入的零价可保留，赠品须填零价。
3. 用 `POST /purchases` 保存草稿，行仓库缺省时使用单头默认仓库。编辑时 `PATCH /purchases/{purchaseId}` 提交完整草稿及 `expectedVersion`。包装可输入十进制字符串，换算后必须是整数基础量。单价最多六位小数，金额以元为单位，精确到分。
4. 确认前查询 `GET /suppliers/{supplierId}/balance`。以采购草稿的版本及供应商账户版本提交 `POST /purchases/{purchaseId}/confirm`。本单实付与抵扣之和不得超过本单应付。任一仓库或付款失败都会保留草稿。收到版本冲突后先重新查询，核对变化再提交。
5. 用 `GET /purchases` 按 `number`、`supplierId`、`productId`、`warehouseId`、`status`、`from` 和 `to` 筛选，时间区间含起点、不含终点。传 `cursor`、`limit` 翻页。用 `GET /purchases/{purchaseId}` 的供应商、商品、单位、费用、仓库快照打印，保留 `receiptId` 和 `batchId` 供追溯。用 `POST /purchases/{purchaseId}/copy` 提交 `expectedVersion`，为可用明细重新建草稿。复制时重新获取自动价，保留手填价、明确输入的零价和赠品标记，付款、费用和批次不会沿用。

### 报价复核

每次查价都返回 `priceVersion`，它是与供应商、商品、包装和报价来源绑定的 64 位小写十六进制字符串。保存、重开和编辑草稿时逐行保留价格来源。

| 价格来源 | 提交方式 |
| --- | --- |
| 自动带价 | 传 `priceOrigin=auto`、原样的 `priceVersion` 和报价的 `unitPrice`。保留单价精度，最多六位小数。同价换来源也须复核。 |
| 人工定价 | 传 `priceOrigin=manual` 和选定的单价，清除旧版本。无报价或有多个候选价时由管理员决定。 |
| 赠品 | 传 `priceOrigin=gift` 或 `gift=true`，单价须为零。 |

兼容旧请求时，未传来源但带版本的行视为自动价，来源和版本都没传的普通行视为手填。创建、修改和确认时，若自动价缺少版本、报价已变、单价不符或当前无唯一有效报价，服务端返回 HTTP 409 和 `VERSION_CONFLICT`。例如 `details.fieldErrors[0]` 的 `field=lines.1.unitPrice`、`code=PRICE_CHANGED` 表示第二行需要复核。重新查价后，由管理员选择使用新报价或手填，换幂等键保存并用最新草稿及账户版本确认。

### 管理员请求示例

以下标识均为示例，使用时换成当前库记录。创建草稿的请求正文如下。

```json
{
  "supplierId": "31000000-0000-4000-8000-000000000001",
  "receivedAt": "2025-02-01T00:00:00+08:00",
  "warehouseId": "31000000-0000-4000-8000-000000000002",
  "lines": [
    {
      "productId": "31000000-0000-4000-8000-000000000003",
      "unitId": "31000000-0000-4000-8000-000000000004",
      "quantity": "2.5",
      "unitPrice": "24"
    },
    {
      "productId": "31000000-0000-4000-8000-000000000003",
      "unitId": "31000000-0000-4000-8000-000000000004",
      "warehouseId": "31000000-0000-4000-8000-000000000005",
      "quantity": 2,
      "unitPrice": "20"
    }
  ],
  "fees": [{"name":"运费","payee":"external","amount":"10.00","capitalize":true}]
}
```

已有 80 元预付，账户版本为 2。示例确认正文如下。

```json
{"expectedVersion":1,"accountVersion":2,"credit":"80.00","payment":"20.00"}
```

两行货款 60 元和 40 元。外部运费按比例入成本，批次分别为 66 元和 44 元，应付 100 元，实付只新增 20 元。若 `payee=supplier` 则费用也计入应付。费用按最大余数法逐分分配，同余数按行序。手工分配时 `allocations` 按行提供每笔分摊额，合计必须等于该项费用；货款全为零且需要计入成本时必须指定。未计入成本的费用不分配。

## 退货与退款

关联原采购时使用 `POST /purchases/{purchaseId}/returns`。每行提交 `purchaseLineId`、实际的 `warehouseId` 和 `batchId`，以及商品、单位、数量、退货单价。多批次拆为多行。服务端共同检查原单供应商、累计退货数量、退货金额上限和实际可用库存。同价拆退按累计比例处理分尾差。无原单退货使用 `POST /purchase-returns`，必须填写 `reason` 并指定实物批次，省略原行标识。两种请求都带 `supplierId`、`accountVersion` 及 `returnedAt`。

以 `GET /purchase-returns` 和 `GET /purchase-returns/{returnId}` 核对冲减应付的金额、实际出库成本及两者之差。费用不随货款自动退回。已付款采购退货会先释放过量核销，退货单本身不产生资金流入。供应商实际退回资金时才登记退款。供应商可用 `PATCH /suppliers/{supplierId}` 传 `expectedVersion` 和 `active=false` 停用，仍可处理历史退货和往来。

## 对账和资金处理

以下路径均接在 `/suppliers/{supplierId}` 后。写操作的 `expectedVersion` 取自最新账户余额，供应商资料版本独立维护。正净额表示应付，负净额表示余额。管理员余额响应示例如下。

```json
{"id":"31000000-0000-4000-8000-000000000001","supplierId":"31000000-0000-4000-8000-000000000001","version":2,"net":"-80.00","unpaid":"0.00","available":"80.00","refundable":"80.00"}
```

| 操作 | 核对方法 |
| --- | --- |
| `POST /opening` | 期初只登记一次。逐项列明原业务日、核准金额、依据及可选旧单标识。正数表示欠款，负数表示预付，分项之和必须等于期初净额，不另记收付。 |
| `GET /unpaid`、`GET /ledger` | 用未付项的 `id` 作为核销目标，未分配来源的 `id` 作为可选抵扣来源。通过 `remaining`、`allocations` 和 `releasesId` 核对剩余及释放。 |
| `POST /payments` | 提交实际付款 `amount` 和 `effectiveAt`。不填目标时优先结清原业务时间较早的未结项。指定 `targets` 时逐项填写 `targetId` 和 `amount`，合计必须等于实付。独立预付传 `prepayment=true`。 |
| `POST /allocations` | 指定 `targets`，可选 `sourceId`。限本供应商有效余额及目标剩余，抵扣不新增实付。 |
| `POST /refunds` | 提交实际收到的金额和发生时间。不能超过当前和退款当时均可用的未分配资金及可退净余额。 |
| `POST /entries/{entryId}/reverse` | 填写纠错原因。已关联退款的付款须先冲正依赖退款，再处理付款。原记录、冲正和释放轨迹均保留。 |
| `POST /statements`、`GET /statements?month=2025-03` | 按上海时区生成、查询并打印指定月份快照。重生成累计版本，跨月冲正计入冲正月，保留旧快照。 |

切换前的实际付款、退款、采购和退供必须先纳入接管核对，不能在期初余额上再次入账。正式入账时间须同时满足全局切换时点与本供应商期初时点的下限。零余额且没有期初分项的供应商仍受全局切换时点约束。早于切换时点的采购可存为草稿，确认时整单回滚，不增加库存或应付。期初分项不得晚于上海切换日，关联旧采购必须早于切换时点，并扣除已经核实的历史退供。自动付款按原业务日期和发生时间从早到晚核销，同一时刻用稳定标识确定顺序。

期末净额等于期初净额加本月期初接管调整和采购应付，减退货和实付，再加实退。本月冲正按对应资金方向冲减。费用、未结项和核销明细用于核对，不重复加到资金流水。

员工访问采购、供应商和对账接口均返回 HTTP 403。接口只返回错误信息，示例中的请求标识和提示文字以实际响应为准。

```json
{"code":"FORBIDDEN","message":"无权执行此操作","requestId":"req-7","retryable":false}
```

## 验证

运行 `env -u TEST_DATABASE_URL TMPDIR=/tmp npm run test:db -- apps/api/test/purchase.db.test.ts`。测试在临时 PostgreSQL 中执行，覆盖权限、旧入口、并发版本、第二仓写入失败、定向及自动分配、分摊、退供、实退和月结。销售与退供争抢同一批次另见 `apps/api/test/five-changes-acceptance.db.test.ts`。
