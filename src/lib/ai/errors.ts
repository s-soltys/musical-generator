/**
 * Shared AI error types and small guards used across the AI pipeline.
 *
 * `GenerationError` carries an HTTP status so route handlers can map it to a
 * response without special-casing each AI module.
 */

export class GenerationError extends Error {
  status: number;
  details?: unknown;
  constructor(status: number, message: string, details?: unknown) {
    super(message);
    this.name = "GenerationError";
    this.status = status;
    this.details = details;
  }
}

/**
 * Resolve the first row of a query result or throw a 404 `GenerationError`.
 * Centralizes the ownership/existence cascade (`const [row] = await db...;
 * if (!row) throw 404`) that was previously repeated across AI modules.
 */
export function requireRow<T>(rows: readonly T[] | undefined | null, message: string): T {
  const [row] = rows ?? [];
  if (!row) throw new GenerationError(404, message);
  return row;
}
