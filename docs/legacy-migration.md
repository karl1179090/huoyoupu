# 年度数据接管操作手册

适用于单商家在新系统尚未发生业务时接管多个年度的 XLSX 导出。旧交易进入可查询的历史表。正式账只写最终核准的每仓每商品库存、逐客应收和逐供应商应付。工具不会重放销售、采购或收付款，也不会推测历史成本。

**演练只使用合成数据。** 正式停录、最终导出、备份、发布、解锁、撤销和改接数据库均须确认维护窗口、责任人与独立授权。未通过核对时始终只允许一个系统录单。不要把工作簿、调整、审批、私有报告、备份或连接信息放入仓库、工单和共享日志。

## 1. 准备

在同一交付版本执行 `npm ci` 和 `npm run build:backend`，确认两库已完整迁移，包含 `019_legacy_migration.sql`、`020_reporting_coverage.sql` 和 `021_statement_reconciliation.sql`。数据库角色应能访问本应用专用 schema 的全部表，发布角色须能管理停写触发器。隔离库与正式库分开配置，普通 API 账号不得持有发布权限。通过受控运行环境注入 `LEGACY_SANDBOX_URL`、`LEGACY_LIVE_URL`，不要把值放在命令行。预检完全离线。

建立仓库外私有目录，限制为操作人可读写。下文的 `$D` 是该目录，`$ADMIN` 是目标已启用管理员 UUID。各次运行创建随机子目录并以 0600 保存报告。

```sh
umask 077
D="$(mktemp -d)"
mkdir -m 700 "$D/reports"
npm run legacy:migrate -- --help
```

在该目录内建立 `manifest.json`，工作簿路径相对清单目录。年度必须与起止日期一致，日期区间两端均含。覆盖不完整会出现在报告中。下例是两个合成年度。

```json
{
  "source": "synthetic",
  "cutoff": "2025-01-01T00:00:00+08:00",
  "stoppedAt": "2024-12-31T20:00:00+08:00",
  "workbooks": [
    {"year": 2023, "from": "2023-01-01", "to": "2023-12-31", "path": "2023.xlsx"},
    {"year": 2024, "from": "2024-01-01", "to": "2024-12-31", "path": "2024.xlsx"}
  ],
  "adjustments": []
}
```

建议在上海时间零点切换。非零点切换时追加 `stoppedDocuments`，用销售出库、采购入库、销售收款、采购付款四个键分别列出当日全部单号数组，空表用空数组。另提供 `lastNumbers`，逐表列出停录核实的最后单号。工具核对集合与单号归属，不根据文件顺序推断先后。停录后必须重导覆盖新增期间的最终工作簿并重做试算。

## 2. 核对表头与原值

首行表头、编号列用文本，保留前导零。日期用 YYYY-MM-DD 或有日期样式的 Excel 整日。金额按元填写，至多两位有效小数，单价最多六位小数。原始数量使用十进制，不接受指数。基础量及倍率必须可精确换成安全整数。数值型编号、未知列、重复页、缺页、跨期、公式、宏、外链、异常布局会被拒绝或列为阻塞。实际字段名与下表不一致时，先核准映射，再在私有目录准备保留原值的副本并保留原文件及转换证据。

| 工作表 | 必需表头 | 可选与核对项 |
|---|---|---|
| 商品 | 编号、名称、单位 | 单位为基础单位。规格、比例、品牌、分类、零售价、批发价、大客户价、采购价、属性、货位、最低库存 |
| 客户、供应商 | 编号、名称 | 联系人、电话、地址、备注。缺联系人不生成配送地址 |
| 销售出库、采购入库 | 单号、日期、数量、单位、金额 | 补充客户编号或供应商编号、商品编号，缺编号时须能按主体名称、商品名称与规格匹配。单价、仓库、比例、状态 |
| 销售收款、采购付款 | 单号、日期、金额 | 客户编号或供应商编号、主体名称、账户。负数单列，不按同号推测核销 |
| 其它入库、其它出库、生产组装、转仓调拨、库存调整 | 单号、日期 | 仅允许空页，非空会阻止切换，须先增加并验证对应业务映射 |
| 库存 | 商品编号、仓库、单位、数量、金额 | 仓库文本用于创建同编码同名仓库，先统一实际仓库口径 |
| 客户欠款、供应商欠款 | 客户编号或供应商编号、余额 | 正数表示欠款，负数表示预收或预付。最终应逐主体列示，零余额也须有证据 |

