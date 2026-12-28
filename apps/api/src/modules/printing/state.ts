import type {PoolClient} from 'pg';
import type {SchemaValue} from '@huoyoupu/contracts';

type Sql = Pick<PoolClient, 'query'>;
type PrintSummary = SchemaValue<'PrintSummary'>;
export type CurrentPrintStatus = SchemaValue<'OrderPublic'>['currentRevisionPrintStatus'];

interface SummaryRow {
  print_status: PrintSummary['status'];
  confirmed_count: number;
  last_confirmed_at: Date | null;
  last_attempt_status: PrintSummary['lastAttemptStatus'];
}

/** One row per order, including orders without jobs. Arguments are internal SQL expressions only. */
export function printSummarySql(orderIdSql: string, revisionIdSql: string): string {
  return `
    SELECT CASE WHEN current_confirmed THEN 'printed'
                WHEN confirmed_count > 0 THEN 'reprint_required'
                ELSE 'unprinted' END AS status,
           confirmed_count, last_confirmed_at, last_attempt_status,
           COALESCE(NULLIF(current_attempt,'user_cancelled'),'not_requested') AS current_revision_print_status
    FROM (
      SELECT count(*) FILTER (WHERE j.status='user_confirmed')::int AS confirmed_count,
             bool_or(j.status='user_confirmed' AND j.order_revision_id=${revisionIdSql}) AS current_confirmed,
             max(confirmation.confirmed_at) AS last_confirmed_at,
             (array_agg(j.status ORDER BY j.requested_at DESC,j.id DESC))[1] AS last_attempt_status,
             (array_agg(j.status ORDER BY j.requested_at DESC,j.id DESC)
               FILTER (WHERE j.order_revision_id=${revisionIdSql}))[1] AS current_attempt
      FROM print_jobs j
      LEFT JOIN LATERAL (
        SELECT e.recorded_at AS confirmed_at FROM print_job_status_events e
        WHERE j.status='user_confirmed' AND e.job_id=j.id
          AND e.new_status='user_confirmed' AND e.old_status <> 'user_confirmed'
        ORDER BY e.recorded_at DESC LIMIT 1
      ) confirmation ON true
      WHERE j.order_id=${orderIdSql}
    ) attempts`;
}

export function printSummaryFromRow(row: SummaryRow): PrintSummary {
  return {
    status: row.print_status,
    confirmedCount: row.confirmed_count,
    lastConfirmedAt: row.last_confirmed_at?.toISOString() ?? null,
    lastAttemptStatus: row.last_attempt_status,
  };
}

/** Historical DTOs also describe printing relative to the actual current revision. */
export async function orderPrintState(sql: Sql, orderId: string, revisionId: string) {
  const {rows} = await sql.query<SummaryRow & {current_revision_print_status: CurrentPrintStatus}>(
    `SELECT ps.*, ps.status AS print_status FROM (${printSummarySql('$1', '$2')}) ps`,
    [orderId, revisionId],
  );
  const row = rows[0]!;
  return {printSummary: printSummaryFromRow(row), currentRevisionPrintStatus: row.current_revision_print_status};
}

export async function printSummary(sql: Sql, orderId: string, revisionId: string): Promise<PrintSummary> {
  return (await orderPrintState(sql, orderId, revisionId)).printSummary;
}

export async function currentRevisionPrintStatus(sql: Sql, orderId: string, revisionId: string): Promise<CurrentPrintStatus> {
  return (await orderPrintState(sql, orderId, revisionId)).currentRevisionPrintStatus;
}
