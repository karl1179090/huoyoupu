import { Alert, Button, Grid, Table, Tag } from 'antd';
import type { PriceHistoryRecord } from '../../../api/types.js';
import { formatShanghaiDate } from '../../reports/reportHelpers.js';
import {
  trimTrailingZerosPrice,
  QUOTE_SOURCE_LABELS,
  type PickerLineItem,
} from './batchPickerLogic.js';

interface Props {
  line: PickerLineItem;
  showHistory?: boolean;
  onSelectHistoryPrice: (record: PriceHistoryRecord) => void;
  onKeepManualPrice: () => void;
  onUseNewQuote: () => void;
}

function recordDate(record: PriceHistoryRecord): string {
  if (record.sourceDate) return record.sourceDate;
  if (record.sourceConfirmedAt) return formatShanghaiDate(record.sourceConfirmedAt);
  return '—';
}

export function PriceDetailsPanel({
  line,
  showHistory = false,
  onSelectHistoryPrice,
  onKeepManualPrice,
  onUseNewQuote,
}: Props) {
  const desktop = Grid.useBreakpoint().md;
  const quote = line.priceQuote;
  const isAmbiguous = quote?.status === 'selection_required' && quote.candidates.length > 0;
  const records = isAmbiguous ? quote.candidates : quote?.recent ?? [];
  const shouldShowRecords = isAmbiguous || (showHistory && records.length > 0);
  const newQuotePrice = line.priceConflict?.quote.unitPrice
    ? trimTrailingZerosPrice(line.priceConflict.quote.unitPrice)
    : '';
  const newQuoteSource = line.priceConflict?.quote
    ? QUOTE_SOURCE_LABELS[line.priceConflict.quote.source] ?? line.priceConflict.quote.source
    : '';

  if (!line.priceConflict && !shouldShowRecords && !showHistory) {
    return null;
  }

  return (
    <div className="entry-price-panel">
      {line.priceConflict && (
        <Alert
          type="warning"
          showIcon
          title={line.priceConflict.message}
          description={
            line.priceConflict.quote.status === 'quoted'
              ? `当前输入 ¥${line.unitPrice || '0.00'}；系统最新报价 ¥${newQuotePrice}（${newQuoteSource}）`
              : `当前输入 ¥${line.unitPrice || '0.00'}；当前报价状态：${newQuoteSource}`
          }
          action={
            <div className="entry-price-conflict-actions">
              <Button size="small" onClick={onKeepManualPrice}>
                保留手工价
              </Button>
              {line.priceConflict.quote.status === 'quoted' && (
                <Button size="small" type="primary" ghost onClick={onUseNewQuote}>
                  使用新报价
                </Button>
              )}
            </div>
          }
        />
      )}

      {isAmbiguous && (
        <Alert
          type="warning"
          showIcon
          title="同日多价，请选择"
          description="最近同日存在多个已核实正价且无可靠时间先后，请从下方选择参考单价或手工填写（零价已自动排除）。"
        />
      )}

      {shouldShowRecords && (
        <div className="entry-history-box">
          <div className="entry-history-title">
            <span>{isAmbiguous ? '同日候选成交记录' : '同单位历史成交记录'}</span>
            {quote && (
              <Tag color={quote.source === 'history' ? 'blue' : quote.source === 'legacy' ? 'cyan' : 'default'}>
                {QUOTE_SOURCE_LABELS[quote.source]}
              </Tag>
            )}
          </div>
          {desktop ? (
            <Table<PriceHistoryRecord>
              size="small"
              pagination={false}
              rowKey={(r, idx) => `${r.source}:${r.sourceOrderId ?? r.sourceOrderNo ?? idx}:${r.unitPrice}`}
              dataSource={records}
              scroll={{ x: 520 }}
              columns={[
                {
                  title: '来源',
                  width: 96,
                  render: (_, r) => (
                    <Tag color={r.source === 'history' ? 'blue' : 'gold'}>
                      {r.source === 'history' ? '本系统' : '已核实旧单'}
                    </Tag>
                  ),
                },
                {
                  title: '状态',
                  width: 72,
                  render: () => <Tag color="green">已核实</Tag>,
                },
                {
                  title: '原日期',
                  width: 100,
                  render: (_, r) => recordDate(r),
                },
                {
                  title: '原单号',
                  render: (_, r) => r.sourceOrderNo || r.sourceOrderId || '—',
                },
                {
                  title: '成交净额',
                  width: 92,
                  align: 'right',
                  render: (_, r) => (r.sourceNetAmount ? `¥${r.sourceNetAmount}` : '—'),
                },
                {
                  title: '参考价',
                  width: 92,
                  align: 'right',
                  render: (_, r) => <strong>¥{trimTrailingZerosPrice(r.unitPrice)}</strong>,
                },
                {
                  title: '操作',
                  width: 88,
                  align: 'center',
                  render: (_, r) => (
                    <Button size="small" type="link" onClick={() => onSelectHistoryPrice(r)}>
                      沿用此价
                    </Button>
                  ),
                },
              ]}
            />
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', divideY: '1px' } as React.CSSProperties}>
              {records.map((r, idx) => (
                <div
                  key={`${r.source}:${r.sourceOrderId ?? r.sourceOrderNo ?? idx}:${r.unitPrice}`}
                  style={{
                    padding: '8px 10px',
                    borderTop: idx > 0 ? '1px solid var(--border-light)' : undefined,
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '8px',
                    fontSize: '12px',
                  }}
                >
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ display: 'flex', gap: '4px', alignItems: 'center', flexWrap: 'wrap' }}>
                      <Tag color={r.source === 'history' ? 'blue' : 'gold'} style={{ marginInlineEnd: 0 }}>
                        {r.source === 'history' ? '本系统' : '旧单'}
                      </Tag>
                      <span className="tabular-nums" style={{ color: 'var(--text-muted)' }}>{recordDate(r)}</span>
                    </div>
                    <div style={{ color: 'var(--text-main)', marginTop: '2px', overflowWrap: 'anywhere' }}>
                      {r.sourceOrderNo || r.sourceOrderId || '—'}
                      {r.sourceNetAmount ? ` · 净额 ¥${r.sourceNetAmount}` : ''}
                    </div>
                  </div>
                  <div style={{ textAlign: 'right', flexShrink: 0 }}>
                    <div className="tabular-nums" style={{ fontWeight: 700, color: 'var(--text-main)' }}>
                      ¥{trimTrailingZerosPrice(r.unitPrice)}
                    </div>
                    <Button size="small" type="link" style={{ padding: 0, height: 'auto' }} onClick={() => onSelectHistoryPrice(r)}>
                      沿用此价
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {showHistory && !isAmbiguous && records.length === 0 && (
        <div className="entry-history-empty">暂无同单位历史成交记录</div>
      )}
    </div>
  );
}
