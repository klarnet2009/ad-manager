import type { ErrorCode } from '../types/api';

const CODE_BY_STATUS: Record<number, ErrorCode> = {
  400: 'invalid',
  401: 'unauthorized',
  403: 'forbidden',
  404: 'not_found',
  409: 'conflict',
  413: 'invalid',
  429: 'rate_limited',
  501: 'not_supported',
  503: 'unavailable',
};

/** The code of an error answer whose route did not name a more exact one. */
export function codeForStatus(status: number): ErrorCode {
  return CODE_BY_STATUS[status] ?? (status < 500 ? 'invalid' : 'server_error');
}
