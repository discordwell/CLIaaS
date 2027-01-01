/**
 * The database as one workspace may see it: whatever is read, changed or deleted
 * is narrowed to that workspace, and whatever is written belongs to it. A query
 * that forgets to ask for the workspace then finds nothing of anybody else.
 *
 * An id that is written into a row is looked up first: one of another workspace
 * is as good as none. It covers the query builder, for tables with a
 * `workspaceId`. Joined tables and `execute` with SQL of one's own are for the
 * caller to look after.
 */

import { and, eq, getTableColumns, isNull, or, sql, type SQL } from 'drizzle-orm';
import { getTableConfig, type PgColumn, type PgTable } from 'drizzle-orm/pg-core';
import type { AppDb } from './index';

// Drizzle's builders are typed for each query; here they are passed through as they are.
/* eslint-disable @typescript-eslint/no-explicit-any */

const workspaceOf = (table: any): PgColumn | undefined => {
  try { return (getTableColumns(table as PgTable) as Record<string, PgColumn>).workspaceId; } catch { return undefined; /* a subquery */ }
};

/** The fields of a table that hold the id of a row in another table of the same workspace. */
const references = new WeakMap<object, Map<string, { table: PgTable; id: PgColumn; workspace: PgColumn }>>();
function referencesOf(table: any) {
  let found = references.get(table);
  if (!found) {
    found = new Map();
    const fields = new Map(Object.entries(getTableColumns(table as PgTable)).map(([field, column]) => [column, field]));
    for (const key of getTableConfig(table as PgTable).foreignKeys) {
      const { columns, foreignColumns, foreignTable } = key.reference();
      const workspace = workspaceOf(foreignTable);
      if (columns.length === 1 && workspace) found.set(fields.get(columns[0])!, { table: foreignTable, id: foreignColumns[0], workspace });
    }
    references.set(table, found);
  }
  return found;
}

export function ofWorkspace<T extends Pick<AppDb, 'select'>>(db: T, workspaceId: string): T {
  const own = (table: any): SQL | undefined => {
    const c = workspaceOf(table);
    if (!c || c.notNull) return c && eq(c, workspaceId);
    // Older rows of some tables do not say whose they are. Then the row they hang on does: a message on its ticket.
    const parent = [...referencesOf(table)].find(([field]) => getTableColumns(table as PgTable)[field].notNull);
    if (!parent) return eq(c, workspaceId);
    const [field, to] = parent;
    return or(eq(c, workspaceId), and(isNull(c), sql`exists (select 1 from ${to.table} where ${to.id} = ${getTableColumns(table as PgTable)[field]} and ${own(to.table)})`));
  };
  const mine = (table: any, row: any): any => {
    if (!workspaceOf(table)) return row;
    const kept = { ...row, workspaceId };
    for (const [field, to] of referencesOf(table)) {
      if (typeof kept[field] === 'string') kept[field] = sql`(select ${to.id} from ${to.table} where ${to.id} = ${kept[field]} and ${to.workspace} = ${workspaceId})`;
    }
    return kept;
  };

  /** Narrowed from the start; what the caller asks for comes on top. */
  const narrow = (query: any, table: any): any => {
    const condition = own(table);
    if (!condition) return query;
    const where = query.where.bind(query);
    where(condition);
    query.where = (more?: SQL) => where(and(condition, more));
    return query;
  };
  const from = (builder: any): any => {
    const real = builder.from.bind(builder);
    builder.from = (table: any) => narrow(real(table), table);
    return builder;
  };

  return new Proxy(db as any, {
    get(target, name) {
      const real = target[name];
      if (typeof real !== 'function') return real;
      switch (name) {
        case 'select': case 'selectDistinct': case 'selectDistinctOn':
          return (...args: any[]) => from(real.apply(target, args));
        case 'delete':
          return (table: any) => narrow(real.call(target, table), table);
        case 'update':
          return (table: any) => {
            const builder = real.call(target, table);
            const set = builder.set.bind(builder);
            builder.set = (values: any) => narrow(set(mine(table, values)), table);
            return builder;
          };
        case 'insert':
          return (table: any) => {
            const builder = real.call(target, table);
            const values = builder.values.bind(builder);
            builder.values = (rows: any) => {
              const query = values(Array.isArray(rows) ? rows.map((r) => mine(table, r)) : mine(table, rows));
              const upsert = query.onConflictDoUpdate.bind(query);
              // The id may be taken by a row of another workspace: that one stays as it is.
              query.onConflictDoUpdate = ({ where, setWhere, set, ...config }: any) => upsert({ ...config, set: mine(table, set), setWhere: and(own(table), setWhere ?? where) });
              return query;
            };
            return builder;
          };
        case 'transaction':
          return (run: (tx: any) => Promise<unknown>, config?: any) => real.call(target, (tx: any) => run(ofWorkspace(tx, workspaceId)), config);
        default:
          return real.bind(target);
      }
    },
  }) as T;
}
