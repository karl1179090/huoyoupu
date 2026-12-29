import assert from 'node:assert/strict';
import { memoryUsage } from 'node:process';
import test from 'node:test';
import { parseSchema } from '@huoyoupu/contracts';
import { withTransaction } from '@huoyoupu/database';
import { parseUnitPrice } from '@huoyoupu/money';
import { parse as parseCsv } from 'csv-parse/sync';
import { readWorkbook } from '../src/modules/transfer/spreadsheet-xlsx.js';
import { apiFixture, writeHeaders } from './helpers.js';

const orders = 365 * 50;
const linesPerOrder = 3;
const mib = 1024 * 1024;

async function cloneSales(pool: Awaited<ReturnType<typeof apiFixture>>['pool'], originalOrderId: string) {
  await withTransaction(pool, async client => {
    // Only the order and revision records used by export need to scale. The source
    // order was confirmed through the API, with valid inventory and ledger data.
    await client.query(`
      CREATE TEMP TABLE scale_order_ids ON COMMIT DROP AS
      SELECT n, gen_random_uuid() AS order_id, gen_random_uuid() AS revision_id
      FROM generate_series(1, $1::int) n`, [orders - 1]);
    await client.query(`
      INSERT INTO sales_orders(id,order_no,status,customer_id,current_revision_id,version,confirmed_at,created_by)
      SELECT ids.order_id, 'SCALE-' || lpad(ids.n::text, 5, '0'), example.status, example.customer_id,
             ids.revision_id, example.version, '2025-01-01'::timestamptz
               + ((ids.n - 1) / 50) * interval '1 day' + ((ids.n - 1) % 50) * interval '1 minute',
             example.created_by
      FROM scale_order_ids ids CROSS JOIN sales_orders example
      WHERE example.id=$1`, [originalOrderId]);
    await client.query(`
      INSERT INTO order_revisions(id,order_id,revision_no,customer_id,address_id,customer_snapshot,address_snapshot,
        subtotal_amount,discount_amount,round_off_amount,total_amount,cost_amount,gross_profit,remark,change_reason,
        created_by,operation_id)
      SELECT ids.revision_id, ids.order_id, r.revision_no, r.customer_id, r.address_id, r.customer_snapshot, r.address_snapshot,
             r.subtotal_amount, r.discount_amount, r.round_off_amount, r.total_amount, r.cost_amount, r.gross_profit,
             r.remark, r.change_reason, r.created_by, r.operation_id
      FROM scale_order_ids ids
      CROSS JOIN sales_orders o JOIN order_revisions r ON o.current_revision_id=r.id
      WHERE o.id=$1`, [originalOrderId]);
    await client.query(`
      CREATE TEMP TABLE scale_line_ids ON COMMIT DROP AS
      SELECT ids.order_id, ids.revision_id, l.id AS example_id, gen_random_uuid() AS line_id
      FROM scale_order_ids ids
      CROSS JOIN sales_orders o JOIN revision_lines l ON o.current_revision_id=l.revision_id
      WHERE o.id=$1`, [originalOrderId]);
    await client.query(`
      INSERT INTO order_lines(id,order_id)
      SELECT line_id, order_id FROM scale_line_ids`);
    await client.query(`
      INSERT INTO revision_lines(id,revision_id,line_id,position,kind,product_id,warehouse_id,unit_id,
        input_quantity,quantity_base,multiplier_snapshot,unit_price,subtotal_amount,discount_allocated,net_amount,
        cost_amount,gross_profit,snapshot,allocation_input,product_code_snapshot)
      SELECT gen_random_uuid(), ids.revision_id, ids.line_id, l.position, l.kind, l.product_id, l.warehouse_id, l.unit_id,
             l.input_quantity, l.quantity_base, l.multiplier_snapshot, l.unit_price, l.subtotal_amount,
             l.discount_allocated, l.net_amount, l.cost_amount, l.gross_profit,
             l.snapshot || jsonb_build_object('id',ids.line_id,'allocations','[]'::jsonb), l.allocation_input, l.product_code_snapshot
      FROM scale_line_ids ids JOIN revision_lines l ON l.id=ids.example_id`);
  });
  await pool.query('ANALYZE sales_orders, order_revisions, revision_lines');
}

const columns = {
  summary: ['销售单号', '客户名称', '状态', '确认时间', '总金额', '原单号'],
  lines: ['销售单号', '客户名称', '确认时间', '商品名称', '规格', '仓库', '单位', '数量', '单价', '行金额', '原单号', '商品编码', '包装倍率', '基础量'],
};
type View = keyof typeof columns;

async function spreadsheetRows(format: 'csv' | 'xlsx', bytes: Buffer, rowCount: number): Promise<string[][]> {
  if (format === 'csv') return parseCsv(bytes, { bom: true });
  const workbook = await readWorkbook(bytes, '数据', {
    maxExpandedBytes: 128 * mib,
    maxRows: rowCount + 1,
    maxColumns: columns.lines.length,
  });
  return workbook.rows.map(row => row.cells.map(cell => cell?.text ?? ''));
}

