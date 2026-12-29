import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { sumPackageQuantities } from '@huoyoupu/money';
import type { OrderLineAdmin, PriceQuote, Unit } from '../src/api/types.js';
import {
  applyPriceQuoteToLine,
  computeTargetBaseQuantity,
  hasLineErrors,
  validateQuantityInput,
  validateSession,
  type PickerLineItem,
} from '../src/pages/sales/components/batchPickerLogic.js';
import { previewReturn, prepareReturn } from '../src/pages/sales/components/orderReturnLogic.js';
import { buildLineChanges, type RevisionLineState } from '../src/pages/sales/orderEditLogic.js';

const units: Unit[] = [
  {
    id: 'u-base',
    productId: 'p-1',
    name: '瓶',
    multiplierBase: 1,
    defaultSalePrice: '3.00',
    defaultReceiptCost: '2.00',
    wholesalePrice: '2.80',
    keyAccountPrice: '2.50',
    defaultSalePriceSet: true,
    active: true,
    version: 1,
  },
  {
    id: 'u-case12',
    productId: 'p-1',
    name: '件',
    multiplierBase: 12,
    defaultSalePrice: '32.00',
    defaultReceiptCost: '20.00',
    wholesalePrice: '30.00',
    keyAccountPrice: '28.00',
    defaultSalePriceSet: true,
    active: true,
    version: 1,
  },
  {
    id: 'u-pack3',
    productId: 'p-1',
    name: '提',
    multiplierBase: 3,
    defaultSalePrice: '8.00',
    defaultReceiptCost: null,
    defaultSalePriceSet: true,
    active: true,
    version: 1,
  },
  {
    id: 'u-pack10',
    productId: 'p-1',
    name: '箱',
    multiplierBase: 10,
    defaultSalePrice: '0',
    defaultReceiptCost: null,
    defaultSalePriceSet: false,
    active: true,
    version: 1,
  },
];

