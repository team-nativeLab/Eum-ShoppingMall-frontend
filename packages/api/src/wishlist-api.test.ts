import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMockApi } from './mock-api';
import { createRealApi } from './real-api';
import { mockProducts } from './mock/products';
import { isBuyerVisibleProduct } from './mock-api';
import { mockMembers } from './mock/members';
import { buildMockConfig } from './test-fixtures';

afterEach(() => vi.unstubAllGlobals());

const summaryResponse = {
  id: 12,
  categoryId: null,
  name: '안전모',
  brand: null,
  imageUrl: 'https://images.example.test/main.jpg',
  price: 12000,
  listPrice: 15000,
  priceVisible: true,
  rating: null,
  certifications: [],
  status: 'ON_SALE',
  soldOut: false,
  optionRequired: false,
  reviewCount: 0,
  featured: false,
  todayDeal: false,
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status });
}

function createWishlistRealApi(fetchMock: typeof fetch) {
  vi.stubGlobal('fetch', fetchMock);
  return createRealApi(buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }), {
    withAuthorization: (request) => request('Bearer member-token'),
  });
}

describe('real wishlist adapter', () => {
  it('찜 목록 페이지를 0부터 요청하고 상품 요약과 찜한 시각을 매핑합니다', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () =>
      jsonResponse({
        success: true,
        data: {
          content: [{ product: summaryResponse, wishedAt: '2026-12-01T09:00:00+09:00' }],
          page: 1,
          size: 5,
          totalElements: 6,
          totalPages: 2,
        },
      }),
    );
    const api = createWishlistRealApi(fetchMock);
    const result = await api.wishlist.list(1, 5);
    expect(result).toMatchObject({ page: 1, pageSize: 5, totalCount: 6 });
    expect(result.items[0]).toMatchObject({
      product: { id: '12', name: '안전모' },
      wishedAt: '2026-12-01T09:00:00+09:00',
    });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe('https://api.example.test/api/v1/me/wishlist?page=1&size=5');
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer member-token');
  });

  it('빈 목록을 처리하고 항목 형식 오류는 INVALID_RESPONSE입니다', async () => {
    const emptyApi = createWishlistRealApi(
      vi.fn<typeof fetch>(async () =>
        jsonResponse({
          success: true,
          data: { content: [], page: 0, size: 20, totalElements: 0, totalPages: 0 },
        }),
      ),
    );
    await expect(emptyApi.wishlist.list()).resolves.toMatchObject({ items: [], totalCount: 0 });

    const brokenApi = createWishlistRealApi(
      vi.fn<typeof fetch>(async () =>
        jsonResponse({
          success: true,
          data: {
            content: [{ product: summaryResponse, wishedAt: '날짜 아님' }],
            page: 0,
            size: 20,
            totalElements: 1,
            totalPages: 1,
          },
        }),
      ),
    );
    await expect(brokenApi.wishlist.list()).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });

  it('요청과 다른 페이지 응답은 거부합니다', async () => {
    const api = createWishlistRealApi(
      vi.fn<typeof fetch>(async () =>
        jsonResponse({
          success: true,
          data: { content: [], page: 0, size: 20, totalElements: 0, totalPages: 0 },
        }),
      ),
    );
    await expect(api.wishlist.list(2, 20)).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });

  it('product-ids는 문자열 ID로 바꾸고 중복을 제거하며 비배열·비정수는 거부합니다', async () => {
    const okApi = createWishlistRealApi(
      vi.fn<typeof fetch>(async () => jsonResponse({ success: true, data: [3, 1, 3] })),
    );
    await expect(okApi.wishlist.listProductIds()).resolves.toEqual(['3', '1']);

    const notArrayApi = createWishlistRealApi(
      vi.fn<typeof fetch>(async () => jsonResponse({ success: true, data: { ids: [] } })),
    );
    await expect(notArrayApi.wishlist.listProductIds()).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });

    const badIdApi = createWishlistRealApi(
      vi.fn<typeof fetch>(async () => jsonResponse({ success: true, data: ['x'] })),
    );
    await expect(badIdApi.wishlist.listProductIds()).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
  });

  it('add·remove는 PUT·DELETE를 보내고 data null 응답을 성공으로 처리합니다', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => jsonResponse({ success: true, data: null }));
    const api = createWishlistRealApi(fetchMock);
    await expect(api.wishlist.add('12')).resolves.toBeUndefined();
    await expect(api.wishlist.remove('12')).resolves.toBeUndefined();
    expect(fetchMock.mock.calls.map(([url, init]) => [String(url), init?.method])).toEqual([
      ['https://api.example.test/api/v1/me/wishlist/12', 'PUT'],
      ['https://api.example.test/api/v1/me/wishlist/12', 'DELETE'],
    ]);
  });

  it('비숫자 ID는 요청 전에 VALIDATION으로 거부합니다', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const api = createWishlistRealApi(fetchMock);
    await expect(api.wishlist.add('../x')).rejects.toMatchObject({ code: 'VALIDATION' });
    await expect(api.wishlist.remove('abc')).rejects.toMatchObject({ code: 'VALIDATION' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('400 한도 초과·404 상품 없음·401은 status와 serverCode를 보존합니다', async () => {
    const limitApi = createWishlistRealApi(
      vi.fn<typeof fetch>(async () =>
        jsonResponse({ success: false, code: 'WISHLIST_LIMIT_EXCEEDED', message: '초과' }, 400),
      ),
    );
    await expect(limitApi.wishlist.add('1')).rejects.toMatchObject({
      status: 400,
      serverCode: 'WISHLIST_LIMIT_EXCEEDED',
    });

    const missingApi = createWishlistRealApi(
      vi.fn<typeof fetch>(async () =>
        jsonResponse({ success: false, code: 'PRODUCT_NOT_FOUND', message: '없음' }, 404),
      ),
    );
    await expect(missingApi.wishlist.add('1')).rejects.toMatchObject({
      status: 404,
      serverCode: 'PRODUCT_NOT_FOUND',
    });

    const expiredApi = createWishlistRealApi(
      vi.fn<typeof fetch>(async () =>
        jsonResponse({ success: false, code: 'UNAUTHORIZED', message: '만료' }, 401),
      ),
    );
    await expect(expiredApi.wishlist.listProductIds()).rejects.toMatchObject({
      status: 401,
    });
  });

  it('로그인 토큰이 없으면 요청 없이 INVALID_CREDENTIALS입니다', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', fetchMock);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
      { getAuthorizationHeader: async () => null },
    );
    await expect(api.wishlist.add('1')).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('mock wishlist contract', () => {
  const visibleProducts = mockProducts.filter(isBuyerVisibleProduct);
  const hiddenProduct = mockProducts.find((product) => !isBuyerVisibleProduct(product));

  it('추가·삭제가 멱등이고 최근 찜이 먼저입니다', async () => {
    const api = createMockApi(buildMockConfig({ mockLatencyMs: 0 }));
    const [first, second] = visibleProducts;
    await api.wishlist.add(first!.id);
    await api.wishlist.add(first!.id);
    await api.wishlist.add(second!.id);
    await expect(api.wishlist.listProductIds()).resolves.toEqual([second!.id, first!.id]);
    await api.wishlist.remove(first!.id);
    await api.wishlist.remove(first!.id);
    await expect(api.wishlist.listProductIds()).resolves.toEqual([second!.id]);
    const page = await api.wishlist.list(0, 20);
    expect(page).toMatchObject({ page: 0, pageSize: 20, totalCount: 1 });
    expect(page.items[0]!.product.id).toBe(second!.id);
  });

  it('없는 상품과 숨김 상품은 PRODUCT_NOT_FOUND이고 목록에서도 제외합니다', async () => {
    const api = createMockApi(buildMockConfig({ mockLatencyMs: 0 }));
    await expect(api.wishlist.add('999999')).rejects.toMatchObject({
      status: 404,
      serverCode: 'PRODUCT_NOT_FOUND',
    });
    if (hiddenProduct)
      await expect(api.wishlist.add(hiddenProduct.id)).rejects.toMatchObject({
        serverCode: 'PRODUCT_NOT_FOUND',
      });
  });

  it('페이지는 0부터 나뉩니다', async () => {
    const api = createMockApi(buildMockConfig({ mockLatencyMs: 0 }));
    const picked = visibleProducts.slice(0, 3);
    for (const product of picked) await api.wishlist.add(product.id);
    const secondPage = await api.wishlist.list(1, 2);
    expect(secondPage.totalCount).toBe(3);
    expect(secondPage.items).toHaveLength(1);
    await expect(api.wishlist.list(-1, 2)).rejects.toMatchObject({ code: 'VALIDATION' });
  });

  it('회원마다 찜이 분리됩니다', async () => {
    let currentMemberId = 'mem-001';
    const api = createMockApi(buildMockConfig({ mockLatencyMs: 0 }), {
      getCurrentMember: async () => ({
        ...structuredClone(mockMembers[0]!),
        id: currentMemberId,
      }),
    });
    await api.wishlist.add(visibleProducts[0]!.id);
    currentMemberId = 'mem-other';
    await expect(api.wishlist.listProductIds()).resolves.toEqual([]);
    currentMemberId = 'mem-001';
    await expect(api.wishlist.listProductIds()).resolves.toEqual([visibleProducts[0]!.id]);
  });
});