test('downloads a year of 18,250 sales and 54,750 lines in both views and formats', { timeout: 180_000 }, async t => {
  const f = await apiFixture();
  t.after(f.cleanup);
  const admin = await f.login();
  async function write(url: string, payload: object, statusCode = 201) {
    const result = await f.app.inject({ url, method: 'POST', headers: writeHeaders(admin), payload });
    assert.equal(result.statusCode, statusCode, result.body);
    return result.json();
  }
  const buyer = parseSchema('Customer', await write('/api/v1/customers', {
    code: 'SCALE-BUYER', name: '虚构客户 "容量", 历史快照',
  }));
  await write(`/api/v1/customers/${buyer.id}/addresses`, { contactName: '虚构联系人', address: '虚构配送地址', isDefault: true });
  const product = parseSchema('Product', await write('/api/v1/products', {
    code: 'SCALE-PRODUCT', name: '虚构商品', specification: '容量测试规格', baseUnit: { name: '瓶', defaultSalePrice: '5' },
  }));
  const warehouse = parseSchema('Warehouse', await write('/api/v1/warehouses', { code: 'SCALE-W', name: '虚构仓库' }));
  await write('/api/v1/receipts', {
    kind: 'opening', warehouseId: warehouse.id, receivedAt: '2025-01-01T00:00:00Z',
    lines: [{ productId: product.id, unitId: product.baseUnitId, quantity: 10, unitCost: '1' }],
  });
  const draft = parseSchema('OrderAdmin', await write('/api/v1/orders', {
    customerId: buyer.id, discountAmount: '0.02', roundOffAmount: '0.00',
    lines: ['1.25', '2.50', '12.345678'].map((unitPrice, index) => ({
      clientLineId: String(index), productId: product.id, unitId: product.baseUnitId, warehouseId: warehouse.id,
      quantity: index + 1, unitPrice, allocationMode: 'auto',
    })),
  }));
  const original = parseSchema('OrderAdmin', await write(`/api/v1/orders/${draft.id}/confirm`, { expectedVersion: draft.version }, 200));
  const seedStart = performance.now();
  await cloneSales(f.pool, original.id);
  t.diagnostic(`fixture: ${Math.round(performance.now() - seedStart)} ms`);

  const sold = await f.pool.query<{ order_no: string }>('SELECT order_no FROM sales_orders');
  assert.equal(sold.rows.length, orders);
  const expectedOrders = new Set(sold.rows.map(order => order.order_no));
  const address = await f.app.listen({ port: 0, host: '127.0.0.1' });
  const expectedOrderAmount = parseUnitPrice(original.totalAmount);

  for (const format of ['csv', 'xlsx'] as const) {
    for (const view of ['summary', 'lines'] as const satisfies readonly View[]) {
      const start = performance.now();
      const baselineRss = memoryUsage.rss();
      let peakRss = baselineRss;
      const meter = setInterval(() => { peakRss = Math.max(peakRss, memoryUsage.rss()); }, 20);
      let bytes: Buffer;
      try {
        const response = await fetch(`${address}/api/v1/orders/export?status=confirmed&format=${format}&view=${view}`, {
          headers: { cookie: admin.cookie },
          signal: AbortSignal.timeout(45_000),
        });
        if (!response.ok) assert.fail(`Download ${format}/${view} failed: ${response.status} ${await response.text()}`);
        assert.match(response.headers.get('content-disposition') ?? '', /attachment/);
        bytes = Buffer.from(await response.arrayBuffer());
      } finally {
        clearInterval(meter);
      }
      const downloadMs = Math.round(performance.now() - start);
      const rssIncrease = Math.max(peakRss, memoryUsage.rss()) - baselineRss;
      assert.equal(f.pool.idleCount, f.pool.totalCount, 'download released its database connection');
      const rowCount = view === 'summary' ? orders : orders * linesPerOrder;
      const [header, ...data] = await spreadsheetRows(format, bytes, rowCount);
      assert.deepEqual(header, columns[view]);
      assert.equal(data.length, rowCount);
      t.diagnostic(`${format}/${view}: ${rowCount} rows, ${bytes.length} bytes, download ${downloadMs} ms, sampled RSS increase ${(rssIncrease / mib).toFixed(1)} MiB`);

      const remaining = new Set(expectedOrders);
      const detailCounts = new Map<string, Set<number>>();
      let total = 0n;
      for (const row of data) {
        const [number, customerName] = row;
        assert.ok(number && expectedOrders.has(number), `unexpected order: ${number}`);
        assert.equal(customerName, buyer.name);
        if (view === 'summary') {
          assert.ok(remaining.delete(number), `duplicate order: ${number}`);
          assert.equal(row[2], '已确认');
          assert.equal(parseUnitPrice(row[4]!), expectedOrderAmount);
          total += parseUnitPrice(row[4]!);
        } else {
          const qty = Number(row[7]);
          const originalLine = original.lines[qty - 1];
          assert.ok(originalLine, `unexpected quantity: ${row[7]}`);
          const quantities = detailCounts.get(number) ?? new Set<number>();
          assert.ok(!quantities.has(qty), `duplicate line: ${number}/${qty}`);
          quantities.add(qty);
          detailCounts.set(number, quantities);
          if (quantities.size === linesPerOrder) remaining.delete(number);
          assert.equal(row[3], product.name);
          assert.equal(row[5], warehouse.name);
          assert.equal(parseUnitPrice(row[8]!), parseUnitPrice(originalLine.unitPrice));
          assert.equal(parseUnitPrice(row[9]!), parseUnitPrice(originalLine.netAmount));
          total += parseUnitPrice(row[9]!);
        }
      }
      assert.equal(remaining.size, 0, 'all confirmed orders are present with all expected rows');
      assert.equal(total, expectedOrderAmount * BigInt(orders));
    }
  }
});