describe('Stage 1: PackageQuantity, Pricing Provenance & Package Returns Unit Tests', () => {
  test('1. validateQuantityInput handles exact divisible decimals and rejects indivisible ones', () => {
    // 2.5 * 12 = 30 -> valid, returns string '2.5' and base 30
    const r1 = validateQuantityInput('2.5', 12);
    assert.equal(r1.quantity, '2.5');
    assert.equal(r1.quantityBase, 30);
    assert.equal(r1.quantityError, undefined);

    // Trailing zeros stripped and whole decimals normalize to number
    const r2 = validateQuantityInput('2.00', 12);
    assert.equal(r2.quantity, 2);
    assert.equal(r2.quantityBase, 24);

    const r3 = validateQuantityInput('0.30', 10);
    assert.equal(r3.quantity, '0.3');
    assert.equal(r3.quantityBase, 3);

    // Indivisible: 0.5 * 3 = 1.5 -> rejected
    const r4 = validateQuantityInput('0.5', 3);
    assert.equal(r4.quantity, 0);
    assert.ok(r4.quantityError?.includes('1:3'));

    // Indivisible: 0.01 * 10 -> rejected
    const r5 = validateQuantityInput('0.01', 10);
    assert.ok(r5.quantityError?.includes('1:10'));

    // Base unit 2.35 -> rejected
    const r6 = validateQuantityInput('2.35', 1);
    assert.ok(r6.quantityError?.includes('正整数'));
  });

  test('2. sumPackageQuantities replaces BigInt(2.5) without throwing or float drift', () => {
    const total = sumPackageQuantities(['2.5', 1, '0.3']);
    assert.equal(total, '3.8');
    const exact = sumPackageQuantities(['0.1', '0.2']);
    assert.equal(exact, '0.3');
  });

  test('3. applyPriceQuoteToLine protects manual price with conflict prompt and handles ambiguous/manual_required', () => {
    const baseLine: PickerLineItem = {
      clientLineId: 'l1',
      productId: 'p-1',
      productName: '茉莉绿茶',
      warehouseId: 'w-1',
      unitId: 'u-case12',
      quantity: '2.5',
      quantityRaw: '2.5',
      quantityBase: 30,
      unitPrice: '31.50',
      priceEdited: true,
      priceOrigin: 'manual',
      priceSource: '手工改价',
      allocationMode: 'auto',
      batchSelections: [],
      units,
      baseUnitId: 'u-base',
    };

    const quote: PriceQuote = {
      unitPrice: '32.000000',
      source: 'history',
      sourceOrderId: 'o-1',
      sourceRevisionId: 'r-1',
      sourceLineId: 'ol-1',
      sourceConfirmedAt: '2025-05-20T04:00:00.000Z',
      sourceNetAmount: '80.00',
      sourceDate: '2025-05-20',
      sourcePrecision: 'instant',
      sourceOrderNo: 'XC20250520001',
      status: 'quoted',
      priceVersion: 'f'.repeat(64),
      recent: [],
      candidates: [],
    };

    // Protected manual price -> unitPrice untouched, priceConflict surfaced
    const conflicted = applyPriceQuoteToLine(baseLine, quote, 'u-case12');
    assert.equal(conflicted.unitPrice, '31.50');
    assert.ok(conflicted.priceConflict?.message.includes('32.00'));

    // Auto line receives quote & provenance
    const autoApplied = applyPriceQuoteToLine({ ...baseLine, priceEdited: false }, quote, 'u-case12');
    assert.equal(autoApplied.unitPrice, '32.00');
    assert.equal(autoApplied.priceOrigin, 'auto');
    assert.equal(autoApplied.priceVersion, 'f'.repeat(64));
    assert.equal(autoApplied.priceSource, '本店最近成交');

    // Ambiguous quote clears unitPrice and sets selection_required
    const ambiguousQuote: PriceQuote = {
      ...quote,
      unitPrice: '',
      source: 'ambiguous',
      status: 'selection_required',
      candidates: [
        {
          unitPrice: '20.00',
          source: 'legacy',
          sourceOrderId: 'leg-1',
          sourceRevisionId: null,
          sourceLineId: 'll-1',
          sourceConfirmedAt: null,
          sourceNetAmount: '200.00',
          sourceDate: '2024-12-01',
          sourcePrecision: 'date',
          sourceOrderNo: 'LS001',
        },
      ],
    };
    const ambiguousLine = applyPriceQuoteToLine({ ...baseLine, priceEdited: false }, ambiguousQuote, 'u-case12');
    assert.equal(ambiguousLine.unitPrice, '');
    assert.equal(ambiguousLine.priceSource, '同日多价请选择');
    assert.equal(validateSession([ambiguousLine]).valid, false);
  });

  test('4. Decimal manual batch allocation checks against exact targetBaseQuantity', () => {
    const line: PickerLineItem = {
      clientLineId: 'l2',
      productId: 'p-1',
      productName: '茉莉绿茶',
      warehouseId: 'w-1',
      unitId: 'u-case12',
      quantity: '2.5',
      quantityRaw: '2.5',
      quantityBase: 30,
      unitPrice: '32.00',
      allocationMode: 'manual',
      batchSelections: [{ batchId: 'b-1', quantityBase: 30 }],
      units,
      baseUnitId: 'u-base',
    };
    assert.equal(computeTargetBaseQuantity(line), 30);
    assert.equal(hasLineErrors([line]), false);
    assert.equal(validateSession([line]).valid, true);

    const short = { ...line, batchSelections: [{ batchId: 'b-1', quantityBase: 29 }] };
    assert.equal(hasLineErrors([short]), true);
  });

  test('5. OrderEdit buildLineChanges preserves decimal quantity & priceOrigin/priceVersion', () => {
    const line: RevisionLineState = {
      clientLineId: 'existing-1',
      originalLineId: 'line-1',
      productId: 'p-1',
      warehouseId: 'w-1',
      unitId: 'u-case12',
      quantity: '2.5',
      unitPrice: '32.00',
      priceEdited: false,
      priceOrigin: 'auto',
      priceVersion: 'a'.repeat(64),
      allocationMode: 'auto',
      batchSelections: [],
      initialQuantity: 2,
      initialUnitId: 'u-case12',
      initialWarehouseId: 'w-1',
      initialAllocationMode: 'auto',
    };
    const changes = buildLineChanges([line]);
    assert.equal(changes.length, 1);
    assert.deepEqual(changes[0], {
      op: 'set',
      lineId: 'line-1',
      quantity: '2.5',
    });

    // Untouched loaded manual line (priceEdited: true, pricePatched: false) MUST emit zero set commands
    const untouchedManual: RevisionLineState = {
      ...line,
      quantity: 2,
      initialQuantity: 2,
      priceOrigin: 'manual',
      priceVersion: undefined,
      priceEdited: true,
      pricePatched: false,
    };
    assert.deepEqual(buildLineChanges([untouchedManual]), []);

    // Accepting a new quote (pricePatched: true, priceOrigin: 'auto', priceVersion) MUST emit price + provenance
    const acceptedNewQuote: RevisionLineState = {
      ...untouchedManual,
      unitPrice: '31.50',
      priceEdited: false,
      pricePatched: true,
      priceOrigin: 'auto',
      priceVersion: 'b'.repeat(64),
    };
    assert.deepEqual(buildLineChanges([acceptedNewQuote]), [
      {
        op: 'set',
        lineId: 'line-1',
        unitPrice: '31.50',
        priceOrigin: 'auto',
        priceVersion: 'b'.repeat(64),
      },
    ]);
  });

  test('6. Sales return supports package unit decimal input and enforces base limit', () => {
    const line: OrderLineAdmin = {
      id: 'ol-1',
      kind: 'normal',
      readOnly: false,
      productId: 'p-1',
      productName: '茉莉绿茶',
      specification: '500ml*12',
      warehouseId: 'w-1',
      warehouseName: '主仓',
      unitId: 'u-case12',
      unitName: '件',
      quantity: '1.5',
      quantityBase: 18,
      multiplierBase: 12,
      unitPrice: '30.00',
      subtotalAmount: '45.00',
      discountAllocatedAmount: '0.00',
      netAmount: '45.00',
      returnedQuantityBase: 0,
      returnedNetAmount: '0.00',
      returnableQuantityBase: 18,
      remark: '',
      costAmount: '30.00',
      grossProfit: '15.00',
      allocations: [],
    };

    // 0.5 件 = 6 瓶 -> net credit = 15.00
    const res1 = previewReturn(line, { mode: 'package', quantity: '0.5' });
    assert.equal(res1.error, undefined);
    assert.equal(res1.quantityBase, 6);
    assert.equal(res1.value, 1500n);
    assert.deepEqual(res1.input, {
      lineId: 'ol-1',
      unitId: 'u-case12',
      quantity: '0.5',
      restockDisposition: 'pending',
    });

    // After returning 7 bottles, only 11 remain -> returning 1 件 (12 bottles) must fail
    const partiallyReturned: OrderLineAdmin = {
      ...line,
      returnedQuantityBase: 7,
      returnableQuantityBase: 11,
    };
    const res2 = previewReturn(partiallyReturned, { mode: 'package', quantity: '1' });
    assert.ok(res2.error?.includes('剩余可退 11'));

    // Indivisible 0.1 件 on 1:12 -> fail
    const res3 = previewReturn(line, { mode: 'package', quantity: '0.1' });
    assert.ok(res3.error?.includes('1:12'));
    assert.equal(prepareReturn([line], { [line.id]: { mode: 'package', quantity: '0.1' } }).valid, false);
  });
});
