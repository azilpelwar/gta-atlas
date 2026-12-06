export type ErrorCode =
  | 'VALIDATION_ERROR'
  | 'OUT_OF_COVERAGE'
  | 'REJECTED'
  | 'NOT_FOUND'
  | 'NO_LIVE_DATA'
  | 'RATE_LIMITED'
  | 'INTERNAL';

const STATUS: Record<ErrorCode, number> = {
  VALIDATION_ERROR: 400,
  OUT_OF_COVERAGE: 400,
  REJECTED: 400,
  NOT_FOUND: 404,
  NO_LIVE_DATA: 503,
  RATE_LIMITED: 429,
  INTERNAL: 500,
};

export class AppError extends Error {
  readonly statusCode: number;
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly details: unknown[] = [],
  ) {
    super(message);
    this.statusCode = STATUS[code];
  }
}

export function errorBody(code: ErrorCode, message: string, details: unknown[] = []) {
  return { error: { code, message, details } };
}
