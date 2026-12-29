import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyPurchaseQuoteFields,
  apportionByGoodsAmount,
  calculatePurchaseConfirmPayment,
  calculatePurchaseSummary,
  computeLineGoodsCents,
  validatePurchaseQuantity,
  type PurchaseFeeDraft,
  type PurchaseLineDraft,
} from '../src/pages/purchase/purchaseLogic.js';
import { ADMIN_ONLY_PAGES, resolveSourceHref } from '../src/navigation.js';

function makeLine(overrides: Partial<PurchaseLineDraft> = {}): PurchaseLineDraft {
  return {
    clientId: 'line-1',
    productId: 'prod-1',
    productName: '茉莉绿茶',
    specification: '12瓶/件',
    warehouseId: 'wh-1',
    unitId: 'u-case',
    units: [
      {
        id: 'u-bottle',
        productId: 'prod-1',
        name: '瓶',
        multiplierBase: 1,
        defaultSalePrice: '5.00',
        defaultSalePriceSet: true,
        wholesalePrice: null,
        keyAccountPrice: null,
        defaultReceiptCost: '2.50',
        active: true,
        version: 1,
      },
      {
        id: 'u-case',
        productId: 'prod-1',
        name: '件',
        multiplierBase: 12,
        defaultSalePrice: '55.00',
        defaultSalePriceSet: true,
        wholesalePrice: null,
        keyAccountPrice: null,
        defaultReceiptCost: '30.00',
        active: true,
        version: 1,
      },
    ],
    baseUnitId: 'u-bottle',
    quantityRaw: '2',
    quantity: 2,
    quantityBase: 24,
    unitPrice: '30.00',
    gift: false,
    ...overrides,
  };
}

