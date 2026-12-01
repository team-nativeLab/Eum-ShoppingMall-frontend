import { ApiConfigError } from './config';

export { ApiConfigError };

/** API 호출 실패를 화면에서 구분하기 위한 오류 */
export class ApiError extends Error {
  readonly code: ApiErrorCode;
  readonly status?: number;
  readonly serverCode?: string;
  readonly fieldErrors?: readonly { field: string; reason: string }[];

  constructor(
    code: ApiErrorCode,
    message: string,
    details: {
      status?: number;
      serverCode?: string;
      fieldErrors?: readonly { field: string; reason: string }[];
    } = {},
  ) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = details.status;
    this.serverCode = details.serverCode;
    this.fieldErrors = details.fieldErrors;
  }
}

/** 오류 종류. 화면 문구는 이 코드를 보고 고릅니다. */
export type ApiErrorCode =
  | 'NOT_FOUND'
  | 'NETWORK'
  | 'NOT_IMPLEMENTED'
  | 'INVALID_CREDENTIALS'
  | 'VALIDATION'
  | 'HTTP'
  | 'INVALID_RESPONSE';

// 다시 시도해도 결과가 같은 오류 코드
const NON_RETRYABLE_CODES: ReadonlySet<ApiErrorCode> = new Set([
  'NOT_FOUND',
  'NOT_IMPLEMENTED',
  'INVALID_CREDENTIALS',
  'VALIDATION',
  'INVALID_RESPONSE',
]);

/** 다시 시도할 가치가 있는 오류인지. 설정 오류·요청 취소·확정적 실패는 false입니다. */
export function isRetryableError(error: unknown): boolean {
  if (error instanceof ApiConfigError) return false;
  if (error instanceof DOMException && error.name === 'AbortError') return false;
  if (error instanceof ApiError) {
    if (error.status !== undefined && error.status >= 400 && error.status < 500) return false;
    if (error.status !== undefined && error.status >= 500) return true;
    if (error.status !== undefined && error.status >= 200 && error.status < 300) return false;
    return !NON_RETRYABLE_CODES.has(error.code);
  }
  return true;
}

/**
 * TanStack Query retry 옵션용 함수. 재시도 가능한 오류만 maxRetryCount번까지 다시 시도합니다.
 * 예: retry: (failureCount, error) => shouldRetryQuery(failureCount, error)
 */
export function shouldRetryQuery(failureCount: number, error: unknown, maxRetryCount = 1): boolean {
  return failureCount < maxRetryCount && isRetryableError(error);
}

/**
 * 문의 접수 입력 검증에 쓰는 공용 상수. 화면(사전 검증)과 real 구현(전송 전 검증)이 같은 기준을 씁니다.
 * 길이는 JS string length(UTF-16 code unit) 기준입니다. 서버의 글자 수 기준(코드포인트·바이트)은
 * 확인되지 않아 이 값을 바꾸지 않았습니다. 서버 기준이 확인되면 두 검증을 함께 바꿔야 합니다.
 */
export const INQUIRY_EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * 문의 접수(201) 뒤 응답을 해석하지 못한 상태. 서버에는 이미 접수됐을 수 있으므로
 * 호출 측은 페이지를 다시 열기 전까지 재제출을 막습니다.
 */
export class InquirySubmitUnconfirmedError extends ApiError {
  constructor() {
    super('INVALID_RESPONSE', '문의 접수 여부를 확인하지 못했습니다. 문의 내역을 확인해 주세요.', {
      status: 201,
    });
    this.name = 'InquirySubmitUnconfirmedError';
  }
}

/** 화면에 보여 줄 조회 실패 문구 종류 */
export type ApiFailureKind = 'config' | 'notImplemented' | 'notFound' | 'temporary';

/** 오류를 화면 문구 종류로 나누는 함수. 설정 오류는 "다시 시도" 대신 문의 안내를 보여 줍니다. */
export function getApiFailureKind(error: unknown): ApiFailureKind {
  if (error instanceof ApiConfigError) return 'config';
  if (error instanceof ApiError && error.code === 'NOT_IMPLEMENTED') return 'notImplemented';
  if (error instanceof ApiError && error.code === 'NOT_FOUND') return 'notFound';
  return 'temporary';
}
