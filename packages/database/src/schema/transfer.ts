import {date,integer,jsonb,numeric,pgTable,text,timestamp,uuid} from 'drizzle-orm/pg-core';

// Migration 018 owns composite foreign keys, source uniqueness and immutable results.
const dates = () => ({
  createdAt: timestamp('created_at',{withTimezone:true}).notNull().defaultNow(),
  updatedAt: timestamp('updated_at',{withTimezone:true}).notNull().defaultNow(),
  committedAt: timestamp('committed_at',{withTimezone:true}),
});
const state = () => ({
  id: uuid('id').primaryKey(), mode: text('mode').notNull(), status: text('status').notNull().default('pending'),
  version: integer('version').notNull().default(1), issues: jsonb('issues').notNull(), ...dates(),
});
export const importBatches = pgTable('import_batches',{
  ...state(), source: text('source').notNull(), fileDigest: text('file_digest').notNull(),
  sheetName: text('sheet_name').notNull(), fileName: text('file_name').notNull(), format: text('format').notNull(),
  actorUserId: uuid('actor_user_id').notNull(), defaultWarehouseId: uuid('default_warehouse_id'),
});
export const importEntries = pgTable('import_entries',{
  ...state(), batchId: uuid('batch_id').notNull(), ordinal: integer('ordinal').notNull(),
  sourceRows: integer('source_rows').array().notNull(), groupKey: text('group_key'),
  sourceKey: text('source_key').notNull(), rawRows: jsonb('raw_rows').notNull(), data: jsonb('data').notNull(),
  lastError: jsonb('last_error'), productId: uuid('product_id'), salesOrderId: uuid('sales_order_id'),
  orderVersion: integer('order_version'), archivedBillId: uuid('archived_bill_id'),
});
export const archivedBills = pgTable('archived_bills',{
  id: uuid('id').primaryKey(), batchId: uuid('batch_id').notNull(), originalNumber: text('original_number'),
  customerName: text('customer_name').notNull(), billDate: date('bill_date').notNull(),
  totalAmount: numeric('total_amount',{precision:20,scale:2}).notNull(), remark: text('remark'),
  createdAt: timestamp('created_at',{withTimezone:true}).notNull().defaultNow(),
});
export const archivedBillLines = pgTable('archived_bill_lines',{
  id: uuid('id').primaryKey(), archivedBillId: uuid('archived_bill_id').notNull(), sourceRow: integer('source_row').notNull(),
  productName: text('product_name'), unit: text('unit'), quantity: numeric('quantity'),
  unitPrice: numeric('unit_price'), lineAmount: numeric('line_amount'),
});
