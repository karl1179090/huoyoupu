import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import type { SchemaValue } from '@huoyoupu/contracts';
import { AppError } from '../../lib/errors.js';
import { appendAudit } from '../../lib/audit.js';
import type { Actor, OperationContext } from '../../lib/security.js';
import { getCompany, getTemplateVersion, pageCursor, pageOffset } from '../printing/templates.js';
import { requireOwner } from '../printing/jobs.js';
import { document } from './documents.js';

type Sql = Pick<PoolClient, 'query'>;
type Job = SchemaValue<'LegacyPrintJob'>;
const jobFields = `id,legacy_document_id AS "legacyDocumentId",template_version_id AS "templateVersionId",
  status,operator_id AS "operatorId",to_char(requested_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "requestedAt",
  user_note AS note`;
const missing = () => new AppError('NOT_FOUND', 404, '历史打印任务不存在');
async function sale(sql: Sql, id: string, lock = false) {
  if (
    !(
      await sql.query(
        "SELECT id FROM legacy_documents WHERE id=$1 AND kind='sale'" + (lock ? ' FOR UPDATE' : ''),
        [id]
      )
    ).rowCount
  ) {
    throw new AppError('NOT_FOUND', 404, '历史销售单不存在');
  }
}

export async function authorizeJob(sql: Sql, id: string, actor: Actor) {
  const job = (
    await sql.query<Job>(`SELECT ${jobFields} FROM print_jobs WHERE id=$1 AND legacy_document_id IS NOT NULL`, [
      id,
    ])
  ).rows[0];
  if (!job) throw missing();
  requireOwner(job.operatorId, actor);
  return job;
}

export async function preview(
  sql: Sql,
  id: string,
  actor: Actor,
  query: { templateVersionId?: string; jobId?: string } = {}
) {
  const snapshot = await document(sql, id, 'employee');
  let version = query.templateVersionId;
  if (query.jobId) {
    const job = await authorizeJob(sql, query.jobId, actor);
    if (job.legacyDocumentId !== id.toLowerCase()) throw missing();
    if (version && version.toLowerCase() !== job.templateVersionId)
      throw new AppError('INVALID_REQUEST', 400, '重打必须使用原模板版本');
    version = job.templateVersionId;
  }
  if (!version)
    version = (
      await sql.query(`SELECT t.default_version_id FROM print_templates t
    JOIN company_profiles c ON c.default_template_id=t.id WHERE c.id=1 AND t.active`)
    ).rows[0]?.default_version_id;
  if (!version) throw new AppError('PRINT_LAYOUT_INVALID', 422, '请先选择默认打印模板或明确模板版本');
  const template = await getTemplateVersion(sql, version);
  return {
    label: '历史单据',
    document: snapshot,
    company: await getCompany(sql),
    templateVersionId: template.id,
    templateVersionNo: template.versionNo,
    config: template.config,
  };
}

export async function listJobs(
  sql: Sql,
  id: string,
  actor: Actor,
  query: { cursor?: string; limit?: number } = {}
) {
  await sale(sql, id);
  const scope = 'legacy:' + id + ':' + actor.id + ':' + actor.role;
  const offset = pageOffset(scope, query.cursor),
    limit = query.limit ?? 50;
  const { rows } = await sql.query<Job>(
    `SELECT ${jobFields} FROM print_jobs WHERE legacy_document_id=$1
    AND ($2::uuid IS NULL OR operator_id=$2) ORDER BY requested_at DESC,id DESC LIMIT $3 OFFSET $4`,
    [id, actor.role === 'admin' ? null : actor.id, limit + 1, offset]
  );
  return {
    items: rows.slice(0, limit),
    nextCursor: rows.length > limit ? pageCursor(scope, offset + limit) : null,
  };
}

export async function createJob(context: OperationContext, id: string, input: SchemaValue<'LegacyPrintInput'>) {
  const { client, actor, operationId } = context;
  await sale(client, id, true);
  await getTemplateVersion(client, input.templateVersionId);
  if (
    !input.reprintConfirmed &&
    (
      await client.query(
        `SELECT 1 FROM print_jobs
      WHERE legacy_document_id=$1 AND status='user_confirmed' LIMIT 1`,
        [id]
      )
    ).rowCount
  ) {
    throw new AppError('ORDER_STATE_CONFLICT', 409, '该历史销售单已打印，请确认重打');
  }
  const after = (
    await client.query<Job>(
      `INSERT INTO print_jobs
    (id,legacy_document_id,template_version_id,operator_id,client_platform,operation_id)
    VALUES($1,$2,$3,$4,$5,$6) RETURNING ${jobFields}`,
      [randomUUID(), id, input.templateVersionId, actor.id, input.clientPlatform, operationId]
    )
  ).rows[0]!;
  await appendAudit(context, { entityType: 'legacy_print_job', entityId: after.id, after });
  return after;
}

export async function setStatus(context: OperationContext, id: string, input: SchemaValue<'PrintStatusInput'>) {
  const { client, actor, operationId } = context;
  // Match job creation's lock order. Refresh state after waiting for the document lock.
  await client.query(
    `SELECT id FROM legacy_documents WHERE id=(SELECT legacy_document_id FROM print_jobs WHERE id=$1) FOR UPDATE`,
    [id]
  );
  const before = await authorizeJob(client, id, actor);
  if (before.status === input.status && before.note === input.note) return before;
  const after = (
    await client.query<Job>(`UPDATE print_jobs SET status=$2,user_note=$3 WHERE id=$1 RETURNING ${jobFields}`, [
      id,
      input.status,
      input.note,
    ])
  ).rows[0]!;
  await client.query(
    `INSERT INTO print_job_status_events(id,job_id,old_status,new_status,note,actor_id,operation_id)
    VALUES($1,$2,$3,$4,$5,$6,$7)`,
    [randomUUID(), id, before.status, after.status, after.note, actor.id, operationId]
  );
  await appendAudit(context, { entityType: 'legacy_print_job', entityId: id, before, after });
  return after;
}
