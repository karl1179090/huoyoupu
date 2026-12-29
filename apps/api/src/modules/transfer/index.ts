import {
  openapiDocument, parseOperationRequest, parseOperationResponse,
  type OperationId, type OperationRequest,
} from '@huoyoupu/contracts';
import type {FastifyInstance, FastifyReply, FastifyRequest} from 'fastify';
import {AppError, publicError} from '../../lib/errors.js';
import {appendAudit} from '../../lib/audit.js';
import type {ApiDependencies, OperationContext, OperationResult} from '../../lib/security.js';
import {createHash} from 'node:crypto';
import {financePort} from '../finance/core.js';
import {listImportBatches} from './storage.js';
import {getArchivedBill, listArchivedBills} from './archives.js';
import {commitImportBatch, getImportBatch, precheckImport} from './batch.js';
import {
  archiveExport, fileHeaders, productExport, salesExport, streamExport, type ExportPlan,
} from './exports.js';
import {confirmSalesEntry, editSalesEntry} from './sales-import.js';
import {
  createSpreadsheetTemplate, parseSpreadsheet, SPREADSHEET_MAX_FILE_BYTES, SPREADSHEET_UPLOAD_BODY_LIMIT,
} from './spreadsheet.js';

function endpoint(id: OperationId) {
  for (const [path, methods] of Object.entries(openapiDocument.paths)) {
    for (const [method, definition] of Object.entries(methods)) {
      if ((definition as {operationId?: string}).operationId !== id) continue;
      if (method !== 'get' && method !== 'post' && method !== 'patch') {
        throw new Error(`Unsupported spreadsheet HTTP method: ${method}`);
      }
      return {url: `/api/v1${path.replace(/\{([^}]+)\}/g, ':$1')}`, method: method.toUpperCase() as 'GET' | 'POST' | 'PATCH'};
    }
  }
  throw new Error(`Missing spreadsheet operation: ${id}`);
}

function requestInput<O extends OperationId>(id: O, request: FastifyRequest, write = false): OperationRequest<O> {
  if (id === 'previewTransferImport' && request.body && typeof request.body === 'object'
    && 'contentBase64' in request.body && typeof request.body.contentBase64 === 'string'
    && request.body.contentBase64.length > Math.ceil(SPREADSHEET_MAX_FILE_BYTES / 3) * 4) {
    throw oversizedUpload();
  }
  const query = {...(request.query as Record<string, unknown> | undefined)};
  if (typeof query.limit === 'string' && /^[0-9]+$/.test(query.limit)) query.limit = Number(query.limit);
  if (query.inStockOnly === 'true' || query.inStockOnly === 'false') query.inStockOnly = query.inStockOnly === 'true';
  if (query.includeInactive === 'true') query.includeInactive = true;
  if (query.includeInactive === 'false') query.includeInactive = false;
  const headers = write ? {
    'X-CSRF-Token': request.headers['x-csrf-token'],
    'Idempotency-Key': request.headers['idempotency-key'],
  } : {};
  return parseOperationRequest(id, {
    path: request.params ?? {}, query, headers,
    ...(request.body === undefined ? {} : {body: request.body}),
  });
}

function oversizedUpload() {
  return new AppError('INVALID_REQUEST', 413, '上传文件不得超过 4 MiB');
}

const templateNames = {products: '商品导入模板', salesOrders: '销售订单导入模板', archivedBills: '留档账单导入模板'};

