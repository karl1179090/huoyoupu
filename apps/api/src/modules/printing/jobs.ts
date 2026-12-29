import {sumPackageQuantities} from '@huoyoupu/money';
import {randomUUID} from 'node:crypto';
import type {PoolClient} from 'pg';
import {parseSchema,projectOrderResponse,type SchemaValue} from '@huoyoupu/contracts';
import {getOrder, isDraftOperation, lockOrder} from '../sales/model.js';
import {jobFromRow, type PrintJobRow} from './recovery.js';
import {printSummary} from './state.js';
import type {Actor,OperationContext} from '../../lib/security.js';
import {AppError} from '../../lib/errors.js';
import {appendAudit} from '../../lib/audit.js';
import {getCompany,getTemplateVersion,pageOffset,pageCursor} from './templates.js';
type Sql=Pick<PoolClient,'query'>;
export async function printData(sql:Sql,orderId:string,query:{revisionId?:string;templateVersionId?:string}={}):Promise<SchemaValue<'PrintData'>>{
 const order=await getOrder(sql,orderId,query.revisionId);
 if(order.isDraftRevision)throw new AppError('ORDER_STATE_CONFLICT',409,'草稿版本不能打印');
 let versionId=query.templateVersionId;
 if(!versionId){const row=(await sql.query('SELECT t.default_version_id FROM company_profiles c JOIN print_templates t ON t.id=c.default_template_id WHERE c.id=1 AND t.active')).rows[0];if(!row)throw new AppError('PRINT_LAYOUT_INVALID',422,'请先选择默认打印模板或明确模板版本');versionId=String(row.default_version_id);}
 const template=await getTemplateVersion(sql,versionId);
 // Always project employee-visible OrderPublic, including for administrators.
 return parseSchema('PrintData',{quantityTotal:sumPackageQuantities(order.lines.map(l=>l.quantity??l.quantityBase)),order:projectOrderResponse('employee','detail',order),company:await getCompany(sql),templateVersionId:template.id,templateVersionNo:template.versionNo,config:template.config,isCurrentOrderRevision:order.isCurrentRevision});
}

export async function getPrintJob(sql: Sql, id: string): Promise<SchemaValue<'PrintJob'>> {
  const {rows} = await sql.query<PrintJobRow>('SELECT * FROM print_jobs WHERE id=$1 AND legacy_document_id IS NULL', [id]);
  if (!rows[0]) throw new AppError('NOT_FOUND', 404, '打印请求不存在');
  return jobFromRow(rows[0]);
}

export function requireOwner(operatorId: string, actor: Actor) {
  if (actor.role !== 'admin' && operatorId !== actor.id) {
    throw new AppError('FORBIDDEN', 403, '只能填写本人发起的打印状态');
  }
}

/** This check must also run before idempotency cache lookup, using the current actor. */
export async function authorizePrintStatus(sql: Sql, id: string, actor: Actor): Promise<void> {
  const {rows} = await sql.query<{operator_id: string}>('SELECT operator_id FROM print_jobs WHERE id=$1 AND legacy_document_id IS NULL', [id]);
  if (!rows[0]) throw new AppError('NOT_FOUND', 404, '打印请求不存在');
  requireOwner(rows[0].operator_id, actor);
}

