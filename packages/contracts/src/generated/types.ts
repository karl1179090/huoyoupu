export interface paths {
    "/auth/session": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 读取身份或获取登录前 CSRF 挑战 */
        get: operations["getSession"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/auth/login": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 登录并轮换会话 */
        post: operations["login"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/auth/logout": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 退出并撤销会话 */
        post: operations["logout"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/users": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 账号列表 */
        get: operations["listUsers"];
        put?: never;
        /** 创建账号 */
        post: operations["createUser"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/users/{userId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** 修改角色、状态或密码 */
        patch: operations["updateUser"];
        trace?: never;
    };
    "/products": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 按名称、规格、编码、条码、助记码及仓库和成交条件检索商品 */
        get: operations["listProducts"];
        put?: never;
        /** 创建商品及初始单位 */
        post: operations["createProduct"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/products/{productId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 商品详情 */
        get: operations["getProduct"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** 更新资料与助记码 */
        patch: operations["updateProduct"];
        trace?: never;
    };
    "/products/{productId}/units": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 新增商品销售单位 */
        post: operations["createUnit"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/products/{productId}/units/{unitId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** 更新单位并保护历史倍率 */
        patch: operations["updateUnit"];
        trace?: never;
    };
    "/products/{productId}/barcodes": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /** 更新条码映射 */
        put: operations["replaceBarcodes"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/customers": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 按名称、助记码、编码、联系人或电话检索客户 */
        get: operations["listCustomers"];
        put?: never;
        /** 创建客户 */
        post: operations["createCustomer"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/customers/{customerId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 客户及地址详情 */
        get: operations["getCustomer"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** 修改客户资料或停用 */
        patch: operations["updateCustomer"];
        trace?: never;
    };
    "/customers/{customerId}/addresses": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 新增配送地址 */
        post: operations["createAddress"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/customers/{customerId}/addresses/{addressId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** 修改配送地址或默认地址 */
        patch: operations["updateAddress"];
        trace?: never;
    };
    "/customers/{customerId}/price-quote": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 按历史、专属、默认顺序建议价格 */
        get: operations["getCustomerPrice"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/customers/{customerId}/price-rules": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 客户专属价列表 */
        get: operations["listPriceRules"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/customers/{customerId}/price-rules/{productId}/{unitId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /** 设置客户专属价 */
        put: operations["upsertPriceRule"];
        post?: never;
        /** 删除客户专属价 */
        delete: operations["deletePriceRule"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/warehouses": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 仓库列表 */
        get: operations["listWarehouses"];
        put?: never;
        /** 创建仓库 */
        post: operations["createWarehouse"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/warehouses/{warehouseId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** 修改仓库资料和状态 */
        patch: operations["updateWarehouse"];
        trace?: never;
    };
    "/receipts": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 入库列表 */
        get: operations["listReceipts"];
        put?: never;
        /** 期初入库，原采购写请求须迁移至 /purchases */
        post: operations["confirmReceipt"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/receipts/{receiptId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 入库及批次来源 */
        get: operations["getReceipt"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/inventory/balances": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 分仓商品库存 */
        get: operations["getStockBalances"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/inventory/batches": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 按实际入库顺序查询批次 */
        get: operations["listBatches"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/inventory/movements": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 库存来源流水 */
        get: operations["listStockMovements"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/stocktakes": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 盘点列表 */
        get: operations["listStocktakes"];
        put?: never;
        /** 建立盘点快照草稿 */
        post: operations["createStocktake"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/stocktakes/{stocktakeId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 盘点快照与实盘 */
        get: operations["getStocktake"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** 录入实盘及盘盈成本 */
        patch: operations["updateStocktake"];
        trace?: never;
    };
    "/stocktakes/{stocktakeId}/confirm": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 校验快照并确认盘点 */
        post: operations["confirmStocktake"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/orders": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 按角色投影的全部订单列表
         * @description from 与 to 为含时区的时间戳，左闭右开。按上海自然日筛选时传起日零点与结束日次日零点。草稿使用创建时间，其他订单使用确认时间。
         */
        get: operations["listOrders"];
        put?: never;
        /** 建立不记账草稿 */
        post: operations["createOrderDraft"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/orders/quote": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 预估创建或修改后的分配和金额，不预留库存 */
        post: operations["quoteOrder"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/orders/{orderId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 按角色投影的订单详情 */
        get: operations["getOrder"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** 仅更新草稿内容 */
        patch: operations["updateOrderDraft"];
        trace?: never;
    };
    "/orders/{orderId}/confirm": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 确认销售且整单记账 */
        post: operations["confirmOrder"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/orders/{orderId}/revisions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 订单版本列表 */
        get: operations["listOrderRevisions"];
        put?: never;
        /** 按命令修改已确认订单 */
        post: operations["reviseOrder"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/orders/{orderId}/revisions/{revisionId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 按角色读取指定版本 */
        get: operations["getOrderRevision"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/orders/{orderId}/void": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 作废未配送订单并合并关联更正 */
        post: operations["voidOrder"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/orders/{orderId}/delivery": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 登记配送标记，不产生库存变化 */
        post: operations["setDeliveryStatus"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/orders/{orderId}/returns": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 原单退货来源 */
        get: operations["listOrderReturns"];
        put?: never;
        /** 确认部分退货信用额，不自动返库退款 */
        post: operations["confirmReturn"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/returns/{returnId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 退货与返库状态 */
        get: operations["getReturn"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/returns/{returnId}/restocks": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 按原来源登记实际返库 */
        post: operations["recordRestock"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/customers/{customerId}/balance": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 客户欠款、余额及待分配款 */
        get: operations["getCustomerBalance"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/customers/{customerId}/ledger": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 客户往来流水 */
        get: operations["getCustomerLedger"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/customers/{customerId}/opening-balance": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 登记期初往来，不计新销售或实收 */
        post: operations["recordOpeningBalance"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/customers/{customerId}/balance-applications": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 核销既有余额，不新增实收 */
        post: operations["applyCustomerBalance"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/cash-events": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 实际收退款列表 */
        get: operations["listCashEvents"];
        put?: never;
        /** 登记实际收款或退款 */
        post: operations["recordCashEvent"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/cash-events/{cashEventId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 实收实退及分配来源 */
        get: operations["getCashEvent"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/cash-events/{cashEventId}/reverse": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 冲正错误登记并保留来源 */
        post: operations["reverseCashEvent"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/customers/{customerId}/statements": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 月结历史版本 */
        get: operations["listStatements"];
        put?: never;
        /** 生成版本化月结快照 */
        post: operations["createStatement"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/statements/{statementId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 读取月结快照及过期标记 */
        get: operations["getStatement"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/company": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 打印所需公司资料 */
        get: operations["getCompany"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** 维护公司资料 */
        patch: operations["updateCompany"];
        trace?: never;
    };
    "/print-templates": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 可用打印模板，员工仅获取打印投影 */
        get: operations["listPrintTemplates"];
        put?: never;
        /** 创建模板和首版本 */
        post: operations["createPrintTemplate"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/print-templates/{templateId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** 修改模板名称、状态和默认选择 */
        patch: operations["updatePrintTemplate"];
        trace?: never;
    };
    "/print-templates/{templateId}/versions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 打印模板历史版本 */
        get: operations["listPrintTemplateVersions"];
        put?: never;
        /** 保存新配置版本 */
        post: operations["createPrintTemplateVersion"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/orders/{orderId}/print-data": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 按版本读取无成本的配送单数据 */
        get: operations["getPrintData"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/orders/{orderId}/print-jobs": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 打印请求与人工状态 */
        get: operations["listPrintJobs"];
        put?: never;
        /** 登记打印请求，无记账副作用 */
        post: operations["createPrintJob"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/print-jobs/{printJobId}/status": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** 本人或管理员填写人工打印状态 */
        patch: operations["setPrintJobStatus"];
        trace?: never;
    };
    "/reports/query": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 执行受控统计并保存来源快照 */
        post: operations["queryReport"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/report-runs/{reportRunId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 读取同一统计快照分页 */
        get: operations["getReportRun"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/report-runs/{reportRunId}/sources": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 读取快照对应明细来源 */
        get: operations["getReportSources"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/ai/queries": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 自然语言只读统计或澄清 */
        post: operations["askReport"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/print-templates/{templateId}/versions/{templateVersionId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 读取明确的模板版本 */
        get: operations["getPrintTemplateVersion"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/orders/{orderId}/operations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 管理员查看本单操作记录，不返回原始审计快照 */
        get: operations["listOrderOperations"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/orders/{orderId}/settlement": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 查询当前订单的结算、可抵扣金额与核销记录 */
        get: operations["getOrderSettlement"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/orders/{orderId}/settlements": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 为已确认订单定向收款或抵扣余额 */
        post: operations["settleOrder"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/order-lines": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 按当前版本逐行分页，汇总命中行成交净额与退货冲减
         * @description from 与 to 为含时区的时间戳，左闭右开。按上海自然日筛选时传起日零点与结束日次日零点。草稿使用创建时间，其他订单使用确认时间。
         */
        get: operations["listOrderLines"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/print-batches/preview": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 按选择顺序只读预览，不生成任务 */
        post: operations["previewPrintBatch"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/print-batches": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 原子创建批次及逐单请求，冲突时返回相关订单 */
        post: operations["createPrintBatch"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/print-batches/{batchId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 发起人或管理员恢复批次及逐单状态 */
        get: operations["getPrintBatch"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/products/{productId}/packaging-candidates": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 查询商品包装候选和核准映射 */
        get: operations["listPackagingCandidates"];
        put?: never;
        /** 登记原始规格和待核对包装 */
        post: operations["createPackagingCandidate"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/products/{productId}/packaging-candidates/{candidateId}/approve": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 核准规格与指定单位版本的对应关系 */
        post: operations["approvePackagingCandidate"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/suppliers": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 查找供应商 */
        get: operations["listSuppliers"];
        put?: never;
        /** 新建供应商 */
        post: operations["createSupplier"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/suppliers/{supplierId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 供应商详情 */
        get: operations["getSupplier"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** 修改或停用供应商 */
        patch: operations["updateSupplier"];
        trace?: never;
    };
    "/suppliers/{supplierId}/purchase-quote": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 按采购单位报价 */
        get: operations["getPurchaseQuote"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/purchases": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 查询采购单 */
        get: operations["listPurchases"];
        put?: never;
        /** 创建采购草稿 */
        post: operations["createPurchase"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/purchases/{purchaseId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 采购详情及打印快照 */
        get: operations["getPurchase"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** 更新采购草稿 */
        patch: operations["updatePurchase"];
        trace?: never;
    };
    "/purchases/{purchaseId}/confirm": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 确认采购入库和应付 */
        post: operations["confirmPurchase"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/purchases/{purchaseId}/copy": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 重新取价并复制采购草稿 */
        post: operations["copyPurchase"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/purchases/{purchaseId}/returns": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 按采购单退回 */
        post: operations["returnPurchase"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/purchase-returns": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 查询采购退货单 */
        get: operations["listPurchaseReturns"];
        put?: never;
        /** 无原单退供 */
        post: operations["createPurchaseReturn"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/purchase-returns/{returnId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 退货详情及打印快照 */
        get: operations["getPurchaseReturn"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/suppliers/{supplierId}/balance": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 供应商余额 */
        get: operations["getSupplierBalance"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/suppliers/{supplierId}/unpaid": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 供应商未结项 */
        get: operations["getSupplierUnpaid"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/suppliers/{supplierId}/ledger": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 供应商往来及核销流水 */
        get: operations["getSupplierLedger"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/suppliers/{supplierId}/opening": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 登记供应商期初分项 */
        post: operations["recordSupplierOpening"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/suppliers/{supplierId}/payments": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 付款或独立预付 */
        post: operations["recordSupplierPayment"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/suppliers/{supplierId}/refunds": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 登记已收退款 */
        post: operations["recordSupplierRefund"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/suppliers/{supplierId}/allocations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 抵扣供应商余额 */
        post: operations["applySupplierBalance"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/suppliers/{supplierId}/entries/{entryId}/reverse": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 冲正供应商资金 */
        post: operations["reverseSupplierCash"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/suppliers/{supplierId}/statements": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 供应商月结快照和打印明细 */
        get: operations["listSupplierStatements"];
        put?: never;
        /** 生成供应商月结 */
        post: operations["createSupplierStatement"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/legacy-documents": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 按原业务日查找历史凭据 */
        get: operations["listLegacyDocuments"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/legacy-documents/{legacyDocumentId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 历史凭据和原始明细 */
        get: operations["getLegacyDocument"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/legacy-documents/{legacyDocumentId}/lines/{lineId}/reviews": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 追加历史成交核实依据 */
        post: operations["reviewLegacyLine"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/legacy-documents/{legacyDocumentId}/copy": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 生成待复核草稿输入 */
        get: operations["copyLegacyDocument"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/legacy-documents/{legacyDocumentId}/print-data": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 预览历史销售快照 */
        get: operations["getLegacyPrintData"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/legacy-documents/{legacyDocumentId}/print-jobs": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 历史打印记录 */
        get: operations["listLegacyPrintJobs"];
        put?: never;
        /** 登记历史打印 */
        post: operations["createLegacyPrintJob"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/legacy-print-jobs/{jobId}/status": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** 历史打印人工确认 */
        patch: operations["setLegacyPrintStatus"];
        trace?: never;
    };
    "/customers/{customerId}/opening-items": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 查询期初分项及核销轨迹 */
        get: operations["listCustomerOpeningItems"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/independent-returns": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 确认旧单或无原单退货 */
        post: operations["createIndependentReturn"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/independent-returns/{returnId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 查询独立退货及资金、返库情况 */
        get: operations["getIndependentReturn"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/independent-returns/{returnId}/dispositions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 登记独立退货返库或不返库 */
        post: operations["disposeIndependentReturn"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/transfer/templates/{kind}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 下载指定业务模板 */
        get: operations["downloadTransferTemplate"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/transfer/imports": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 管理员按时间倒序恢复导入批次 */
        get: operations["listTransferImports"];
        put?: never;
        /** 上传文件并创建导入预检批次 */
        post: operations["previewTransferImport"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/transfer/imports/{batchId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 读取导入批次及条目 */
        get: operations["getTransferImport"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/transfer/imports/{batchId}/commit": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 整批提交商品或留档账单 */
        post: operations["commitTransferImport"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/transfer/imports/{batchId}/items/{itemId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /**
         * 按条目版本保存待确认订单编辑
         * @description 确认成功前可修正待确认订单的客户。使用当前版本编辑已提交条目时返回 409 ORDER_STATE_CONFLICT。
         */
        patch: operations["editTransferOrder"];
        trace?: never;
    };
    "/transfer/imports/{batchId}/items/{itemId}/confirm": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 按条目版本尝试确认一张销售订单
         * @description 确认成功时，以最终核对版本的 data.customerId 创建正式销售订单并登记应收。响应的 result.number 为正式单号。
         */
        post: operations["confirmTransferOrder"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/archived-bills": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 按原单资料查询留档账单 */
        get: operations["listArchivedBills"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/archived-bills/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 查询留档账单及可选明细 */
        get: operations["getArchivedBill"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/products/export": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 下载当前商品筛选命中的全部商品 */
        get: operations["exportProducts"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/orders/export": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 下载当前销售订单筛选命中的汇总或明细 */
        get: operations["exportOrders"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/archived-bills/export": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 下载当前留档筛选命中的汇总或明细 */
        get: operations["exportArchivedBills"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
}
export type webhooks = Record<string, never>;
export interface components {
    schemas: {
        /** Format: uuid */
        Id: string;
        /** Format: date-time */
        Instant: string;
        Version: number;
        Quantity: number;
        PositiveQuantity: number;
        SignedQuantity: number;
        /** @example 100.00 */
        Money: string;
        /** @example -20.00 */
        SignedMoney: string;
        PositiveMoney: string;
        /** @example 23.500000 */
        UnitPrice: string;
        FieldError: {
            field: string;
            code: string;
            message: string;
        };
        StockShortage: {
            productId: components["schemas"]["Id"];
            warehouseId: components["schemas"]["Id"];
            requiredQuantityBase: components["schemas"]["PositiveQuantity"];
            availableQuantityBase: components["schemas"]["Quantity"];
            selectedBatchId: components["schemas"]["Id"] | null;
        };
        ErrorDetails: {
            fieldErrors?: components["schemas"]["FieldError"][];
            shortages?: components["schemas"]["StockShortage"][];
            expectedVersion?: components["schemas"]["Version"];
            actualVersion?: components["schemas"]["Version"];
            relatedIds?: components["schemas"]["Id"][];
            retryAfterMs?: number;
            batchId?: components["schemas"]["Id"];
            issues?: components["schemas"]["SpreadsheetIssue"][];
        };
        ApiError: {
            code: string;
            message: string;
            requestId: string;
            retryable: boolean;
            details?: components["schemas"]["ErrorDetails"];
        };
        User: {
            id: components["schemas"]["Id"];
            loginName: string;
            /** @enum {string} */
            role: "admin" | "employee";
            active: boolean;
            version: components["schemas"]["Version"];
        };
        Session: {
            user: components["schemas"]["User"] | null;
            csrfToken: string;
        };
        LoginInput: {
            loginName: string;
            password: string;
        };
        UserCreate: {
            loginName: string;
            password: string;
            /** @enum {string} */
            role: "admin" | "employee";
        };
        UserPatch: {
            expectedVersion: components["schemas"]["Version"];
            /** @enum {string} */
            role?: "admin" | "employee";
            active?: boolean;
            password?: string;
        };
        VersionInput: {
            expectedVersion: components["schemas"]["Version"];
        };
        ReasonInput: {
            expectedVersion: components["schemas"]["Version"];
            reason: string;
        };
        UnitCreate: {
            name: string;
            multiplierBase: components["schemas"]["PositiveQuantity"];
            defaultSalePrice?: components["schemas"]["UnitPrice"] | null;
            defaultReceiptCost?: components["schemas"]["UnitPrice"] | null;
            wholesalePrice?: components["schemas"]["UnitPrice"] | null;
            keyAccountPrice?: components["schemas"]["UnitPrice"] | null;
        };
        Unit: {
            id: components["schemas"]["Id"];
            productId: components["schemas"]["Id"];
            name: string;
            multiplierBase: components["schemas"]["PositiveQuantity"];
            defaultSalePrice: components["schemas"]["UnitPrice"];
            defaultReceiptCost: components["schemas"]["UnitPrice"] | null;
            active: boolean;
            version: components["schemas"]["Version"];
            wholesalePrice?: components["schemas"]["UnitPrice"] | null;
            keyAccountPrice?: components["schemas"]["UnitPrice"] | null;
            defaultSalePriceSet?: boolean;
        };
        UnitPatch: {
            expectedVersion: components["schemas"]["Version"];
            name?: string;
            multiplierBase?: components["schemas"]["PositiveQuantity"];
            defaultSalePrice?: components["schemas"]["UnitPrice"] | null;
            defaultReceiptCost?: components["schemas"]["UnitPrice"] | null;
            active?: boolean;
            wholesalePrice?: components["schemas"]["UnitPrice"] | null;
            keyAccountPrice?: components["schemas"]["UnitPrice"] | null;
        };
        Barcode: {
            value: string;
            unitId: components["schemas"]["Id"];
        };
        ProductCreate: {
            code: string;
            name: string;
            specification?: string;
            brand?: string;
            mnemonicCodeOverride?: string | null;
            baseUnit: {
                name: string;
                defaultSalePrice?: components["schemas"]["UnitPrice"] | null;
                defaultReceiptCost?: components["schemas"]["UnitPrice"] | null;
                wholesalePrice?: components["schemas"]["UnitPrice"] | null;
                keyAccountPrice?: components["schemas"]["UnitPrice"] | null;
            };
            units?: components["schemas"]["UnitCreate"][];
            barcodes?: {
                value: string;
                unitName: string;
            }[];
            category?: string;
        };
        ProductPatch: {
            expectedVersion: components["schemas"]["Version"];
            name?: string;
            specification?: string;
            brand?: string;
            mnemonicCodeOverride?: string | null;
            active?: boolean;
            category?: string;
        };
        Product: {
            id: components["schemas"]["Id"];
            code: string;
            name: string;
            specification: string;
            brand: string;
            generatedMnemonicCode: string;
            mnemonicCodeOverride: string | null;
            mnemonicCode: string;
            baseUnitId: components["schemas"]["Id"];
            units: components["schemas"]["Unit"][];
            barcodes: components["schemas"]["Barcode"][];
            active: boolean;
            version: components["schemas"]["Version"];
            stockQuantityBase?: components["schemas"]["Quantity"];
            category?: string;
        };
        AddressInput: {
            label?: string;
            contactName: string;
            phone?: string;
            address: string;
            isDefault?: boolean;
        };
        Address: {
            id: components["schemas"]["Id"];
            customerId: components["schemas"]["Id"];
            label: string;
            contactName: string;
            phone: string;
            address: string;
            isDefault: boolean;
            active: boolean;
            version: components["schemas"]["Version"];
        };
        AddressPatch: {
            expectedVersion: components["schemas"]["Version"];
            label?: string;
            contactName?: string;
            phone?: string;
            address?: string;
            isDefault?: boolean;
            active?: boolean;
        };
        CustomerInput: {
            code: string;
            name: string;
            contactName?: string;
            phone?: string;
            notes?: string;
            priceTier?: components["schemas"]["CustomerPriceTier"];
        };
        CustomerPatch: {
            expectedVersion: components["schemas"]["Version"];
            name?: string;
            contactName?: string;
            phone?: string;
            notes?: string;
            active?: boolean;
            priceTier?: components["schemas"]["CustomerPriceTier"];
        };
        Customer: {
            id: components["schemas"]["Id"];
            code: string;
            name: string;
            contactName: string;
            phone: string;
            notes: string;
            addresses: components["schemas"]["Address"][];
            active: boolean;
            version: components["schemas"]["Version"];
            priceTier?: components["schemas"]["CustomerPriceTier"];
        };
        PriceRule: {
            customerId: components["schemas"]["Id"];
            productId: components["schemas"]["Id"];
            unitId: components["schemas"]["Id"];
            unitPrice: components["schemas"]["UnitPrice"];
            version: components["schemas"]["Version"];
        };
        PriceRuleInput: {
            unitPrice: components["schemas"]["UnitPrice"];
            expectedVersion: number;
        };
        /**
         * @description 只有 quoted 状态允许自动回填。手填或存在冲突时 unitPrice 为空串，绝不表示零元。
         * @example {
         *       "sourceOrderId": null,
         *       "sourceRevisionId": null,
         *       "sourceLineId": null,
         *       "sourceDate": null,
         *       "sourceOrderNo": null,
         *       "sourceNetAmount": null,
         *       "sourceConfirmedAt": null,
         *       "sourcePrecision": null,
         *       "unitPrice": "30.000000",
         *       "priceVersion": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
         *       "recent": [],
         *       "candidates": [],
         *       "source": "tier",
         *       "status": "quoted"
         *     }
         * @example {
         *       "sourceOrderId": null,
         *       "sourceRevisionId": null,
         *       "sourceLineId": null,
         *       "sourceDate": null,
         *       "sourceOrderNo": null,
         *       "sourceNetAmount": null,
         *       "sourceConfirmedAt": null,
         *       "sourcePrecision": null,
         *       "unitPrice": "",
         *       "priceVersion": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
         *       "recent": [],
         *       "candidates": [],
         *       "source": "manual",
         *       "status": "manual_required"
         *     }
         * @example {
         *       "sourceOrderId": null,
         *       "sourceRevisionId": null,
         *       "sourceLineId": null,
         *       "sourceDate": null,
         *       "sourceOrderNo": null,
         *       "sourceNetAmount": null,
         *       "sourceConfirmedAt": null,
         *       "sourcePrecision": null,
         *       "unitPrice": "",
         *       "priceVersion": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
         *       "recent": [
         *         {
         *           "source": "legacy",
         *           "unitPrice": "20.000000",
         *           "sourceOrderId": "40000000-0000-4000-8000-000000000000",
         *           "sourceRevisionId": null,
         *           "sourceLineId": "50000000-0000-4000-8000-000000000000",
         *           "sourceDate": "2025-01-01",
         *           "sourceOrderNo": "X0",
         *           "sourceNetAmount": "20.00",
         *           "sourceConfirmedAt": null,
         *           "sourcePrecision": "date"
         *         },
         *         {
         *           "source": "legacy",
         *           "unitPrice": "22.000000",
         *           "sourceOrderId": "40000000-0000-4000-8000-000000000001",
         *           "sourceRevisionId": null,
         *           "sourceLineId": "50000000-0000-4000-8000-000000000001",
         *           "sourceDate": "2025-01-01",
         *           "sourceOrderNo": "X1",
         *           "sourceNetAmount": "22.00",
         *           "sourceConfirmedAt": null,
         *           "sourcePrecision": "date"
         *         }
         *       ],
         *       "candidates": [
         *         {
         *           "source": "legacy",
         *           "unitPrice": "20.000000",
         *           "sourceOrderId": "40000000-0000-4000-8000-000000000000",
         *           "sourceRevisionId": null,
         *           "sourceLineId": "50000000-0000-4000-8000-000000000000",
         *           "sourceDate": "2025-01-01",
         *           "sourceOrderNo": "X0",
         *           "sourceNetAmount": "20.00",
         *           "sourceConfirmedAt": null,
         *           "sourcePrecision": "date"
         *         },
         *         {
         *           "source": "legacy",
         *           "unitPrice": "22.000000",
         *           "sourceOrderId": "40000000-0000-4000-8000-000000000001",
         *           "sourceRevisionId": null,
         *           "sourceLineId": "50000000-0000-4000-8000-000000000001",
         *           "sourceDate": "2025-01-01",
         *           "sourceOrderNo": "X1",
         *           "sourceNetAmount": "22.00",
         *           "sourceConfirmedAt": null,
         *           "sourcePrecision": "date"
         *         }
         *       ],
         *       "source": "ambiguous",
         *       "status": "selection_required"
         *     }
         */
        PriceQuote: {
            unitPrice: components["schemas"]["UnitPrice"] | "";
            /** @enum {string} */
            source: "history" | "legacy" | "customer_rule" | "tier" | "default" | "manual" | "ambiguous";
            sourceOrderId: components["schemas"]["Id"] | null;
            sourceRevisionId: components["schemas"]["Id"] | null;
            sourceLineId: components["schemas"]["Id"] | null;
            sourceConfirmedAt: components["schemas"]["Instant"] | null;
            sourceNetAmount: components["schemas"]["Money"] | null;
            sourceDate: string | null;
            sourcePrecision: ("instant" | "date") | null;
            sourceOrderNo: string | null;
            /** @enum {string} */
            status: "quoted" | "manual_required" | "selection_required";
            priceVersion: string;
            recent: components["schemas"]["PriceHistoryRecord"][];
            candidates: components["schemas"]["PriceHistoryRecord"][];
        };
        WarehouseInput: {
            code: string;
            name: string;
        };
        WarehousePatch: {
            expectedVersion: components["schemas"]["Version"];
            name?: string;
            active?: boolean;
        };
        Warehouse: {
            id: components["schemas"]["Id"];
            code: string;
            name: string;
            active: boolean;
            version: components["schemas"]["Version"];
        };
        ReceiptLineInput: {
            productId: components["schemas"]["Id"];
            unitId: components["schemas"]["Id"];
            quantity: components["schemas"]["PositiveQuantity"];
            unitCost: components["schemas"]["UnitPrice"];
        };
        /** @description 仅接受期初入库 opening。原 purchase 请求不再新增库存，采购请通过正式采购单确认。 */
        ReceiptInput: {
            /**
             * @description 仅接受 opening。旧 purchase 请求返回 409，请改用绑定供应商的采购确认。
             * @enum {string}
             */
            kind: "purchase" | "opening";
            warehouseId: components["schemas"]["Id"];
            receivedAt: components["schemas"]["Instant"];
            supplierReference?: string;
            lines: components["schemas"]["ReceiptLineInput"][];
        };
        ReceiptLine: {
            id: components["schemas"]["Id"];
            productId: components["schemas"]["Id"];
            unitId: components["schemas"]["Id"];
            quantity: components["schemas"]["PackageQuantity"];
            multiplierBase: components["schemas"]["PositiveQuantity"];
            quantityBase: components["schemas"]["PositiveQuantity"];
            unitCost: components["schemas"]["UnitPrice"];
            costAmount: components["schemas"]["Money"];
            batchId: components["schemas"]["Id"];
        };
        Receipt: {
            id: components["schemas"]["Id"];
            receiptNo: string;
            /** @enum {string} */
            kind: "purchase" | "opening";
            warehouseId: components["schemas"]["Id"];
            receivedAt: components["schemas"]["Instant"];
            recordedAt: components["schemas"]["Instant"];
            supplierReference: string;
            lines: components["schemas"]["ReceiptLine"][];
        };
        Batch: {
            id: components["schemas"]["Id"];
            productId: components["schemas"]["Id"];
            warehouseId: components["schemas"]["Id"];
            /** @enum {string} */
            sourceKind: "receipt" | "stocktake_gain" | "independent_return";
            sourceLineId: components["schemas"]["Id"];
            receivedAt: components["schemas"]["Instant"];
            recordedAt: components["schemas"]["Instant"];
            costUnitId: components["schemas"]["Id"];
            multiplierBase: components["schemas"]["PositiveQuantity"];
            unitCost: components["schemas"]["UnitPrice"];
            quantityBase: components["schemas"]["Quantity"];
            costAmount: components["schemas"]["Money"];
            version: components["schemas"]["Version"];
        };
        StockBalance: {
            productId: components["schemas"]["Id"];
            warehouseId: components["schemas"]["Id"];
            quantityBase: components["schemas"]["Quantity"];
            costAmount: components["schemas"]["Money"];
            version: components["schemas"]["Version"];
        };
        StockMovement: {
            id: components["schemas"]["Id"];
            operationId: components["schemas"]["Id"];
            sourceKind: string;
            sourceId: components["schemas"]["Id"];
            batchId: components["schemas"]["Id"];
            productId: components["schemas"]["Id"];
            warehouseId: components["schemas"]["Id"];
            quantityDeltaBase: components["schemas"]["SignedQuantity"];
            costDeltaAmount: components["schemas"]["SignedMoney"];
            balanceAfterBase: components["schemas"]["Quantity"];
            recordedAt: components["schemas"]["Instant"];
        };
        StocktakeCreate: {
            warehouseId: components["schemas"]["Id"];
            countedAt?: components["schemas"]["Instant"];
            lines: {
                productId: components["schemas"]["Id"];
                batchId: components["schemas"]["Id"] | null;
            }[];
        };
        StocktakePatch: {
            expectedVersion: components["schemas"]["Version"];
            countedAt?: components["schemas"]["Instant"];
            lines: {
                id: components["schemas"]["Id"];
                actualQuantityBase: components["schemas"]["Quantity"];
                gainCostUnitId?: components["schemas"]["Id"];
                gainUnitCost?: components["schemas"]["UnitPrice"];
            }[];
        };
        StocktakeLine: {
            id: components["schemas"]["Id"];
            productId: components["schemas"]["Id"];
            batchId: components["schemas"]["Id"] | null;
            snapshotQuantityBase: components["schemas"]["Quantity"];
            snapshotBatchVersion: components["schemas"]["Version"] | null;
            actualQuantityBase: components["schemas"]["Quantity"] | null;
            differenceBase: components["schemas"]["SignedQuantity"] | null;
            gainCostUnitId: components["schemas"]["Id"] | null;
            gainUnitCost: components["schemas"]["UnitPrice"] | null;
            resultBatchId: components["schemas"]["Id"] | null;
        };
        Stocktake: {
            id: components["schemas"]["Id"];
            stocktakeNo: string;
            warehouseId: components["schemas"]["Id"];
            countedAt: components["schemas"]["Instant"];
            /** @enum {string} */
            status: "draft" | "confirmed";
            version: components["schemas"]["Version"];
            lines: components["schemas"]["StocktakeLine"][];
        };
        AddressSnapshot: {
            customerName: string;
            contactName: string;
            phone: string;
            address: string;
        };
        NewOrderLine: {
            clientLineId: string;
            productId: components["schemas"]["Id"];
            warehouseId: components["schemas"]["Id"];
            unitId: components["schemas"]["Id"];
            quantity: components["schemas"]["PackageQuantity"];
            unitPrice: components["schemas"]["UnitPrice"];
            /** @enum {string} */
            allocationMode: "auto" | "manual";
            batchSelections?: {
                batchId: components["schemas"]["Id"];
                quantityBase: components["schemas"]["PositiveQuantity"];
            }[];
            remark?: string;
            /** @enum {string} */
            priceOrigin?: "auto" | "manual" | "gift" | "import";
            priceVersion?: string;
        };
        OrderDraftInput: {
            customerId: components["schemas"]["Id"];
            addressId?: components["schemas"]["Id"];
            deliverySnapshot?: components["schemas"]["AddressSnapshot"];
            lines: components["schemas"]["NewOrderLine"][];
            discountAmount: components["schemas"]["Money"];
            roundOffAmount: components["schemas"]["Money"];
            remark?: string;
        };
        OrderDraftPatch: {
            expectedVersion: components["schemas"]["Version"];
            customerId?: components["schemas"]["Id"];
            addressId?: components["schemas"]["Id"];
            deliverySnapshot?: components["schemas"]["AddressSnapshot"];
            lines?: components["schemas"]["NewOrderLine"][];
            discountAmount?: components["schemas"]["Money"];
            roundOffAmount?: components["schemas"]["Money"];
            remark?: string;
        };
        LineSetCommand: {
            /** @constant */
            op: "set";
            lineId: components["schemas"]["Id"];
            productId?: components["schemas"]["Id"];
            warehouseId?: components["schemas"]["Id"];
            unitId?: components["schemas"]["Id"];
            quantity?: components["schemas"]["PackageQuantity"];
            unitPrice?: components["schemas"]["UnitPrice"];
            /** @enum {string} */
            allocationMode?: "auto" | "manual";
            batchSelections?: {
                batchId: components["schemas"]["Id"];
                quantityBase: components["schemas"]["PositiveQuantity"];
            }[];
            remark?: string;
            /** @enum {string} */
            priceOrigin?: "auto" | "manual" | "gift" | "import";
            priceVersion?: string;
        };
        LineAddCommand: {
            /** @constant */
            op: "add";
            line: components["schemas"]["NewOrderLine"];
        };
        LineRemoveCommand: {
            /** @constant */
            op: "remove";
            lineId: components["schemas"]["Id"];
        };
        OrderReviseInput: {
            expectedVersion: components["schemas"]["Version"];
            reason: string;
            customerId?: components["schemas"]["Id"];
            addressId?: components["schemas"]["Id"];
            deliverySnapshot?: components["schemas"]["AddressSnapshot"];
            discountAmount?: components["schemas"]["Money"];
            roundOffAmount?: components["schemas"]["Money"];
            remark?: string;
            lineChanges: (components["schemas"]["LineAddCommand"] | components["schemas"]["LineSetCommand"] | components["schemas"]["LineRemoveCommand"])[];
            releaseSelections?: {
                saleAllocationId: components["schemas"]["Id"];
                quantityBase: components["schemas"]["PositiveQuantity"];
            }[];
        };
        DeliveryInput: {
            expectedVersion: components["schemas"]["Version"];
            /** @enum {string} */
            deliveryStatus: "not_delivered" | "delivered";
            deliveredAt?: components["schemas"]["Instant"] | null;
        };
        AllocationRead: {
            id: components["schemas"]["Id"];
            batchId: components["schemas"]["Id"];
            warehouseId: components["schemas"]["Id"];
            quantityBase: components["schemas"]["Quantity"];
            costAmount: components["schemas"]["Money"];
            inputUnitCost: components["schemas"]["UnitPrice"];
            costMultiplierBase: components["schemas"]["PositiveQuantity"];
            issueSequence: components["schemas"]["PositiveQuantity"];
        };
        AccountChange: {
            customerId: components["schemas"]["Id"];
            beforeNetBalance: components["schemas"]["SignedMoney"];
            afterNetBalance: components["schemas"]["SignedMoney"];
        };
        ReturnSelection: {
            saleAllocationId: components["schemas"]["Id"];
            quantityBase: components["schemas"]["PositiveQuantity"];
        };
        ReturnInput: {
            expectedVersion: components["schemas"]["Version"];
            reason: string;
            lines: ({
                lineId: components["schemas"]["Id"];
                quantityBase: components["schemas"]["PositiveQuantity"];
                allocationSelections?: components["schemas"]["ReturnSelection"][];
                /** @enum {string} */
                restockDisposition?: "pending" | "not_returning";
            } | {
                lineId: components["schemas"]["Id"];
                allocationSelections?: components["schemas"]["ReturnSelection"][];
                /** @enum {string} */
                restockDisposition?: "pending" | "not_returning";
                unitId: components["schemas"]["Id"];
                quantity: components["schemas"]["PackageQuantity"];
            })[];
        };
        ReturnAllocationRead: {
            id: components["schemas"]["Id"];
            saleAllocationId: components["schemas"]["Id"];
            batchId: components["schemas"]["Id"];
            warehouseId: components["schemas"]["Id"];
            quantityBase: components["schemas"]["PositiveQuantity"];
            returnAmount: components["schemas"]["Money"];
            costCreditAmount: components["schemas"]["Money"];
            restockedQuantityBase: components["schemas"]["Quantity"];
        };
        ReturnLineRead: {
            id: components["schemas"]["Id"];
            lineId: components["schemas"]["Id"];
            quantityBase: components["schemas"]["PositiveQuantity"];
            returnAmount: components["schemas"]["Money"];
            costCreditAmount: components["schemas"]["Money"];
            /** @enum {string} */
            restockDisposition: "pending" | "not_returning";
            restockedQuantityBase: components["schemas"]["Quantity"];
            allocations: components["schemas"]["ReturnAllocationRead"][];
            productName?: string;
            unitName?: string;
            warehouseName?: string;
            quantity?: components["schemas"]["PackageQuantity"] | null;
            unitId?: components["schemas"]["Id"] | null;
            multiplierBase?: components["schemas"]["PositiveQuantity"] | null;
        };
        SalesReturn: {
            id: components["schemas"]["Id"];
            returnNo: string;
            orderId: components["schemas"]["Id"];
            sourceRevisionId: components["schemas"]["Id"];
            orderVersion: components["schemas"]["Version"];
            version: components["schemas"]["Version"];
            /** @enum {string} */
            status: "confirmed" | "absorbed_by_void";
            confirmedAt: components["schemas"]["Instant"];
            returnAmount: components["schemas"]["Money"];
            costCreditAmount: components["schemas"]["Money"];
            refundedAmount: components["schemas"]["Money"];
            lines: components["schemas"]["ReturnLineRead"][];
            customerIdAtConfirmation: components["schemas"]["Id"];
            customerNameAtConfirmation: string;
            reason?: string;
        };
        RestockInput: {
            expectedVersion: components["schemas"]["Version"];
            restockedAt: components["schemas"]["Instant"];
            reason?: string;
            lines: {
                returnAllocationId: components["schemas"]["Id"];
                quantityBase: components["schemas"]["PositiveQuantity"];
            }[];
        };
        Restock: {
            id: components["schemas"]["Id"];
            returnId: components["schemas"]["Id"];
            returnVersion: components["schemas"]["Version"];
            restockedAt: components["schemas"]["Instant"];
            recordedAt: components["schemas"]["Instant"];
            lines: {
                returnAllocationId: components["schemas"]["Id"];
                quantityBase: components["schemas"]["PositiveQuantity"];
                costAmount: components["schemas"]["Money"];
            }[];
        };
        CustomerBalance: {
            customerId: components["schemas"]["Id"];
            netBalance: components["schemas"]["SignedMoney"];
            receivableBalance: components["schemas"]["Money"];
            creditBalance: components["schemas"]["Money"];
            unallocatedAmount: components["schemas"]["Money"];
            version: components["schemas"]["Version"];
            asOf: components["schemas"]["Instant"];
        };
        LedgerEntry: {
            id: components["schemas"]["Id"];
            customerId: components["schemas"]["Id"];
            kind: string;
            amount: components["schemas"]["SignedMoney"];
            effectiveAt: components["schemas"]["Instant"];
            recordedAt: components["schemas"]["Instant"];
            sourceType: string;
            sourceId: components["schemas"]["Id"];
            sourceVersion: components["schemas"]["Version"] | null;
            reversesId: components["schemas"]["Id"] | null;
            allocations?: components["schemas"]["AllocationReadCash"][];
        };
        OpeningBalanceInput: {
            amount: components["schemas"]["SignedMoney"];
            effectiveAt: components["schemas"]["Instant"];
            reason: string;
            items?: components["schemas"]["CustomerOpeningItemInput"][];
        };
        PaymentAllocation: {
            orderId: components["schemas"]["Id"];
            amount: components["schemas"]["PositiveMoney"];
        } | {
            openingItemId: components["schemas"]["Id"];
            expectedVersion: components["schemas"]["Version"];
            amount: components["schemas"]["PositiveMoney"];
        };
        ReceiptCashInput: {
            /** @constant */
            kind: "receipt";
            customerId: components["schemas"]["Id"];
            amount: components["schemas"]["PositiveMoney"];
            occurredAt: components["schemas"]["Instant"];
            /** @enum {string} */
            method: "cash" | "bank_transfer" | "wechat" | "alipay" | "other";
            reference?: string;
            note?: string;
            /** @enum {string} */
            allocationMode: "auto" | "manual";
            allocations?: components["schemas"]["PaymentAllocation"][];
        };
        RefundCashInput: {
            /** @constant */
            kind: "refund";
            customerId: components["schemas"]["Id"];
            amount: components["schemas"]["PositiveMoney"];
            occurredAt: components["schemas"]["Instant"];
            /** @enum {string} */
            method: "cash" | "bank_transfer" | "wechat" | "alipay" | "other";
            reference?: string;
            note?: string;
            relatedReturnId?: components["schemas"]["Id"] | null;
        };
        CashInput: components["schemas"]["ReceiptCashInput"] | components["schemas"]["RefundCashInput"];
        AllocationReadCash: {
            id: components["schemas"]["Id"];
            sourceEntryId: components["schemas"]["Id"];
            orderId: components["schemas"]["Id"] | null;
            refundId: components["schemas"]["Id"] | null;
            /** @enum {string} */
            kind: "allocate" | "release";
            amount: components["schemas"]["PositiveMoney"];
            openingItemId?: components["schemas"]["Id"];
            sourceOpeningItemId?: components["schemas"]["Id"];
            reversesAllocationId?: components["schemas"]["Id"];
        };
        CashEvent: {
            id: components["schemas"]["Id"];
            customerId: components["schemas"]["Id"];
            /** @enum {string} */
            kind: "receipt" | "refund";
            amount: components["schemas"]["PositiveMoney"];
            occurredAt: components["schemas"]["Instant"];
            recordedAt: components["schemas"]["Instant"];
            method: string;
            reference: string;
            note: string;
            relatedReturnId: components["schemas"]["Id"] | null;
            /** @enum {string} */
            status: "active" | "reversed";
            version: components["schemas"]["Version"];
            allocations: components["schemas"]["AllocationReadCash"][];
            balance: components["schemas"]["CustomerBalance"];
            customerName: string;
        };
        BalanceApplyInput: {
            expectedVersion: components["schemas"]["Version"];
            reason?: string;
            allocations: components["schemas"]["PaymentAllocation"][];
        };
        StatementInput: {
            periodStart: components["schemas"]["Instant"];
            periodEnd: components["schemas"]["Instant"];
        };
        Statement: {
            id: components["schemas"]["Id"];
            customerId: components["schemas"]["Id"];
            periodStart: components["schemas"]["Instant"];
            periodEnd: components["schemas"]["Instant"];
            asOf: components["schemas"]["Instant"];
            sourceWatermark: string;
            openingBalance: components["schemas"]["SignedMoney"];
            salesAmount: components["schemas"]["Money"];
            returnAmount: components["schemas"]["Money"];
            receiptAmount: components["schemas"]["Money"];
            refundAmount: components["schemas"]["Money"];
            closingBalance: components["schemas"]["SignedMoney"];
            stale: boolean;
            rows: components["schemas"]["LedgerEntry"][];
            nextCursor: string | null;
            rowCount: components["schemas"]["Quantity"];
            cutover?: {
                effectiveAt: components["schemas"]["Instant"];
                carryAmount: components["schemas"]["SignedMoney"];
                legacySales: components["schemas"]["Money"];
                legacyReturns: components["schemas"]["Money"];
                legacyReceipts: components["schemas"]["Money"];
                legacyRefunds: components["schemas"]["Money"];
                coverageStart: components["schemas"]["Instant"] | null;
                historicalAllocationGap: boolean;
                reconciliationDifference: components["schemas"]["SignedMoney"];
                historyGaps?: boolean;
            };
        };
        Company: {
            name: string;
            phone: string;
            address: string;
            version: components["schemas"]["Version"];
        };
        CompanyPatch: {
            expectedVersion: components["schemas"]["Version"];
            name?: string;
            phone?: string;
            address?: string;
        };
        PrintColumn: {
            /** @enum {string} */
            field: "productName" | "specification" | "unitName" | "quantity" | "unitPrice" | "netAmount" | "warehouseName" | "remark" | "lineNo" | "productCode";
            label: string;
            widthMm: number;
            /** @enum {string} */
            align: "left" | "center" | "right";
        };
        PrintPaper: {
            /** @enum {string} */
            size: "A4" | "A5" | "custom";
            /** @enum {string} */
            orientation: "portrait" | "landscape";
            widthMm?: number;
            heightMm?: number;
            marginMm: number;
            /** @description 完整设置时覆盖统一 marginMm。 */
            marginsMm?: {
                top: number;
                right: number;
                bottom: number;
                left: number;
            };
        } & unknown;
        PrintConfig: {
            paper: components["schemas"]["PrintPaper"];
            headerFields: ("companyName" | "companyPhone" | "companyAddress" | "orderNo" | "confirmedAt" | "customerName" | "contactName" | "phone" | "deliveryAddress" | "customerPhone")[];
            columns: components["schemas"]["PrintColumn"][];
            minRowHeightMm: number;
            showRemark: boolean;
            /**
             * @description 省略时沿用旧版。dispatch 为出货单版式，纸张和列宽可调整。
             * @enum {string}
             */
            layout?: "standard" | "dispatch";
            fontSizePt?: number;
            footerFields?: ("customerSignature" | "deliverySignature" | "issuerName" | "companyPhone")[];
        };
        TemplateCreate: {
            name: string;
            config: components["schemas"]["PrintConfig"];
        };
        TemplateVersionInput: {
            expectedVersion: components["schemas"]["Version"];
            config: components["schemas"]["PrintConfig"];
        };
        TemplatePatch: {
            expectedVersion: components["schemas"]["Version"];
            name?: string;
            active?: boolean;
            isDefault?: boolean;
        };
        PrintTemplate: {
            id: components["schemas"]["Id"];
            name: string;
            active: boolean;
            isDefault: boolean;
            version: components["schemas"]["Version"];
            currentTemplateVersionId: components["schemas"]["Id"];
            currentTemplateVersionNo: components["schemas"]["Version"];
            config: components["schemas"]["PrintConfig"];
        };
        PrintJobInput: {
            orderRevisionId: components["schemas"]["Id"];
            templateVersionId: components["schemas"]["Id"];
            /** @enum {string} */
            clientPlatform: "desktop_web" | "mobile_web";
            /** @description 已提示并确认重打。首次打印兼容省略。 */
            reprintConfirmed?: boolean;
            /** @description 预览时订单的 version，非所选历史版本的 revisionNo。旧客户端可省略。 */
            expectedVersion?: components["schemas"]["Version"];
        };
        PrintStatusInput: {
            /** @enum {string} */
            status: "user_confirmed" | "user_cancelled" | "client_error";
            note: string;
        };
        PrintJob: {
            id: components["schemas"]["Id"];
            orderId: components["schemas"]["Id"];
            orderRevisionId: components["schemas"]["Id"];
            templateVersionId: components["schemas"]["Id"];
            /** @enum {string} */
            status: "requested" | "user_confirmed" | "user_cancelled" | "client_error";
            operatorId: components["schemas"]["Id"];
            requestedAt: components["schemas"]["Instant"];
            note: string;
            batchId?: components["schemas"]["Id"];
            batchPosition?: number;
        };
        OrderLinePublic: {
            id: components["schemas"]["Id"];
            /** @enum {string} */
            kind: "normal" | "derived" | "return_history";
            readOnly: boolean;
            productId: components["schemas"]["Id"];
            productName: string;
            specification: string;
            warehouseId: components["schemas"]["Id"];
            warehouseName: string;
            unitId: components["schemas"]["Id"];
            unitName: string;
            quantity: components["schemas"]["PackageQuantity"] | null;
            quantityBase: components["schemas"]["Quantity"];
            multiplierBase: components["schemas"]["PositiveQuantity"];
            unitPrice: components["schemas"]["UnitPrice"];
            subtotalAmount: components["schemas"]["Money"];
            discountAllocatedAmount: components["schemas"]["Money"];
            netAmount: components["schemas"]["Money"];
            returnedQuantityBase: components["schemas"]["Quantity"];
            remark: string;
            productCode?: string | null;
        };
        OrderLineAdmin: {
            id: components["schemas"]["Id"];
            /** @enum {string} */
            kind: "normal" | "derived" | "return_history";
            readOnly: boolean;
            productId: components["schemas"]["Id"];
            productName: string;
            specification: string;
            warehouseId: components["schemas"]["Id"];
            warehouseName: string;
            unitId: components["schemas"]["Id"];
            unitName: string;
            quantity: components["schemas"]["PackageQuantity"] | null;
            quantityBase: components["schemas"]["Quantity"];
            multiplierBase: components["schemas"]["PositiveQuantity"];
            unitPrice: components["schemas"]["UnitPrice"];
            subtotalAmount: components["schemas"]["Money"];
            discountAllocatedAmount: components["schemas"]["Money"];
            netAmount: components["schemas"]["Money"];
            returnedQuantityBase: components["schemas"]["Quantity"];
            remark: string;
            costAmount: components["schemas"]["Money"];
            grossProfit: components["schemas"]["SignedMoney"];
            allocations: components["schemas"]["AllocationRead"][];
            returnableQuantityBase?: components["schemas"]["Quantity"];
            returnedNetAmount?: components["schemas"]["Money"];
            productCode?: string | null;
            /** @enum {string} */
            priceOrigin?: "auto" | "manual" | "gift" | "import";
            priceVersion?: string;
            /** @description 仅管理员草稿版本返回，保留保存时的原始输入。 */
            clientLineId?: string;
            /**
             * @description 仅管理员草稿版本返回，保留保存时的原始输入。
             * @enum {string}
             */
            allocationMode?: "auto" | "manual";
            /** @description 仅管理员草稿版本返回，保留保存时的原始输入。 */
            batchSelections?: {
                batchId: components["schemas"]["Id"];
                quantityBase: components["schemas"]["PositiveQuantity"];
            }[];
        };
        OrderPublic: {
            id: components["schemas"]["Id"];
            orderNo: string;
            /** @enum {string} */
            status: "draft" | "confirmed" | "voided";
            version: components["schemas"]["Version"];
            revisionId: components["schemas"]["Id"];
            revisionNo: components["schemas"]["Version"];
            customerId: components["schemas"]["Id"];
            deliverySnapshot: components["schemas"]["AddressSnapshot"];
            confirmedAt: components["schemas"]["Instant"] | null;
            /** @enum {string} */
            deliveryStatus: "not_delivered" | "delivered";
            deliveredAt: components["schemas"]["Instant"] | null;
            subtotalAmount: components["schemas"]["Money"];
            discountAmount: components["schemas"]["Money"];
            roundOffAmount: components["schemas"]["Money"];
            totalAmount: components["schemas"]["Money"];
            returnAmount: components["schemas"]["Money"];
            remark: string;
            lines: components["schemas"]["OrderLinePublic"][];
            /** @enum {string} */
            currentRevisionPrintStatus: "not_requested" | "requested" | "user_confirmed" | "client_error";
            createdAt: components["schemas"]["Instant"];
            updatedAt: components["schemas"]["Instant"];
            isCurrentRevision: boolean;
            customerPhone?: string | null;
            issuerName?: string | null;
            printSummary?: components["schemas"]["PrintSummary"];
            /** @description 该版本是否由创建或修改草稿产生，与订单当前状态无关 */
            isDraftRevision?: boolean;
        };
        OrderAdmin: {
            id: components["schemas"]["Id"];
            orderNo: string;
            /** @enum {string} */
            status: "draft" | "confirmed" | "voided";
            version: components["schemas"]["Version"];
            revisionId: components["schemas"]["Id"];
            revisionNo: components["schemas"]["Version"];
            customerId: components["schemas"]["Id"];
            deliverySnapshot: components["schemas"]["AddressSnapshot"];
            confirmedAt: components["schemas"]["Instant"] | null;
            /** @enum {string} */
            deliveryStatus: "not_delivered" | "delivered";
            deliveredAt: components["schemas"]["Instant"] | null;
            subtotalAmount: components["schemas"]["Money"];
            discountAmount: components["schemas"]["Money"];
            roundOffAmount: components["schemas"]["Money"];
            totalAmount: components["schemas"]["Money"];
            returnAmount: components["schemas"]["Money"];
            remark: string;
            lines: components["schemas"]["OrderLineAdmin"][];
            /** @enum {string} */
            currentRevisionPrintStatus: "not_requested" | "requested" | "user_confirmed" | "client_error";
            createdAt: components["schemas"]["Instant"];
            updatedAt: components["schemas"]["Instant"];
            costAmount: components["schemas"]["Money"];
            grossProfit: components["schemas"]["SignedMoney"];
            accountChanges: components["schemas"]["AccountChange"][];
            isCurrentRevision: boolean;
            customerPhone?: string | null;
            issuerName?: string | null;
            printSummary?: components["schemas"]["PrintSummary"];
            /** @description 该版本是否由创建或修改草稿产生，与订单当前状态无关 */
            isDraftRevision?: boolean;
        };
        OrderRead: components["schemas"]["OrderAdmin"] | components["schemas"]["OrderPublic"];
        OrderQuoteInput: components["schemas"]["OrderDraftInput"] | {
            orderId: components["schemas"]["Id"];
            revision: components["schemas"]["OrderReviseInput"];
        };
        OrderQuote: {
            calculation: components["schemas"]["OrderCalculation"];
            warnings: {
                code: string;
                message: string;
            }[];
            /** @constant */
            stockReserved: false;
            asOf: components["schemas"]["Instant"];
        };
        PrintData: {
            order: components["schemas"]["OrderPublic"];
            company: components["schemas"]["Company"];
            templateVersionId: components["schemas"]["Id"];
            templateVersionNo: components["schemas"]["Version"];
            config: components["schemas"]["PrintConfig"];
            isCurrentOrderRevision: boolean;
            /** @description 按纸面各行原包装数量精确相加，非库存基础量 */
            quantityTotal?: string;
        };
        CalculatedLine: {
            clientLineId: string | null;
            sourceLineId: components["schemas"]["Id"] | null;
            productId: components["schemas"]["Id"];
            warehouseId: components["schemas"]["Id"];
            unitId: components["schemas"]["Id"];
            quantityBase: components["schemas"]["Quantity"];
            subtotalAmount: components["schemas"]["Money"];
            discountAllocatedAmount: components["schemas"]["Money"];
            netAmount: components["schemas"]["Money"];
            costAmount: components["schemas"]["Money"];
            grossProfit: components["schemas"]["SignedMoney"];
            readOnly: boolean;
            allocations: {
                batchId: components["schemas"]["Id"];
                warehouseId: components["schemas"]["Id"];
                quantityBase: components["schemas"]["Quantity"];
                costAmount: components["schemas"]["Money"];
                inputUnitCost: components["schemas"]["UnitPrice"];
                costMultiplierBase: components["schemas"]["PositiveQuantity"];
            }[];
            quantity?: components["schemas"]["PackageQuantity"] | null;
            multiplierBase?: components["schemas"]["PositiveQuantity"];
            unitPrice?: components["schemas"]["UnitPrice"];
        };
        OrderCalculation: {
            subtotalAmount: components["schemas"]["Money"];
            discountAmount: components["schemas"]["Money"];
            roundOffAmount: components["schemas"]["Money"];
            totalAmount: components["schemas"]["Money"];
            costAmount: components["schemas"]["Money"];
            grossProfit: components["schemas"]["SignedMoney"];
            lines: components["schemas"]["CalculatedLine"][];
            accountChanges: components["schemas"]["AccountChange"][];
        };
        OrderSummaryPublic: {
            id: components["schemas"]["Id"];
            orderNo: string;
            /** @enum {string} */
            status: "draft" | "confirmed" | "voided";
            customerId: components["schemas"]["Id"];
            customerName: string;
            version: components["schemas"]["Version"];
            revisionId: components["schemas"]["Id"];
            revisionNo: components["schemas"]["Version"];
            totalAmount: components["schemas"]["Money"];
            confirmedAt: components["schemas"]["Instant"] | null;
            /** @enum {string} */
            deliveryStatus: "not_delivered" | "delivered";
            /** @enum {string} */
            currentRevisionPrintStatus: "not_requested" | "requested" | "user_confirmed" | "client_error";
            updatedAt: components["schemas"]["Instant"];
            businessAt?: components["schemas"]["Instant"];
            /** @enum {string} */
            dateSource?: "created" | "confirmed";
            printSummary?: components["schemas"]["PrintSummary"];
            warehouses?: {
                id: components["schemas"]["Id"];
                name: string;
            }[];
            remark?: string;
            returnAmount?: components["schemas"]["Money"];
        };
        OrderSummaryAdmin: {
            id: components["schemas"]["Id"];
            orderNo: string;
            /** @enum {string} */
            status: "draft" | "confirmed" | "voided";
            customerId: components["schemas"]["Id"];
            customerName: string;
            version: components["schemas"]["Version"];
            revisionId: components["schemas"]["Id"];
            revisionNo: components["schemas"]["Version"];
            totalAmount: components["schemas"]["Money"];
            confirmedAt: components["schemas"]["Instant"] | null;
            /** @enum {string} */
            deliveryStatus: "not_delivered" | "delivered";
            /** @enum {string} */
            currentRevisionPrintStatus: "not_requested" | "requested" | "user_confirmed" | "client_error";
            updatedAt: components["schemas"]["Instant"];
            costAmount: components["schemas"]["Money"];
            grossProfit: components["schemas"]["SignedMoney"];
            businessAt?: components["schemas"]["Instant"];
            /** @enum {string} */
            dateSource?: "created" | "confirmed";
            printSummary?: components["schemas"]["PrintSummary"];
            warehouses?: {
                id: components["schemas"]["Id"];
                name: string;
            }[];
            remark?: string;
            returnAmount?: components["schemas"]["Money"];
            settlement?: components["schemas"]["OrderSettlementSummary"] | null;
        };
        OrderSummary: components["schemas"]["OrderSummaryPublic"] | components["schemas"]["OrderSummaryAdmin"];
        OrderRevisionSummary: {
            revisionId: components["schemas"]["Id"];
            revisionNo: components["schemas"]["Version"];
            createdAt: components["schemas"]["Instant"];
            changeReason: string;
            createdBy: components["schemas"]["Id"];
            isCurrent: boolean;
            /** @description 该版本是否由创建或修改草稿产生，与订单当前状态无关 */
            isDraftRevision?: boolean;
        };
        BarcodeUpdate: {
            expectedVersion: components["schemas"]["Version"];
            barcodes: components["schemas"]["Barcode"][];
        };
        ReportPeriod: {
            /** @enum {string} */
            mode: "mtd_previous" | "calendar_months" | "custom";
            start?: components["schemas"]["Instant"];
            end?: components["schemas"]["Instant"];
            baselineStart?: components["schemas"]["Instant"];
            baselineEnd?: components["schemas"]["Instant"];
        };
        ReportFilters: {
            customerIds?: components["schemas"]["Id"][];
            productIds?: components["schemas"]["Id"][];
            warehouseIds?: components["schemas"]["Id"][];
            batchIds?: components["schemas"]["Id"][];
            decreasesOnly?: boolean;
            minDecreaseQuantityBase?: components["schemas"]["Quantity"];
            minDecreasePercent?: string;
            supplierIds?: components["schemas"]["Id"][];
        };
        ReportQuery: {
            /** @enum {string} */
            kind: "sales_summary" | "customer_product_comparison" | "inventory" | "customer_balances" | "cash_flow" | "inventory_loss" | "purchase_summary" | "sales_ranking" | "price_trend" | "inventory_movements" | "supplier_cash_flow";
            period?: components["schemas"]["ReportPeriod"];
            filters?: components["schemas"]["ReportFilters"];
            groupBy?: ("customer" | "product" | "warehouse" | "batch" | "day" | "month" | "supplier")[];
            pointAsOf?: components["schemas"]["Instant"];
            /**
             * @default ordered
             * @enum {string}
             */
            quantityBasis?: "ordered" | "net";
            limit?: number;
        };
        SalesSummaryRow: {
            periodStart: components["schemas"]["Instant"];
            periodEnd: components["schemas"]["Instant"];
            grossSalesAmount: components["schemas"]["Money"];
            returnAmount: components["schemas"]["Money"];
            netSalesAmount: components["schemas"]["SignedMoney"];
            salesCostAmount: components["schemas"]["Money"] | null;
            returnCostCreditAmount: components["schemas"]["Money"] | null;
            grossProfit: components["schemas"]["SignedMoney"] | null;
            orderCount: components["schemas"]["Quantity"];
            receiptAmount: components["schemas"]["Money"] | null;
            refundAmount: components["schemas"]["Money"] | null;
            /** @enum {string} */
            profitCoverage?: "unavailable" | "partial" | "full";
            profitSalesAmount?: components["schemas"]["SignedMoney"] | null;
            grossMarginPercent?: string | null;
            unconvertedLines?: components["schemas"]["Quantity"];
            excludedCostLines?: components["schemas"]["Quantity"];
        };
        CustomerProductRow: {
            customerId: components["schemas"]["Id"] | null;
            customerName: string | null;
            productId: components["schemas"]["Id"];
            productName: string;
            baseUnitName: string;
            currentOrderedQuantityBase: components["schemas"]["Quantity"];
            baselineOrderedQuantityBase: components["schemas"]["Quantity"];
            currentReturnQuantityBase: components["schemas"]["Quantity"];
            baselineReturnQuantityBase: components["schemas"]["Quantity"];
            currentNetQuantityBase: components["schemas"]["SignedQuantity"];
            baselineNetQuantityBase: components["schemas"]["SignedQuantity"];
            quantityChangeBase: components["schemas"]["SignedQuantity"];
            changePercent: string | null;
            /** @enum {string} */
            trend: "decreased" | "increased" | "unchanged" | "new" | "no_baseline";
            currentNetSalesAmount: components["schemas"]["SignedMoney"];
            baselineNetSalesAmount: components["schemas"]["SignedMoney"];
            unconvertedLines?: components["schemas"]["Quantity"];
        };
        InventoryRow: {
            productId: components["schemas"]["Id"];
            productName: string;
            warehouseId: components["schemas"]["Id"] | null;
            warehouseName: string | null;
            batchId: components["schemas"]["Id"] | null;
            baseUnitName: string;
            quantityBase: components["schemas"]["Quantity"];
            costAmount: components["schemas"]["Money"];
            receivedAt: components["schemas"]["Instant"] | null;
            recordedAt: components["schemas"]["Instant"] | null;
        };
        CashFlowRow: {
            eventId: components["schemas"]["Id"];
            customerId: components["schemas"]["Id"];
            /** @enum {string} */
            kind: "receipt" | "refund";
            amount: components["schemas"]["PositiveMoney"];
            occurredAt: components["schemas"]["Instant"];
            recordedAt: components["schemas"]["Instant"];
            method: string;
            customerName: string;
            /** @enum {string} */
            origin?: "legacy" | "current";
            /** Format: date */
            businessDate?: string;
        };
        InventoryLossRow: {
            id: components["schemas"]["Id"];
            productId: components["schemas"]["Id"];
            warehouseId: components["schemas"]["Id"];
            batchId: components["schemas"]["Id"] | null;
            /** @enum {string} */
            kind: "stocktake_gain" | "stocktake_loss" | "return_loss" | "loss_reversal";
            amount: components["schemas"]["Money"];
            effectiveAt: components["schemas"]["Instant"];
            recordedAt: components["schemas"]["Instant"];
        };
        Report_sales_summary: {
            id: components["schemas"]["Id"];
            /** @constant */
            kind: "sales_summary";
            normalizedQuery: components["schemas"]["ReportQuery"];
            asOf: components["schemas"]["Instant"];
            generatedAt: components["schemas"]["Instant"];
            sourceWatermark: string;
            /** @constant */
            timezone: "Asia/Shanghai";
            currentPeriod: {
                start: components["schemas"]["Instant"];
                end: components["schemas"]["Instant"];
                incomplete: boolean;
            } | null;
            baselinePeriod: {
                start: components["schemas"]["Instant"];
                end: components["schemas"]["Instant"];
            } | null;
            nextCursor: string | null;
            rows: components["schemas"]["SalesSummaryRow"][];
            coverage?: components["schemas"]["ReportCoverage"];
        };
        Report_customer_product_comparison: {
            id: components["schemas"]["Id"];
            /** @constant */
            kind: "customer_product_comparison";
            normalizedQuery: components["schemas"]["ReportQuery"];
            asOf: components["schemas"]["Instant"];
            generatedAt: components["schemas"]["Instant"];
            sourceWatermark: string;
            /** @constant */
            timezone: "Asia/Shanghai";
            currentPeriod: {
                start: components["schemas"]["Instant"];
                end: components["schemas"]["Instant"];
                incomplete: boolean;
            } | null;
            baselinePeriod: {
                start: components["schemas"]["Instant"];
                end: components["schemas"]["Instant"];
            } | null;
            nextCursor: string | null;
            rows: components["schemas"]["CustomerProductRow"][];
            coverage?: components["schemas"]["ReportCoverage"];
        };
        Report_inventory: {
            id: components["schemas"]["Id"];
            /** @constant */
            kind: "inventory";
            normalizedQuery: components["schemas"]["ReportQuery"];
            asOf: components["schemas"]["Instant"];
            generatedAt: components["schemas"]["Instant"];
            sourceWatermark: string;
            /** @constant */
            timezone: "Asia/Shanghai";
            currentPeriod: {
                start: components["schemas"]["Instant"];
                end: components["schemas"]["Instant"];
                incomplete: boolean;
            } | null;
            baselinePeriod: {
                start: components["schemas"]["Instant"];
                end: components["schemas"]["Instant"];
            } | null;
            nextCursor: string | null;
            rows: components["schemas"]["InventoryRow"][];
            coverage?: components["schemas"]["ReportCoverage"];
        };
        Report_customer_balances: {
            id: components["schemas"]["Id"];
            /** @constant */
            kind: "customer_balances";
            normalizedQuery: components["schemas"]["ReportQuery"];
            asOf: components["schemas"]["Instant"];
            generatedAt: components["schemas"]["Instant"];
            sourceWatermark: string;
            /** @constant */
            timezone: "Asia/Shanghai";
            currentPeriod: {
                start: components["schemas"]["Instant"];
                end: components["schemas"]["Instant"];
                incomplete: boolean;
            } | null;
            baselinePeriod: {
                start: components["schemas"]["Instant"];
                end: components["schemas"]["Instant"];
            } | null;
            nextCursor: string | null;
            rows: components["schemas"]["CustomerBalanceRow"][];
            coverage?: components["schemas"]["ReportCoverage"];
        };
        Report_cash_flow: {
            id: components["schemas"]["Id"];
            /** @constant */
            kind: "cash_flow";
            normalizedQuery: components["schemas"]["ReportQuery"];
            asOf: components["schemas"]["Instant"];
            generatedAt: components["schemas"]["Instant"];
            sourceWatermark: string;
            /** @constant */
            timezone: "Asia/Shanghai";
            currentPeriod: {
                start: components["schemas"]["Instant"];
                end: components["schemas"]["Instant"];
                incomplete: boolean;
            } | null;
            baselinePeriod: {
                start: components["schemas"]["Instant"];
                end: components["schemas"]["Instant"];
            } | null;
            nextCursor: string | null;
            rows: components["schemas"]["CashFlowRow"][];
            coverage?: components["schemas"]["ReportCoverage"];
        };
        Report_inventory_loss: {
            id: components["schemas"]["Id"];
            /** @constant */
            kind: "inventory_loss";
            normalizedQuery: components["schemas"]["ReportQuery"];
            asOf: components["schemas"]["Instant"];
            generatedAt: components["schemas"]["Instant"];
            sourceWatermark: string;
            /** @constant */
            timezone: "Asia/Shanghai";
            currentPeriod: {
                start: components["schemas"]["Instant"];
                end: components["schemas"]["Instant"];
                incomplete: boolean;
            } | null;
            baselinePeriod: {
                start: components["schemas"]["Instant"];
                end: components["schemas"]["Instant"];
            } | null;
            nextCursor: string | null;
            rows: components["schemas"]["InventoryLossRow"][];
            coverage?: components["schemas"]["ReportCoverage"];
        };
        ReportResult: components["schemas"]["Report_sales_summary"] | components["schemas"]["Report_customer_product_comparison"] | components["schemas"]["Report_inventory"] | components["schemas"]["Report_customer_balances"] | components["schemas"]["Report_cash_flow"] | components["schemas"]["Report_inventory_loss"] | components["schemas"]["Report_purchase_summary"] | components["schemas"]["Report_sales_ranking"] | components["schemas"]["Report_price_trend"] | components["schemas"]["Report_inventory_movements"] | components["schemas"]["Report_supplier_cash_flow"];
        SourceRef: {
            /** @enum {string} */
            entityType: "order_revision" | "return" | "restock" | "receipt" | "stocktake" | "cash_event" | "ledger_entry" | "batch" | "loss_entry" | "legacy_document" | "independent_return" | "purchase" | "purchase_return" | "supplier_entry" | "stock_movement";
            id: components["schemas"]["Id"];
            version: components["schemas"]["Version"] | null;
            recordedAt: components["schemas"]["Instant"];
            href: string;
            source?: string;
            batchId?: components["schemas"]["Id"] | null;
            originalNo?: string;
            /** Format: date */
            businessDate?: string;
        };
        AiInput: {
            question: string;
            clarificationRunId?: components["schemas"]["Id"];
            clarificationAnswer?: string;
        };
        AiAnswer: {
            /** @constant */
            status: "answered";
            id: components["schemas"]["Id"];
            summary: string;
            query: components["schemas"]["ReportQuery"];
            report: components["schemas"]["ReportResult"];
            evidence: components["schemas"]["SourceRef"][];
        };
        AiClarification: {
            /** @constant */
            status: "needs_clarification";
            id: components["schemas"]["Id"];
            question: string;
            choices: {
                id: string;
                label: string;
            }[];
        };
        AiResult: components["schemas"]["AiAnswer"] | components["schemas"]["AiClarification"];
        UserPage: {
            items: components["schemas"]["User"][];
            nextCursor: string | null;
            asOf: components["schemas"]["Instant"];
        };
        ProductPage: {
            items: components["schemas"]["Product"][];
            nextCursor: string | null;
            asOf: components["schemas"]["Instant"];
        };
        CustomerPage: {
            items: components["schemas"]["Customer"][];
            nextCursor: string | null;
            asOf: components["schemas"]["Instant"];
        };
        WarehousePage: {
            items: components["schemas"]["Warehouse"][];
            nextCursor: string | null;
            asOf: components["schemas"]["Instant"];
        };
        PriceRulePage: {
            items: components["schemas"]["PriceRule"][];
            nextCursor: string | null;
            asOf: components["schemas"]["Instant"];
        };
        ReceiptPage: {
            items: components["schemas"]["Receipt"][];
            nextCursor: string | null;
            asOf: components["schemas"]["Instant"];
        };
        BatchPage: {
            items: components["schemas"]["Batch"][];
            nextCursor: string | null;
            asOf: components["schemas"]["Instant"];
        };
        StockBalancePage: {
            items: components["schemas"]["StockBalance"][];
            nextCursor: string | null;
            asOf: components["schemas"]["Instant"];
        };
        StockMovementPage: {
            items: components["schemas"]["StockMovement"][];
            nextCursor: string | null;
            asOf: components["schemas"]["Instant"];
        };
        StocktakePage: {
            items: components["schemas"]["Stocktake"][];
            nextCursor: string | null;
            asOf: components["schemas"]["Instant"];
        };
        OrderPage: {
            items: components["schemas"]["OrderSummary"][];
            nextCursor: string | null;
            asOf: components["schemas"]["Instant"];
            page?: components["schemas"]["PositiveQuantity"];
            limit?: number;
            total?: components["schemas"]["Quantity"];
            totals?: components["schemas"]["OrderTotalsAdmin"] | components["schemas"]["OrderTotalsPublic"];
            matchingSelectedIds?: components["schemas"]["Id"][];
        };
        OrderRevisionPage: {
            items: components["schemas"]["OrderRevisionSummary"][];
            nextCursor: string | null;
            asOf: components["schemas"]["Instant"];
        };
        ReturnPage: {
            items: components["schemas"]["SalesReturn"][];
            nextCursor: string | null;
            asOf: components["schemas"]["Instant"];
        };
        CashEventPage: {
            items: components["schemas"]["CashEvent"][];
            nextCursor: string | null;
            asOf: components["schemas"]["Instant"];
        };
        LedgerPage: {
            items: components["schemas"]["LedgerEntry"][];
            nextCursor: string | null;
            asOf: components["schemas"]["Instant"];
        };
        AllocationPage: {
            items: components["schemas"]["AllocationReadCash"][];
            nextCursor: string | null;
            asOf: components["schemas"]["Instant"];
        };
        StatementPage: {
            items: components["schemas"]["Statement"][];
            nextCursor: string | null;
            asOf: components["schemas"]["Instant"];
        };
        TemplatePage: {
            items: components["schemas"]["PrintTemplate"][];
            nextCursor: string | null;
            asOf: components["schemas"]["Instant"];
        };
        PrintJobPage: {
            items: components["schemas"]["PrintJob"][];
            nextCursor: string | null;
            asOf: components["schemas"]["Instant"];
        };
        SourcePage: {
            items: components["schemas"]["SourceRef"][];
            nextCursor: string | null;
            asOf: components["schemas"]["Instant"];
        };
        PrintTemplateVersion: {
            id: components["schemas"]["Id"];
            templateId: components["schemas"]["Id"];
            versionNo: components["schemas"]["Version"];
            config: components["schemas"]["PrintConfig"];
            createdAt: components["schemas"]["Instant"];
        };
        TemplateVersionPage: {
            items: components["schemas"]["PrintTemplateVersion"][];
            nextCursor: string | null;
            asOf: components["schemas"]["Instant"];
        };
        OrderPageAdmin: {
            items: components["schemas"]["OrderSummaryAdmin"][];
            nextCursor: string | null;
            asOf: components["schemas"]["Instant"];
            page?: components["schemas"]["PositiveQuantity"];
            limit?: number;
            total?: components["schemas"]["Quantity"];
            totals?: components["schemas"]["OrderTotalsAdmin"];
            matchingSelectedIds?: components["schemas"]["Id"][];
        };
        OrderPagePublic: {
            items: components["schemas"]["OrderSummaryPublic"][];
            nextCursor: string | null;
            asOf: components["schemas"]["Instant"];
            page?: components["schemas"]["PositiveQuantity"];
            limit?: number;
            total?: components["schemas"]["Quantity"];
            totals?: components["schemas"]["OrderTotalsPublic"];
            matchingSelectedIds?: components["schemas"]["Id"][];
        };
        CustomerBalanceRow: {
            customerId: components["schemas"]["Id"];
            netBalance: components["schemas"]["SignedMoney"];
            receivableBalance: components["schemas"]["Money"];
            creditBalance: components["schemas"]["Money"];
            unallocatedAmount: components["schemas"]["Money"] | null;
            version: components["schemas"]["Version"];
            asOf: components["schemas"]["Instant"];
            customerName: string;
        };
        OrderSettlement: {
            receiptAmount: components["schemas"]["Money"];
            balanceAmount: components["schemas"]["Money"];
            /** @enum {string} */
            method: "cash" | "bank_transfer" | "wechat" | "alipay" | "other";
            expectedAccountVersion: components["schemas"]["Version"];
        };
        OrderConfirmInput: {
            expectedVersion: components["schemas"]["Version"];
            settlement?: components["schemas"]["OrderSettlement"];
        };
        /** @description 按订单跨版本汇总最终为人工确认的任务。已打印取当前版有确认，仅旧版确认归待重打，未打印筛选包含待重打。最近尝试单独展示。 */
        PrintSummary: {
            /** @enum {string} */
            status: "printed" | "unprinted" | "reprint_required";
            confirmedCount: components["schemas"]["Quantity"];
            lastConfirmedAt: components["schemas"]["Instant"] | null;
            lastAttemptStatus: ("requested" | "user_confirmed" | "user_cancelled" | "client_error") | null;
        };
        OrderOperation: {
            id: components["schemas"]["Id"];
            action: string;
            actorId: components["schemas"]["Id"];
            actorName: string | null;
            recordedAt: components["schemas"]["Instant"];
        };
        OrderOperationPage: {
            items: components["schemas"]["OrderOperation"][];
            nextCursor: string | null;
            asOf: components["schemas"]["Instant"];
        };
        OrderSettlementSummary: {
            totalAmount: components["schemas"]["Money"];
            returnAmount: components["schemas"]["Money"];
            receivableAmount: components["schemas"]["Money"];
            receiptAmount: components["schemas"]["Money"];
            balanceAmount: components["schemas"]["Money"];
            outstandingAmount: components["schemas"]["Money"];
            /** @enum {string} */
            paymentStatus: "unpaid" | "partial" | "settled";
        };
        OrderSettlementRecord: {
            id: components["schemas"]["Id"];
            customerId: components["schemas"]["Id"];
            sourceEntryId: components["schemas"]["Id"];
            receiptId: components["schemas"]["Id"] | null;
            receiptAmount: components["schemas"]["Money"] | null;
            /** @enum {string} */
            kind: "allocate" | "release";
            /** @enum {string} */
            fundType: "receipt" | "balance";
            amount: components["schemas"]["PositiveMoney"];
            atConfirmation: boolean;
            recordedAt: components["schemas"]["Instant"];
            occurredAt: components["schemas"]["Instant"] | null;
            reversesAllocationId: components["schemas"]["Id"] | null;
            reversed: boolean;
            note: string;
        };
        OrderSettlementDetail: {
            orderId: components["schemas"]["Id"];
            customerId: components["schemas"]["Id"];
            orderVersion: components["schemas"]["Version"];
            accountVersion: components["schemas"]["Version"];
            availableBalance: components["schemas"]["Money"];
            summary: components["schemas"]["OrderSettlementSummary"];
            records: components["schemas"]["OrderSettlementRecord"][];
        };
        OrderSettlementInput: {
            expectedVersion: components["schemas"]["Version"];
            customerId: components["schemas"]["Id"];
            receiptAmount: components["schemas"]["Money"];
            balanceAmount: components["schemas"]["Money"];
            /** @enum {string} */
            method: "cash" | "bank_transfer" | "wechat" | "alipay" | "other";
            expectedAccountVersion: components["schemas"]["Version"];
            note?: string;
        };
        OrderTotalsPublic: {
            totalAmount: components["schemas"]["Money"];
            returnAmount: components["schemas"]["Money"];
        };
        OrderTotalsAdmin: {
            totalAmount: components["schemas"]["Money"];
            returnAmount: components["schemas"]["Money"];
            receivableAmount: components["schemas"]["Money"];
            receiptAmount: components["schemas"]["Money"];
            balanceAmount: components["schemas"]["Money"];
            outstandingAmount: components["schemas"]["Money"];
        };
        OrderLineRowPublic: {
            orderId: components["schemas"]["Id"];
            orderNo: string;
            /** @enum {string} */
            status: "draft" | "confirmed" | "voided";
            customerId: components["schemas"]["Id"];
            customerName: string;
            version: components["schemas"]["Version"];
            revisionId: components["schemas"]["Id"];
            revisionNo: components["schemas"]["Version"];
            businessAt: components["schemas"]["Instant"];
            /** @enum {string} */
            dateSource: "created" | "confirmed";
            printSummary: components["schemas"]["PrintSummary"];
            /** @enum {string} */
            deliveryStatus: "not_delivered" | "delivered";
            position: components["schemas"]["Quantity"];
            line: components["schemas"]["OrderLinePublic"];
            returnAmount: components["schemas"]["Money"];
        };
        OrderLineRowAdmin: {
            orderId: components["schemas"]["Id"];
            orderNo: string;
            /** @enum {string} */
            status: "draft" | "confirmed" | "voided";
            customerId: components["schemas"]["Id"];
            customerName: string;
            version: components["schemas"]["Version"];
            revisionId: components["schemas"]["Id"];
            revisionNo: components["schemas"]["Version"];
            businessAt: components["schemas"]["Instant"];
            /** @enum {string} */
            dateSource: "created" | "confirmed";
            printSummary: components["schemas"]["PrintSummary"];
            /** @enum {string} */
            deliveryStatus: "not_delivered" | "delivered";
            position: components["schemas"]["Quantity"];
            line: components["schemas"]["OrderLinePublic"];
            returnAmount: components["schemas"]["Money"];
            settlement: components["schemas"]["OrderSettlementSummary"] | null;
        };
        OrderLinePagePublic: {
            items: components["schemas"]["OrderLineRowPublic"][];
            page: components["schemas"]["PositiveQuantity"];
            limit: number;
            total: components["schemas"]["Quantity"];
            asOf: components["schemas"]["Instant"];
            totals: components["schemas"]["OrderTotalsPublic"];
        };
        OrderLinePageAdmin: {
            items: components["schemas"]["OrderLineRowAdmin"][];
            page: components["schemas"]["PositiveQuantity"];
            limit: number;
            total: components["schemas"]["Quantity"];
            asOf: components["schemas"]["Instant"];
            totals: components["schemas"]["OrderTotalsPublic"];
        };
        OrderLinePage: components["schemas"]["OrderLinePagePublic"] | components["schemas"]["OrderLinePageAdmin"];
        PrintBatchPreviewInput: {
            templateVersionId: components["schemas"]["Id"];
            orderIds: components["schemas"]["Id"][];
        };
        /** @description 按请求顺序返回当前已确认订单的公开资料，含 order.printSummary。相同模板及公司资料，预览不登记请求。 */
        PrintBatchPreview: {
            items: components["schemas"]["PrintData"][];
        };
        PrintBatchItemInput: {
            orderId: components["schemas"]["Id"];
            orderRevisionId: components["schemas"]["Id"];
            /** @description 用户已确认重打该单。 */
            reprintConfirmed: boolean;
        };
        PrintBatchInput: {
            templateVersionId: components["schemas"]["Id"];
            /** @enum {string} */
            clientPlatform: "desktop_web" | "mobile_web";
            /** @description 按预览顺序。服务端另按订单 ID 去重检查，不允许同单不同版本。 */
            items: components["schemas"]["PrintBatchItemInput"][];
        };
        /** @description 按批内序号从 1 开始返回任务。创建重放为原结果，恢复通过 GET 查询最新逐单状态，不触发打印。 */
        PrintBatch: {
            id: components["schemas"]["Id"];
            operatorId: components["schemas"]["Id"];
            templateVersionId: components["schemas"]["Id"];
            requestedAt: components["schemas"]["Instant"];
            jobs: components["schemas"]["PrintJob"][];
        };
        /**
         * @description 正安全整数，或正十进制字符串。必须按所选单位的倍率精确换算至正安全整数基础量。整数按数值返回，小数按去尾零的字符串返回。
         * @example 2
         * @example 2.5
         * @example 0.3
         */
        PackageQuantity: components["schemas"]["PositiveQuantity"] | string;
        /** @enum {string} */
        CustomerPriceTier: "retail" | "wholesale" | "key_account";
        PackagingCandidateInput: {
            source: string;
            specification: string;
            unitName: string;
            affectedRows: string[];
            expectedVersion: components["schemas"]["Version"];
        };
        PackagingApproval: {
            expectedVersion: components["schemas"]["Version"];
            unitId: components["schemas"]["Id"];
            unitVersion: components["schemas"]["Version"];
            multiplierBase: components["schemas"]["PositiveQuantity"];
        };
        PackagingCandidate: {
            source: string;
            specification: string;
            unitName: string;
            affectedRows: string[];
            id: components["schemas"]["Id"];
            productId: components["schemas"]["Id"];
            version: components["schemas"]["Version"];
            productVersion: components["schemas"]["Version"];
            suggestedMultiplier: components["schemas"]["PositiveQuantity"] | null;
            unitId: components["schemas"]["Id"] | null;
            unitVersion: components["schemas"]["Version"] | null;
            multiplierBase: components["schemas"]["PositiveQuantity"] | null;
            /** @enum {string} */
            status: "pending" | "approved" | "stale";
        };
        PackagingCandidates: components["schemas"]["PackagingCandidate"][];
        PriceHistoryRecord: {
            /** @example 23.500000 */
            unitPrice: string;
            /** @enum {string} */
            source: "history" | "legacy";
            sourceOrderId: components["schemas"]["Id"] | null;
            sourceRevisionId: components["schemas"]["Id"] | null;
            sourceLineId: components["schemas"]["Id"] | null;
            sourceConfirmedAt: components["schemas"]["Instant"] | null;
            sourceNetAmount: components["schemas"]["Money"] | null;
            sourceDate: string | null;
            sourcePrecision: ("instant" | "date") | null;
            sourceOrderNo: string | null;
        };
        SupplierCreate: {
            code: string;
            name: string;
            contact?: string;
            phone?: string;
            address?: string;
            note?: string;
            active?: boolean;
        };
        SupplierUpdate: {
            code?: string;
            name?: string;
            contact?: string;
            phone?: string;
            address?: string;
            note?: string;
            active?: boolean;
            expectedVersion: components["schemas"]["Version"];
        };
        Supplier: {
            id: components["schemas"]["Id"];
            code: string;
            name: string;
            contact: string;
            phone: string;
            address: string;
            note: string;
            active: boolean;
            version: components["schemas"]["Version"];
        };
        PurchaseQuote: {
            priceVersion: string;
            supplierId: components["schemas"]["Id"];
            productId: components["schemas"]["Id"];
            unitId: components["schemas"]["Id"];
            /** @enum {string} */
            source: "purchase" | "legacy" | "default" | "manual" | "ambiguous";
            unitPrice: components["schemas"]["UnitPrice"] | null;
            candidates: components["schemas"]["UnitPrice"][];
        };
        PurchaseLineInput: {
            productId: components["schemas"]["Id"];
            unitId: components["schemas"]["Id"];
            warehouseId?: components["schemas"]["Id"];
            quantity: components["schemas"]["PackageQuantity"];
            unitPrice: components["schemas"]["UnitPrice"];
            gift?: boolean;
            /** @enum {string} */
            priceOrigin?: "auto" | "manual" | "gift";
            priceVersion?: string;
        };
        PurchaseFee: {
            name: string;
            amount: components["schemas"]["PositiveMoney"];
            /** @enum {string} */
            payee: "supplier" | "external";
            capitalize: boolean;
            allocations?: components["schemas"]["Money"][];
        };
        PurchaseInput: {
            supplierId: components["schemas"]["Id"];
            receivedAt: components["schemas"]["Instant"];
            warehouseId: components["schemas"]["Id"];
            lines: components["schemas"]["PurchaseLineInput"][];
            fees?: components["schemas"]["PurchaseFee"][];
            note?: string;
        };
        PurchaseConfirm: {
            expectedVersion: components["schemas"]["Version"];
            accountVersion: components["schemas"]["Version"];
            payment?: components["schemas"]["Money"];
            credit?: components["schemas"]["Money"];
        };
        PurchaseLine: {
            productId: components["schemas"]["Id"];
            unitId: components["schemas"]["Id"];
            warehouseId: components["schemas"]["Id"];
            quantity: components["schemas"]["PackageQuantity"];
            unitPrice: components["schemas"]["UnitPrice"];
            gift: boolean;
            id: components["schemas"]["Id"];
            productName: string;
            specification: string;
            unitName: string;
            warehouseName: string;
            quantityBase: components["schemas"]["PositiveQuantity"];
            multiplierBase: components["schemas"]["PositiveQuantity"];
            amount: components["schemas"]["Money"];
            /** @enum {string} */
            priceOrigin?: "auto" | "manual" | "gift";
            priceVersion?: string;
            capitalizedFees: components["schemas"]["Money"];
            costAmount: components["schemas"]["Money"];
            batchId?: components["schemas"]["Id"];
            receiptId?: components["schemas"]["Id"];
            returnedQuantityBase: components["schemas"]["Quantity"];
            returnedAmount: components["schemas"]["Money"];
        };
        Purchase: {
            supplierId: components["schemas"]["Id"];
            receivedAt: components["schemas"]["Instant"];
            warehouseId: components["schemas"]["Id"];
            lines: components["schemas"]["PurchaseLine"][];
            fees: components["schemas"]["PurchaseFee"][];
            note: string;
            id: components["schemas"]["Id"];
            purchaseNo: string;
            /** @enum {string} */
            status: "draft" | "confirmed";
            supplier: components["schemas"]["Supplier"];
            version: components["schemas"]["Version"];
            amount: components["schemas"]["Money"];
            payable: components["schemas"]["Money"];
            payment: components["schemas"]["Money"];
            credit: components["schemas"]["Money"];
        };
        PurchaseReturnLineInput: {
            productId: components["schemas"]["Id"];
            unitId: components["schemas"]["Id"];
            quantity: components["schemas"]["PackageQuantity"];
            unitPrice: components["schemas"]["UnitPrice"];
            warehouseId: components["schemas"]["Id"];
            batchId: components["schemas"]["Id"];
            purchaseLineId?: components["schemas"]["Id"];
        };
        PurchaseReturnLine: {
            productId: components["schemas"]["Id"];
            unitId: components["schemas"]["Id"];
            warehouseId: components["schemas"]["Id"];
            quantity: components["schemas"]["PackageQuantity"];
            unitPrice: components["schemas"]["UnitPrice"];
            gift?: boolean;
            id: components["schemas"]["Id"];
            productName: string;
            specification: string;
            unitName: string;
            warehouseName: string;
            quantityBase: components["schemas"]["PositiveQuantity"];
            multiplierBase: components["schemas"]["PositiveQuantity"];
            amount: components["schemas"]["Money"];
            purchaseLineId?: components["schemas"]["Id"];
            batchId: components["schemas"]["Id"];
            costAmount: components["schemas"]["Money"];
            difference: components["schemas"]["SignedMoney"];
        };
        PurchaseReturnInput: {
            supplierId: components["schemas"]["Id"];
            returnedAt: components["schemas"]["Instant"];
            reason: string;
            lines: components["schemas"]["PurchaseReturnLineInput"][];
            accountVersion: components["schemas"]["Version"];
        };
        PurchaseReturn: {
            supplierId: components["schemas"]["Id"];
            returnedAt: components["schemas"]["Instant"];
            reason: string;
            lines: components["schemas"]["PurchaseReturnLine"][];
            id: components["schemas"]["Id"];
            purchaseId?: components["schemas"]["Id"];
            returnNo: string;
            supplier: components["schemas"]["Supplier"];
            amount: components["schemas"]["Money"];
            costAmount: components["schemas"]["Money"];
            difference: components["schemas"]["SignedMoney"];
        };
        PurchaseUpdate: {
            supplierId: components["schemas"]["Id"];
            receivedAt: components["schemas"]["Instant"];
            warehouseId: components["schemas"]["Id"];
            lines: components["schemas"]["PurchaseLineInput"][];
            fees?: components["schemas"]["PurchaseFee"][];
            note?: string;
            expectedVersion: components["schemas"]["Version"];
        };
        SupplierPage: {
            items: components["schemas"]["Supplier"][];
            nextCursor: string | null;
            asOf: components["schemas"]["Instant"];
        };
        PurchasePage: {
            items: components["schemas"]["Purchase"][];
            nextCursor: string | null;
            asOf: components["schemas"]["Instant"];
        };
        PurchaseReturnPage: {
            items: components["schemas"]["PurchaseReturn"][];
            nextCursor: string | null;
            asOf: components["schemas"]["Instant"];
        };
        SupplierOpeningItem: {
            legacyDocumentId?: components["schemas"]["Id"];
            amount: components["schemas"]["SignedMoney"];
            /** Format: date */
            businessDate: string;
            reason: string;
        };
        SupplierOpening: {
            expectedVersion: components["schemas"]["Version"];
            amount: components["schemas"]["SignedMoney"];
            effectiveAt: components["schemas"]["Instant"];
            reason: string;
            items: components["schemas"]["SupplierOpeningItem"][];
        };
        SupplierTarget: {
            targetId: components["schemas"]["Id"];
            amount: components["schemas"]["PositiveMoney"];
        };
        SupplierPayment: {
            expectedVersion: components["schemas"]["Version"];
            amount: components["schemas"]["PositiveMoney"];
            effectiveAt: components["schemas"]["Instant"];
            note?: string;
            prepayment?: boolean;
            targets?: components["schemas"]["SupplierTarget"][];
        };
        SupplierRefund: {
            expectedVersion: components["schemas"]["Version"];
            amount: components["schemas"]["PositiveMoney"];
            effectiveAt: components["schemas"]["Instant"];
            note?: string;
        };
        SupplierApply: {
            expectedVersion: components["schemas"]["Version"];
            targets: components["schemas"]["SupplierTarget"][];
            sourceId?: components["schemas"]["Id"];
        };
        SupplierReverse: {
            expectedVersion: components["schemas"]["Version"];
            reason: string;
        };
        SupplierEntry: {
            id: components["schemas"]["Id"];
            supplierId: components["schemas"]["Id"];
            /** @enum {string} */
            kind: "opening" | "purchase" | "return" | "payment" | "refund" | "reversal";
            amount: components["schemas"]["SignedMoney"];
            documentId?: components["schemas"]["Id"];
            legacyDocumentId?: components["schemas"]["Id"];
            reversesId?: components["schemas"]["Id"];
            /** Format: date */
            businessDate: string;
            effectiveAt: components["schemas"]["Instant"];
            note: string;
            remaining: components["schemas"]["Money"];
        };
        SupplierAllocation: {
            id: components["schemas"]["Id"];
            sourceId: components["schemas"]["Id"];
            targetId: components["schemas"]["Id"];
            amount: components["schemas"]["SignedMoney"];
            releasesId?: components["schemas"]["Id"];
            effectiveAt: components["schemas"]["Instant"];
        };
        SupplierBalance: {
            id: components["schemas"]["Id"];
            supplierId: components["schemas"]["Id"];
            version: components["schemas"]["Version"];
            net: components["schemas"]["SignedMoney"];
            unpaid: components["schemas"]["Money"];
            available: components["schemas"]["Money"];
            refundable: components["schemas"]["Money"];
        };
        SupplierLedger: {
            balance: components["schemas"]["SupplierBalance"];
            entries: components["schemas"]["SupplierEntry"][];
            allocations: components["schemas"]["SupplierAllocation"][];
        };
        SupplierStatementInput: {
            month: string;
            expectedVersion: components["schemas"]["Version"];
        };
        SupplierStatement: {
            id: components["schemas"]["Id"];
            supplier: components["schemas"]["Supplier"];
            version: components["schemas"]["Version"];
            month: string;
            opening: components["schemas"]["SignedMoney"];
            purchases: components["schemas"]["Money"];
            returns: components["schemas"]["Money"];
            payments: components["schemas"]["SignedMoney"];
            refunds: components["schemas"]["SignedMoney"];
            adjustments: components["schemas"]["SignedMoney"];
            closing: components["schemas"]["SignedMoney"];
            createdAt: components["schemas"]["Instant"];
            entries: components["schemas"]["SupplierEntry"][];
            allocations: components["schemas"]["SupplierAllocation"][];
        };
        SupplierStatements: {
            items: components["schemas"]["SupplierStatement"][];
        };
        LegacySummaryPublic: {
            id: components["schemas"]["Id"];
            source: string;
            /** @enum {string} */
            kind: "sale";
            originalNo: string;
            /**
             * Format: date
             * @example 2025-01-01
             */
            businessDate: string;
            occurredAt: components["schemas"]["Instant"] | null;
            customerId: components["schemas"]["Id"] | null;
            warehouseId: components["schemas"]["Id"] | null;
            partyName: string;
            amount: components["schemas"]["SignedMoney"] | null;
        };
        LegacySummaryAdmin: {
            id: components["schemas"]["Id"];
            source: string;
            /** @enum {string} */
            kind: "sale" | "purchase" | "sale_return" | "purchase_return" | "receipt" | "payment" | "other_in" | "other_out" | "assembly" | "transfer" | "adjustment" | "stock" | "customer_balance" | "supplier_balance";
            originalNo: string;
            /**
             * Format: date
             * @example 2025-01-01
             */
            businessDate: string;
            occurredAt: components["schemas"]["Instant"] | null;
            customerId: components["schemas"]["Id"] | null;
            warehouseId: components["schemas"]["Id"] | null;
            partyName: string;
            amount: components["schemas"]["SignedMoney"] | null;
            supplierId: components["schemas"]["Id"] | null;
            originalStatus: string;
            batchId: components["schemas"]["Id"] | null;
        };
        LegacyLinePublic: {
            id: components["schemas"]["Id"];
            position: components["schemas"]["PositiveQuantity"];
            productId: components["schemas"]["Id"] | null;
            unitId: components["schemas"]["Id"] | null;
            warehouseId: components["schemas"]["Id"] | null;
            productName: string;
            specification: string;
            unitName: string;
            quantityText: string;
            quantityBase: components["schemas"]["SignedQuantity"] | null;
            multiplierBase: components["schemas"]["PositiveQuantity"] | null;
            unitPrice: components["schemas"]["UnitPrice"] | null;
            amount: components["schemas"]["SignedMoney"] | null;
        };
        LegacyLineAdmin: {
            id: components["schemas"]["Id"];
            position: components["schemas"]["PositiveQuantity"];
            productId: components["schemas"]["Id"] | null;
            unitId: components["schemas"]["Id"] | null;
            warehouseId: components["schemas"]["Id"] | null;
            productName: string;
            specification: string;
            unitName: string;
            quantityText: string;
            quantityBase: components["schemas"]["SignedQuantity"] | null;
            multiplierBase: components["schemas"]["PositiveQuantity"] | null;
            unitPrice: components["schemas"]["UnitPrice"] | null;
            amount: components["schemas"]["SignedMoney"] | null;
            reviewVersion: components["schemas"]["Quantity"];
            verified: boolean;
            returnedQuantityBase: components["schemas"]["Quantity"];
            returnedAmount: components["schemas"]["Money"];
            evidence: string;
            returnState?: {
                expectedVersion: components["schemas"]["Version"];
                returnableQuantityBase: components["schemas"]["Quantity"];
                returnableAmount: components["schemas"]["Money"];
            };
        };
        LegacyDocumentPublic: {
            id: components["schemas"]["Id"];
            source: string;
            /** @enum {string} */
            kind: "sale";
            originalNo: string;
            /**
             * Format: date
             * @example 2025-01-01
             */
            businessDate: string;
            occurredAt: components["schemas"]["Instant"] | null;
            customerId: components["schemas"]["Id"] | null;
            warehouseId: components["schemas"]["Id"] | null;
            partyName: string;
            amount: components["schemas"]["SignedMoney"] | null;
            lines: components["schemas"]["LegacyLinePublic"][];
        };
        LegacyDocumentAdmin: {
            id: components["schemas"]["Id"];
            source: string;
            /** @enum {string} */
            kind: "sale" | "purchase" | "sale_return" | "purchase_return" | "receipt" | "payment" | "other_in" | "other_out" | "assembly" | "transfer" | "adjustment" | "stock" | "customer_balance" | "supplier_balance";
            originalNo: string;
            /**
             * Format: date
             * @example 2025-01-01
             */
            businessDate: string;
            occurredAt: components["schemas"]["Instant"] | null;
            customerId: components["schemas"]["Id"] | null;
            warehouseId: components["schemas"]["Id"] | null;
            partyName: string;
            amount: components["schemas"]["SignedMoney"] | null;
            supplierId: components["schemas"]["Id"] | null;
            originalStatus: string;
            batchId: components["schemas"]["Id"] | null;
            evidence: string;
            lines: components["schemas"]["LegacyLineAdmin"][];
            openingItemId: components["schemas"]["Id"] | null;
            outstanding: components["schemas"]["SignedMoney"] | null;
            allocations: {
                id: components["schemas"]["Id"];
                /** @enum {string} */
                kind: "allocate" | "release";
                amount: components["schemas"]["Money"];
                sourceId: components["schemas"]["Id"];
                recordedAt: components["schemas"]["Instant"];
            }[];
            returns: {
                id: components["schemas"]["Id"];
                lineId: components["schemas"]["Id"];
                amount: components["schemas"]["Money"];
                quantityBase: components["schemas"]["PositiveQuantity"];
            }[];
            links: {
                id: components["schemas"]["Id"];
                /** @enum {string} */
                kind: "sale" | "purchase" | "sale_return" | "purchase_return" | "receipt" | "payment" | "other_in" | "other_out" | "assembly" | "transfer" | "adjustment" | "stock" | "customer_balance" | "supplier_balance";
                originalNo: string;
                verified: boolean;
            }[];
        };
        LegacyPagePublic: {
            items: components["schemas"]["LegacySummaryPublic"][];
            total: components["schemas"]["Quantity"];
            totalAmount: components["schemas"]["SignedMoney"] | null;
            nextCursor: string | null;
        };
        LegacyPageAdmin: {
            items: components["schemas"]["LegacySummaryAdmin"][];
            total: components["schemas"]["Quantity"];
            totalAmount: components["schemas"]["SignedMoney"] | null;
            nextCursor: string | null;
        };
        LegacyCopy: {
            /** @enum {string} */
            kind: "sale" | "purchase";
            customerId: components["schemas"]["Id"] | null;
            supplierId: components["schemas"]["Id"] | null;
            warehouseId: components["schemas"]["Id"] | null;
            issues: string[];
            lines: {
                sourceLineId: components["schemas"]["Id"];
                productId: components["schemas"]["Id"] | null;
                unitId: components["schemas"]["Id"] | null;
                warehouseId: components["schemas"]["Id"] | null;
                unitPrice: components["schemas"]["UnitPrice"] | null;
                quantity: string;
                issues: string[];
            }[];
        };
        LegacyPrintData: {
            /** @enum {string} */
            label: "历史单据";
            document: components["schemas"]["LegacyDocumentPublic"];
            company: components["schemas"]["Company"];
            templateVersionId: components["schemas"]["Id"];
            templateVersionNo: components["schemas"]["Version"];
            config: components["schemas"]["PrintConfig"];
        };
        LegacyPrintJob: {
            id: components["schemas"]["Id"];
            legacyDocumentId: components["schemas"]["Id"];
            templateVersionId: components["schemas"]["Id"];
            /** @enum {string} */
            status: "requested" | "user_confirmed" | "user_cancelled" | "client_error";
            operatorId: components["schemas"]["Id"];
            requestedAt: components["schemas"]["Instant"];
            note: string;
        };
        LegacyPrintPage: {
            items: components["schemas"]["LegacyPrintJob"][];
            nextCursor: string | null;
        };
        LegacyPrintInput: {
            templateVersionId: components["schemas"]["Id"];
            /** @enum {string} */
            clientPlatform: "desktop_web" | "mobile_web";
            reprintConfirmed?: boolean;
        };
        LegacyReviewInput: {
            expectedVersion: components["schemas"]["Quantity"];
            verified: boolean;
            returnedQuantityBase: components["schemas"]["Quantity"];
            returnedAmount: components["schemas"]["Money"];
            reason: string;
        };
        CustomerOpeningItemInput: {
            legacyDocumentId?: components["schemas"]["Id"];
            amount: components["schemas"]["SignedMoney"];
            /** Format: date */
            businessDate: string;
            reason: string;
        };
        CustomerOpeningItem: {
            id: components["schemas"]["Id"];
            legacyDocumentId: components["schemas"]["Id"] | null;
            /** Format: date */
            businessDate: string;
            originalNo: string | null;
            originalStatus: string | null;
            amount: components["schemas"]["SignedMoney"];
            reason: string;
            version: components["schemas"]["Version"];
            returnAmount: components["schemas"]["Money"];
            outstandingAmount: components["schemas"]["Money"];
            availableAmount: components["schemas"]["Money"];
            allocations: components["schemas"]["AllocationReadCash"][];
        };
        CustomerOpeningItemPage: {
            items: components["schemas"]["CustomerOpeningItem"][];
            asOf: components["schemas"]["Instant"];
            nextCursor: string | null;
        };
        IndependentReturnInput: {
            customerId: components["schemas"]["Id"];
            quantityBase: components["schemas"]["PositiveQuantity"];
            reason: string;
            verification: string;
            paymentEvidence?: string;
            paidAmount?: components["schemas"]["PositiveMoney"];
            /** @constant */
            kind: "legacy";
            legacyLineId: components["schemas"]["Id"];
            expectedVersion: components["schemas"]["Version"];
        } | {
            customerId: components["schemas"]["Id"];
            quantityBase: components["schemas"]["PositiveQuantity"];
            reason: string;
            verification: string;
            paymentEvidence?: string;
            paidAmount?: components["schemas"]["PositiveMoney"];
            /** @constant */
            kind: "unlinked";
            productId: components["schemas"]["Id"];
            unitId: components["schemas"]["Id"];
            unitPrice: components["schemas"]["UnitPrice"];
        };
        IndependentDispositionInput: {
            expectedVersion: components["schemas"]["Version"];
            quantityBase: components["schemas"]["PositiveQuantity"];
            reason: string;
            warehouseId: components["schemas"]["Id"];
            unitCost: components["schemas"]["UnitPrice"];
        } | {
            expectedVersion: components["schemas"]["Version"];
            quantityBase: components["schemas"]["PositiveQuantity"];
            reason: string;
            /** @constant */
            skipRestock: true;
        };
        IndependentReturn: {
            id: components["schemas"]["Id"];
            customerId: components["schemas"]["Id"];
            legacyLineId: components["schemas"]["Id"] | null;
            productId: components["schemas"]["Id"];
            unitId: components["schemas"]["Id"];
            quantityBase: components["schemas"]["PositiveQuantity"];
            unitPrice: components["schemas"]["UnitPrice"];
            amount: components["schemas"]["Money"];
            creditLimit: components["schemas"]["Money"];
            availableAmount: components["schemas"]["Money"];
            reason: string;
            verification: string;
            recordedAt: components["schemas"]["Instant"];
            version: components["schemas"]["Version"];
            returnedToStockBase: components["schemas"]["Quantity"];
            skippedBase: components["schemas"]["Quantity"];
            pendingBase: components["schemas"]["Quantity"];
            originalCost: null;
            allocations: components["schemas"]["AllocationReadCash"][];
            dispositions: {
                id: components["schemas"]["Id"];
                quantityBase: components["schemas"]["PositiveQuantity"];
                warehouseId: components["schemas"]["Id"] | null;
                unitCost: components["schemas"]["UnitPrice"] | null;
                batchId: components["schemas"]["Id"] | null;
                reason: string;
                recordedAt: components["schemas"]["Instant"];
            }[];
        };
        /** @enum {string} */
        SpreadsheetKind: "products" | "salesOrders" | "archivedBills";
        /** @enum {string} */
        SpreadsheetFormat: "csv" | "xlsx";
        /** @enum {string} */
        SpreadsheetView: "summary" | "lines";
        SpreadsheetIssue: {
            row?: number;
            column?: string;
            code: string;
            message: string;
            /** @enum {string} */
            severity: "error" | "warning";
        };
        /** @enum {string} */
        TransferImportStatus: "pending" | "committed" | "failed";
        PreviewTransferImportInput: {
            kind: components["schemas"]["SpreadsheetKind"];
            format: components["schemas"]["SpreadsheetFormat"];
            fileName: string;
            /** @description 标准 Base64，保留所需的等号填充，不含 data URL 前缀或换行。解码后 4 MiB 上限。 */
            contentBase64: string;
            defaultWarehouseId?: components["schemas"]["Id"];
            /** @description 外部来源命名空间，缺省 daily。同来源同类型同原单号不得重复。 */
            source?: string;
        };
        TransferVersionInput: {
            version: components["schemas"]["Version"];
        };
        SalesImportLine: {
            sourceRow: number;
            productCode?: string;
            productId?: components["schemas"]["Id"];
            productName?: string;
            warehouseCode?: string;
            warehouseId?: components["schemas"]["Id"];
            warehouseName?: string;
            /** @enum {string} */
            warehouseSource?: "file" | "batch_default" | "only_active" | "manual";
            unit?: string;
            unitId?: components["schemas"]["Id"];
            unitName?: string;
            /** @enum {string} */
            unitSource?: "file" | "only_active" | "manual";
            quantity?: components["schemas"]["PackageQuantity"];
            unitPrice?: components["schemas"]["UnitPrice"];
            /** @enum {string} */
            priceSource?: "file" | "manual" | "history" | "customer_rule" | "default" | "tier" | "legacy";
            remark: string;
            subtotalAmount?: components["schemas"]["Money"];
            priceVersion?: string;
            unitVersion?: components["schemas"]["Version"];
            multiplierBase?: components["schemas"]["PositiveQuantity"];
            quantityBase?: components["schemas"]["PositiveQuantity"];
        };
        SalesImportData: {
            customerCode?: string;
            customerId?: components["schemas"]["Id"];
            customerName?: string;
            addressId?: components["schemas"]["Id"];
            deliverySnapshot?: components["schemas"]["AddressSnapshot"];
            /** @enum {string} */
            addressSource?: "default" | "file" | "manual";
            discountAmount: components["schemas"]["Money"];
            roundOffAmount: components["schemas"]["Money"];
            remark: string;
            totalAmount?: components["schemas"]["Money"];
            lines: components["schemas"]["SalesImportLine"][];
            originalNumber?: string;
        };
        EditTransferOrderLineInput: {
            sourceRow: number;
            productId?: components["schemas"]["Id"];
            warehouseId?: components["schemas"]["Id"] | null;
            unitId?: components["schemas"]["Id"] | null;
            quantity?: components["schemas"]["PackageQuantity"];
            unitPrice?: components["schemas"]["UnitPrice"] | null;
            remark?: string;
        };
        EditTransferOrderInput: {
            version: components["schemas"]["Version"];
            customerId?: components["schemas"]["Id"];
            addressId?: components["schemas"]["Id"] | null;
            deliverySnapshot?: components["schemas"]["AddressSnapshot"] | null;
            discountAmount?: components["schemas"]["Money"];
            roundOffAmount?: components["schemas"]["Money"];
            remark?: string;
            lines?: components["schemas"]["EditTransferOrderLineInput"][];
        };
        TransferImportItem: {
            id: components["schemas"]["Id"];
            ordinal: number;
            sourceRows: number[];
            groupKey: string | null;
            version: components["schemas"]["Version"];
            status: components["schemas"]["TransferImportStatus"];
            /** @description 规范化的候选数据，按批次 kind 选择业务结构。 */
            data: components["schemas"]["ProductImportData"] | components["schemas"]["SalesImportData"] | components["schemas"]["ArchivedBillImportData"];
            issues: components["schemas"]["SpreadsheetIssue"][];
            lastError: {
                code: string;
                message: string;
                details?: components["schemas"]["ErrorDetails"];
            } | null;
            result: {
                id: components["schemas"]["Id"];
                number?: string;
                version?: components["schemas"]["Version"];
            } | null;
        };
        TransferImportBatch: {
            id: components["schemas"]["Id"];
            kind: components["schemas"]["SpreadsheetKind"];
            status: components["schemas"]["TransferImportStatus"];
            version: components["schemas"]["Version"];
            fileName: string;
            format: components["schemas"]["SpreadsheetFormat"];
            defaultWarehouseId: components["schemas"]["Id"] | null;
            createdAt: components["schemas"]["Instant"];
            updatedAt: components["schemas"]["Instant"];
            committedAt: components["schemas"]["Instant"] | null;
            issues: components["schemas"]["SpreadsheetIssue"][];
            summary: {
                total: number;
                pending: number;
                committed: number;
                failed: number;
                /** @description 整个批次中含至少一个 error 级问题的条目数，独立于条目状态及当前分页。 */
                blocked: number;
            };
            items: components["schemas"]["TransferImportItem"][];
            nextCursor: string | null;
            sheetName?: string;
            fileDigest?: string;
            source?: string;
        };
        ArchivedBillSummary: {
            id: components["schemas"]["Id"];
            originalNumber: string | null;
            customerName: string;
            /** Format: date */
            billDate: string;
            totalAmount: components["schemas"]["Money"];
            remark: string | null;
            createdAt: components["schemas"]["Instant"];
            batchId: components["schemas"]["Id"];
            hasLines: boolean;
        };
        ArchivedBillLine: {
            id: components["schemas"]["Id"];
            sourceRow: number;
            productName: string | null;
            unit: string | null;
            quantity: string | null;
            unitPrice: components["schemas"]["UnitPrice"] | null;
            lineAmount: components["schemas"]["Money"] | null;
        };
        ArchivedBillPage: {
            items: components["schemas"]["ArchivedBillSummary"][];
            nextCursor: string | null;
        };
        ArchivedBillDetail: {
            id: components["schemas"]["Id"];
            originalNumber: string | null;
            customerName: string;
            /** Format: date */
            billDate: string;
            totalAmount: components["schemas"]["Money"];
            remark: string | null;
            createdAt: components["schemas"]["Instant"];
            batchId: components["schemas"]["Id"];
            hasLines: boolean;
            lines: components["schemas"]["ArchivedBillLine"][];
        };
        ProductImportData: {
            productCode?: string;
            productName?: string;
            baseUnit?: string;
            barcode?: string;
            specification?: string;
            brand?: string;
            defaultSalePrice?: components["schemas"]["UnitPrice"];
            defaultPurchasePrice?: components["schemas"]["UnitPrice"];
            generatedProductCode: boolean;
            category?: string;
            wholesalePrice?: components["schemas"]["UnitPrice"];
            keyAccountPrice?: components["schemas"]["UnitPrice"];
        };
        ArchivedBillImportLine: {
            sourceRow: number;
            productName?: string;
            unit?: string;
            quantity?: string;
            unitPrice?: components["schemas"]["UnitPrice"];
            lineAmount?: components["schemas"]["Money"];
        };
        ArchivedBillImportData: {
            originalNumber?: string;
            customerName?: string;
            /** Format: date */
            billDate?: string;
            totalAmount?: components["schemas"]["Money"];
            remark?: string;
            lines: components["schemas"]["ArchivedBillImportLine"][];
        };
        TransferBatchSummary: {
            id: components["schemas"]["Id"];
            kind: components["schemas"]["SpreadsheetKind"];
            status: components["schemas"]["TransferImportStatus"];
            version: components["schemas"]["Version"];
            fileName: string;
            format: components["schemas"]["SpreadsheetFormat"];
            defaultWarehouseId: components["schemas"]["Id"] | null;
            createdAt: components["schemas"]["Instant"];
            updatedAt: components["schemas"]["Instant"];
            committedAt: components["schemas"]["Instant"] | null;
            sheetName: string;
            fileDigest: string;
            source: string;
        };
        TransferBatchPage: {
            items: components["schemas"]["TransferBatchSummary"][];
            nextCursor: string | null;
        };
        ReportCoverage: {
            legacyIntervals: {
                source: string;
                batchId: components["schemas"]["Id"];
                start: components["schemas"]["Instant"];
                end: components["schemas"]["Instant"];
                cutoverAt: components["schemas"]["Instant"];
            }[];
            unconvertedLines: components["schemas"]["Quantity"];
            missingAmounts: components["schemas"]["Quantity"];
            missingCosts: components["schemas"]["Quantity"];
            historyGaps: boolean;
            impreciseDateLines?: components["schemas"]["Quantity"];
        };
        PurchaseSummaryRow: {
            supplierId: components["schemas"]["Id"] | null;
            supplierName: string | null;
            purchaseAmount: components["schemas"]["Money"];
            returnAmount: components["schemas"]["Money"];
            netPurchaseAmount: components["schemas"]["SignedMoney"];
            purchaseCount: components["schemas"]["Quantity"];
        };
        Report_purchase_summary: {
            id: components["schemas"]["Id"];
            /** @constant */
            kind: "purchase_summary";
            normalizedQuery: components["schemas"]["ReportQuery"];
            asOf: components["schemas"]["Instant"];
            generatedAt: components["schemas"]["Instant"];
            sourceWatermark: string;
            /** @constant */
            timezone: "Asia/Shanghai";
            currentPeriod: {
                start: components["schemas"]["Instant"];
                end: components["schemas"]["Instant"];
                incomplete: boolean;
            } | null;
            baselinePeriod: {
                start: components["schemas"]["Instant"];
                end: components["schemas"]["Instant"];
            } | null;
            nextCursor: string | null;
            rows: components["schemas"]["PurchaseSummaryRow"][];
            coverage?: components["schemas"]["ReportCoverage"];
        };
        SalesRankingRow: {
            /** @enum {string} */
            dimension: "customer" | "product";
            entityId: components["schemas"]["Id"] | null;
            name: string;
            netSalesAmount: components["schemas"]["SignedMoney"];
            orderCount: components["schemas"]["Quantity"];
            netQuantityBase: components["schemas"]["SignedQuantity"] | null;
            baseUnitName: string | null;
            unconvertedLines: components["schemas"]["Quantity"];
        };
        Report_sales_ranking: {
            id: components["schemas"]["Id"];
            /** @constant */
            kind: "sales_ranking";
            normalizedQuery: components["schemas"]["ReportQuery"];
            asOf: components["schemas"]["Instant"];
            generatedAt: components["schemas"]["Instant"];
            sourceWatermark: string;
            /** @constant */
            timezone: "Asia/Shanghai";
            currentPeriod: {
                start: components["schemas"]["Instant"];
                end: components["schemas"]["Instant"];
                incomplete: boolean;
            } | null;
            baselinePeriod: {
                start: components["schemas"]["Instant"];
                end: components["schemas"]["Instant"];
            } | null;
            nextCursor: string | null;
            rows: components["schemas"]["SalesRankingRow"][];
            coverage?: components["schemas"]["ReportCoverage"];
        };
        PriceTrendRow: {
            productId: components["schemas"]["Id"];
            productName: string;
            baseUnitName: string;
            periodStart: components["schemas"]["Instant"];
            /** @enum {string} */
            kind: "sale" | "purchase";
            amount: components["schemas"]["Money"];
            quantityBase: components["schemas"]["Quantity"];
            averageBasePrice: components["schemas"]["UnitPrice"] | null;
            unconvertedLines: components["schemas"]["Quantity"];
        };
        Report_price_trend: {
            id: components["schemas"]["Id"];
            /** @constant */
            kind: "price_trend";
            normalizedQuery: components["schemas"]["ReportQuery"];
            asOf: components["schemas"]["Instant"];
            generatedAt: components["schemas"]["Instant"];
            sourceWatermark: string;
            /** @constant */
            timezone: "Asia/Shanghai";
            currentPeriod: {
                start: components["schemas"]["Instant"];
                end: components["schemas"]["Instant"];
                incomplete: boolean;
            } | null;
            baselinePeriod: {
                start: components["schemas"]["Instant"];
                end: components["schemas"]["Instant"];
            } | null;
            nextCursor: string | null;
            rows: components["schemas"]["PriceTrendRow"][];
            coverage?: components["schemas"]["ReportCoverage"];
        };
        InventoryMovementRow: {
            /** @enum {string} */
            origin: "legacy" | "current";
            eventId: components["schemas"]["Id"];
            at: components["schemas"]["Instant"];
            kind: string;
            productId: components["schemas"]["Id"] | null;
            productName: string;
            warehouseId: components["schemas"]["Id"] | null;
            batchId: components["schemas"]["Id"] | null;
            quantityDeltaBase: components["schemas"]["SignedQuantity"] | null;
            costDelta: components["schemas"]["SignedMoney"] | null;
            /** Format: date */
            businessDate?: string;
        };
        Report_inventory_movements: {
            id: components["schemas"]["Id"];
            /** @constant */
            kind: "inventory_movements";
            normalizedQuery: components["schemas"]["ReportQuery"];
            asOf: components["schemas"]["Instant"];
            generatedAt: components["schemas"]["Instant"];
            sourceWatermark: string;
            /** @constant */
            timezone: "Asia/Shanghai";
            currentPeriod: {
                start: components["schemas"]["Instant"];
                end: components["schemas"]["Instant"];
                incomplete: boolean;
            } | null;
            baselinePeriod: {
                start: components["schemas"]["Instant"];
                end: components["schemas"]["Instant"];
            } | null;
            nextCursor: string | null;
            rows: components["schemas"]["InventoryMovementRow"][];
            coverage?: components["schemas"]["ReportCoverage"];
        };
        SupplierCashFlowRow: {
            /** @enum {string} */
            origin: "legacy" | "current";
            eventId: components["schemas"]["Id"];
            at: components["schemas"]["Instant"];
            supplierId: components["schemas"]["Id"];
            supplierName: string;
            /** @enum {string} */
            kind: "payment" | "refund" | "payment_reversal" | "refund_reversal";
            amount: components["schemas"]["Money"];
            /** Format: date */
            businessDate?: string;
        };
        Report_supplier_cash_flow: {
            id: components["schemas"]["Id"];
            /** @constant */
            kind: "supplier_cash_flow";
            normalizedQuery: components["schemas"]["ReportQuery"];
            asOf: components["schemas"]["Instant"];
            generatedAt: components["schemas"]["Instant"];
            sourceWatermark: string;
            /** @constant */
            timezone: "Asia/Shanghai";
            currentPeriod: {
                start: components["schemas"]["Instant"];
                end: components["schemas"]["Instant"];
                incomplete: boolean;
            } | null;
            baselinePeriod: {
                start: components["schemas"]["Instant"];
                end: components["schemas"]["Instant"];
            } | null;
            nextCursor: string | null;
            rows: components["schemas"]["SupplierCashFlowRow"][];
            coverage?: components["schemas"]["ReportCoverage"];
        };
    };
    responses: {
        /** @description 结构化错误，按 code 处理，详见 api-contract.md。 */
        ApiError: {
            headers: {
                "X-Request-Id"?: string;
                [name: string]: unknown;
            };
            content: {
                "application/json": components["schemas"]["ApiError"];
            };
        };
    };
    parameters: {
        /** @description 每次业务意图使用新键，完全相同请求重试沿用原键；已失败后改变正文也必须新键。 */
        IdempotencyKey: string;
        /** @description 由 GET /auth/session 获取，登录与后续写请求均验证。 */
        CsrfToken: string;
        Cursor: string;
        Limit: number;
    };
    requestBodies: never;
    headers: never;
    pathItems: never;
}
export type $defs = Record<string, never>;
export interface operations {
    getSession: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Session"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    login: {
        parameters: {
            query?: never;
            header: {
                /** @description 由 GET /auth/session 获取，登录与后续写请求均验证。 */
                "X-CSRF-Token": components["parameters"]["CsrfToken"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["LoginInput"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Session"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    logout: {
        parameters: {
            query?: never;
            header: {
                /** @description 由 GET /auth/session 获取，登录与后续写请求均验证。 */
                "X-CSRF-Token": components["parameters"]["CsrfToken"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            204: {
                headers: {
                    "X-Request-Id"?: string;
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    listUsers: {
        parameters: {
            query?: {
                cursor?: components["parameters"]["Cursor"];
                limit?: components["parameters"]["Limit"];
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["UserPage"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    createUser: {
        parameters: {
            query?: never;
            header: {
                /** @description 由 GET /auth/session 获取，登录与后续写请求均验证。 */
                "X-CSRF-Token": components["parameters"]["CsrfToken"];
                /** @description 每次业务意图使用新键，完全相同请求重试沿用原键；已失败后改变正文也必须新键。 */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UserCreate"];
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    "X-Request-Id"?: string;
                    /** @description true 表示已完成请求的原结果重放 */
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["User"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    updateUser: {
        parameters: {
            query?: never;
            header: {
                /** @description 由 GET /auth/session 获取，登录与后续写请求均验证。 */
                "X-CSRF-Token": components["parameters"]["CsrfToken"];
                /** @description 每次业务意图使用新键，完全相同请求重试沿用原键；已失败后改变正文也必须新键。 */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                userId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UserPatch"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    /** @description true 表示已完成请求的原结果重放 */
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["User"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    listProducts: {
        parameters: {
            query?: {
                cursor?: components["parameters"]["Cursor"];
                limit?: components["parameters"]["Limit"];
                q?: string;
                includeInactive?: boolean;
                warehouseId?: components["schemas"]["Id"];
                inStockOnly?: boolean;
                historyCustomerId?: components["schemas"]["Id"];
                /** @description 精确匹配所绑定的商品单位。默认只匹配启用的商品及包装，includeInactive=true 供档案核对。 */
                barcode?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ProductPage"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    createProduct: {
        parameters: {
            query?: never;
            header: {
                /** @description 由 GET /auth/session 获取，登录与后续写请求均验证。 */
                "X-CSRF-Token": components["parameters"]["CsrfToken"];
                /** @description 每次业务意图使用新键，完全相同请求重试沿用原键；已失败后改变正文也必须新键。 */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ProductCreate"];
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    "X-Request-Id"?: string;
                    /** @description true 表示已完成请求的原结果重放 */
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Product"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    getProduct: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                productId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Product"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    updateProduct: {
        parameters: {
            query?: never;
            header: {
                /** @description 由 GET /auth/session 获取，登录与后续写请求均验证。 */
                "X-CSRF-Token": components["parameters"]["CsrfToken"];
                /** @description 每次业务意图使用新键，完全相同请求重试沿用原键；已失败后改变正文也必须新键。 */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                productId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ProductPatch"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    /** @description true 表示已完成请求的原结果重放 */
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Product"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    createUnit: {
        parameters: {
            query?: never;
            header: {
                /** @description 由 GET /auth/session 获取，登录与后续写请求均验证。 */
                "X-CSRF-Token": components["parameters"]["CsrfToken"];
                /** @description 每次业务意图使用新键，完全相同请求重试沿用原键；已失败后改变正文也必须新键。 */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                productId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UnitCreate"];
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    "X-Request-Id"?: string;
                    /** @description true 表示已完成请求的原结果重放 */
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Unit"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    updateUnit: {
        parameters: {
            query?: never;
            header: {
                /** @description 由 GET /auth/session 获取，登录与后续写请求均验证。 */
                "X-CSRF-Token": components["parameters"]["CsrfToken"];
                /** @description 每次业务意图使用新键，完全相同请求重试沿用原键；已失败后改变正文也必须新键。 */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                productId: components["schemas"]["Id"];
                unitId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UnitPatch"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    /** @description true 表示已完成请求的原结果重放 */
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Unit"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    replaceBarcodes: {
        parameters: {
            query?: never;
            header: {
                /** @description 由 GET /auth/session 获取，登录与后续写请求均验证。 */
                "X-CSRF-Token": components["parameters"]["CsrfToken"];
                /** @description 每次业务意图使用新键，完全相同请求重试沿用原键；已失败后改变正文也必须新键。 */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                productId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["BarcodeUpdate"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    /** @description true 表示已完成请求的原结果重放 */
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Product"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    listCustomers: {
        parameters: {
            query?: {
                cursor?: components["parameters"]["Cursor"];
                limit?: components["parameters"]["Limit"];
                q?: string;
                activeOnly?: boolean;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CustomerPage"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    createCustomer: {
        parameters: {
            query?: never;
            header: {
                /** @description 由 GET /auth/session 获取，登录与后续写请求均验证。 */
                "X-CSRF-Token": components["parameters"]["CsrfToken"];
                /** @description 每次业务意图使用新键，完全相同请求重试沿用原键；已失败后改变正文也必须新键。 */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CustomerInput"];
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    "X-Request-Id"?: string;
                    /** @description true 表示已完成请求的原结果重放 */
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Customer"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    getCustomer: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                customerId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Customer"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    updateCustomer: {
        parameters: {
            query?: never;
            header: {
                /** @description 由 GET /auth/session 获取，登录与后续写请求均验证。 */
                "X-CSRF-Token": components["parameters"]["CsrfToken"];
                /** @description 每次业务意图使用新键，完全相同请求重试沿用原键；已失败后改变正文也必须新键。 */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                customerId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CustomerPatch"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    /** @description true 表示已完成请求的原结果重放 */
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Customer"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    createAddress: {
        parameters: {
            query?: never;
            header: {
                /** @description 由 GET /auth/session 获取，登录与后续写请求均验证。 */
                "X-CSRF-Token": components["parameters"]["CsrfToken"];
                /** @description 每次业务意图使用新键，完全相同请求重试沿用原键；已失败后改变正文也必须新键。 */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                customerId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AddressInput"];
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    "X-Request-Id"?: string;
                    /** @description true 表示已完成请求的原结果重放 */
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Address"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    updateAddress: {
        parameters: {
            query?: never;
            header: {
                /** @description 由 GET /auth/session 获取，登录与后续写请求均验证。 */
                "X-CSRF-Token": components["parameters"]["CsrfToken"];
                /** @description 每次业务意图使用新键，完全相同请求重试沿用原键；已失败后改变正文也必须新键。 */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                customerId: components["schemas"]["Id"];
                addressId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AddressPatch"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    /** @description true 表示已完成请求的原结果重放 */
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Address"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    getCustomerPrice: {
        parameters: {
            query: {
                productId: components["schemas"]["Id"];
                unitId: components["schemas"]["Id"];
            };
            header?: never;
            path: {
                customerId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PriceQuote"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    listPriceRules: {
        parameters: {
            query?: {
                cursor?: components["parameters"]["Cursor"];
                limit?: components["parameters"]["Limit"];
            };
            header?: never;
            path: {
                customerId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PriceRulePage"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    upsertPriceRule: {
        parameters: {
            query?: never;
            header: {
                /** @description 由 GET /auth/session 获取，登录与后续写请求均验证。 */
                "X-CSRF-Token": components["parameters"]["CsrfToken"];
                /** @description 每次业务意图使用新键，完全相同请求重试沿用原键；已失败后改变正文也必须新键。 */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                customerId: components["schemas"]["Id"];
                productId: components["schemas"]["Id"];
                unitId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PriceRuleInput"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    /** @description true 表示已完成请求的原结果重放 */
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PriceRule"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    deletePriceRule: {
        parameters: {
            query: {
                expectedVersion: components["schemas"]["Version"];
            };
            header: {
                /** @description 由 GET /auth/session 获取，登录与后续写请求均验证。 */
                "X-CSRF-Token": components["parameters"]["CsrfToken"];
                /** @description 每次业务意图使用新键，完全相同请求重试沿用原键；已失败后改变正文也必须新键。 */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                customerId: components["schemas"]["Id"];
                productId: components["schemas"]["Id"];
                unitId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            204: {
                headers: {
                    "X-Request-Id"?: string;
                    /** @description true 表示已完成请求的原结果重放 */
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content?: never;
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    listWarehouses: {
        parameters: {
            query?: {
                cursor?: components["parameters"]["Cursor"];
                limit?: components["parameters"]["Limit"];
                q?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["WarehousePage"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    createWarehouse: {
        parameters: {
            query?: never;
            header: {
                /** @description 由 GET /auth/session 获取，登录与后续写请求均验证。 */
                "X-CSRF-Token": components["parameters"]["CsrfToken"];
                /** @description 每次业务意图使用新键，完全相同请求重试沿用原键；已失败后改变正文也必须新键。 */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["WarehouseInput"];
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    "X-Request-Id"?: string;
                    /** @description true 表示已完成请求的原结果重放 */
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Warehouse"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    updateWarehouse: {
        parameters: {
            query?: never;
            header: {
                /** @description 由 GET /auth/session 获取，登录与后续写请求均验证。 */
                "X-CSRF-Token": components["parameters"]["CsrfToken"];
                /** @description 每次业务意图使用新键，完全相同请求重试沿用原键；已失败后改变正文也必须新键。 */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                warehouseId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["WarehousePatch"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    /** @description true 表示已完成请求的原结果重放 */
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Warehouse"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    listReceipts: {
        parameters: {
            query?: {
                cursor?: components["parameters"]["Cursor"];
                limit?: components["parameters"]["Limit"];
                warehouseId?: components["schemas"]["Id"];
                kind?: "purchase" | "opening";
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ReceiptPage"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    confirmReceipt: {
        parameters: {
            query?: never;
            header: {
                /** @description 由 GET /auth/session 获取，登录与后续写请求均验证。 */
                "X-CSRF-Token": components["parameters"]["CsrfToken"];
                /** @description 每次业务意图使用新键，完全相同请求重试沿用原键；已失败后改变正文也必须新键。 */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ReceiptInput"];
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    "X-Request-Id"?: string;
                    /** @description true 表示已完成请求的原结果重放 */
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Receipt"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    getReceipt: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                receiptId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Receipt"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    getStockBalances: {
        parameters: {
            query?: {
                cursor?: components["parameters"]["Cursor"];
                limit?: components["parameters"]["Limit"];
                warehouseId?: components["schemas"]["Id"];
                productId?: components["schemas"]["Id"];
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["StockBalancePage"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    listBatches: {
        parameters: {
            query?: {
                cursor?: components["parameters"]["Cursor"];
                limit?: components["parameters"]["Limit"];
                warehouseId?: components["schemas"]["Id"];
                productId?: components["schemas"]["Id"];
                positiveOnly?: boolean;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["BatchPage"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    listStockMovements: {
        parameters: {
            query?: {
                cursor?: components["parameters"]["Cursor"];
                limit?: components["parameters"]["Limit"];
                warehouseId?: components["schemas"]["Id"];
                productId?: components["schemas"]["Id"];
                batchId?: components["schemas"]["Id"];
                from?: components["schemas"]["Instant"];
                to?: components["schemas"]["Instant"];
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["StockMovementPage"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    listStocktakes: {
        parameters: {
            query?: {
                cursor?: components["parameters"]["Cursor"];
                limit?: components["parameters"]["Limit"];
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["StocktakePage"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    createStocktake: {
        parameters: {
            query?: never;
            header: {
                /** @description 由 GET /auth/session 获取，登录与后续写请求均验证。 */
                "X-CSRF-Token": components["parameters"]["CsrfToken"];
                /** @description 每次业务意图使用新键，完全相同请求重试沿用原键；已失败后改变正文也必须新键。 */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["StocktakeCreate"];
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    "X-Request-Id"?: string;
                    /** @description true 表示已完成请求的原结果重放 */
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Stocktake"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    getStocktake: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                stocktakeId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Stocktake"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    updateStocktake: {
        parameters: {
            query?: never;
            header: {
                /** @description 由 GET /auth/session 获取，登录与后续写请求均验证。 */
                "X-CSRF-Token": components["parameters"]["CsrfToken"];
                /** @description 每次业务意图使用新键，完全相同请求重试沿用原键；已失败后改变正文也必须新键。 */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                stocktakeId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["StocktakePatch"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    /** @description true 表示已完成请求的原结果重放 */
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Stocktake"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    confirmStocktake: {
        parameters: {
            query?: never;
            header: {
                /** @description 由 GET /auth/session 获取，登录与后续写请求均验证。 */
                "X-CSRF-Token": components["parameters"]["CsrfToken"];
                /** @description 每次业务意图使用新键，完全相同请求重试沿用原键；已失败后改变正文也必须新键。 */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                stocktakeId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["VersionInput"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    /** @description true 表示已完成请求的原结果重放 */
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Stocktake"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    listOrders: {
        parameters: {
            query?: {
                cursor?: components["parameters"]["Cursor"];
                limit?: components["parameters"]["Limit"];
                q?: string;
                status?: "draft" | "confirmed" | "voided";
                customerId?: components["schemas"]["Id"];
                from?: components["schemas"]["Instant"];
                to?: components["schemas"]["Instant"];
                /** @description 从 1 开始，与 cursor 互斥。每页数量沿用 limit。 */
                page?: components["schemas"]["PositiveQuantity"];
                /** @description 订单匹配任意行，商品明细只返回所选仓库。 */
                warehouseId?: components["schemas"]["Id"];
                /** @description 模糊匹配订单客户名称快照。 */
                customerName?: string;
                /** @description 模糊匹配商品行仓库名称快照。订单匹配任意行，明细只返回命中行。 */
                warehouseName?: string;
                /** @description 按单号查找。 */
                orderNo?: string;
                /** @description 未打印包含待重打。 */
                printStatus?: "printed" | "unprinted" | "reprint_required";
                /** @description 仅管理员可用，排除草稿和作废单。 */
                paymentStatus?: "unpaid" | "partial" | "settled";
                /** @description 逗号分隔的已选订单 ID，用于跨页复核勾选，不改变分页和合计 */
                selectedIds?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["OrderPage"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    createOrderDraft: {
        parameters: {
            query?: never;
            header: {
                /** @description 由 GET /auth/session 获取，登录与后续写请求均验证。 */
                "X-CSRF-Token": components["parameters"]["CsrfToken"];
                /** @description 每次业务意图使用新键，完全相同请求重试沿用原键；已失败后改变正文也必须新键。 */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["OrderDraftInput"];
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    "X-Request-Id"?: string;
                    /** @description true 表示已完成请求的原结果重放 */
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["OrderAdmin"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    quoteOrder: {
        parameters: {
            query?: never;
            header: {
                /** @description 由 GET /auth/session 获取，登录与后续写请求均验证。 */
                "X-CSRF-Token": components["parameters"]["CsrfToken"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["OrderQuoteInput"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["OrderQuote"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    getOrder: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                orderId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["OrderRead"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    updateOrderDraft: {
        parameters: {
            query?: never;
            header: {
                /** @description 由 GET /auth/session 获取，登录与后续写请求均验证。 */
                "X-CSRF-Token": components["parameters"]["CsrfToken"];
                /** @description 每次业务意图使用新键，完全相同请求重试沿用原键；已失败后改变正文也必须新键。 */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                orderId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["OrderDraftPatch"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    /** @description true 表示已完成请求的原结果重放 */
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["OrderAdmin"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    confirmOrder: {
        parameters: {
            query?: never;
            header: {
                /** @description 由 GET /auth/session 获取，登录与后续写请求均验证。 */
                "X-CSRF-Token": components["parameters"]["CsrfToken"];
                /** @description 每次业务意图使用新键，完全相同请求重试沿用原键；已失败后改变正文也必须新键。 */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                orderId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["OrderConfirmInput"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    /** @description true 表示已完成请求的原结果重放 */
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["OrderAdmin"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    listOrderRevisions: {
        parameters: {
            query?: {
                cursor?: components["parameters"]["Cursor"];
                limit?: components["parameters"]["Limit"];
            };
            header?: never;
            path: {
                orderId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["OrderRevisionPage"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    reviseOrder: {
        parameters: {
            query?: never;
            header: {
                /** @description 由 GET /auth/session 获取，登录与后续写请求均验证。 */
                "X-CSRF-Token": components["parameters"]["CsrfToken"];
                /** @description 每次业务意图使用新键，完全相同请求重试沿用原键；已失败后改变正文也必须新键。 */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                orderId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["OrderReviseInput"];
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    "X-Request-Id"?: string;
                    /** @description true 表示已完成请求的原结果重放 */
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["OrderAdmin"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    getOrderRevision: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                orderId: components["schemas"]["Id"];
                revisionId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["OrderRead"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    voidOrder: {
        parameters: {
            query?: never;
            header: {
                /** @description 由 GET /auth/session 获取，登录与后续写请求均验证。 */
                "X-CSRF-Token": components["parameters"]["CsrfToken"];
                /** @description 每次业务意图使用新键，完全相同请求重试沿用原键；已失败后改变正文也必须新键。 */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                orderId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ReasonInput"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    /** @description true 表示已完成请求的原结果重放 */
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["OrderAdmin"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    setDeliveryStatus: {
        parameters: {
            query?: never;
            header: {
                /** @description 由 GET /auth/session 获取，登录与后续写请求均验证。 */
                "X-CSRF-Token": components["parameters"]["CsrfToken"];
                /** @description 每次业务意图使用新键，完全相同请求重试沿用原键；已失败后改变正文也必须新键。 */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                orderId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["DeliveryInput"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    /** @description true 表示已完成请求的原结果重放 */
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["OrderAdmin"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    listOrderReturns: {
        parameters: {
            query?: {
                cursor?: components["parameters"]["Cursor"];
                limit?: components["parameters"]["Limit"];
            };
            header?: never;
            path: {
                orderId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ReturnPage"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    confirmReturn: {
        parameters: {
            query?: never;
            header: {
                /** @description 由 GET /auth/session 获取，登录与后续写请求均验证。 */
                "X-CSRF-Token": components["parameters"]["CsrfToken"];
                /** @description 每次业务意图使用新键，完全相同请求重试沿用原键；已失败后改变正文也必须新键。 */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                orderId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ReturnInput"];
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    "X-Request-Id"?: string;
                    /** @description true 表示已完成请求的原结果重放 */
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SalesReturn"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    getReturn: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                returnId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SalesReturn"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    recordRestock: {
        parameters: {
            query?: never;
            header: {
                /** @description 由 GET /auth/session 获取，登录与后续写请求均验证。 */
                "X-CSRF-Token": components["parameters"]["CsrfToken"];
                /** @description 每次业务意图使用新键，完全相同请求重试沿用原键；已失败后改变正文也必须新键。 */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                returnId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["RestockInput"];
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    "X-Request-Id"?: string;
                    /** @description true 表示已完成请求的原结果重放 */
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Restock"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    getCustomerBalance: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                customerId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CustomerBalance"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    getCustomerLedger: {
        parameters: {
            query?: {
                cursor?: components["parameters"]["Cursor"];
                limit?: components["parameters"]["Limit"];
                from?: components["schemas"]["Instant"];
                to?: components["schemas"]["Instant"];
            };
            header?: never;
            path: {
                customerId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LedgerPage"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    recordOpeningBalance: {
        parameters: {
            query?: never;
            header: {
                /** @description 由 GET /auth/session 获取，登录与后续写请求均验证。 */
                "X-CSRF-Token": components["parameters"]["CsrfToken"];
                /** @description 每次业务意图使用新键，完全相同请求重试沿用原键；已失败后改变正文也必须新键。 */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                customerId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["OpeningBalanceInput"];
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    "X-Request-Id"?: string;
                    /** @description true 表示已完成请求的原结果重放 */
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CustomerBalance"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    applyCustomerBalance: {
        parameters: {
            query?: never;
            header: {
                /** @description 由 GET /auth/session 获取，登录与后续写请求均验证。 */
                "X-CSRF-Token": components["parameters"]["CsrfToken"];
                /** @description 每次业务意图使用新键，完全相同请求重试沿用原键；已失败后改变正文也必须新键。 */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                customerId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["BalanceApplyInput"];
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    "X-Request-Id"?: string;
                    /** @description true 表示已完成请求的原结果重放 */
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CustomerBalance"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    listCashEvents: {
        parameters: {
            query?: {
                cursor?: components["parameters"]["Cursor"];
                limit?: components["parameters"]["Limit"];
                customerId?: components["schemas"]["Id"];
                from?: components["schemas"]["Instant"];
                to?: components["schemas"]["Instant"];
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CashEventPage"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    recordCashEvent: {
        parameters: {
            query?: never;
            header: {
                /** @description 由 GET /auth/session 获取，登录与后续写请求均验证。 */
                "X-CSRF-Token": components["parameters"]["CsrfToken"];
                /** @description 每次业务意图使用新键，完全相同请求重试沿用原键；已失败后改变正文也必须新键。 */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CashInput"];
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    "X-Request-Id"?: string;
                    /** @description true 表示已完成请求的原结果重放 */
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CashEvent"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    getCashEvent: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                cashEventId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CashEvent"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    reverseCashEvent: {
        parameters: {
            query?: never;
            header: {
                /** @description 由 GET /auth/session 获取，登录与后续写请求均验证。 */
                "X-CSRF-Token": components["parameters"]["CsrfToken"];
                /** @description 每次业务意图使用新键，完全相同请求重试沿用原键；已失败后改变正文也必须新键。 */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                cashEventId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ReasonInput"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    /** @description true 表示已完成请求的原结果重放 */
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CashEvent"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    listStatements: {
        parameters: {
            query?: {
                cursor?: components["parameters"]["Cursor"];
                limit?: components["parameters"]["Limit"];
            };
            header?: never;
            path: {
                customerId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["StatementPage"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    createStatement: {
        parameters: {
            query?: never;
            header: {
                /** @description 由 GET /auth/session 获取，登录与后续写请求均验证。 */
                "X-CSRF-Token": components["parameters"]["CsrfToken"];
                /** @description 每次业务意图使用新键，完全相同请求重试沿用原键；已失败后改变正文也必须新键。 */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                customerId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["StatementInput"];
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    "X-Request-Id"?: string;
                    /** @description true 表示已完成请求的原结果重放 */
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Statement"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    getStatement: {
        parameters: {
            query?: {
                cursor?: components["parameters"]["Cursor"];
                limit?: components["parameters"]["Limit"];
            };
            header?: never;
            path: {
                statementId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Statement"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            410: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    getCompany: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Company"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    updateCompany: {
        parameters: {
            query?: never;
            header: {
                /** @description 由 GET /auth/session 获取，登录与后续写请求均验证。 */
                "X-CSRF-Token": components["parameters"]["CsrfToken"];
                /** @description 每次业务意图使用新键，完全相同请求重试沿用原键；已失败后改变正文也必须新键。 */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CompanyPatch"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    /** @description true 表示已完成请求的原结果重放 */
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Company"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    listPrintTemplates: {
        parameters: {
            query?: {
                cursor?: components["parameters"]["Cursor"];
                limit?: components["parameters"]["Limit"];
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TemplatePage"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    createPrintTemplate: {
        parameters: {
            query?: never;
            header: {
                /** @description 由 GET /auth/session 获取，登录与后续写请求均验证。 */
                "X-CSRF-Token": components["parameters"]["CsrfToken"];
                /** @description 每次业务意图使用新键，完全相同请求重试沿用原键；已失败后改变正文也必须新键。 */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["TemplateCreate"];
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    "X-Request-Id"?: string;
                    /** @description true 表示已完成请求的原结果重放 */
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PrintTemplate"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    updatePrintTemplate: {
        parameters: {
            query?: never;
            header: {
                /** @description 由 GET /auth/session 获取，登录与后续写请求均验证。 */
                "X-CSRF-Token": components["parameters"]["CsrfToken"];
                /** @description 每次业务意图使用新键，完全相同请求重试沿用原键；已失败后改变正文也必须新键。 */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                templateId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["TemplatePatch"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    /** @description true 表示已完成请求的原结果重放 */
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PrintTemplate"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    listPrintTemplateVersions: {
        parameters: {
            query?: {
                cursor?: components["parameters"]["Cursor"];
                limit?: components["parameters"]["Limit"];
            };
            header?: never;
            path: {
                templateId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TemplateVersionPage"];
                };
            };
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
        };
    };
    createPrintTemplateVersion: {
        parameters: {
            query?: never;
            header: {
                /** @description 由 GET /auth/session 获取，登录与后续写请求均验证。 */
                "X-CSRF-Token": components["parameters"]["CsrfToken"];
                /** @description 每次业务意图使用新键，完全相同请求重试沿用原键；已失败后改变正文也必须新键。 */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                templateId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["TemplateVersionInput"];
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    "X-Request-Id"?: string;
                    /** @description true 表示已完成请求的原结果重放 */
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PrintTemplate"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    getPrintData: {
        parameters: {
            query?: {
                revisionId?: components["schemas"]["Id"];
                templateVersionId?: components["schemas"]["Id"];
            };
            header?: never;
            path: {
                orderId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PrintData"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    listPrintJobs: {
        parameters: {
            query?: {
                cursor?: components["parameters"]["Cursor"];
                limit?: components["parameters"]["Limit"];
            };
            header?: never;
            path: {
                orderId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PrintJobPage"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    createPrintJob: {
        parameters: {
            query?: never;
            header: {
                /** @description 由 GET /auth/session 获取，登录与后续写请求均验证。 */
                "X-CSRF-Token": components["parameters"]["CsrfToken"];
                /** @description 每次业务意图使用新键，完全相同请求重试沿用原键；已失败后改变正文也必须新键。 */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                orderId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PrintJobInput"];
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    "X-Request-Id"?: string;
                    /** @description true 表示已完成请求的原结果重放 */
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PrintJob"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    setPrintJobStatus: {
        parameters: {
            query?: never;
            header: {
                /** @description 由 GET /auth/session 获取，登录与后续写请求均验证。 */
                "X-CSRF-Token": components["parameters"]["CsrfToken"];
                /** @description 每次业务意图使用新键，完全相同请求重试沿用原键；已失败后改变正文也必须新键。 */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                printJobId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PrintStatusInput"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    /** @description true 表示已完成请求的原结果重放 */
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PrintJob"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    queryReport: {
        parameters: {
            query?: never;
            header: {
                /** @description 由 GET /auth/session 获取，登录与后续写请求均验证。 */
                "X-CSRF-Token": components["parameters"]["CsrfToken"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ReportQuery"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ReportResult"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    getReportRun: {
        parameters: {
            query?: {
                cursor?: components["parameters"]["Cursor"];
                limit?: components["parameters"]["Limit"];
            };
            header?: never;
            path: {
                reportRunId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ReportResult"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            410: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    getReportSources: {
        parameters: {
            query?: {
                cursor?: components["parameters"]["Cursor"];
                limit?: components["parameters"]["Limit"];
            };
            header?: never;
            path: {
                reportRunId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SourcePage"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            410: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    askReport: {
        parameters: {
            query?: never;
            header: {
                /** @description 由 GET /auth/session 获取，登录与后续写请求均验证。 */
                "X-CSRF-Token": components["parameters"]["CsrfToken"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["AiInput"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AiResult"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    getPrintTemplateVersion: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                templateId: components["schemas"]["Id"];
                templateVersionId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PrintTemplateVersion"];
                };
            };
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
        };
    };
    listOrderOperations: {
        parameters: {
            query?: {
                cursor?: components["parameters"]["Cursor"];
                limit?: components["parameters"]["Limit"];
            };
            header?: never;
            path: {
                orderId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["OrderOperationPage"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    getOrderSettlement: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                orderId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["OrderSettlementDetail"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    settleOrder: {
        parameters: {
            query?: never;
            header: {
                /** @description 由 GET /auth/session 获取，登录与后续写请求均验证。 */
                "X-CSRF-Token": components["parameters"]["CsrfToken"];
                /** @description 每次业务意图使用新键，完全相同请求重试沿用原键；已失败后改变正文也必须新键。 */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                orderId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["OrderSettlementInput"];
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    "X-Request-Id"?: string;
                    /** @description true 表示已完成请求的原结果重放 */
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["OrderSettlementDetail"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    listOrderLines: {
        parameters: {
            query?: {
                limit?: components["parameters"]["Limit"];
                q?: string;
                status?: "draft" | "confirmed" | "voided";
                customerId?: components["schemas"]["Id"];
                from?: components["schemas"]["Instant"];
                to?: components["schemas"]["Instant"];
                /** @description 从 1 开始，默认 1。每页数量沿用 limit。 */
                page?: components["schemas"]["PositiveQuantity"];
                /** @description 订单匹配任意行，商品明细只返回所选仓库。 */
                warehouseId?: components["schemas"]["Id"];
                /** @description 模糊匹配订单客户名称快照。 */
                customerName?: string;
                /** @description 模糊匹配商品行仓库名称快照。订单匹配任意行，明细只返回命中行。 */
                warehouseName?: string;
                /** @description 按单号查找。 */
                orderNo?: string;
                /** @description 未打印包含待重打。 */
                printStatus?: "printed" | "unprinted" | "reprint_required";
                /** @description 仅管理员可用，排除草稿和作废单。 */
                paymentStatus?: "unpaid" | "partial" | "settled";
                productId?: components["schemas"]["Id"];
                /** @description 查询快照商品名称或编码。 */
                product?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["OrderLinePage"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    previewPrintBatch: {
        parameters: {
            query?: never;
            header: {
                /** @description 由 GET /auth/session 获取，登录与后续写请求均验证。 */
                "X-CSRF-Token": components["parameters"]["CsrfToken"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PrintBatchPreviewInput"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PrintBatchPreview"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    createPrintBatch: {
        parameters: {
            query?: never;
            header: {
                /** @description 由 GET /auth/session 获取，登录与后续写请求均验证。 */
                "X-CSRF-Token": components["parameters"]["CsrfToken"];
                /** @description 每次业务意图使用新键，完全相同请求重试沿用原键；已失败后改变正文也必须新键。 */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PrintBatchInput"];
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    "X-Request-Id"?: string;
                    /** @description true 表示已完成请求的原结果重放 */
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PrintBatch"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    getPrintBatch: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                batchId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PrintBatch"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    listPackagingCandidates: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                productId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PackagingCandidates"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    createPackagingCandidate: {
        parameters: {
            query?: never;
            header: {
                /** @description 由 GET /auth/session 获取，登录与后续写请求均验证。 */
                "X-CSRF-Token": components["parameters"]["CsrfToken"];
                /** @description 每次业务意图使用新键，完全相同请求重试沿用原键；已失败后改变正文也必须新键。 */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                productId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PackagingCandidateInput"];
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    "X-Request-Id"?: string;
                    /** @description true 表示已完成请求的原结果重放 */
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PackagingCandidate"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    approvePackagingCandidate: {
        parameters: {
            query?: never;
            header: {
                /** @description 由 GET /auth/session 获取，登录与后续写请求均验证。 */
                "X-CSRF-Token": components["parameters"]["CsrfToken"];
                /** @description 每次业务意图使用新键，完全相同请求重试沿用原键；已失败后改变正文也必须新键。 */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                productId: components["schemas"]["Id"];
                candidateId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PackagingApproval"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    /** @description true 表示已完成请求的原结果重放 */
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PackagingCandidate"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    listSuppliers: {
        parameters: {
            query?: {
                cursor?: components["parameters"]["Cursor"];
                limit?: components["parameters"]["Limit"];
                q?: string;
                active?: boolean;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SupplierPage"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    createSupplier: {
        parameters: {
            query?: never;
            header: {
                /** @description 由 GET /auth/session 获取，登录与后续写请求均验证。 */
                "X-CSRF-Token": components["parameters"]["CsrfToken"];
                /** @description 每次业务意图使用新键，完全相同请求重试沿用原键；已失败后改变正文也必须新键。 */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SupplierCreate"];
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    "X-Request-Id"?: string;
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Supplier"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    getSupplier: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                supplierId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Supplier"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    updateSupplier: {
        parameters: {
            query?: never;
            header: {
                /** @description 由 GET /auth/session 获取，登录与后续写请求均验证。 */
                "X-CSRF-Token": components["parameters"]["CsrfToken"];
                /** @description 每次业务意图使用新键，完全相同请求重试沿用原键；已失败后改变正文也必须新键。 */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                supplierId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SupplierUpdate"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Supplier"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    getPurchaseQuote: {
        parameters: {
            query: {
                productId: components["schemas"]["Id"];
                unitId: components["schemas"]["Id"];
            };
            header?: never;
            path: {
                supplierId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PurchaseQuote"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    listPurchases: {
        parameters: {
            query?: {
                cursor?: components["parameters"]["Cursor"];
                limit?: components["parameters"]["Limit"];
                supplierId?: components["schemas"]["Id"];
                warehouseId?: components["schemas"]["Id"];
                productId?: components["schemas"]["Id"];
                number?: string;
                from?: components["schemas"]["Instant"];
                to?: components["schemas"]["Instant"];
                status?: "draft" | "confirmed";
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PurchasePage"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    createPurchase: {
        parameters: {
            query?: never;
            header: {
                /** @description 由 GET /auth/session 获取，登录与后续写请求均验证。 */
                "X-CSRF-Token": components["parameters"]["CsrfToken"];
                /** @description 每次业务意图使用新键，完全相同请求重试沿用原键；已失败后改变正文也必须新键。 */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PurchaseInput"];
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    "X-Request-Id"?: string;
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Purchase"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    getPurchase: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                purchaseId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Purchase"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    updatePurchase: {
        parameters: {
            query?: never;
            header: {
                /** @description 由 GET /auth/session 获取，登录与后续写请求均验证。 */
                "X-CSRF-Token": components["parameters"]["CsrfToken"];
                /** @description 每次业务意图使用新键，完全相同请求重试沿用原键；已失败后改变正文也必须新键。 */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                purchaseId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PurchaseUpdate"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Purchase"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    confirmPurchase: {
        parameters: {
            query?: never;
            header: {
                /** @description 由 GET /auth/session 获取，登录与后续写请求均验证。 */
                "X-CSRF-Token": components["parameters"]["CsrfToken"];
                /** @description 每次业务意图使用新键，完全相同请求重试沿用原键；已失败后改变正文也必须新键。 */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                purchaseId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PurchaseConfirm"];
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    "X-Request-Id"?: string;
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Purchase"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    copyPurchase: {
        parameters: {
            query?: never;
            header: {
                /** @description 由 GET /auth/session 获取，登录与后续写请求均验证。 */
                "X-CSRF-Token": components["parameters"]["CsrfToken"];
                /** @description 每次业务意图使用新键，完全相同请求重试沿用原键；已失败后改变正文也必须新键。 */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                purchaseId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["VersionInput"];
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    "X-Request-Id"?: string;
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Purchase"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    returnPurchase: {
        parameters: {
            query?: never;
            header: {
                /** @description 由 GET /auth/session 获取，登录与后续写请求均验证。 */
                "X-CSRF-Token": components["parameters"]["CsrfToken"];
                /** @description 每次业务意图使用新键，完全相同请求重试沿用原键；已失败后改变正文也必须新键。 */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                purchaseId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PurchaseReturnInput"];
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    "X-Request-Id"?: string;
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PurchaseReturn"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    listPurchaseReturns: {
        parameters: {
            query?: {
                cursor?: components["parameters"]["Cursor"];
                limit?: components["parameters"]["Limit"];
                supplierId?: components["schemas"]["Id"];
                warehouseId?: components["schemas"]["Id"];
                productId?: components["schemas"]["Id"];
                number?: string;
                from?: components["schemas"]["Instant"];
                to?: components["schemas"]["Instant"];
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PurchaseReturnPage"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    createPurchaseReturn: {
        parameters: {
            query?: never;
            header: {
                /** @description 由 GET /auth/session 获取，登录与后续写请求均验证。 */
                "X-CSRF-Token": components["parameters"]["CsrfToken"];
                /** @description 每次业务意图使用新键，完全相同请求重试沿用原键；已失败后改变正文也必须新键。 */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PurchaseReturnInput"];
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    "X-Request-Id"?: string;
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PurchaseReturn"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    getPurchaseReturn: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                returnId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PurchaseReturn"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    getSupplierBalance: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                supplierId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SupplierBalance"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    getSupplierUnpaid: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                supplierId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SupplierLedger"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    getSupplierLedger: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                supplierId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SupplierLedger"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    recordSupplierOpening: {
        parameters: {
            query?: never;
            header: {
                /** @description 由 GET /auth/session 获取，登录与后续写请求均验证。 */
                "X-CSRF-Token": components["parameters"]["CsrfToken"];
                /** @description 每次业务意图使用新键，完全相同请求重试沿用原键；已失败后改变正文也必须新键。 */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                supplierId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SupplierOpening"];
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    "X-Request-Id"?: string;
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SupplierBalance"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    recordSupplierPayment: {
        parameters: {
            query?: never;
            header: {
                /** @description 由 GET /auth/session 获取，登录与后续写请求均验证。 */
                "X-CSRF-Token": components["parameters"]["CsrfToken"];
                /** @description 每次业务意图使用新键，完全相同请求重试沿用原键；已失败后改变正文也必须新键。 */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                supplierId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SupplierPayment"];
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    "X-Request-Id"?: string;
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SupplierBalance"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    recordSupplierRefund: {
        parameters: {
            query?: never;
            header: {
                /** @description 由 GET /auth/session 获取，登录与后续写请求均验证。 */
                "X-CSRF-Token": components["parameters"]["CsrfToken"];
                /** @description 每次业务意图使用新键，完全相同请求重试沿用原键；已失败后改变正文也必须新键。 */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                supplierId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SupplierRefund"];
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    "X-Request-Id"?: string;
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SupplierBalance"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    applySupplierBalance: {
        parameters: {
            query?: never;
            header: {
                /** @description 由 GET /auth/session 获取，登录与后续写请求均验证。 */
                "X-CSRF-Token": components["parameters"]["CsrfToken"];
                /** @description 每次业务意图使用新键，完全相同请求重试沿用原键；已失败后改变正文也必须新键。 */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                supplierId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SupplierApply"];
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    "X-Request-Id"?: string;
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SupplierBalance"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    reverseSupplierCash: {
        parameters: {
            query?: never;
            header: {
                /** @description 由 GET /auth/session 获取，登录与后续写请求均验证。 */
                "X-CSRF-Token": components["parameters"]["CsrfToken"];
                /** @description 每次业务意图使用新键，完全相同请求重试沿用原键；已失败后改变正文也必须新键。 */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                supplierId: components["schemas"]["Id"];
                entryId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SupplierReverse"];
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    "X-Request-Id"?: string;
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SupplierBalance"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    listSupplierStatements: {
        parameters: {
            query?: {
                month?: string;
            };
            header?: never;
            path: {
                supplierId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SupplierStatements"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    createSupplierStatement: {
        parameters: {
            query?: never;
            header: {
                /** @description 由 GET /auth/session 获取，登录与后续写请求均验证。 */
                "X-CSRF-Token": components["parameters"]["CsrfToken"];
                /** @description 每次业务意图使用新键，完全相同请求重试沿用原键；已失败后改变正文也必须新键。 */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                supplierId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SupplierStatementInput"];
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    "X-Request-Id"?: string;
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SupplierStatement"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    listLegacyDocuments: {
        parameters: {
            query?: {
                source?: string;
                kind?: "sale" | "purchase" | "sale_return" | "purchase_return" | "receipt" | "payment" | "other_in" | "other_out" | "assembly" | "transfer" | "adjustment" | "stock" | "customer_balance" | "supplier_balance";
                originalNo?: string;
                from?: string;
                to?: string;
                partyName?: string;
                customerId?: components["schemas"]["Id"];
                supplierId?: components["schemas"]["Id"];
                productId?: components["schemas"]["Id"];
                warehouseId?: components["schemas"]["Id"];
                cursor?: components["parameters"]["Cursor"];
                limit?: components["parameters"]["Limit"];
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LegacyPageAdmin"] | components["schemas"]["LegacyPagePublic"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    getLegacyDocument: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                legacyDocumentId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LegacyDocumentAdmin"] | components["schemas"]["LegacyDocumentPublic"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    reviewLegacyLine: {
        parameters: {
            query?: never;
            header: {
                /** @description 由 GET /auth/session 获取，登录与后续写请求均验证。 */
                "X-CSRF-Token": components["parameters"]["CsrfToken"];
                /** @description 每次业务意图使用新键，完全相同请求重试沿用原键；已失败后改变正文也必须新键。 */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                legacyDocumentId: components["schemas"]["Id"];
                lineId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["LegacyReviewInput"];
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    "X-Request-Id"?: string;
                    /** @description true 表示已完成请求的原结果重放 */
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LegacyLineAdmin"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    copyLegacyDocument: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                legacyDocumentId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LegacyCopy"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    getLegacyPrintData: {
        parameters: {
            query?: {
                templateVersionId?: components["schemas"]["Id"];
                jobId?: components["schemas"]["Id"];
            };
            header?: never;
            path: {
                legacyDocumentId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LegacyPrintData"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    listLegacyPrintJobs: {
        parameters: {
            query?: {
                cursor?: components["parameters"]["Cursor"];
                limit?: components["parameters"]["Limit"];
            };
            header?: never;
            path: {
                legacyDocumentId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LegacyPrintPage"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    createLegacyPrintJob: {
        parameters: {
            query?: never;
            header: {
                /** @description 由 GET /auth/session 获取，登录与后续写请求均验证。 */
                "X-CSRF-Token": components["parameters"]["CsrfToken"];
                /** @description 每次业务意图使用新键，完全相同请求重试沿用原键；已失败后改变正文也必须新键。 */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                legacyDocumentId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["LegacyPrintInput"];
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    "X-Request-Id"?: string;
                    /** @description true 表示已完成请求的原结果重放 */
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LegacyPrintJob"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    setLegacyPrintStatus: {
        parameters: {
            query?: never;
            header: {
                /** @description 由 GET /auth/session 获取，登录与后续写请求均验证。 */
                "X-CSRF-Token": components["parameters"]["CsrfToken"];
                /** @description 每次业务意图使用新键，完全相同请求重试沿用原键；已失败后改变正文也必须新键。 */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                jobId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PrintStatusInput"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    /** @description true 表示已完成请求的原结果重放 */
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LegacyPrintJob"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    listCustomerOpeningItems: {
        parameters: {
            query?: {
                cursor?: components["parameters"]["Cursor"];
                limit?: components["parameters"]["Limit"];
            };
            header?: never;
            path: {
                customerId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CustomerOpeningItemPage"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    createIndependentReturn: {
        parameters: {
            query?: never;
            header: {
                /** @description 由 GET /auth/session 获取，登录与后续写请求均验证。 */
                "X-CSRF-Token": components["parameters"]["CsrfToken"];
                /** @description 每次业务意图使用新键，完全相同请求重试沿用原键；已失败后改变正文也必须新键。 */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["IndependentReturnInput"];
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    "X-Request-Id"?: string;
                    /** @description true 表示已完成请求的原结果重放 */
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["IndependentReturn"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    getIndependentReturn: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                returnId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["IndependentReturn"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    disposeIndependentReturn: {
        parameters: {
            query?: never;
            header: {
                /** @description 由 GET /auth/session 获取，登录与后续写请求均验证。 */
                "X-CSRF-Token": components["parameters"]["CsrfToken"];
                /** @description 每次业务意图使用新键，完全相同请求重试沿用原键；已失败后改变正文也必须新键。 */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                returnId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["IndependentDispositionInput"];
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    "X-Request-Id"?: string;
                    /** @description true 表示已完成请求的原结果重放 */
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["IndependentReturn"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    downloadTransferTemplate: {
        parameters: {
            query: {
                format: components["schemas"]["SpreadsheetFormat"];
            };
            header?: never;
            path: {
                kind: components["schemas"]["SpreadsheetKind"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    "Content-Disposition"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "text/csv": string;
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": string;
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    listTransferImports: {
        parameters: {
            query?: {
                cursor?: components["parameters"]["Cursor"];
                limit?: components["parameters"]["Limit"];
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TransferBatchPage"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    previewTransferImport: {
        parameters: {
            query?: never;
            header: {
                /** @description 由 GET /auth/session 获取，登录与后续写请求均验证。 */
                "X-CSRF-Token": components["parameters"]["CsrfToken"];
                /** @description 每次业务意图使用新键，完全相同请求重试沿用原键；已失败后改变正文也必须新键。 */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PreviewTransferImportInput"];
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    "X-Request-Id"?: string;
                    /** @description true 表示已完成请求的原结果重放 */
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TransferImportBatch"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            413: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    getTransferImport: {
        parameters: {
            query?: {
                cursor?: components["parameters"]["Cursor"];
                limit?: components["parameters"]["Limit"];
            };
            header?: never;
            path: {
                batchId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TransferImportBatch"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    commitTransferImport: {
        parameters: {
            query?: never;
            header: {
                /** @description 由 GET /auth/session 获取，登录与后续写请求均验证。 */
                "X-CSRF-Token": components["parameters"]["CsrfToken"];
                /** @description 每次业务意图使用新键，完全相同请求重试沿用原键；已失败后改变正文也必须新键。 */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                batchId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["TransferVersionInput"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    /** @description true 表示已完成请求的原结果重放 */
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TransferImportBatch"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    editTransferOrder: {
        parameters: {
            query?: never;
            header: {
                /** @description 由 GET /auth/session 获取，登录与后续写请求均验证。 */
                "X-CSRF-Token": components["parameters"]["CsrfToken"];
                /** @description 每次业务意图使用新键，完全相同请求重试沿用原键；已失败后改变正文也必须新键。 */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                batchId: components["schemas"]["Id"];
                itemId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["EditTransferOrderInput"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    /** @description true 表示已完成请求的原结果重放 */
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TransferImportItem"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    confirmTransferOrder: {
        parameters: {
            query?: never;
            header: {
                /** @description 由 GET /auth/session 获取，登录与后续写请求均验证。 */
                "X-CSRF-Token": components["parameters"]["CsrfToken"];
                /** @description 每次业务意图使用新键，完全相同请求重试沿用原键；已失败后改变正文也必须新键。 */
                "Idempotency-Key": components["parameters"]["IdempotencyKey"];
            };
            path: {
                batchId: components["schemas"]["Id"];
                itemId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["TransferVersionInput"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    /** @description true 表示已完成请求的原结果重放 */
                    "Idempotency-Replayed"?: boolean;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TransferImportItem"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    listArchivedBills: {
        parameters: {
            query?: {
                cursor?: components["parameters"]["Cursor"];
                limit?: components["parameters"]["Limit"];
                customerName?: string;
                originalNumber?: string;
                dateFrom?: string;
                dateTo?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ArchivedBillPage"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    getArchivedBill: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ArchivedBillDetail"];
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    exportProducts: {
        parameters: {
            query: {
                format: components["schemas"]["SpreadsheetFormat"];
                q?: string;
                includeInactive?: boolean;
                warehouseId?: components["schemas"]["Id"];
                inStockOnly?: boolean;
                historyCustomerId?: components["schemas"]["Id"];
                /** @description 精确匹配所绑定的商品单位。默认只匹配启用的商品及包装，includeInactive=true 供档案核对。 */
                barcode?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    "Content-Disposition"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "text/csv": string;
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": string;
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    exportOrders: {
        parameters: {
            query: {
                format: components["schemas"]["SpreadsheetFormat"];
                view: components["schemas"]["SpreadsheetView"];
                q?: string;
                status?: "draft" | "confirmed" | "voided";
                customerId?: components["schemas"]["Id"];
                from?: components["schemas"]["Instant"];
                to?: components["schemas"]["Instant"];
                productId?: components["schemas"]["Id"];
                /** @description 查询快照商品名称或编码。 */
                product?: string;
                /** @description 订单匹配任意行，商品明细只返回所选仓库。 */
                warehouseId?: components["schemas"]["Id"];
                /** @description 模糊匹配订单客户名称快照。 */
                customerName?: string;
                /** @description 模糊匹配商品行仓库名称快照。订单匹配任意行，明细只返回命中行。 */
                warehouseName?: string;
                /** @description 按单号查找。 */
                orderNo?: string;
                /** @description 未打印包含待重打。 */
                printStatus?: "printed" | "unprinted" | "reprint_required";
                /** @description 仅管理员可用，排除草稿和作废单。 */
                paymentStatus?: "unpaid" | "partial" | "settled";
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    "Content-Disposition"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "text/csv": string;
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": string;
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
    exportArchivedBills: {
        parameters: {
            query: {
                format: components["schemas"]["SpreadsheetFormat"];
                view: components["schemas"]["SpreadsheetView"];
                customerName?: string;
                originalNumber?: string;
                dateFrom?: string;
                dateTo?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "X-Request-Id"?: string;
                    "Content-Disposition"?: string;
                    [name: string]: unknown;
                };
                content: {
                    "text/csv": string;
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": string;
                };
            };
            400: components["responses"]["ApiError"];
            401: components["responses"]["ApiError"];
            403: components["responses"]["ApiError"];
            404: components["responses"]["ApiError"];
            409: components["responses"]["ApiError"];
            422: components["responses"]["ApiError"];
            429: components["responses"]["ApiError"];
            503: components["responses"]["ApiError"];
        };
    };
}
