import type { SchemaValue } from '@huoyoupu/contracts';
import { shanghaiParts } from '../reporting/query.js';

function periodLabel(start: string, byDay: boolean) {
  const { year, month, day } = shanghaiParts(new Date(start));
  return `${year}年${month}月${byDay ? day + '日' : ''}`;
}

function eventLabel(at: string, businessDate?: string) {
  return businessDate ? businessDate + '（仅日期）' : at;
}

export function canonicalSummary(report: SchemaValue<'ReportResult'>): string {
  let summary = `统计时区Asia/Shanghai，数据视图截止${report.asOf}。`;
  if (report.currentPeriod)
    summary += `本期[${report.currentPeriod.start},${report.currentPeriod.end})${report.currentPeriod.incomplete ? '（未完结）' : ''}。`;
  if (report.kind === 'customer_product_comparison')
    summary += `比较变化口径为${report.normalizedQuery.quantityBasis === 'net' ? '净销量' : '下单量'}。`;
  if (report.baselinePeriod) summary += `基期[${report.baselinePeriod.start},${report.baselinePeriod.end})。`;
  const coverage = report.coverage;
  if (coverage) {
    const intervals = coverage.legacyIntervals;
    if (intervals.length) {
      const ranges = intervals
        .slice(0, 5)
        .map((x) => `[${x.start},${x.end})`)
        .join('、');
      summary += `历史覆盖${ranges}${intervals.length > 5 ? '等，完整区间见报表' : ''}。`;
    }
    if (coverage.historyGaps) summary += '历史资料存在覆盖缺口。';
    if (coverage.impreciseDateLines)
      summary += `${coverage.impreciseDateLines} 行仅有业务日期，未计入只覆盖当天部分时段的统计。`;
    if (coverage.unconvertedLines) summary += `${coverage.unconvertedLines} 行原量无法核实，数量只含可换算部分。`;
    if (coverage.missingAmounts) summary += `${coverage.missingAmounts} 行缺金额或主体，合计仅供已核实范围核对。`;
    if (
      report.kind === 'customer_product_comparison' &&
      (coverage.missingCosts ||
        intervals.some((i) => report.baselinePeriod && i.cutoverAt > report.baselinePeriod.start))
    )
      summary += '历史毛利不可用。切换后有成本的交易可另查销售汇总核对毛利。';
    if (coverage.missingCosts) summary += `${coverage.missingCosts} 行缺少原始成本，不估算历史毛利。`;
  }
  summary += `本页${report.rows.length}行${report.nextCursor ? '，后续页沿用同一报表ID' : ''}。`;
  if (!report.rows.length) return summary + '当前筛选与期间没有匹配数据，不表示其他期间或范围也为零。';
  const lines: string[] = [];
  switch (report.kind) {
    case 'customer_product_comparison':
      for (const r of report.rows)
        lines.push(
          `${r.customerName ?? '全部客户'}／${r.productName}：本期下单${r.currentOrderedQuantityBase}${r.baseUnitName}、退货${r.currentReturnQuantityBase}${r.baseUnitName}、净量${r.currentNetQuantityBase}${r.baseUnitName}；基期下单${r.baselineOrderedQuantityBase}${r.baseUnitName}、退货${r.baselineReturnQuantityBase}${r.baseUnitName}、净量${r.baselineNetQuantityBase}${r.baseUnitName}；${coverage?.historyGaps || r.unconvertedLines ? '资料不完整，无法判断增减' : `变化${r.quantityChangeBase}${r.baseUnitName}、比例${r.changePercent === null ? '无可比基数' : r.changePercent + '%'}`}；本期净销售额${r.currentNetSalesAmount}元。`
        );
      break;
    case 'sales_summary':
      for (const r of report.rows) {
        const profit =
          r.grossProfit === null
            ? '毛利与毛利率不可用，缺少原始成本'
            : `毛利${r.grossProfit}元` +
              (r.profitCoverage === 'partial' ? '，仅覆盖有成本的正式交易' : '') +
              (r.profitSalesAmount != null ? `，对应净销售额${r.profitSalesAmount}元` : '') +
              (r.grossMarginPercent != null ? `，毛利率${r.grossMarginPercent}%` : '');
        const group = report.normalizedQuery.groupBy?.[0];
        const label = group ? periodLabel(r.periodStart, group === 'day') + '，' : '';
        lines.push(
          `${label}销售额${r.grossSalesAmount}元，退货信用${r.returnAmount}元，净销售额${r.netSalesAmount}元，${profit}，去重订单${r.orderCount}单。实收${r.receiptAmount === null ? '不可按当前维度分摊' : r.receiptAmount + '元'}，实退${r.refundAmount === null ? '不可按当前维度分摊' : r.refundAmount + '元'}。`
        );
      }
      break;
    case 'purchase_summary':
      for (const r of report.rows)
        lines.push(
          `${r.supplierName ?? '全部供应商'}采购${r.purchaseAmount}元，退供${r.returnAmount}元，净采购${r.netPurchaseAmount}元。`
        );
      break;
    case 'sales_ranking':
      for (const r of report.rows) lines.push(`${r.name}净销售${r.netSalesAmount}元，共${r.orderCount}单。`);
      break;
    case 'price_trend':
      for (const r of report.rows)
        lines.push(
          `${periodLabel(r.periodStart, !!report.normalizedQuery.groupBy?.includes('day'))} ${r.productName}${r.kind === 'sale' ? '销售' : '采购'} ${r.quantityBase}${r.baseUnitName}，加权均价${r.averageBasePrice === null ? '不可用' : r.averageBasePrice + '元'}。`
        );
      break;
    case 'inventory_movements':
      for (const r of report.rows)
        lines.push(
          `${eventLabel(r.at, r.businessDate)} ${r.productName}，${r.origin === 'legacy' ? '历史' : '本系统'}库存变动${r.quantityDeltaBase === null ? '数量待核' : r.quantityDeltaBase + '个基础单位'}。`
        );
      break;
    case 'supplier_cash_flow':
      for (const r of report.rows)
        lines.push(
          `${eventLabel(r.at, r.businessDate)} ${r.supplierName}${{ payment: '付款', refund: '收到退款', payment_reversal: '付款冲正', refund_reversal: '退款冲正' }[r.kind]}${r.amount}元。`
        );
      break;
    case 'inventory':
      for (const r of report.rows)
        lines.push(
          `${r.productName}／${r.warehouseName ?? '全部仓库'}：库存${r.quantityBase}${r.baseUnitName}，成本${r.costAmount}元。`
        );
      break;
    case 'customer_balances':
      for (const r of report.rows)
        lines.push(
          `${r.customerName}：净往来${r.netBalance}元、应收${r.receivableBalance}元、信用余额${r.creditBalance}元、未分配资金${r.unallocatedAmount === null ? '不可核实' : r.unallocatedAmount + '元'}。`
        );
      break;
    case 'cash_flow':
      for (const r of report.rows)
        lines.push(
          `${r.customerName}：${r.kind === 'receipt' ? '实收' : '实退'}${r.amount}元，${r.businessDate ? '业务日' : '实际'}${eventLabel(r.occurredAt, r.businessDate)}，登记${r.recordedAt}。`
        );
      break;
    case 'inventory_loss':
      for (const r of report.rows)
        lines.push(`${r.kind}：${r.amount}元，生效${r.effectiveAt}，登记${r.recordedAt}。`);
      break;
  }
  const bookends = report.kind === 'sales_summary' && lines.length > 5;
  const selected = bookends ? [...lines.slice(0, 2), ...lines.slice(-3)] : lines.slice(0, 5);
  for (const line of selected) if (summary.length + line.length < 9500) summary += line;
  return (
    summary +
    (lines.length > 5
      ? `摘要仅列本页${bookends ? '前2行和末3行' : '前5行'}，完整本页数值及后续页请查看结构化报表。`
      : '')
  );
}
