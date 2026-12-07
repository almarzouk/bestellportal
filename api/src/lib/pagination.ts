import { z } from 'zod';

/** Einheitliche Listenparameter in allen Projekten: page, pageSize, sort, q */
export const pageQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  sort: z.string().max(40).optional(),
  q: z.string().trim().max(100).optional(),
});
export type PageQuery = z.infer<typeof pageQuery>;

export const paged = <T>(items: T[], total: number, q: { page: number; pageSize: number }) => ({
  items,
  page: q.page,
  pageSize: q.pageSize,
  total,
  totalPages: Math.max(1, Math.ceil(total / q.pageSize)),
});

export const offset = (q: { page: number; pageSize: number }) => (q.page - 1) * q.pageSize;

/** "-createdAt" -> { field: 'createdAt', dir: 'desc' } */
export function parseSort<T extends string>(sort: string | undefined, allowed: readonly T[], fallback: T) {
  const desc = sort?.startsWith('-') ?? true;
  const field = (sort?.replace(/^-/, '') ?? fallback) as T;
  return {
    field: allowed.includes(field) ? field : fallback,
    dir: (sort ? (desc ? 'desc' : 'asc') : 'desc') as 'asc' | 'desc',
  };
}
