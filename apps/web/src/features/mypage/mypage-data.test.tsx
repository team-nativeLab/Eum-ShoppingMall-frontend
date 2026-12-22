import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ApiError } from '@eum/api/errors';
import { queryKeys } from '@eum/api/query-keys';
import { renderHook, waitFor } from '@testing-library/react';
import type { ApiProductDetail } from '@eum/api/types';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getCollectionProductIds, useMyPageData } from './mypage-data';

const apiMocks = vi.hoisted(() => ({
  getShopApi: vi.fn(),
  currentMember: vi.fn(),
  membersList: vi.fn(),
  ordersList: vi.fn(),
  claimsList: vi.fn(),
  couponsList: vi.fn(),
  pointsList: vi.fn(),
  listBuyerPoints: vi.fn(),
  addressesList: vi.fn(),
  productDetailById: vi.fn(),
  listBuyerSummaries: vi.fn(),
}));
const apiModeMock = vi.hoisted(() => ({ mode: 'mock' as 'mock' | 'real' }));

vi.mock('@/lib/shop-api', () => ({
  getShopApi: apiMocks.getShopApi,
}));
vi.mock('@/lib/api-config', () => ({
  getWebApiConfig: () => ({ mode: apiModeMock.mode }),
}));

function createWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0 } },
  });
  function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  }
  return { Wrapper, queryClient };
}