describe('Stage 2: Purchase Management Logic & Navigation Unit Tests', () => {
  it('1. README golden example: 60 + 40 lines + 10 external freight => cost 110.00, payable 100.00, remaining 20.00 after 80 credit', () => {
    const line1 = makeLine({ clientId: 'l1', quantityRaw: '2', quantity: 2, quantityBase: 24, unitPrice: '30.00' });
    const line2 = makeLine({ clientId: 'l2', productName: '苏打饼', quantityRaw: '4', quantity: 4, quantityBase: 4, unitId: 'u-bottle', unitPrice: '10.00' });
    const fee: PurchaseFeeDraft = {
      clientId: 'f1',
      name: '外部运费',
      amountRaw: '10.00',
      payee: 'external',
      capitalize: true,
      manualAllocation: false,
      allocationsRaw: [],
    };
    const summary = calculatePurchaseSummary([line1, line2], [fee]);
    assert.equal(summary.valid, true);
    assert.equal(summary.goodsTotal, '100.00');
    assert.equal(summary.capitalizedFeesTotal, '10.00');
    assert.equal(summary.costTotal, '110.00');
    assert.equal(summary.payableTotal, '100.00');
    assert.deepEqual(summary.lineFeeCents, [600n, 400n]);
    assert.deepEqual(summary.lineCostCents, [6600n, 4400n]);

    const pay = calculatePurchaseConfirmPayment(summary.payableTotal, '80.00', '0.00', '80.00');
    assert.equal(pay.error, null);
    assert.equal(pay.remaining, '20.00');
    assert.equal(pay.fullCredit, '80.00');
    assert.equal(pay.fullPayment, '20.00');
  });

  it('2. Decimal purchase PackageQuantity (1.5 件 * ¥30.00) computes exact goods cents without truncation', () => {
    const q = validatePurchaseQuantity('1.5', 12);
    assert.equal(q.quantityError, undefined);
    assert.equal(q.quantity, '1.5');
    assert.equal(q.quantityBase, 18);

    const line = makeLine({ quantityRaw: '1.5', quantity: '1.5', quantityBase: 18, unitPrice: '30.00' });
    assert.equal(computeLineGoodsCents(line), 4500n);
  });

  it('3. Supplier-payable fee, non-capitalized fee, and largest-remainder cent apportionment', () => {
    const weights = [100n, 100n, 100n];
    assert.deepEqual(apportionByGoodsAmount(weights, 10n), [4n, 3n, 3n]);

    const l1 = makeLine({ quantityRaw: '1', quantity: 1, quantityBase: 12, unitPrice: '50.00' });
    const l2 = makeLine({ clientId: 'l2', quantityRaw: '1', quantity: 1, quantityBase: 12, unitPrice: '50.00' });
    const supFee: PurchaseFeeDraft = {
      clientId: 'f-sup',
      name: '供应商装卸费',
      amountRaw: '12.00',
      payee: 'supplier',
      capitalize: false,
      manualAllocation: false,
      allocationsRaw: [],
    };
    const res = calculatePurchaseSummary([l1, l2], [supFee]);
    assert.equal(res.valid, true);
    assert.equal(res.capitalizedFeesTotal, '0.00');
    assert.equal(res.costTotal, '100.00');
    assert.equal(res.payableTotal, '112.00');
  });

  it('4. Zero-total gift lines block auto fee apportionment and accept exact manual allocation', () => {
    const giftLine = makeLine({ gift: true, unitPrice: '0.00' });
    const autoFee: PurchaseFeeDraft = {
      clientId: 'f-auto',
      name: '运费',
      amountRaw: '5.00',
      payee: 'external',
      capitalize: true,
      manualAllocation: false,
      allocationsRaw: [],
    };
    const failRes = calculatePurchaseSummary([giftLine], [autoFee]);
    assert.equal(failRes.valid, false);
    assert.ok(failRes.errors.some(e => e.includes('手动分摊')));

    const manualFee: PurchaseFeeDraft = {
      ...autoFee,
      manualAllocation: true,
      allocationsRaw: ['5.00'],
    };
    const okRes = calculatePurchaseSummary([giftLine], [manualFee]);
    assert.equal(okRes.valid, true);
    assert.equal(okRes.costTotal, '5.00');
    assert.equal(okRes.payableTotal, '0.00');
  });

  it('5. Payment validation rejects credit above supplier available balance and overpayment', () => {
    const overCredit = calculatePurchaseConfirmPayment('100.00', '30.00', '0.00', '50.00');
    assert.ok(overCredit.error?.includes('超过供应商当前可用余额'));

    const overPay = calculatePurchaseConfirmPayment('100.00', '80.00', '50.00', '60.00');
    assert.ok(overPay.error?.includes('超过本单应付'));
  });

  it('6. Purchase quote mapping and SourceRef routing + admin-only gating', () => {
    const hexVersion = 'a'.repeat(64);
    const quoted = applyPurchaseQuoteFields({
      supplierId: 'sup-1',
      productId: 'prod-1',
      unitId: 'u-case',
      source: 'purchase',
      unitPrice: '28.5000',
      priceVersion: hexVersion,
      candidates: [],
    });
    assert.equal(quoted.unitPrice, '28.50');
    assert.equal(quoted.priceSource, '本店最近进价');
    assert.equal(quoted.gift, false);
    assert.equal(quoted.priceOrigin, 'auto');
    assert.equal(quoted.priceVersion, hexVersion);

    assert.ok(ADMIN_ONLY_PAGES.has('purchases'));
    assert.deepEqual(resolveSourceHref('/api/v1/purchases/pur-1')?.page, 'purchases');
    assert.equal(resolveSourceHref('/api/v1/purchases/pur-1')?.purchaseId, 'pur-1');
    assert.equal(resolveSourceHref('/purchase-returns/pr-2')?.returnId, 'pr-2');
    const supTarget = resolveSourceHref('/suppliers/sup-9/ledger#le-42');
    assert.equal(supTarget?.page, 'purchases');
    assert.equal(supTarget?.supplierId, 'sup-9');
    assert.equal(supTarget?.ledgerEntryId, 'le-42');
  });
});
