import {boolean, jsonb, pgTable, primaryKey, text, timestamp, uuid} from 'drizzle-orm/pg-core';
import {sql} from 'drizzle-orm';

export const legacyMigrationTarget = pgTable('legacy_migration_target', {
  singleton: boolean('singleton').primaryKey().default(true),
  id: uuid('id').notNull().defaultRandom().unique(),
  purpose: text('purpose',{enum:['sandbox','live']}).notNull(),
  databaseName: text('database_name').notNull().default(sql`current_database()`),
});
export const legacyMigrationBatches = pgTable('legacy_migration_batches', {
  id: uuid('id').primaryKey(), source: text('source').notNull().unique(),
  cutoff: timestamp('cutoff',{withTimezone:true}).notNull().unique(),
  fingerprint: text('fingerprint').notNull(), baseline: text('baseline').notNull(),
  watermark: text('watermark').notNull(), approval: jsonb('approval').notNull(),
  report: jsonb('report').notNull(), createdAt: timestamp('created_at',{withTimezone:true}).notNull().default(sql`clock_timestamp()`),
});
export const legacyMigrationMapping = pgTable('legacy_migration_mapping', {
  batchId: uuid('batch_id').notNull().references(()=>legacyMigrationBatches.id),
  kind: text('kind').notNull(), sourceKey: text('source_key').notNull(),
  targetId: uuid('target_id').notNull(), evidence: jsonb('evidence').notNull(),
}, t=>[primaryKey({columns:[t.batchId,t.kind,t.sourceKey]})]);
