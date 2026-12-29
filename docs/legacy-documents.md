# 历史业务凭据

旧系统的数据由一次性迁移工具写入。接口都以 `/api/v1` 为前缀，要求登录。写接口还要求有效 Origin、CSRF 令牌与幂等键。历史单据没有修改、删除、确认或作废接口。正式订单、旧系统凭据和日常表格留档分别查询，不能混用三类 ID。

## 来源和查询

- `GET /legacy-documents` 支持 `source`、`kind`、`originalNo`、`from`、`to`、`partyName`、`customerId`、`supplierId`、`productId`、`warehouseId`、`limit` 和 `cursor`。日期是上海自然日，两端包含。单号和名称按字面子串匹配，商品和仓库必须匹配同一行。按原业务日期和 UUID 降序翻页，换筛选条件或身份后重新从第一页查询。
- `total` 和 `totalAmount` 统计整个筛选结果，每单只计一次。按商品筛选后返回命中单据的整单金额。混合业务类型或存在缺失金额时，合计金额返回 `null`，避免把不宜相加的账项混在一起。金额单位为元，保留两位小数，单价保留六位。退货金额为负，已退数量和已退金额是正向累计值。
- `GET /legacy-documents/{legacyDocumentId}` 按历史 UUID 读取原单和明细。来源名、业务类型与原单号共同标识一笔凭据。相同商品重复出现时按原行次序分别保留。只有日期的原单保留 `businessDate`，`occurredAt` 为 `null`。原量在 `quantityText` 中保留，缺少换算依据时 `quantityBase` 为 `null`。
- 员工只能读取历史销售。管理员可查采购、销售及双方退货、收付款、库存事件和快照。管理员详情额外包含 `batchId`、原状态、来源证据、当前核销、切换后退货及关联记录。证据字段是私有 JSON 文本，避免复制到日志、模型、普通导出或客户联。原收付款和退货只能沿经核实的关联追溯，`links[].verified=false` 仅表示候选。

## 复核与报价

管理员向 `POST /legacy-documents/{legacyDocumentId}/lines/{lineId}/reviews` 提交复核依据。下例从初始版本确认切换前退过两瓶共 20 元。

```json
{
  "expectedVersion": 0,
  "verified": true,
  "returnedQuantityBase": 2,
  "returnedAmount": "20.00",
  "reason": "已对照原退货单和出库凭据，核实单位倍率及原成交行"
}
```

`expectedVersion` 取该行的 `reviewVersion`。提交的是切换前累计已退量和金额。核实与切换后退货均先锁同一条原行，按已发生的新退货校验剩余额度。旧版本返回 409，数量或金额超限返回 422。每次核实都追加证据和审计，保留导入时的行。缺少可靠依据时传 `verified=false`。没有商品、单位或基础量的行须先在迁移预检中处理，不能仅靠核实标志补齐缺失换算。

销售报价只纳入已核实、未全退、有有效成交价且倍率仍匹配的历史记录。只有日期且同日存在多个有效价格时须人工选择。历史订单详情的 `originalStatus` 与当前 `outstanding` 分开，后者缺少期初项时返回 `null`。冲正会保留原分配和释放记录。管理员历史销售详情中，可核实的行返回 `returnState`。退货时原样使用 `returnState.expectedVersion`，可退上限 `returnableQuantityBase / returnableAmount` 已扣除切换前核实的已退量和切换后的退货。缺少该状态时不能直接退货。复核使用独立的 `reviewVersion`。具体核销及返库操作见 [往来说明](finance.md)。

## 复制为当前草稿

管理员用 `GET /legacy-documents/{legacyDocumentId}/copy` 取得销售或采购的草稿输入建议。此步骤不保存新单、不占库存。先检查单头和各行的 `issues`，停用主体、商品、仓库、无效单位或倍率需要重新选择。用 `sourceLineId` 定位原行，不可当作正式行 ID。

1. 核实当前客户和配送地址，或供应商及收货时间，再复核成交价和数量。使用当前有效的商品、仓库、单位和价格。
2. 销售提交 `POST /orders`，为每行生成新的 `clientLineId` 并指定分配方式，按当前业务录入优惠和抹零。采购提交 `POST /purchases`，传入当前的 `receivedAt`、仓库和费用。两个接口仅传现行草稿契约中的字段。
3. 正式草稿重新分配编号并校验主档。不继承历史收付款、旧核销、退货和打印状态。打印原件使用[历史打印入口](printing.md)。

## 自动化验证

在仓库根目录执行 `env -u TEST_DATABASE_URL TMPDIR=/tmp npm run test:db -- apps/api/test/legacy-documents.db.test.ts apps/api/test/legacy-finance.db.test.ts apps/api/test/*print*.db.test.ts`。测试使用合成数据和临时 PostgreSQL，覆盖历史映射、权限、草稿、重打、未收、冲正和退货。
