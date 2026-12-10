import {
  ERROR_HTTP_STATUS,
  ERROR_MESSAGES_PT_BR,
  type ErrorCode,
} from '@doomsday/shared';

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly details?: unknown;

  constructor(code: ErrorCode, message?: string, details?: unknown) {
    super(message && message.trim().length > 0 ? message : ERROR_MESSAGES_PT_BR[code]);
    this.name = 'AppError';
    this.code = code;
    this.status = ERROR_HTTP_STATUS[code];
    this.details = details;
  }
}
