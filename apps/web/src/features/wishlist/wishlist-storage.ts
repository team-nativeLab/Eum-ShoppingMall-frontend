/** 비회원 찜을 브라우저에 보관하는 키입니다. 서버 찜 ID는 절대 이 키에 쓰지 않습니다. */
export const WISHLIST_STORAGE_KEY = 'eum.wishlist.v1';
/** 서버 한도와 같습니다. 저장값이 이보다 길면 오래된 순으로 이 개수만 읽습니다. */
export const WISHLIST_LOCAL_LIMIT = 1000;
// 형식 검증은 API 경계(encodeAdminId)가 맡습니다. 여기서는 비정상적으로 긴 값만 버립니다.
const PRODUCT_ID_MAX_LENGTH = 64;

/** 저장된 비회원 찜을 읽습니다. 문자열 상품 ID만 남기고 중복은 처음 위치만 유지합니다(오래된 순서). */
export function readLocalWishlist(): string[] {
  try {
    const storedValue: unknown = JSON.parse(
      window.localStorage.getItem(WISHLIST_STORAGE_KEY) ?? '[]',
    );
    if (!Array.isArray(storedValue)) return [];
    const productIds = storedValue.filter(
      (entry): entry is string =>
        typeof entry === 'string' && entry.length > 0 && entry.length <= PRODUCT_ID_MAX_LENGTH,
    );
    return [...new Set(productIds)].slice(0, WISHLIST_LOCAL_LIMIT);
  } catch {
    return [];
  }
}

/** 비회원 찜을 저장합니다. 저장소를 못 쓰는 환경에서도 상품 탐색은 계속할 수 있습니다. */
export function writeLocalWishlist(productIds: readonly string[]): void {
  try {
    window.localStorage.setItem(WISHLIST_STORAGE_KEY, JSON.stringify(productIds));
  } catch {
    // 비활성화된 저장소에서는 이번 방문에서만 유지됩니다.
  }
}
