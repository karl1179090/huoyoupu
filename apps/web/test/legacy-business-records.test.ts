import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  canStartLegacyIndependentReturn,
  formatLegacyLineConversion,
  getRemainingReturnableBase,
  isLegacyAdminDoc,
  isLegacyAdminLine,
  LEGACY_KIND_LABELS,
} from '../src/pages/legacy/legacyLogic.js';
import {
  toPaymentAllocations,
  validateAllocations,
  type AllocationDraft,
} from '../src/pages/finance/financeLogic.js';
import { ADMIN_ONLY_PAGES, resolveSourceHref } from '../src/navigation.js';
import type { LegacyDocumentAdmin, LegacyDocumentPublic, LegacyLineAdmin, LegacyLinePublic } from '../src/api/types.js';

describe('Stage 4: Legacy Business Records, Mixed Settlement & Navigation Unit Tests', () => {
  it('1. Legacy line conversion strictly separates verified from unverified raw text', () => {
    const unverified: LegacyLineAdmin = {
      id: 'l-1',
      position: 1,
      productId: null,
      unitId: null,
      warehouseId: null,
      productName: '散装绿茶',
      specification: '约2箱',
      unitName: '箱',
      quantityText: '2箱多半',
      quantityBase: null,
      multiplierBase: null,
      unitPrice: '50.00',
      amount: '100.00',
      reviewVersion: 1,
      verified: false,
      returnedQuantityBase: 0,
      returnedAmount: '0.00',
      evidence: '{}',
    };
    assert.equal(isLegacyAdminLine(unverified), true);
    assert.equal(formatLegacyLineConversion(unverified), '未核实（不参与自动换算）');
    assert.equal(getRemainingReturnableBase(unverified), 0);

    // Verified line missing returnState MUST NOT allow return
    const verifiedWithoutState: LegacyLineAdmin = {
      ...unverified,
      productId: 'p-1',
      unitId: 'u-1',
      warehouseId: 'w-1',
      quantityText: '2.5',
      quantityBase: 30,
      multiplierBase: 12,
      verified: true,
      returnedQuantityBase: 6,
    };
    assert.equal(formatLegacyLineConversion(verifiedWithoutState), '已核实 · 基础量 30 · 1:12');
    assert.equal(getRemainingReturnableBase(verifiedWithoutState), 0);

    // Verified line with backend returnState uses cumulative returnState directly
    const verifiedWithState: LegacyLineAdmin = {
      ...verifiedWithoutState,
      returnState: {
        expectedVersion: 3,
        returnableQuantityBase: 19,
        returnableAmount: '79.17',
      },
    };
    assert.equal(getRemainingReturnableBase(verifiedWithState), 19);
  });

  it('2. Admin vs Public legacy doc guards & return eligibility checks', () => {
    const pubDoc: LegacyDocumentPublic = {
      id: 'doc-pub',
      source: 'legacy_erp',
      kind: 'sale',
      originalNo: 'LS018',
      businessDate: '2025-05-14',
      occurredAt: null,
      customerId: 'c-1',
      warehouseId: 'w-1',
      partyName: '春和便利店',
      amount: '100.00',
      lines: [
        {
          id: 'pl-1',
          position: 1,
          productId: 'p-1',
          unitId: 'u-1',
          warehouseId: 'w-1',
          productName: '茉莉绿茶',
          specification: '500ml*12',
          unitName: '件',
          quantityText: '2',
          quantityBase: 24,
          multiplierBase: 12,
          unitPrice: '50.00',
          amount: '100.00',
        } satisfies LegacyLinePublic,
      ],
    };
    assert.equal(isLegacyAdminDoc(pubDoc), false);
    assert.equal(canStartLegacyIndependentReturn(pubDoc, pubDoc.lines[0]!), false);
    assert.equal(formatLegacyLineConversion(pubDoc.lines[0]!), '基础量 24 · 1:12');

    const adminDoc: LegacyDocumentAdmin = {
      ...pubDoc,
      supplierId: null,
      originalStatus: '已确认',
      batchId: null,
      evidence: '{}',
      openingItemId: 'oi-1',
      outstanding: '60.00',
      allocations: [],
      returns: [],
      links: [],
      lines: [
        {
          ...pubDoc.lines[0]!,
          reviewVersion: 1,
          verified: true,
          returnedQuantityBase: 0,
          returnedAmount: '0.00',
          evidence: '{}',
          returnState: {
            expectedVersion: 2,
            returnableQuantityBase: 24,
            returnableAmount: '100.00',
          },
        },
      ],
    };
    assert.equal(isLegacyAdminDoc(adminDoc), true);
    assert.equal(canStartLegacyIndependentReturn(adminDoc, adminDoc.lines[0]!), true);
    assert.equal(LEGACY_KIND_LABELS.sale, '历史销售单');
  });

  it('3. Mixed cross-source allocations validate and serialize both orderId and openingItemId', () => {
    const drafts: AllocationDraft[] = [
      { targetType: 'order', orderId: 'ord-1', amount: '40.00' },
      { targetType: 'opening_item', orderId: '', openingItemId: 'oi-1', expectedVersion: 2, amount: '60.00' },
    ];
    const check = validateAllocations(drafts, '100.00');
    assert.equal(check.valid, true);
    assert.equal(check.totalAllocated, '100.00');
    assert.equal(check.remainingUnallocated, '0.00');

    const dupOpening: AllocationDraft[] = [
      drafts[1]!,
      { targetType: 'opening_item', orderId: '', openingItemId: 'oi-1', expectedVersion: 2, amount: '10.00' },
    ];
    const dupCheck = validateAllocations(dupOpening, '100.00');
    assert.equal(dupCheck.valid, false);
    assert.equal(dupCheck.lineErrors?.[1], '期初分项不可重复分配');

    const apiPayloads = toPaymentAllocations(drafts, x => x);
    assert.deepEqual(apiPayloads, [
      { orderId: 'ord-1', amount: '40.00' },
      { openingItemId: 'oi-1', expectedVersion: 2, amount: '60.00' },
    ]);
  });

  it('4. Navigation resolves legacy & independent returns while allowing employee access ONLY to legacy route', () => {
    assert.equal(ADMIN_ONLY_PAGES.has('legacy'), false);
    assert.equal(ADMIN_ONLY_PAGES.has('finance'), true);

    const legTarget = resolveSourceHref('/api/v1/legacy-documents/leg-99#line-5');
    assert.equal(legTarget?.page, 'legacy');
    assert.equal(legTarget?.legacyDocumentId, 'leg-99');
    assert.equal(legTarget?.legacyLineId, 'line-5');

    const indTarget = resolveSourceHref('/independent-returns/ir-77');
    assert.equal(indTarget?.page, 'finance');
    assert.equal(indTarget?.independentReturnId, 'ir-77');

    const movTarget = resolveSourceHref('/api/v1/inventory/movements?batchId=b-1#ev-9');
    assert.equal(movTarget?.page, 'inventory');
    assert.equal(movTarget?.batchId, 'b-1');
    assert.equal(movTarget?.movementEventId, 'ev-9');
  });
});