export async function createPrintJob(context: OperationContext, orderId: string, input: SchemaValue<'PrintJobInput'>) {
  const {client, actor} = context;
  const order = await lockOrder(client, orderId);
  const details = {relatedIds: [orderId]};
  if (order.status !== 'confirmed') {
    throw new AppError('ORDER_STATE_CONFLICT', 409, `订单 ${order.order_no} 不是已确认订单，无法打印`, details);
  }
  if (input.expectedVersion !== undefined && Number(order.version) !== input.expectedVersion) {
    throw new AppError('VERSION_CONFLICT', 409, `订单 ${order.order_no} 已变化，请刷新预览`,
      {...details, expectedVersion: input.expectedVersion, actualVersion: Number(order.version)});
  }
  // A deliberately selected earlier commercial revision is printable. A draft never is.
  if (order.current_revision_id !== input.orderRevisionId) {
    const {rows} = await client.query<{kind: string}>(`
      SELECT op.kind FROM order_revisions r JOIN business_operations op ON op.id=r.operation_id
      WHERE r.id=$1 AND r.order_id=$2`, [input.orderRevisionId, orderId]);
    if (!rows[0]) throw new AppError('NOT_FOUND', 404, '订单版本不属于该订单');
    if (isDraftOperation(rows[0].kind)) {
      throw new AppError('ORDER_STATE_CONFLICT', 409, `订单 ${order.order_no} 的草稿版本不能打印`, details);
    }
  }
  await getTemplateVersion(client, input.templateVersionId);
  // Original single-job clients supplied neither preview guard, including on historical reprints.
  const guarded = input.expectedVersion !== undefined || input.reprintConfirmed !== undefined;
  if (guarded && !input.reprintConfirmed && (await printSummary(client, orderId, order.current_revision_id)).confirmedCount > 0) {
    throw new AppError('ORDER_STATE_CONFLICT', 409, `订单 ${order.order_no} 已打印，请确认重打`, details);
  }
  const {rows} = await client.query<PrintJobRow>(`
    INSERT INTO print_jobs(id,order_id,order_revision_id,template_version_id,operator_id,client_platform,operation_id)
    VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
    [randomUUID(), orderId, input.orderRevisionId, input.templateVersionId, actor.id, input.clientPlatform, context.operationId]);
  const after = jobFromRow(rows[0]!);
  await appendAudit(context, {entityType: 'print_job', entityId: after.id, after});
  return after;
}

export async function setPrintJobStatus(context: OperationContext, id: string, input: SchemaValue<'PrintStatusInput'>) {
  const {client, actor} = context;
  // Serialize with creation and reprint checks, always locking the order before its job.
  await client.query('SELECT id FROM sales_orders WHERE id=(SELECT order_id FROM print_jobs WHERE id=$1) FOR UPDATE', [id]);
  const result = await client.query<PrintJobRow>('SELECT * FROM print_jobs WHERE id=$1 AND legacy_document_id IS NULL FOR UPDATE', [id]);
  if (!result.rows[0]) throw new AppError('NOT_FOUND', 404, '打印请求不存在');
  const before = jobFromRow(result.rows[0]);
  requireOwner(before.operatorId, actor);
  if (before.status === input.status && before.note === input.note) return before;
  const {rows} = await client.query<PrintJobRow>(
    'UPDATE print_jobs SET status=$2,user_note=$3 WHERE id=$1 RETURNING *', [id, input.status, input.note]);
  await client.query(`
    INSERT INTO print_job_status_events(id,job_id,old_status,new_status,note,actor_id,operation_id)
    VALUES($1,$2,$3,$4,$5,$6,$7)`, [randomUUID(), id, before.status, input.status, input.note, actor.id, context.operationId]);
  const after = jobFromRow(rows[0]!);
  await appendAudit(context, {entityType: 'print_job', entityId: id, before, after});
  return after;
}

export async function listPrintJobs(sql: Sql, orderId: string, query: {cursor?: string; limit?: number} = {}) {
  if (!(await sql.query('SELECT id FROM sales_orders WHERE id=$1', [orderId])).rowCount) {
    throw new AppError('NOT_FOUND', 404, '订单不存在');
  }
  const scope = `printJobs:${orderId}`, offset = pageOffset(scope, query.cursor), limit = query.limit ?? 50;
  const {rows} = await sql.query<PrintJobRow>(
    'SELECT * FROM print_jobs WHERE order_id=$1 ORDER BY requested_at DESC,id DESC LIMIT $2 OFFSET $3',
    [orderId, limit + 1, offset]);
  return parseSchema('PrintJobPage', {
    items: rows.slice(0, limit).map(jobFromRow),
    nextCursor: rows.length > limit ? pageCursor(scope, offset + limit) : null,
    asOf: new Date().toISOString(),
  });
}
