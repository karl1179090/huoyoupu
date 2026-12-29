import { randomUUID } from 'node:crypto';
import { parseSchema, type SchemaValue } from '@huoyoupu/contracts';
import type { Pool, PoolClient } from 'pg';
import { AppError } from '../../lib/errors.js';

type Candidate = SchemaValue<'PackagingCandidate'>;
type Sql = Pick<Pool, 'query'>;

// Only an unambiguous "1 × N" is a suggestion. Approval always requires a
// specific unit, its version and the multiplier independently entered by staff.
function suggest(specification: string): number | null {
  const match = /^\s*1\s*[*xX×]\s*([1-9]\d*)\s*$/.exec(specification);
  const value = Number(match?.[1]);
  return Number.isSafeInteger(value) ? value : null;
}

export async function listPackagingCandidates(sql: Sql, productId: string, id?: string): Promise<Candidate[]> {
  const result = await sql.query(`
    SELECT c.*, CASE
      WHEN p.version<>c.product_version OR NOT p.active THEN 'stale'
      WHEN c.unit_id IS NULL THEN 'pending'
      WHEN NOT u.active OR u.version<>c.unit_version OR u.multiplier_base<>c.multiplier_base THEN 'stale'
      ELSE 'approved' END AS status
    FROM packaging_candidates c JOIN products p ON p.id=c.product_id
    LEFT JOIN product_units u ON u.id=c.unit_id
    WHERE c.product_id=$1 AND ($2::uuid IS NULL OR c.id=$2)
    ORDER BY c.source,c.specification,c.unit_name,c.product_version DESC`, [productId, id ?? null]);
  return result.rows.map(row => parseSchema('PackagingCandidate', {
    id: row.id, productId: row.product_id, productVersion: Number(row.product_version),
    source: row.source, specification: row.specification, unitName: row.unit_name, affectedRows: row.affected_rows,
    suggestedMultiplier: row.suggested_multiplier ? Number(row.suggested_multiplier) : null, unitId: row.unit_id,
    unitVersion: row.unit_version ? Number(row.unit_version) : null,
    multiplierBase: row.multiplier_base ? Number(row.multiplier_base) : null, status: row.status, version: Number(row.version),
  }));
}

async function lockProduct(client: PoolClient, productId: string): Promise<number> {
  const { rows } = await client.query('SELECT version,active FROM products WHERE id=$1 FOR UPDATE', [productId]);
  if (!rows[0]) throw new AppError('NOT_FOUND', 404, '商品不存在');
  if (!rows[0].active) throw new AppError('RELATED_RECORD_CONFLICT', 409, '停用商品不能核准包装');
  return Number(rows[0].version);
}

export async function createPackagingCandidate(client: PoolClient, productId: string, input: SchemaValue<'PackagingCandidateInput'>): Promise<Candidate> {
  if (await lockProduct(client, productId) !== input.expectedVersion) throw new AppError('VERSION_CONFLICT', 409, '商品版本已变更');
  const id = randomUUID();
  const result = await client.query(`
    INSERT INTO packaging_candidates(id,product_id,product_version,source,specification,unit_name,affected_rows,suggested_multiplier)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT DO NOTHING`,
    [id, productId, input.expectedVersion, input.source.trim(), input.specification, input.unitName.trim(), input.affectedRows, suggest(input.specification)]);
  if (!result.rowCount) throw new AppError('RELATED_RECORD_CONFLICT', 409, '该来源规格已有核对记录');
  return (await listPackagingCandidates(client, productId, id))[0]!;
}

export async function approvePackagingCandidate(client: PoolClient, productId: string, id: string, input: SchemaValue<'PackagingApproval'>): Promise<Candidate> {
  await lockProduct(client, productId);
  const [before] = await listPackagingCandidates(client, productId, id);
  if (!before) throw new AppError('NOT_FOUND', 404, '候选规格不属于该商品');
  if (before.status !== 'pending' || before.version !== input.expectedVersion) {
    throw new AppError('VERSION_CONFLICT', 409, '候选已核准或已过期，请重新核对');
  }
  const result = await client.query(`
    UPDATE packaging_candidates c SET unit_id=u.id,unit_version=u.version,multiplier_base=u.multiplier_base,version=c.version+1
    FROM product_units u WHERE c.id=$1 AND u.id=$2 AND u.product_id=c.product_id
      AND u.version=$3 AND u.multiplier_base=$4 AND u.active AND c.unit_id IS NULL AND c.version=$5`,
    [id, input.unitId, input.unitVersion, input.multiplierBase, input.expectedVersion]);
  if (!result.rowCount) throw new AppError('VERSION_CONFLICT', 409, '单位、倍率或版本不符，请先维护独立的包装单位');
  return (await listPackagingCandidates(client, productId, id))[0]!;
}
