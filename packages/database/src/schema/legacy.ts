import {
  bigint,
  boolean,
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
} from 'drizzle-orm/pg-core';
import { suppliers } from './purchase.js';
import { businessOperations, users } from './security.js';
import { customers, products, warehouses } from './catalog.js';

// Composite constraints, immutable triggers and the latest-review view live in 016_legacy.sql.
const money = (name: string) => numeric(name, { precision: 20, scale: 2 });
const quantity = (name: string) => bigint(name, { mode: 'number' });
const instant = (name: string) => timestamp(name, { withTimezone: true });
export const legacyDocuments = pgTable(
  'legacy_documents',
  {
    id: uuid('id').primaryKey(),
    batchId: uuid('batch_id'),
    source: text('source').notNull(),
    kind: text('kind').notNull(),
    recordedAt: instant('recorded_at').notNull().defaultNow(),
    originalNo: text('original_no').notNull(),
    businessDate: date('business_date').notNull(),
    occurredAt: instant('occurred_at'),
    customerId: uuid('customer_id').references(() => customers.id),
    supplierId: uuid('supplier_id').references(() => suppliers.id),
    warehouseId: uuid('warehouse_id').references(() => warehouses.id),
    partyName: text('party_name').notNull().default(''),
    amount: money('amount'),
    originalStatus: text('original_status').notNull().default(''),
    evidence: jsonb('evidence').notNull().default({}),
  },
  (t) => [unique().on(t.source, t.kind, t.originalNo)]
);
export const legacyLines = pgTable(
  'legacy_lines',
  {
    id: uuid('id').primaryKey(),
    documentId: uuid('document_id')
      .notNull()
      .references(() => legacyDocuments.id),
    position: integer('position').notNull(),
    productId: uuid('product_id').references(() => products.id),
    unitId: uuid('unit_id'),
    warehouseId: uuid('warehouse_id').references(() => warehouses.id),
    productName: text('product_name').notNull().default(''),
    specification: text('specification').notNull().default(''),
    unitName: text('unit_name').notNull().default(''),
    quantityText: text('quantity_text').notNull().default(''),
    quantityBase: quantity('quantity_base'),
    multiplierBase: quantity('multiplier_base'),
    unitPrice: numeric('unit_price', { precision: 20, scale: 6 }),
    amount: money('amount'),
    verified: boolean('verified').notNull().default(false),
    returnedQuantityBase: quantity('returned_quantity_base').notNull().default(0),
    returnedAmount: money('returned_amount').notNull().default('0'),
    evidence: jsonb('evidence').notNull().default({}),
  },
  (t) => [unique().on(t.documentId, t.position)]
);
export const legacyCoverage = pgTable(
  'legacy_coverage',
  {
    source: text('source').notNull(),
    batchId: uuid('batch_id').notNull(),
    coveredFrom: instant('covered_from').notNull(),
    coveredUntil: instant('covered_until').notNull(),
    cutoverAt: instant('cutover_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.source, t.batchId, t.coveredFrom] })]
);
export const legacyLineReviews = pgTable(
  'legacy_line_reviews',
  {
    lineId: uuid('line_id')
      .notNull()
      .references(() => legacyLines.id),
    version: integer('version').notNull(),
    verified: boolean('verified').notNull(),
    returnedQuantityBase: quantity('returned_quantity_base').notNull(),
    returnedAmount: money('returned_amount').notNull(),
    reason: text('reason').notNull(),
    actorId: uuid('actor_id')
      .notNull()
      .references(() => users.id),
    operationId: uuid('operation_id')
      .notNull()
      .unique()
      .references(() => businessOperations.id),
    recordedAt: instant('recorded_at').notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.lineId, t.version] })]
);
export const legacyDocumentLinks = pgTable(
  'legacy_document_links',
  {
    documentId: uuid('document_id')
      .notNull()
      .references(() => legacyDocuments.id),
    relatedId: uuid('related_id')
      .notNull()
      .references(() => legacyDocuments.id),
    verified: boolean('verified').notNull(),
    reason: text('reason').notNull(),
  },
  (t) => [primaryKey({ columns: [t.documentId, t.relatedId] })]
);
