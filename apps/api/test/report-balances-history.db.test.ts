import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test, { type TestContext } from 'node:test';
import { parseSchema } from '@huoyoupu/contracts';
import { withTransaction } from '@huoyoupu/database';
import { importLegacyDocument, recordLegacyCoverage, type LegacyImport } from '../src/modules/legacy/import.js';
import { getReportRun, getReportSources, queryReport } from '../src/modules/reporting/service.js';
import { apiFixture, writeHeaders } from './helpers.js';

const start = '2024-01-01T00:00:00+08:00';
const year = '2025-01-01T00:00:00+08:00';
const cutoff = '2026-01-01T00:00:00+08:00';
const during = '2025-06-01T10:00:00+08:00';

async function fixture(t: TestContext) {
  const f = await apiFixture();
  t.after(f.cleanup);
  const admin = await f.login();
  async function post(url: string, payload: object, status = 201) {
    const r = await f.app.inject({ method: 'POST', url: '/api/v1' + url, headers: writeHeaders(admin), payload });
    assert.equal(r.statusCode, status, r.body);
    return r.json();
  }
  const customer = async (code: string) => parseSchema('Customer', await post('/customers', { code, name: code })).id;
  const batchId = randomUUID();
  const cover = (coveredFrom: string, coveredUntil: string, source = '旧账') =>
    withTransaction(f.pool, (client) => recordLegacyCoverage(client, {
      source, batchId, coveredFrom, coveredUntil, cutoverAt: cutoff,
    }));
  const doc = (customerId: string, kind: LegacyImport['kind'], businessDate: string, amount: string | null, opts: Partial<LegacyImport> = {}) =>
    withTransaction(f.pool, (client) => importLegacyDocument(client, {
      source: '旧账', batchId, customerId, kind, businessDate, amount, originalNo: randomUUID(), ...opts,
    }));
  const report = async (pointAsOf: string, ...customerIds: string[]) => parseSchema('Report_customer_balances',
    await post('/reports/query', { kind: 'customer_balances', pointAsOf, ...(customerIds.length ? { filters: { customerIds } } : {}) }, 200));
  return { ...f, post, customer, cover, doc, report };
}

test('切换前余额取最近快照和后续单头净额，切换时改用正式账，保留可复查的旧来源', async (t) => {
  const { pool, admin, customer, cover, doc, report, post } = await fixture(t);
  const id = await customer('跨年甲');
  await cover(start, year);
  await cover(year, cutoff);
  await doc(id, 'customer_balance', '2024-03-31', '999.00');
  await doc(id, 'sale', '2024-12-31', '500.00');
  const snapshot = await doc(id, 'customer_balance', '2024-12-31', '100.00');
  const sale = await doc(id, 'sale', '2025-02-01', '80.00', { lines: [{ amount: '40.00' }, { amount: '40.00' }] });
  const returned = await doc(id, 'sale_return', '2025-03-01', '-20.00');
  const receipt = await doc(id, 'receipt', '2025-04-01', '50.00');
  const refund = await doc(id, 'receipt', '2025-06-01', '-5.00', { occurredAt: during });
  await doc(id, 'sale', '2025-06-01', '2.00', { occurredAt: '2025-06-01T10:00:00.000001+08:00' });
  await doc(id, 'customer_balance', '2025-12-31', '117.00');
  await post('/customers/' + id + '/opening-balance', {
    amount: '117.00', effectiveAt: cutoff, reason: '演练接管',
    items: [{ amount: '117.00', businessDate: '2025-12-31', reason: '已核实未收' }],
  });
  assert.equal((await report(year, id)).rows[0]?.netBalance, '100.00');
  const old = await report(during, id);
  assert.equal(old.coverage?.historyGaps, false);
  assert.deepEqual(old.rows.map(r => [r.netBalance, r.receivableBalance, r.creditBalance, r.unallocatedAmount]),
    [['115.00', '115.00', '0.00', null]]);
  const manifest = await getReportSources(pool, old.id);
  assert.deepEqual(manifest.items.map(i => i.id).sort(), [snapshot, sale, returned, receipt, refund].sort());
  assert.ok(manifest.items.every(i => i.entityType === 'legacy_document' && i.href.endsWith(i.id)));
  const current = await report(cutoff, id);
  assert.equal(current.rows[0]?.netBalance, '117.00');
  assert.equal(current.rows[0]?.unallocatedAmount, '0.00');
  assert.deepEqual((await getReportSources(pool, current.id)).items.map(i => i.entityType), ['ledger_entry']);
  await doc(id, 'sale', '2025-05-05', '1.01');
  assert.equal((await report(during, id)).rows[0]?.netBalance, '116.01');
  assert.deepEqual(await getReportRun(pool, old.id), old);
  await assert.rejects(queryReport(pool, admin.id, { kind: 'customer_balances', pointAsOf: during }, { maxSourceRows: 2 }),
    { code: 'UNSUPPORTED_QUERY' });
});

test('资料缺口、无基线、冲突快照和无法归属的日内金额不冒充零余额', async (t) => {
  const { customer, cover, doc, report } = await fixture(t);
  await cover(start, year);
  await cover(year, cutoff);
  const credit = await customer('预存'), absent = await customer('未接管'), missing = await customer('缺金额');
  const duplicate = await customer('快照冲突'), uncertain = await customer('日期精度');
  await doc(credit, 'customer_balance', '2024-12-31', '-5.01');
  await doc(absent, 'sale', '2025-01-09', '10.00');
  await doc(absent, 'customer_balance', '2025-12-31', '10.00');
  await doc(missing, 'customer_balance', '2024-12-31', '55.00');
  await doc(missing, 'receipt', '2025-02-01', null);
  await doc(duplicate, 'customer_balance', '2024-12-31', '35.00');
  await doc(duplicate, 'customer_balance', '2024-12-31', '36.00');
  await doc(uncertain, 'customer_balance', '2024-12-31', '10.00');
  await doc(uncertain, 'receipt', '2025-06-01', '10.00');
  const some = await report(during);
  assert.equal(some.coverage?.historyGaps, true);
  assert.equal(some.coverage?.missingAmounts, 1);
  assert.deepEqual(some.rows.map(r => [r.customerId, r.netBalance, r.creditBalance, r.unallocatedAmount]),
    [[credit, '-5.01', '5.01', null]]);
  assert.equal((await report(during, credit)).coverage?.historyGaps, false);
  assert.equal((await report('2024-12-31T10:00:00+08:00', credit)).rows.length, 0);
  assert.equal((await report('2025-06-01T23:59:59.999+08:00', uncertain)).rows[0]?.netBalance, '0.00');
  assert.deepEqual((await report(during, absent)).rows, []);
});

test('另一来源的覆盖区间不能弥补客户余额快照后的历史断档', async (t) => {
  const { customer, cover, doc, report } = await fixture(t);
  const id = await customer('断档');
  await cover(start, year);
  await cover('2025-02-01T00:00:00+08:00', cutoff);
  await cover(year, cutoff, '无关来源');
  await doc(id, 'customer_balance', '2024-12-31', '1.00');
  const before = await report(during, id);
  assert.equal(before.coverage?.historyGaps, true);
  assert.deepEqual(before.rows, []);
  await doc(id, 'customer_balance', '2025-05-31', '15.00');
  assert.equal((await report(during, id)).rows[0]?.netBalance, '15.00');
});
