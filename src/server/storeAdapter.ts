import type { Firestore, Query } from 'firebase-admin/firestore';

export type WhereFilterOp = '==' | '!=' | '<' | '<=' | '>' | '>=';

export interface QueryFilter {
  field: string;
  op: WhereFilterOp;
  value: unknown;
}

export interface QueryOrder {
  field: string;
  direction?: 'asc' | 'desc';
}

export interface QueryOptions {
  filters?: QueryFilter[];
  orderBy?: QueryOrder[];
  limit?: number;
}

export interface StoreDbAdapter {
  getDoc<T>(collection: string, id: string): Promise<T | null>;
  setDoc<T extends Record<string, unknown>>(
    collection: string,
    id: string,
    data: T,
    options?: { merge?: boolean }
  ): Promise<void>;
  deleteDoc(collection: string, id: string): Promise<void>;
  queryDocs<T>(collection: string, options?: QueryOptions): Promise<T[]>;
  countDocs(collection: string, filters?: QueryFilter[]): Promise<number>;
  runBatch(
    ops: Array<
      | { type: 'set'; collection: string; id: string; data: Record<string, unknown>; merge?: boolean }
      | { type: 'delete'; collection: string; id: string }
    >
  ): Promise<void>;
}

function getNestedValue(obj: Record<string, unknown>, fieldPath: string): unknown {
  const parts = fieldPath.split('.');
  let current: unknown = obj;
  for (const part of parts) {
    if (current === null || typeof current !== 'object') return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}

function matchesFilter(doc: Record<string, unknown>, filter: QueryFilter): boolean {
  const actual = getNestedValue(doc, filter.field);
  switch (filter.op) {
    case '==':
      return actual === filter.value;
    case '!=':
      return actual !== filter.value;
    case '<':
      return (actual as number | string) < (filter.value as number | string);
    case '<=':
      return (actual as number | string) <= (filter.value as number | string);
    case '>':
      return (actual as number | string) > (filter.value as number | string);
    case '>=':
      return (actual as number | string) >= (filter.value as number | string);
    default:
      return false;
  }
}

export function createFirestoreDbAdapter(db: Firestore): StoreDbAdapter {
  return {
    async getDoc<T>(collection: string, id: string): Promise<T | null> {
      const snap = await db.collection(collection).doc(id).get();
      if (!snap.exists) return null;
      return snap.data() as T;
    },

    async setDoc<T extends Record<string, unknown>>(
      collection: string,
      id: string,
      data: T,
      options?: { merge?: boolean }
    ): Promise<void> {
      const ref = db.collection(collection).doc(id);
      if (options?.merge) {
        await ref.set(data, { merge: true });
      } else {
        await ref.set(data);
      }
    },

    async deleteDoc(collection: string, id: string): Promise<void> {
      await db.collection(collection).doc(id).delete();
    },

    async queryDocs<T>(collection: string, options?: QueryOptions): Promise<T[]> {
      let query: Query = db.collection(collection);
      if (options?.filters) {
        for (const f of options.filters) {
          query = query.where(f.field, f.op, f.value);
        }
      }
      if (options?.orderBy) {
        for (const o of options.orderBy) {
          query = query.orderBy(o.field, o.direction ?? 'asc');
        }
      }
      if (options?.limit && options.limit > 0) {
        query = query.limit(options.limit);
      }
      const snap = await query.get();
      return snap.docs.map((d) => d.data() as T);
    },

    async countDocs(collection: string, filters?: QueryFilter[]): Promise<number> {
      let query: Query = db.collection(collection);
      if (filters) {
        for (const f of filters) {
          query = query.where(f.field, f.op, f.value);
        }
      }
      const agg = await query.count().get();
      return agg.data().count;
    },

    async runBatch(ops): Promise<void> {
      const CHUNK = 400;
      for (let i = 0; i < ops.length; i += CHUNK) {
        const batch = db.batch();
        const slice = ops.slice(i, i + CHUNK);
        for (const op of slice) {
          const ref = db.collection(op.collection).doc(op.id);
          if (op.type === 'set') {
            batch.set(ref, op.data, op.merge ? { merge: true } : {});
          } else {
            batch.delete(ref);
          }
        }
        await batch.commit();
      }
    },
  };
}

export function createInMemoryDbAdapter(): StoreDbAdapter {
  const collections = new Map<string, Map<string, Record<string, unknown>>>();

  const ensureCol = (name: string): Map<string, Record<string, unknown>> => {
    let col = collections.get(name);
    if (!col) {
      col = new Map();
      collections.set(name, col);
    }
    return col;
  };

  const clone = <T>(val: T): T => JSON.parse(JSON.stringify(val)) as T;

  return {
    async getDoc<T>(collection: string, id: string): Promise<T | null> {
      const doc = ensureCol(collection).get(id);
      return doc ? (clone(doc) as T) : null;
    },

    async setDoc<T extends Record<string, unknown>>(
      collection: string,
      id: string,
      data: T,
      options?: { merge?: boolean }
    ): Promise<void> {
      const col = ensureCol(collection);
      if (options?.merge && col.has(id)) {
        col.set(id, { ...col.get(id)!, ...clone(data) });
      } else {
        col.set(id, clone(data));
      }
    },

    async deleteDoc(collection: string, id: string): Promise<void> {
      ensureCol(collection).delete(id);
    },

    async queryDocs<T>(collection: string, options?: QueryOptions): Promise<T[]> {
      let rows = Array.from(ensureCol(collection).values());
      if (options?.filters) {
        rows = rows.filter((row) => options.filters!.every((f) => matchesFilter(row, f)));
      }
      if (options?.orderBy && options.orderBy.length > 0) {
        rows.sort((a, b) => {
          for (const o of options.orderBy!) {
            const va = getNestedValue(a, o.field);
            const vb = getNestedValue(b, o.field);
            if (va === vb) continue;
            const dir = o.direction === 'desc' ? -1 : 1;
            return (va as number | string) > (vb as number | string) ? dir : -dir;
          }
          return 0;
        });
      }
      if (options?.limit && options.limit > 0) {
        rows = rows.slice(0, options.limit);
      }
      return rows.map((r) => clone(r) as T);
    },

    async countDocs(collection: string, filters?: QueryFilter[]): Promise<number> {
      let rows = Array.from(ensureCol(collection).values());
      if (filters) {
        rows = rows.filter((row) => filters.every((f) => matchesFilter(row, f)));
      }
      return rows.length;
    },

    async runBatch(ops): Promise<void> {
      for (const op of ops) {
        if (op.type === 'set') {
          await this.setDoc(op.collection, op.id, op.data, { merge: op.merge });
        } else {
          await this.deleteDoc(op.collection, op.id);
        }
      }
    },
  };
}
