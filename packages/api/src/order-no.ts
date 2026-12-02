/**
 * 주문번호로 받아들일 수 있는지 검사합니다. 상세·취소 경로와 주문 생성 응답에 쓰며,
 * "." 또는 ".."는 경로 정규화로 다른 API 경로가 되므로 거부합니다.
 * 길이와 문자 집합은 서버 계약이 확인되지 않아 검사하지 않습니다. 경로에는 encodeURIComponent로 넣습니다.
 */
export function isValidOrderNo(value: unknown): value is string {
  return typeof value === 'string' && value !== '' && value !== '.' && value !== '..';
}
