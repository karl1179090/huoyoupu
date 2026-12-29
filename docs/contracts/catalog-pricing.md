# 商品包装与销售报价接口

以下路径都以 `/api/v1` 开头。目录与核价接口仅供管理员使用。写请求沿用登录会话、CSRF 令牌与幂等键。重复提交同一请求时复用原幂等键。

## 商品与客户

商品的 `category` 是可搜索的分类名称，最长 100 字符。创建时省略则为空字符串。各单位独立定价，修改瓶价不调整整件价。基础单位和包装单位均接受下列价格字段，值是非负十进制字符串，最多六位小数。

| 字段 | 含义 | 缺省与清空 |
| --- | --- | --- |
| `defaultSalePrice` | 零售价 | 未设置时仍返回兼容值 `"0.000000"`，同时 `defaultSalePriceSet=false`。显式零的标记为 true |
| `wholesalePrice` | 批发价 | 未设置为 null |
| `keyAccountPrice` | 大客户价 | 未设置为 null |
| `defaultReceiptCost` | 默认进价 | 未设置为 null。修改不重算历史入库成本 |

创建时缺省或传 null 表示未设置。PATCH 时省略表示保留，传 null 表示清空。客户的 `priceTier` 取 `retail`、`wholesale` 或 `key_account`，默认零售。修改客户或单位须传当前 `expectedVersion`。

`POST /products` 的请求示例如下。

```json
{
  "code": "P100",
  "name": "茶饮",
  "category": "饮料",
  "baseUnit": {"name": "瓶", "defaultSalePrice": "3"},
  "units": [
    {"name": "件", "multiplierBase": 12, "defaultSalePrice": "32", "wholesalePrice": "30", "keyAccountPrice": "28", "defaultReceiptCost": "23"}
  ]
}
```

## 规格核对

1. 先用商品单位接口建立可独立引用的包装单位。若现用件为 50 瓶且历史件为 60 瓶，分别建立两个单位，已有交易或已核准映射的倍率不能直接修改。
2. 向 `POST /products/{productId}/packaging-candidates` 提交下方样例，`expectedVersion` 取商品版本。仅单一的 `1*整数`、`1x整数` 或 `1×整数` 会产生建议值，多层包装或缺失规格保留原文。候选不参与换算。
3. 用同一路径 GET 查看来源和受影响行。管理员核对真实映射后向 `POST /products/{productId}/packaging-candidates/{candidateId}/approve` 提交候选的 `expectedVersion`、商品下的 `unitId`、`unitVersion` 和人工确认的 `multiplierBase`。只有有效单位的版本和倍率都匹配才能批准。
4. 仅 `approved` 可作为核准依据。商品版本或绑定单位版本改变后，原记录返回 `stale`，按新版本重新登记。不同幂等键重复核准返回 409，历史记录保留。

```json
{
  "source": "历史销售样表",
  "specification": "1*60",
  "unitName": "件",
  "affectedRows": ["S1001/1", "S1008/3"],
  "expectedVersion": 2
}
```

## 报价状态与历史

`GET /customers/{customerId}/price-quote?productId=…&unitId=…` 只查询指定客户、商品和单位。依次尝试本系统有效成交 `history`、核实的旧成交 `legacy`、客户专属价 `customer_rule`、对应等级价 `tier` 和本单位零售价 `default`。零价、净额耗尽、全退和作废行不自动定价。历史源读取失败返回 503。

| status | source | unitPrice | 操作 |
| --- | --- | --- | --- |
| `quoted` | 上述五种来源之一 | 正价字符串 | 带出单价，保存报价版本 |
| `manual_required` | `manual` | 空字符串 | 等待管理员填写 |
| `selection_required` | `ambiguous` | 空字符串 | 展示 candidates 中的原单、日期与价格，等待人工确认 |

`recent` 最多包含十条可用成交。原系统时间只到日期时，`sourcePrecision=date`、`sourceDate` 为原业务日，`sourceConfirmedAt=null`。本系统按首次确认时间排序，明细按位置倒序，取未退净额折算的单位价。旧单按原业务日和可靠时刻排序。若同日存在多个无法确定先后的不同正价，`candidates` 保留所有可能的最近记录，数量不受十条限制。仅日期已知时不得把列表顺序用作先后顺序。普通留档不参加报价或购买筛选。

批发等级价示例中，版本值仅用于演示，提交时须原样传回本次响应中的值。

```json
{
  "unitPrice": "30.000000", "source": "tier", "status": "quoted",
  "priceVersion": "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
  "sourceOrderId": null, "sourceOrderNo": null, "sourceRevisionId": null,
  "sourceLineId": null, "sourceDate": null, "sourcePrecision": null,
  "sourceConfirmedAt": null, "sourceNetAmount": null, "recent": [], "candidates": []
}
```

将每次报价与当前行、客户、商品、单位、数量和请求序号关联，丢弃过期响应。自动价提交 `priceOrigin=auto`、`priceVersion` 和 `unitPrice`。服务端在确认和重新定价时复核，差异以 HTTP 409、`VERSION_CONFLICT` 和 `details.fieldErrors` 返回。管理员手填或选择候选后使用 `manual`，明确赠品用 `gift` 且单价须为零，文件显式单价用 `import`。旧请求没有来源和版本时按显式手工价处理。不得将空字符串自动转换成零。
