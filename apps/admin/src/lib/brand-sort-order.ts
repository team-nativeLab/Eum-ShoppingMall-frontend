/** 브랜드 정렬 순서의 허용 범위(정수, 양 끝 포함). 등록 폼과 목록 인라인 편집이 같은 범위를 씁니다. */
export const BRAND_SORT_ORDER_MIN = 0;
export const BRAND_SORT_ORDER_MAX = 9999;

const BRAND_SORT_ORDER_ERROR_MESSAGE = `정렬 순서는 ${BRAND_SORT_ORDER_MIN}에서 ${BRAND_SORT_ORDER_MAX} 사이의 정수로 입력해 주세요.`;

export type BrandSortOrderResult = { ok: true; value: number } | { ok: false; message: string };

/**
 * 정렬 순서 입력 문자열을 검사합니다. 빈 값은 허용하지 않으므로 호출하는 쪽이 필요할 때 기본값('0')을 넘깁니다.
 * 소수·음수·지수 표기·범위 밖 값은 Number 변환 전에 걸러 0으로 바뀌지 않게 합니다.
 */
export function parseBrandSortOrder(text: string): BrandSortOrderResult {
  const trimmed = text.trim();
  if (!/^\d+$/.test(trimmed)) return { ok: false, message: BRAND_SORT_ORDER_ERROR_MESSAGE };
  const value = Number(trimmed);
  if (value < BRAND_SORT_ORDER_MIN || value > BRAND_SORT_ORDER_MAX) {
    return { ok: false, message: BRAND_SORT_ORDER_ERROR_MESSAGE };
  }
  return { ok: true, value };
}
