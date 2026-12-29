import type { FastifyInstance } from 'fastify';
import { withTransaction } from '@huoyoupu/database';
import { parseOperationRequest, parseOperationResponse } from '@huoyoupu/contracts';
import type { ApiDependencies } from '../../lib/security.js';
import { copyInput, document, listDocuments, reviewLine } from './documents.js';
import { authorizeJob, createJob, listJobs, preview, setStatus } from './printing.js';

export function registerLegacy(app: FastifyInstance, { pool, security }: ApiDependencies) {
  const base = '/api/v1/legacy-documents',
    path = base + '/:legacyDocumentId';
  for (const [id, url] of [
    ['listLegacyDocuments', base],
    ['getLegacyDocument', path],
    ['copyLegacyDocument', path + '/copy'],
    ['getLegacyPrintData', path + '/print-data'],
    ['listLegacyPrintJobs', path + '/print-jobs'],
  ] as const) {
    app.get(url, async (request) => {
      const actor =
        id === 'copyLegacyDocument' ? await security.requireAdmin(request) : await security.requireUser(request);
      const query = { ...(request.query as Record<string, unknown>) };
      if (typeof query.limit === 'string' && /^[1-9][0-9]*$/.test(query.limit)) query.limit = Number(query.limit);
      const params = { query, path: request.params };
      const result = await withTransaction(pool, async (client) => {
        await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
        if (id === 'listLegacyDocuments')
          return listDocuments(client, actor.role, parseOperationRequest(id, params).query);
        if (id === 'getLegacyDocument')
          return document(client, parseOperationRequest(id, params).path!.legacyDocumentId, actor.role);
        if (id === 'copyLegacyDocument')
          return copyInput(client, parseOperationRequest(id, params).path!.legacyDocumentId);
        if (id === 'getLegacyPrintData') {
          const input = parseOperationRequest(id, params);
          return preview(client, input.path!.legacyDocumentId, actor, input.query);
        }
        const input = parseOperationRequest(id, params);
        return listJobs(client, input.path!.legacyDocumentId, actor, input.query);
      });
      return parseOperationResponse(id, 200, actor.role, result);
    });
  }

  for (const [id, method, url, status] of [
    ['reviewLegacyLine', 'POST', path + '/lines/:lineId/reviews', 201],
    ['createLegacyPrintJob', 'POST', path + '/print-jobs', 201],
    ['setLegacyPrintStatus', 'PATCH', '/api/v1/legacy-print-jobs/:jobId/status', 200],
  ] as const) {
    app.route({
      url,
      method,
      handler: async (request, reply) => {
        const review = id === 'reviewLegacyLine';
        const actor = review ? await security.requireAdmin(request) : await security.requireUser(request);
        const params = {
          path: request.params,
          query: request.query,
          body: request.body,
          headers: {
            'X-CSRF-Token': request.headers['x-csrf-token'],
            'Idempotency-Key': request.headers['idempotency-key'],
          },
        };
        if (id === 'setLegacyPrintStatus') {
          await authorizeJob(pool, parseOperationRequest(id, params).path!.jobId, actor);
        }
        const result = await security.withOperation(
          request,
          { kind: id, routeKey: method + ':' + url, allowedRoles: review ? ['admin'] : ['admin', 'employee'] },
          async (context) => {
            let value;
            if (id === 'reviewLegacyLine') {
              const input = parseOperationRequest(id, params);
              value = await reviewLine(context, input.path!.legacyDocumentId, input.path!.lineId, input.body!);
            } else if (id === 'createLegacyPrintJob') {
              const input = parseOperationRequest(id, params);
              value = await createJob(context, input.path!.legacyDocumentId, input.body!);
            } else {
              const input = parseOperationRequest(id, params);
              value = await setStatus(context, input.path!.jobId, input.body!);
            }
            return { status, body: parseOperationResponse(id, status, context.actor.role, value) };
          }
        );
        if (result.replayed) reply.header('Idempotency-Replayed', 'true');
        return reply.code(result.status).send(result.body);
      },
    });
  }
}