export function registerTransfer(app: FastifyInstance, deps: ApiDependencies, finance = financePort): void {
  function read<O extends OperationId>(id: O, work: (input: OperationRequest<O>) => Promise<unknown>) {
    app.get(endpoint(id).url, async request => {
      const actor = await deps.security.requireAdmin(request);
      return parseOperationResponse(id, 200, actor.role, await work(requestInput(id, request)));
    });
  }

  function write<O extends OperationId>(id: O, work: (
    context: OperationContext, input: OperationRequest<O>, requestId: string,
  ) => Promise<OperationResult<unknown>>) {
    const route = endpoint(id);
    app.route({
      ...route,
      ...(id === 'previewTransferImport' ? {
        bodyLimit: SPREADSHEET_UPLOAD_BODY_LIMIT,
        async onRequest(request: FastifyRequest) { await deps.security.requireAdmin(request); },
        errorHandler(error: {code?: string}, request: FastifyRequest, reply: FastifyReply) {
          const failure = publicError(error.code === 'FST_ERR_CTP_BODY_TOO_LARGE'
            ? oversizedUpload() : error, request.id);
          return reply.code(failure.status).send(failure.body);
        },
      } : {}),
      async handler(request, reply) {
        await deps.security.requireAdmin(request);
        const result = await deps.security.withOperation(request, {kind: id, routeKey: `${route.method}:${route.url}`}, async context => {
          const outcome = await work(context, requestInput(id, request, true), request.id);
          const body = parseOperationResponse(id, outcome.status, context.actor.role, outcome.body);
          return {status: outcome.status, body};
        });
        if (result.replayed) reply.header('Idempotency-Replayed', 'true');
        return reply.code(result.status).send(result.body);
      },
    });
  }

  function download<O extends OperationId>(id: O, plan: (input: OperationRequest<O>) => ExportPlan) {
    app.get(endpoint(id).url, async (request, reply) => {
      await deps.security.requireAdmin(request);
      return streamExport(deps.pool, reply, plan(requestInput(id, request)));
    });
  }

  app.get(endpoint('downloadTransferTemplate').url, async (request, reply) => {
    await deps.security.requireAdmin(request);
    const {path, query} = requestInput('downloadTransferTemplate', request);
    const {kind} = path!;
    const {format} = query!;
    const buffer = await createSpreadsheetTemplate(kind, format);
    return fileHeaders(reply, format, templateNames[kind]).send(buffer);
  });

  write('previewTransferImport', async (context, {body}) => {
    const {kind, format, fileName, contentBase64, defaultWarehouseId} = body!;
    if (!fileName.trim() || fileName.includes('\0')) throw new AppError('INVALID_REQUEST', 400, '文件名不能为空');
    if (defaultWarehouseId && kind !== 'salesOrders') {
      throw new AppError('INVALID_REQUEST', 400, '仅参与计算的订单支持选择默认仓库');
    }
    const bytes = Buffer.from(contentBase64, 'base64');
    if (bytes.length > SPREADSHEET_MAX_FILE_BYTES) throw oversizedUpload();
    if (bytes.toString('base64') !== contentBase64) {
      throw new AppError('INVALID_REQUEST', 400, '文件内容需要使用标准 Base64 编码');
    }
    const source = body!.source?.trim() ?? 'daily';
    if (!source || source.includes('\0')) throw new AppError('INVALID_REQUEST', 400, '来源不能为空');
    const fileDigest = createHash('sha256').update(bytes).digest('hex');
    const parsed = await parseSpreadsheet(kind, format, bytes);
    const batch = await precheckImport(context.client, context.actor.id, kind, parsed, {
      format, fileName, source, fileDigest, ...(defaultWarehouseId ? {defaultWarehouseId} : {}),
    });
    await appendAudit(context, {entityType: 'import_batch', entityId: batch.id, newVersion: batch.version});
    return {status: 201, body: batch};
  });
  read('listTransferImports', input => listImportBatches(deps.pool, input.query ?? {}));
  read('getTransferImport', input => getImportBatch(deps.pool, input.path!.batchId, input.query ?? {}));
  write('commitTransferImport', async (context, input, requestId) => {
    const {batch, error} = await commitImportBatch(context.client, input.path!.batchId, input.body!.version);
    await appendAudit(context, {entityType: 'import_batch', entityId: batch.id, newVersion: batch.version});
    return error ? publicError(error, requestId) : {status: 200, body: batch};
  });
  write('editTransferOrder', async (context, input) => {
    const item = await editSalesEntry(context, input.path!.batchId, input.path!.itemId, input.body!);
    return {status: 200, body: item};
  });
  write('confirmTransferOrder', async (context, input) => {
    const item = await confirmSalesEntry(context, input.path!.batchId, input.path!.itemId, input.body!.version, finance);
    return {status: 200, body: item};
  });
  read('listArchivedBills', input => listArchivedBills(deps.pool, input.query ?? {}));
  read('getArchivedBill', input => getArchivedBill(deps.pool, input.path!.id));
  download('exportProducts', input => productExport(input.query!));
  download('exportOrders', input => salesExport(input.query!));
  download('exportArchivedBills', input => archiveExport(input.query!));
}
