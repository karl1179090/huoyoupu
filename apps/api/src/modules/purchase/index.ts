import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  openapiDocument,
  parseOperationRequest,
  parseOperationResponse,
  type OperationId,
  type OperationRequest,
} from '@huoyoupu/contracts';
import { withTransaction } from '@huoyoupu/database';
import type { PoolClient } from 'pg';
import type { ApiDependencies, OperationContext } from '../../lib/security.js';
import { appendAudit } from '../../lib/audit.js';
import { AppError } from '../../lib/errors.js';
import { getSupplier, saveSupplier, list, quote } from './suppliers.js';
import { getPurchase, getReturn, createPurchase, copyPurchase, confirm, returnGoods } from './documents.js';
import { readLedger, createStatement, listStatements } from './ledger.js';
import { pay, refund, reverse, offset, recordSupplierOpeningItems } from './settlements.js';

type Result = { id: string; version?: number };
function route(id: OperationId) {
  for (const [path, item] of Object.entries(openapiDocument.paths))
    for (const [method, raw] of Object.entries(item)) {
      const op = raw as { operationId?: string };
      if (op.operationId === id)
        return {
          url: '/api/v1' + path.replace(/\{([^}]+)\}/g, ':$1'),
          method: method.toUpperCase() as 'GET' | 'POST' | 'PATCH',
        };
    }
  throw new Error('Missing purchase operation ' + id);
}
function parse<O extends OperationId>(id: O, request: FastifyRequest) {
  const query = { ...(request.query as Record<string, unknown>) };
  if (typeof query.limit === 'string' && /^[1-9][0-9]*$/.test(query.limit)) query.limit = Number(query.limit);
  if (query.active === 'true' || query.active === 'false') query.active = query.active === 'true';
  const headers =
    request.method === 'GET'
      ? {}
      : { 'X-CSRF-Token': request.headers['x-csrf-token'], 'Idempotency-Key': request.headers['idempotency-key'] };
  return parseOperationRequest(id, {
    query,
    path: request.params ?? {},
    headers,
    ...(request.body === undefined ? {} : { body: request.body }),
  });
}
export function registerPurchase(app: FastifyInstance, { pool, security }: ApiDependencies): void {
  function read<O extends OperationId>(id: O, run: (client: PoolClient, r: OperationRequest<O>) => Promise<unknown>) {
    app.get(route(id).url, async (request) => {
      const actor = await security.requireAdmin(request);
      const input = parse(id, request);
      return withTransaction(pool, async (client) => {
        await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
        return parseOperationResponse(id, 200, actor.role, await run(client, input));
      });
    });
  }
  function write<O extends OperationId>(id: O, run: (ctx: OperationContext, r: OperationRequest<O>) => Promise<Result>) {
    const { url, method } = route(id),
      status = method === 'PATCH' ? 200 : 201;
    app.route({
      url,
      method,
      handler: async (request, reply) => {
        await security.requireAdmin(request);
        const result = await security.withOperation(request, { kind: id, routeKey: method + ':' + url }, async (ctx) => {
          try {
            const dto = await run(ctx, parse(id, request));
            await appendAudit(ctx, {
              entityType: id,
              entityId: dto.id,
              ...(dto.version ? { newVersion: dto.version } : {}),
              after: dto,
            });
            return { status, body: parseOperationResponse(id, status, ctx.actor.role, dto) };
          } catch (e) {
            if (e instanceof RangeError) throw new AppError('INVALID_QUANTITY', 422, '数量或金额超过可表示范围');
            throw e;
          }
        });
        if (result.replayed) reply.header('Idempotency-Replayed', 'true');
        return reply.code(result.status).send(result.body);
      },
    });
  }
  read('listSuppliers', (c, r) => list(c, 'suppliers', r.query ?? {}));
  read('getSupplier', (c, r) => getSupplier(c, r.path!.supplierId));
  read('getPurchaseQuote', (c, r) => quote(c, r.path!.supplierId, r.query!.productId, r.query!.unitId));
  read('listPurchases', (c, r) => list(c, 'purchases', r.query ?? {}));
  read('getPurchase', (c, r) => getPurchase(c, r.path!.purchaseId));
  read('getPurchaseReturn', (c, r) => getReturn(c, r.path!.returnId));
  read('listPurchaseReturns', (c, r) => list(c, 'purchase_returns', r.query ?? {}));
  read('getSupplierBalance', async (c, r) => (await readLedger(c, r.path!.supplierId)).balance);
  read('getSupplierLedger', (c, r) => readLedger(c, r.path!.supplierId));
  read('getSupplierUnpaid', (c, r) => readLedger(c, r.path!.supplierId, true));
  read('listSupplierStatements', (c, r) => listStatements(c, r.path!.supplierId, r.query?.month));
  write('createSupplier', (ctx, r) => saveSupplier(ctx.client, r.body!));
  write('updateSupplier', (ctx, r) => saveSupplier(ctx.client, r.body!, r.path!.supplierId));
  write('createPurchase', (ctx, r) => createPurchase(ctx, r.body!));
  write('updatePurchase', (ctx, r) =>
    createPurchase(ctx, r.body!, { id: r.path!.purchaseId, expectedVersion: r.body!.expectedVersion })
  );
  write('copyPurchase', (ctx, r) => copyPurchase(ctx, r.path!.purchaseId, r.body!.expectedVersion));
  write('confirmPurchase', (ctx, r) => confirm(ctx, r.path!.purchaseId, r.body!));
  write('createPurchaseReturn', (ctx, r) => returnGoods(ctx, r.body!));
  write('returnPurchase', (ctx, r) => returnGoods(ctx, r.body!, r.path!.purchaseId));
  write('recordSupplierOpening', async (ctx, r) => {
    await recordSupplierOpeningItems(ctx.client, ctx.operationId, r.path!.supplierId, r.body!, r.body!.expectedVersion);
    return (await readLedger(ctx.client, r.path!.supplierId)).balance;
  });
  write('recordSupplierPayment', (ctx, r) => pay(ctx, r.path!.supplierId, r.body!));
  write('recordSupplierRefund', (ctx, r) => refund(ctx, r.path!.supplierId, r.body!));
  write('applySupplierBalance', (ctx, r) => offset(ctx, r.path!.supplierId, r.body!));
  write('reverseSupplierCash', (ctx, r) => reverse(ctx, r.path!.supplierId, r.path!.entryId, r.body!));
  write('createSupplierStatement', (ctx, r) => createStatement(ctx, r.path!.supplierId, r.body!));
}
