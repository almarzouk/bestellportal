import { getTableName, sql, type Table } from 'drizzle-orm';

/**
 * Fully qualified primary key of the outer table, for correlated subqueries.
 * Drizzle renders `${table.id}` as a bare "id" in single-table selects, which
 * would bind to the subquery's own id column instead of the outer row.
 */
export function outerId(table: Table) {
  return sql`${sql.identifier(getTableName(table))}."id"`;
}