每本最多 64 MiB、展开后 256 MiB、24 页，每页至多 250,000 个非空行、80 列，单元格最多 8,192 字符。运行总量受 50 本、256 MiB 压缩总量和 500,000 行约束。按实际行解析，忽略错误的 A1 范围声明。XML 按流解压，规范化的行、映射和报告在内存中保留。大批量执行前先在等规模隔离库测量内存、锁等待、备份和恢复时间。

## 3. 只读预检与审批

```sh
npm run legacy:migrate -- inspect --manifest "$D/manifest.json" --out "$D/reports"
```

查看 `inspection.json`。文件索引 `file` 从 0 开始，按清单顺序定位，工作表 `row` 从 1 开始。逐表核对 `plan.stats`、原始快照 `snapshots`、多重集去重后的 `documents`、正负汇总 `totals`、`duplicates`、`stocks` 和 `accounts`。同号重复行在一张单内保留，重复年度相同内容只取一次。异内容及混向交易必须核对原件。新旧单共享编号不会建立资金或退货关系。

`problems` 中的 block 要修复来源或映射，review 要逐项签认，info 包含基线缺失等提示。只有 info 可以继续。针对每个 review，在 `adjustments` 数组中加入如下对象。复制真实的 key 与 fingerprint，行序变化不影响相同内容核准，字段变化后重新核对受影响项。以下为合成示例，所有金额都用字符串。

```json
{
  "key": "从待确认项复制",
  "fingerprint": "从待确认项复制",
  "reviewer": "合成审核员",
  "reviewedAt": "2025-01-01T00:10:00+08:00",
  "reason": "核对合成未结清单",
  "value": {
    "items": [
      {"originalNo": "S1", "amount": "30.00", "businessDate": "2024-12-30", "reason": "原单部分收款后未结"},
      {"amount": "100.00", "businessDate": "2023-12-31", "reason": "独立前期差额"}
    ]
  }
}
```

| 问题 | value 内容与限制 |
|---|---|
| 作废或取消 | `{"exclude":true}`，从业务与期初排除，原始行作为迁移证据保存 |
| 单价与行金额不符 | 核实折扣和实际成交额后用 `{"acceptAmount":true}`，原价仍不作为自动报价或退货依据 |
| 档案歧义 | `{"code":"001"}`，指定核准的最新档案编号 |
| 规格或倍率 | `{"multiplier":60,"unitName":"旧箱60装"}`，同名不同倍率须核准独立单位名。历史原文保留原名 |
| 历史量无法换算 | `{"displayOnly":true}`，保留原量且不得用于直接报价或库存 |
| 实盘和补成本 | `{"quantityBase":2,"amount":"6.00"}`。实盘后不得为负。零成本、零量残值排除和历史独有档案用 `{}` 加核准原因 |
| 逐主体期初 | items 填有符号分项。旧单未结须带 originalNo 和准确日期，独立差额、预收、预付不填单号。即使净额为零也可保留双向分项 |

逐行核准负库存、零成本与残值，再按仓、商品合并，原金额减排除金额加调整金额必须等于核准金额。3 瓶合计 10.00 元时成本 3.333333 元，按分复算仍为 10.00 元。零量残值不建批次。逐户核验上年余额加期间净交易减期间实际净收付。缺连续基线时显示 null，禁止补造现金。旧退货无法证明原单时，同主体同商品的相关销售或采购保留待核状态。完成历史行核实前不能自动报价或再次退货。

## 4. 隔离库演练

正式库必须没有业务。迁移不会覆盖已有档案，编码冲突要先核实。由数据库管理员在正确实例核对数据库名后，单独登记目标。登记表只允许一条记录。初次模拟可以在独立演练库直接登记 sandbox。

```sql
SELECT current_database();
INSERT INTO legacy_migration_target(purpose) VALUES ('sandbox') RETURNING id, database_name;
```

停录后进入维护窗口，停止 API 写入和后台任务，核对最终文件。由获授权人员在正式目标登记 live，记录返回的 `$LIVE_ID`。使用现有 `scripts/database-backup.mjs` 在受控连接环境中备份，再在单独创建的空库恢复。每次分别配置该脚本的 DATABASE_URL_FILE，切勿把恢复命令指向正式库。

```sh
node scripts/database-backup.mjs backup "$D/baseline.dump"
shasum -a 256 "$D/baseline.dump"
# 切到独立空库的连接配置后再执行
node scripts/database-backup.mjs restore "$D/baseline.dump"
```

恢复库带有原目标登记。只在已经确认无误的隔离恢复库更新该登记。记录返回的 `$SANDBOX_ID`，核对正式库和恢复库的业务及审计基线。

