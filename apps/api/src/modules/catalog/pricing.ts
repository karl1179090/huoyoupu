import { createHash } from 'node:crypto';
import { parseSchema, type SchemaValue } from '@huoyoupu/contracts';
import { parseUnitPrice } from '@huoyoupu/money';
import type { Pool } from 'pg';
import { AppError } from '../../lib/errors.js';
import { historicalPrice } from '../sales/reads.js';
import { legacyPrices } from './legacy-pricing.js';

type Sql = Pick<Pool, 'query'>;
type PriceQuote = SchemaValue<'PriceQuote'>;
interface PriceBasis {
  price_tier: SchemaValue<'CustomerPriceTier'>;
  customer_version: string; product_version: string; unit_version: string;
  default_sale_price_set: boolean; default_sale_price: string;
  wholesale_price: string | null; key_account_price: string | null;
  rule_version: string | null; rule_created_at: string | null; rule_price: string | null;
}
export type HistoricalPriceLookup = (sql: Sql, customerId: string, productId: string, unitId: string) => Promise<SchemaValue<'PriceHistoryRecord'>[]>;

function positive(price: string | null): price is string {
  return price != null && parseUnitPrice(price) > 0n;
}

export async function quoteCustomerPrice(sql: Sql, customerId: string, productId: string, unitId: string, history: HistoricalPriceLookup): Promise<PriceQuote> {
  const { rows } = await sql.query<PriceBasis>(`
    SELECT c.price_tier,c.version AS customer_version,p.version AS product_version,u.version AS unit_version,u.default_sale_price_set,
      u.default_sale_price,u.wholesale_price,u.key_account_price,r.version AS rule_version,extract(epoch FROM r.created_at)::text AS rule_created_at,r.unit_price AS rule_price
    FROM customers c JOIN products p ON p.id=$2 JOIN product_units u ON u.product_id=p.id AND u.id=$3
    LEFT JOIN customer_price_rules r ON r.customer_id=c.id AND r.product_id=u.product_id AND r.unit_id=u.id
    WHERE c.id=$1`, [customerId, productId, unitId]);
  const row = rows[0];
  if (!row) throw new AppError('NOT_FOUND', 404, '客户不存在或单位不属于该商品');
  const recent = await history(sql, customerId, productId, unitId);
  const legacy = recent.length < 10 ? await legacyPrices(sql, customerId, productId, unitId) : undefined;
  const selected = recent[0] ?? legacy?.selected;
  const candidates = recent.length ? [] : legacy?.candidates ?? [];
  const tier = row.price_tier === 'wholesale' ? row.wholesale_price : row.price_tier === 'key_account' ? row.key_account_price : null;
  let source: PriceQuote['source'] = 'manual';
  let unitPrice = '';
  if (selected) { source = selected.source; unitPrice = selected.unitPrice; }
  else if (candidates.length) source = 'ambiguous';
  else if (positive(row.rule_price)) { source = 'customer_rule'; unitPrice = row.rule_price; }
  else if (positive(tier)) { source = 'tier'; unitPrice = tier; }
  else if (row.default_sale_price_set && positive(row.default_sale_price)) { source = 'default'; unitPrice = row.default_sale_price; }

  const priceVersion = createHash('sha256').update(JSON.stringify([
    customerId, productId, unitId, row.customer_version, row.product_version, row.unit_version,
    row.rule_version, row.rule_created_at, source, unitPrice, selected, candidates,
  ])).digest('hex');
  return parseSchema('PriceQuote', {
    sourceOrderId: null, sourceOrderNo: null, sourceRevisionId: null, sourceLineId: null, sourceConfirmedAt: null,
    sourceDate: null, sourcePrecision: null, sourceNetAmount: null, ...selected, source, unitPrice, priceVersion,
    status: unitPrice ? 'quoted' : candidates.length ? 'selection_required' : 'manual_required',
    candidates, recent: [...recent, ...(legacy?.recent ?? [])].slice(0, 10),
  });
}

interface PricedLine {
  productId: string; unitId: string; unitPrice: string;
  priceVersion?: string | null; priceOrigin?: string | null; clientLineId?: string | null;
}
export async function verifyAutoPrice(sql: Sql, customerId: string, line: PricedLine): Promise<void> {
  if (line.priceOrigin === 'gift' && parseUnitPrice(line.unitPrice) !== 0n) {
    throw new AppError('INVALID_REQUEST', 400, '赠品成交价必须为零');
  }
  // A legacy client supplies an explicit price without an automatic quote version.
  const origin = line.priceOrigin ?? (line.priceVersion ? 'auto' : 'manual');
  if (origin !== 'auto') return;
  const quote = await quoteCustomerPrice(sql, customerId, line.productId, line.unitId, historicalPrice);
  if (quote.status !== 'quoted' || quote.priceVersion !== line.priceVersion || parseUnitPrice(line.unitPrice) !== parseUnitPrice(quote.unitPrice)) {
    throw new AppError('VERSION_CONFLICT', 409, '自动报价已变化，请重新核价或手工确认价格', {
      relatedIds: [line.productId, line.unitId],
      fieldErrors: [{ field: line.clientLineId ? `lines.${line.clientLineId}.unitPrice` : 'unitPrice', code: 'PRICE_CHANGED',
        message: `原价 ${line.unitPrice}，当前${quote.unitPrice || '须人工核价'}（${quote.source}）` }],
    });
  }
}
