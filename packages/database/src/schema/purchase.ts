import {
  bigint,
  boolean,
  char,
  date,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { products, productUnits, warehouses } from './catalog.js';
import { inventoryBatches } from './inventory.js';

const count = (name: string) => bigint(name, { mode: 'number' }).notNull();
const money = (name: string) => numeric(name, { precision: 20, scale: 2 }).notNull();
const time = (name: string) => timestamp(name, { withTimezone: true }).notNull();
const operation = () => uuid('operation_id').notNull();
// See migration 015 for composite ownership keys, sign/range checks and immutable ledger triggers.
export const suppliers = pgTable('suppliers', {
  id: uuid('id').primaryKey(),
  code: varchar('code', { length: 64 }).notNull(),
  name: varchar('name', { length: 200 }).notNull(),
  contact: varchar('contact', { length: 80 }).notNull().default(''),
  phone: varchar('phone', { length: 40 }).notNull().default(''),
  address: varchar('address', { length: 500 }).notNull().default(''),
  note: varchar('note', { length: 1000 }).notNull().default(''),
  active: boolean('active').notNull().default(true),
  version: count('version').default(1),
  accountVersion: count('account_version').default(1),
});
const supplier = () =>
  uuid('supplier_id')
    .notNull()
    .references(() => suppliers.id);
export const purchases = pgTable('purchases', {
  id: uuid('id').primaryKey(),
  purchaseNo: text('purchase_no').notNull().unique(),
  supplierId: supplier(),
  status: text('status').notNull(),
  receivedAt: time('received_at'),
  warehouseId: uuid('warehouse_id')
    .notNull()
    .references(() => warehouses.id),
  snapshot: jsonb('snapshot').notNull(),
  payable: money('payable'),
  version: count('version').default(1),
  operationId: operation().unique(),
});
export const purchaseRevisions = pgTable(
  'purchase_revisions',
  {
    purchaseId: uuid('purchase_id')
      .notNull()
      .references(() => purchases.id),
    version: count('version'),
    snapshot: jsonb('snapshot').notNull(),
    operationId: operation().unique(),
  },
  (t) => [primaryKey({ columns: [t.purchaseId, t.version] })]
);
export const purchaseLines = pgTable(
  'purchase_lines',
  {
    id: uuid('id').primaryKey(),
    purchaseId: uuid('purchase_id')
      .notNull()
      .references(() => purchases.id),
    position: integer('position').notNull(),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id),
    unitId: uuid('unit_id')
      .notNull()
      .references(() => productUnits.id),
    warehouseId: uuid('warehouse_id')
      .notNull()
      .references(() => warehouses.id),
    quantityBase: count('quantity_base'),
    unitPrice: numeric('unit_price', { precision: 20, scale: 6 }).notNull(),
    amount: money('amount'),
    batchId: uuid('batch_id')
      .notNull()
      .unique()
      .references(() => inventoryBatches.id),
    returnedQuantityBase: count('returned_quantity_base').default(0),
    returnedAmount: money('returned_amount').default('0.00'),
  },
  (t) => [unique().on(t.purchaseId, t.position)]
);
export const purchaseReturns = pgTable('purchase_returns', {
  id: uuid('id').primaryKey(),
  returnNo: text('return_no').notNull().unique(),
  purchaseId: uuid('purchase_id').references(() => purchases.id),
  supplierId: supplier(),
  returnedAt: time('returned_at'),
  amount: money('amount'),
  costAmount: money('cost_amount'),
  snapshot: jsonb('snapshot').notNull(),
  operationId: operation().unique(),
});
export const purchaseReturnLines = pgTable('purchase_return_lines', {
  id: uuid('id').primaryKey(),
  returnId: uuid('return_id')
    .notNull()
    .references(() => purchaseReturns.id),
  purchaseLineId: uuid('purchase_line_id').references(() => purchaseLines.id),
  batchId: uuid('batch_id')
    .notNull()
    .references(() => inventoryBatches.id),
  quantityBase: count('quantity_base'),
  amount: money('amount'),
  costAmount: money('cost_amount'),
});
export const supplierOpenings = pgTable('supplier_openings', {
  id: uuid('id').primaryKey(),
  supplierId: supplier().unique(),
  amount: money('amount'),
  effectiveAt: time('effective_at'),
  reason: text('reason').notNull(),
  operationId: operation(),
});
export const supplierEntries = pgTable(
  'supplier_entries',
  {
    id: uuid('id').primaryKey(),
    supplierId: supplier(),
    kind: text('kind').notNull(),
    amount: money('amount'),
    documentId: uuid('document_id'),
    legacyDocumentId: uuid('legacy_document_id').unique(),
    reversesId: uuid('reverses_id').unique(),
    businessDate: date('business_date').notNull(),
    effectiveAt: time('effective_at'),
    recordedAt: time('recorded_at').defaultNow(),
    note: text('note').notNull().default(''),
    operationId: operation(),
  },
  (t) => [unique().on(t.id, t.supplierId)]
);
export const supplierAllocations = pgTable(
  'supplier_allocations',
  {
    id: uuid('id').primaryKey(),
    supplierId: supplier(),
    sourceId: uuid('source_id')
      .notNull()
      .references(() => supplierEntries.id),
    targetId: uuid('target_id')
      .notNull()
      .references(() => supplierEntries.id),
    amount: money('amount'),
    releasesId: uuid('releases_id'),
    effectiveAt: time('effective_at'),
    recordedAt: time('recorded_at').defaultNow(),
    operationId: operation(),
  },
  (t) => [unique().on(t.id, t.supplierId)]
);
export const supplierStatements = pgTable(
  'supplier_statements',
  {
    id: uuid('id').primaryKey(),
    supplierId: supplier(),
    month: char('month', { length: 7 }).notNull(),
    version: count('version'),
    snapshot: jsonb('snapshot').notNull(),
    operationId: operation().unique(),
  },
  (t) => [unique().on(t.supplierId, t.month, t.version)]
);