```sql
SELECT current_database();
UPDATE legacy_migration_target SET id=gen_random_uuid(), purpose='sandbox', database_name=current_database()
  WHERE purpose='live' RETURNING id,database_name;
```

```sh
npm run legacy:migrate -- simulate --manifest "$D/manifest.json" --out "$D/reports" --target "$SANDBOX_ID" --actor "$ADMIN"
```

试算调用实际业务服务，在同一事务内读回单据、原量、基础量、金额、期初分项、库存和往来，最后回滚。重复运行应得到相同的 `simulate.json`。核对恢复时长、批准人、备份摘要和试算结果后，由批准人复制该文件并增加以下字段形成 `approval.json`。

- `liveId` 为已核对的正式目标 UUID。
- `expiresAt` 为带时区的审批到期时间。
- `approvedBy` 和 `restoreRecord` 分别记录批准人、恢复演练证据编号。
- `backupDigest` 为本次备份的 64 字符小写 SHA-256。

保留原 `fingerprint`、`baseline`、`sandboxId` 和 `actorId`。批准人通过独立受控渠道下发审批文件的 SHA-256 至 `LEGACY_APPROVAL_SHA256`。执行人不能用未审批文件自行替换该值。任何文件、工具、契约、基线或目标变化均需重新核对并试算。

## 5. 发布、核验和解锁

下列命令仅在对应授权生效后执行。发布会再次核对恢复库和正式库的基线，锁定业务表，拒绝并发写入。入账、凭据、来源映射和停写保护在同一事务提交。任一步骤失败先核对当前状态，禁止直接重放单笔业务。

```sh
LEGACY_AUTHORIZE="apply:$LIVE_ID" npm run legacy:migrate -- apply --manifest "$D/manifest.json" --out "$D/reports" --target "$LIVE_ID" --actor "$ADMIN" --approval "$D/approval.json" --backup "$D/baseline.dump"
npm run legacy:migrate -- verify --manifest "$D/manifest.json" --out "$D/reports" --target "$LIVE_ID"
```

提交后保持停写。响应丢失可先用 verify 读取批次，也可用相同清单重复 apply 获取原报告。复核出现差异时继续停写，保全两库和报告并调查。查验通过后从 `apply.json` 或 `verify.json` 取得批次 `id` 为 `$BATCH`，单独授权解锁，再仅启用新系统。

```sh
LEGACY_AUTHORIZE="release:$LIVE_ID" npm run legacy:migrate -- release --manifest "$D/manifest.json" --out "$D/reports" --target "$LIVE_ID" --batch "$BATCH"
```

## 6. 撤销边界与清理

先停止应用与后台写入，另存当前库备份、批次及审计证据。检查隔离恢复库仍与切换前基线一致，并使用原备份摘要和原登记 ID。必要时在独立空库重新恢复，核对身份后沿用此前登记的隔离 UUID。已有后续销售、库存、收付、审计、单号序列等变动或不能证明安全时禁止整批撤销，改走有记录的增量冲正。

```sh
LEGACY_AUTHORIZE="rollback:$LIVE_ID" npm run legacy:migrate -- rollback --manifest "$D/manifest.json" --out "$D/reports" --target "$LIVE_ID" --batch "$BATCH" --backup "$D/baseline.dump"
```

rollback 核对双方水位并保持原库停写。仅在报告中 `readyForExternalSwitch` 为 true 且运维另行批准后，才可由运维执行外部连接切回，核对库身份、权限和服务状态，保证只有一个写入端。工具不会在原库删除不可变流水、清库、自动覆盖恢复或更改部署连接。恢复完成后在外部保存撤销报告。

按保留策略加密保存最终导出、核准清单与备份。仅分享脱敏的统计、问题类别、耗时和运行号。销毁过期工作副本、临时恢复库和诊断输出，记录处置人、时间、范围和验证结果，撤销临时权限并清理授权环境变量。

## 合成验收

```sh
env -u TEST_DATABASE_URL TMPDIR=/tmp npm run test:db -- apps/api/test/legacy-migration.test.ts apps/api/test/legacy-migration.db.test.ts
```

测试在临时 PostgreSQL 中创建两个数据库，用合成数据验证整本读取、停录后文件变化、审批替换、并发写入、事务中断、成功重试、提交后核验失败保持停写及已有新业务拒绝撤销。隔离恢复耗时和测试进程峰值内存由测试诊断输出提供，不能据此承诺实际生产停机时长。
