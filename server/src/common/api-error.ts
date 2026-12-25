import { HttpException } from '@nestjs/common';

/** Errors carry a stable `code`; the web app turns it into text in the reader's language. */
export class ApiError extends HttpException {
  constructor(status: number, code: string, message: string) {
    super({ statusCode: status, code, message }, status);
  }
}