describe('useMyPageData', () => {
  beforeEach(() => {
    Object.values(apiMocks).forEach((mock) => mock.mockReset());
    apiModeMock.mode = 'mock';
    apiMocks.membersList.mockResolvedValue([
      { id: 'member-a', name: '목 회원', email: 'member@example.com', pointBalance: 0 },
    ]);
    apiMocks.currentMember.mockResolvedValue({
      id: 'member-a',
      name: '목 회원',
      email: 'member@example.com',
      pointBalance: 0,
    });
    apiMocks.ordersList.mockResolvedValue([]);
    apiMocks.listBuyerSummaries.mockResolvedValue({
      items: [],
      page: 0,
      pageSize: 20,
      totalCount: 0,
    });
    apiMocks.claimsList.mockResolvedValue([]);
    apiMocks.couponsList.mockResolvedValue([]);
    apiMocks.pointsList.mockResolvedValue([]);
    apiMocks.listBuyerPoints.mockResolvedValue({ items: [], page: 0, pageSize: 20, totalCount: 0 });
    apiMocks.addressesList.mockResolvedValue([]);
    apiMocks.productDetailById.mockResolvedValue({ id: 'product-a', name: '목 상품' });
    apiMocks.getShopApi.mockResolvedValue({
      members: { getCurrent: apiMocks.currentMember, list: apiMocks.membersList },
      orders: {
        listByMember: apiMocks.ordersList,
        listBuyerSummaries: apiMocks.listBuyerSummaries,
      },
      claims: { listByMember: apiMocks.claimsList },
      coupons: {
        list: apiMocks.couponsList,
        historyList: apiMocks.couponsList,
        availableList: vi.fn().mockResolvedValue([]),
      },
      points: { list: apiMocks.pointsList, listBuyerPage: apiMocks.listBuyerPoints },
      addresses: { list: apiMocks.addressesList },
      products: { getDetailById: apiMocks.productDetailById },
    });
  });

  it('looks up only product IDs from the active collection section', () => {
    const wishlistIds = ['wish-a', 'wish-b'];
    const recentIds = ['recent-a'];

    expect(getCollectionProductIds('wishlist', wishlistIds, recentIds)).toEqual(wishlistIds);
    expect(getCollectionProductIds('recent', wishlistIds, recentIds)).toEqual(recentIds);
    expect(getCollectionProductIds('orders', wishlistIds, recentIds)).toEqual([]);
  });

  it('collection routes skip member and unrelated API requests', async () => {
    const { Wrapper } = createWrapper();
    const { result } = renderHook(() => useMyPageData(['product-a'], 'wishlist', 'member-a'), {
      wrapper: Wrapper,
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(result.current.data?.member).toBeNull();
    expect(result.current.data?.products).toEqual([{ id: 'product-a', name: '목 상품' }]);
    expect(apiMocks.membersList).not.toHaveBeenCalled();
    expect(apiMocks.ordersList).not.toHaveBeenCalled();
    expect(apiMocks.productDetailById).toHaveBeenCalledWith('product-a', expect.anything());
  });

  it('a failed product lookup remains visible and can be retried from its warning', async () => {
    apiMocks.productDetailById
      .mockRejectedValueOnce(new Error('상품 API 실패'))
      .mockResolvedValueOnce({ id: 'product-b', name: '목 상품 B' });

    const { Wrapper } = createWrapper();
    const { result } = renderHook(
      () => useMyPageData(['product-a', 'product-b'], 'recent', 'member-a'),
      {
        wrapper: Wrapper,
      },
    );
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(result.current.data?.products).toEqual([{ id: 'product-b', name: '목 상품 B' }]);
    expect(result.current.data?.unavailableProductIds).toEqual(['product-a']);
    expect(result.current.data?.loadWarnings).toContain(
      '일부 상품 정보를 불러오지 못했습니다. 다시 시도하거나 해당 항목을 목록에서 삭제할 수 있습니다.',
    );
  });

  it('confirms a 404 with one re-query before marking the product as a prune candidate', async () => {
    const calls = new Map<string, number>();
    apiMocks.productDetailById.mockImplementation(async (productId: string) => {
      const count = (calls.get(productId) ?? 0) + 1;
      calls.set(productId, count);
      if (productId === 'product-deleted') {
        throw new ApiError('NOT_FOUND', '상품 없음', { status: 404 });
      }
      if (productId === 'product-flaky' && count === 1) {
        throw new ApiError('NOT_FOUND', '일시 404', { status: 404 });
      }
      if (productId === 'product-down') throw new ApiError('HTTP', '서버 오류', { status: 500 });
      return { id: productId, name: `목 ${productId}` };
    });

    const { Wrapper } = createWrapper();
    const { result } = renderHook(
      () =>
        useMyPageData(['product-deleted', 'product-down', 'product-flaky'], 'recent', 'member-a'),
      { wrapper: Wrapper },
    );
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    // 404가 두 번 이어진 상품만 삭제 후보입니다. 재조회에서 성공하면 정상 상품입니다.
    expect(calls.get('product-deleted')).toBe(2);
    expect(calls.get('product-flaky')).toBe(2);
    expect(result.current.data?.deletedProductIds).toEqual(['product-deleted']);
    expect(result.current.data?.unavailableProductIds).toEqual(['product-down']);
    expect(result.current.data?.products).toEqual([
      { id: 'product-flaky', name: '목 product-flaky' },
    ]);
  });

  it('a relevant buyer-order endpoint failure reaches the query error state', async () => {
    apiMocks.listBuyerSummaries.mockRejectedValue(new Error('주문 API 일시 오류'));

    const { Wrapper } = createWrapper();
    const { result } = renderHook(() => useMyPageData([], 'orders', 'member-a'), {
      wrapper: Wrapper,
    });
    await waitFor(() => expect(result.current.isError).toBe(true));

    expect(apiMocks.currentMember).toHaveBeenCalledOnce();
    expect(apiMocks.listBuyerSummaries).toHaveBeenCalledOnce();
    expect(apiMocks.ordersList).not.toHaveBeenCalled();
    expect(apiMocks.claimsList).not.toHaveBeenCalled();
    expect(apiMocks.couponsList).not.toHaveBeenCalled();
    expect(apiMocks.pointsList).not.toHaveBeenCalled();
    expect(apiMocks.addressesList).not.toHaveBeenCalled();
    expect(apiMocks.productDetailById).not.toHaveBeenCalled();
  });

  it('maps real detail SKU fields for a collection product without changing mock Product shape', async () => {
    const apiProductDetail: ApiProductDetail = {
      kind: 'api-detail',
      id: 'product-api',
      name: '실제 상품',
      brand: null,
      categoryId: null,
      price: 12000,
      listPrice: null,
      priceVisible: true,
      stockStatus: 'inStock',
      thumbnailUrl: null,
      summary: null,
      detailDescription: '',
      detailDescriptionFormat: 'plain',
      modelName: null,
      images: [],
      skus: [{ id: 'sku-large', optionName: '대형', price: 14500, soldOut: false }],
      specifications: [],
      certifications: [],
      countryOfOrigin: null,
      shippingEstimate: null,
      rating: null,
      reviewCount: 0,
      isFeatured: false,
      todayDeal: false,
      shippingFeeType: 'DEFAULT',
      shippingFee: null,
      freeShippingThreshold: null,
    };
    apiMocks.productDetailById.mockResolvedValue(apiProductDetail);

    const { Wrapper } = createWrapper();
    const { result } = renderHook(() => useMyPageData(['product-api'], 'wishlist', 'member-a'), {
      wrapper: Wrapper,
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(result.current.data?.products).toMatchObject([
      {
        id: 'product-api',
        price: 12000,
        options: [],
        skus: [{ id: 'sku-large', optionLabels: [], priceDelta: 2500, isAvailable: true }],
      },
    ]);
    expect(result.current.data?.unavailableProductIds).toEqual([]);
  });

  it('marks a real collection product with no SKUs unavailable instead of returning a purchasable product', async () => {
    apiMocks.productDetailById.mockResolvedValue({
      kind: 'api-detail',
      id: 'product-no-skus',
      name: '판매 옵션 없는 상품',
      brand: null,
      categoryId: null,
      price: 12000,
      listPrice: null,
      priceVisible: true,
      stockStatus: 'inStock',
      thumbnailUrl: null,
      summary: null,
      detailDescription: '',
      detailDescriptionFormat: 'plain',
      modelName: null,
      images: [],
      skus: [],
      specifications: [],
      certifications: [],
      countryOfOrigin: null,
      shippingEstimate: null,
      rating: null,
      reviewCount: 0,
      isFeatured: false,
      todayDeal: false,
      shippingFeeType: 'DEFAULT',
      shippingFee: null,
      freeShippingThreshold: null,
    } satisfies ApiProductDetail);

    const { Wrapper } = createWrapper();
    const { result } = renderHook(
      () => useMyPageData(['product-no-skus'], 'wishlist', 'member-a'),
      {
        wrapper: Wrapper,
      },
    );
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(result.current.data?.products).toEqual([]);
    expect(result.current.data?.unavailableProductIds).toEqual(['product-no-skus']);
  });

  it('keeps buyer orders page based so the screen can request later pages on demand', async () => {
    apiModeMock.mode = 'real';
    const buyerOrders = {
      items: [
        {
          orderNo: 'ORD-001',
          status: 'PAID' as const,
          orderName: '안전모 외 1건',
          totalAmount: 10000,
          createdAt: '2026-11-30T09:00:00',
          cancellable: true,
        },
      ],
      page: 0,
      pageSize: 20,
      totalCount: 21,
    };
    apiMocks.listBuyerSummaries.mockResolvedValue(buyerOrders);
    apiMocks.getShopApi.mockResolvedValue({
      members: { getCurrent: apiMocks.currentMember },
      orders: { listBuyerSummaries: apiMocks.listBuyerSummaries },
    });

    const { Wrapper } = createWrapper();
    const { result } = renderHook(() => useMyPageData([], 'orders', 'member-a'), {
      wrapper: Wrapper,
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(result.current.data?.buyerOrders).toEqual(buyerOrders);
    expect(apiMocks.listBuyerSummaries).toHaveBeenCalledWith(
      0,
      expect.objectContaining({ signal: expect.anything() }),
    );
  });

  it('keeps the real order API unavailable guard when the optional method is missing', async () => {
    apiModeMock.mode = 'real';
    apiMocks.getShopApi.mockResolvedValue({
      members: { getCurrent: apiMocks.currentMember },
      orders: {},
    });

    const { Wrapper } = createWrapper();
    const { result } = renderHook(() => useMyPageData([], 'orders', 'member-a'), {
      wrapper: Wrapper,
    });
    await waitFor(() => expect(result.current.isError).toBe(true));

    expect(result.current.error).toEqual(new Error('실제 주문 목록 API를 사용할 수 없습니다.'));
  });

  it('does not fetch order history when the detail route has no order number', async () => {
    apiModeMock.mode = 'real';
    apiMocks.ordersList.mockResolvedValue([{ id: 'legacy-order' }]);
    apiMocks.listBuyerSummaries.mockResolvedValue({
      items: [],
      page: 0,
      pageSize: 20,
      totalCount: 0,
    });
    apiMocks.getShopApi.mockResolvedValue({
      members: { getCurrent: apiMocks.currentMember },
      orders: {
        listByMember: apiMocks.ordersList,
        listBuyerSummaries: apiMocks.listBuyerSummaries,
      },
    });

    const { Wrapper } = createWrapper();
    const { result } = renderHook(() => useMyPageData([], 'order-detail', 'member-a'), {
      wrapper: Wrapper,
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(result.current.data?.orders).toEqual([]);
    expect(result.current.data?.buyerOrders).toBeUndefined();
    expect(apiMocks.ordersList).not.toHaveBeenCalled();
    expect(apiMocks.listBuyerSummaries).not.toHaveBeenCalled();
  });

  it('loads supported point history even when the member profile omits the balance', async () => {
    const points = [
      {
        id: 'point-1',
        description: '주문 적립',
        amount: 100,
        occurredAt: '2026-12-01T00:00:00.000Z',
        expiresAt: null,
      },
    ];
    apiMocks.listBuyerPoints.mockResolvedValue({
      items: points,
      page: 0,
      pageSize: 20,
      totalCount: 1,
    });
    apiMocks.currentMember.mockResolvedValue({
      id: 'real-member',
      name: '실제 회원',
      email: 'real@example.test',
      phone: null,
    });
    const { Wrapper } = createWrapper();
    const { result } = renderHook(() => useMyPageData([], 'points', 'real-member'), {
      wrapper: Wrapper,
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(result.current.data?.member?.pointBalance).toBeUndefined();
    expect(result.current.data?.points).toEqual([
      {
        id: 'point-1',
        description: '주문 적립',
        amount: 100,
        occurredAt: '2026-12-01T00:00:00.000Z',
        expiresAt: null,
      },
    ]);
    expect(apiMocks.listBuyerPoints).toHaveBeenCalledOnce();
  });

  it('stores member-owned screens in member-specific cache entries', async () => {
    apiMocks.membersList.mockResolvedValue([
      { id: 'member-a', name: '회원 A', email: 'a@example.com', pointBalance: 0 },
      { id: 'member-b', name: '회원 B', email: 'b@example.com', pointBalance: 0 },
    ]);
    const { Wrapper, queryClient } = createWrapper();
    const { result, rerender } = renderHook(
      ({ memberId }: { memberId: string }) => useMyPageData([], 'addresses', memberId),
      { initialProps: { memberId: 'member-a' }, wrapper: Wrapper },
    );
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    rerender({ memberId: 'member-b' });
    await waitFor(() =>
      expect(
        queryClient.getQueryData([...queryKeys.myPage.byMember('member-b'), 'addresses', []]),
      ).toBeDefined(),
    );

    expect(
      queryClient.getQueryData([...queryKeys.myPage.byMember('member-a'), 'addresses', []]),
    ).toBeDefined();
    expect(apiMocks.addressesList).toHaveBeenCalledTimes(2);
  });

  it('does not fetch member-owned data without a session member ID', () => {
    const { Wrapper } = createWrapper();
    const { result } = renderHook(() => useMyPageData([], 'addresses', null), {
      wrapper: Wrapper,
    });

    expect(result.current.isPending).toBe(true);
    expect(apiMocks.membersList).not.toHaveBeenCalled();
    expect(apiMocks.addressesList).not.toHaveBeenCalled();
  });
});
