import { ApiError } from '@eum/api/errors';

/** API 오류의 내부 응답 메시지나 문의 본문을 운영 UI에 그대로 노출하지 않습니다. */
export function getAdminMutationErrorMessage(
  error: unknown,
  subject: string,
  action: string,
): string {
  if (error instanceof ApiError) {
    if (error.serverCode === 'LEGAL_DOCUMENT_LOCKED') {
      return '시행 중이거나 공개된 정책 문서는 잠겨 있어 수정할 수 없습니다.';
    }
    if (error.status === 409) {
      return `다른 요청에서 ${subject}이 변경되어 ${action}하지 못했습니다. 목록을 새로고침한 뒤 다시 시도해 주세요.`;
    }
    if (error.status === 404 || error.code === 'NOT_FOUND') {
      return `${subject}을(를) 찾을 수 없어 ${action}하지 못했습니다. 최신 목록을 확인해 주세요.`;
    }
    if (error.status === 401 || error.status === 403) {
      return `관리자 인증이 확인되지 않아 ${subject}을(를) ${action}할 수 없습니다.`;
    }
    if (error.status === 400 || error.code === 'VALIDATION') {
      return `입력한 ${subject} 정보를 확인해 주세요.`;
    }
  }
  return `${subject} ${action}에 실패했습니다. 잠시 후 목록을 새로고침하고 다시 시도해 주세요.`;
}
