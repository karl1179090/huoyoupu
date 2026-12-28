# 旧版订单、打印和报表回归

2026-12-28 在本机隔离环境验收。三个套件合计通过 23 项（含初始化和清理），另有 1 项部署入口检查跳过。`npm run typecheck:web` 通过。

| 仓库内测试 | 结果 | 核查内容 |
| --- | --- | --- |
| [打印和报表浏览器](../../../apps/web/test/printing-reports-browser.test.ts) | Edge 无头模式 4/4 | 新版模板设置发布 A5 横向、6 mm 边距、12 mm 行高、36 mm 商品列和企业地址，原默认模板不变。切换模板后迟到的响应不会覆盖当前配置。绑定旧订单版本和旧模板版本，核对打印样式、创建任务与取消。员工使用默认模板且不请求管理接口。报表复核沿用原快照，来源跳转到指定订单版本。 |
| [打印工作流](../../../apps/web/test/printing-workflow.test.ts) | 12/12 | 校验纸型、列宽与字段权限，真实 API 创建模板版本、回读打印数据、提交并登记打印任务、指定非默认版本。 |
| [开单和改单浏览器](../../../apps/web/test/agent-a-e2e-regression.test.ts) | Chromium 无头模式 7/7 | 员工权限、角色切换、配送快照、通过单号打开抽屉回看历史版本并返回编辑。复核桌面及 400 和 350 像素视口的操作栏。已退货订单改单后，成交金额 33.00 元，退货冲减 6.00 元，接口核对净应收 27.00 元。 |
| [部署冒烟](../../../apps/web/test/deployment-browser-smoke.test.ts) | 跳过 1 项 | 未提供 HTTPS 部署入口和部署凭据，未访问部署环境。该测试中历史只读视图及员工打印按钮的定位改动仅完成类型检查。 |

## 复跑条件

- 使用仓库 Vite 开发服务 `http://localhost:5173`，确认本地 3000 端口空闲后，在单独终端运行 `env -u TEST_DATABASE_URL -u DATABASE_URL TMPDIR=/tmp npm run dev:fixture`。该命令创建独立 PostgreSQL 18、虚构业务数据和临时 API。测试结束后停止该进程并核对临时目录已清理。
- 在测试终端将 `HYP_CREDENTIALS_FILE` 指向本次启动输出的 `credentialsFile` 文件，`HYP_UI_EVIDENCE` 指向仓库内 `.scratch/qa_legacy` 的绝对路径。清空外部数据库、服务地址覆盖和部署环境变量。使用 Playwright 对应的 Chromium Headless Shell 和本机 Edge。
- 在仓库根目录按以下顺序串行执行。首套测试会建立已确认且已改单的独立订单，打印工作流会修改临时模板。

```sh
node --conditions=development --import tsx --test apps/web/test/printing-reports-browser.test.ts
node --conditions=development --import tsx --test apps/web/test/printing-workflow.test.ts
node --conditions=development --import tsx --test apps/web/test/agent-a-e2e-regression.test.ts
```

打印浏览器用例替代了 `window.print`，实际请求打印接口并记录人工取消。该组结果不覆盖系统打印窗口和实纸出纸。报表快照及订单来源使用真实接口，AI 澄清及服务不可用响应由浏览器用例模拟。
