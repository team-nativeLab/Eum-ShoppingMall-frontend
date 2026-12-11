import { ApiError } from '@eum/api/errors';

export const CANCEL_UNAVAILABLE_MESSAGE = '취소 기능 준비 중입니다.';

/** 서버에 고객용 취소 API가 아직 없으면 405로 응답합니다. 그 밖의 실패(404 포함)는 일반 실패로 처리합니다. */
export function isCancelEndpointUnavailable(error: unknown): boolean {
  return error instanceof ApiError && error.status === 405;
}
