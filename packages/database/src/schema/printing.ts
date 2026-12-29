import {legacyDocuments} from './legacy.js';
import {sql} from 'drizzle-orm';
import {boolean,bigint,check,foreignKey,jsonb,pgTable,smallint,text,timestamp,unique,uniqueIndex,uuid,varchar} from 'drizzle-orm/pg-core';
import {businessOperations, users} from './security.js';
// Migration 007 defines circular current-version FK, immutable versions/events, and range checks.
export const companyProfiles=pgTable('company_profiles',{id:smallint('id').primaryKey(),name:varchar('name',{length:200}).notNull().default(''),phone:varchar('phone',{length:40}).notNull().default(''),address:varchar('address',{length:500}).notNull().default(''),defaultTemplateId:uuid('default_template_id'),version:bigint('version',{mode:'number'}).notNull().default(1)});
export const printTemplates=pgTable('print_templates',{id:uuid('id').primaryKey(),name:varchar('name',{length:100}).notNull(),active:boolean('active').notNull().default(true),defaultVersionId:uuid('default_version_id').notNull(),version:bigint('version',{mode:'number'}).notNull().default(1)});
export const printTemplateVersions=pgTable('print_template_versions',{id:uuid('id').primaryKey(),templateId:uuid('template_id').notNull().references(()=>printTemplates.id),versionNo:bigint('version_no',{mode:'number'}).notNull(),configJson:jsonb('config_json').notNull(),createdAt:timestamp('created_at',{withTimezone:true}).notNull().defaultNow(),createdBy:uuid('created_by').notNull()});
export const printBatches = pgTable('print_batches', {
  id: uuid('id').primaryKey(),
  operationId: uuid('operation_id').notNull().unique().references(() => businessOperations.id),
  operatorId: uuid('operator_id').notNull().references(() => users.id),
  templateVersionId: uuid('template_version_id').notNull().references(() => printTemplateVersions.id),
  requestedAt: timestamp('requested_at', {withTimezone: true}).notNull().default(sql`clock_timestamp()`)
}, t => [
  unique('print_batches_job_owner').on(t.id, t.operationId, t.operatorId, t.templateVersionId)
]);
export const printJobs = pgTable('print_jobs', {
  id: uuid('id').primaryKey(),
  orderId: uuid('order_id'),
  orderRevisionId: uuid('order_revision_id'),
  legacyDocumentId: uuid('legacy_document_id').references(() => legacyDocuments.id),
  templateVersionId: uuid('template_version_id').notNull().references(() => printTemplateVersions.id),
  status: text('status').notNull().default('requested'),
  operatorId: uuid('operator_id').notNull().references(() => users.id),
  requestedAt: timestamp('requested_at', {withTimezone: true}).notNull().default(sql`clock_timestamp()`),
  clientPlatform: text('client_platform').notNull(),
  userNote: varchar('user_note', {length: 1000}).notNull().default(''),
  operationId: uuid('operation_id').notNull().references(() => businessOperations.id),
  batchId: uuid('batch_id'),
  batchPosition: smallint('batch_position')
}, t => [
  check('print_jobs_batch_position_check', sql`(${t.batchId} IS NULL) = (${t.batchPosition} IS NULL)
    AND (${t.batchPosition} IS NULL OR ${t.batchPosition} BETWEEN 1 AND 200)`),
  foreignKey({
    name: 'print_jobs_batch_fk',
    columns: [t.batchId, t.operationId, t.operatorId, t.templateVersionId],
    foreignColumns: [printBatches.id, printBatches.operationId, printBatches.operatorId, printBatches.templateVersionId]
  }),
  uniqueIndex('print_jobs_single_operation').on(t.operationId).where(sql`${t.batchId} IS NULL`),
  uniqueIndex('print_jobs_batch_order').on(t.batchId, t.orderId).where(sql`${t.batchId} IS NOT NULL`),
  uniqueIndex('print_jobs_batch_position').on(t.batchId, t.batchPosition).where(sql`${t.batchId} IS NOT NULL`)
]);
export const printJobStatusEvents=pgTable('print_job_status_events',{id:uuid('id').primaryKey(),jobId:uuid('job_id').notNull().references(()=>printJobs.id),oldStatus:text('old_status').notNull(),newStatus:text('new_status').notNull(),note:varchar('note',{length:1000}).notNull(),actorId:uuid('actor_id').notNull(),operationId:uuid('operation_id').notNull().unique(),recordedAt:timestamp('recorded_at',{withTimezone:true}).notNull().defaultNow()});
