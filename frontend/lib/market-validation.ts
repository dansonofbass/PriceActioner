export function numeric(value: unknown): number | null {
  if (typeof value !== "number" && (typeof value !== "string" || !value.trim()))
    return null;
  const result = Number(value);
  return Number.isFinite(result) ? result : null;
}

export function timestamp(value: unknown): number {
  const result = numeric(value);
  if (result === null || !Number.isSafeInteger(result) || result < 0)
    throw new Error("Invalid provider timestamp.");
  return result;
}

export class ProviderError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
  get transient() {
    return this.status === 408 || this.status === 429 || this.status >= 500;
  }
}
