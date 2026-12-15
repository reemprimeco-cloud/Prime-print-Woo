/** The only database surface the app code uses. `pg`'s Pool and Client both satisfy it, and so can a test double. */
export interface Db {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<{ rows: T[]; rowCount: number | null }>;
}
export interface TxDb extends Db { release?: () => void }
