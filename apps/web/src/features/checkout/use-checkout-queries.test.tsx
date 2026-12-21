import { queryKeys } from '@eum/api/query-keys';
import type {
  Address,
  Coupon,
  Member,
  MemberCheckoutCoupon,
  OrderPreview,
  OrderPreviewInput,
} from '@eum/api/types';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAddressesQuery, useCouponsQuery, useOrderPreviewQuery } from './use-checkout-queries';

const queryMocks = vi.hoisted(() => ({
  getShopApi: vi.fn(),
  useMemberSession: vi.fn(),
  listAddresses: vi.fn(),
  listCoupons: vi.fn(),
  listCheckoutAvailable: vi.fn(),
  preview: vi.fn(),
  apiMode: 'mock',
}));

vi.mock('@/lib/shop-api', () => ({ getShopApi: queryMocks.getShopApi }));
vi.mock('@/features/auth/member-session', () => ({
  useMemberSession: queryMocks.useMemberSession,
}));
vi.mock('@/lib/api-config', () => ({
  getWebApiConfig: () => ({ mode: queryMocks.apiMode }),
}));

const member: Member = {
  id: 'member-address-test',
  email: 'member@example.com',
  name: '목 회원',
  phone: '',
  joinedAt: '2026-10-01T00:00:00+09:00',
  pointBalance: 0,
};

const address: Address = {
  id: 'address-1',
  label: '기본 배송지',
  recipientName: '목 회원',
  phone: '010-0000-0000',
  postalCode: '00000',
  address1: '서울시 예시구',
  address2: '1층',
  isDefault: true,
};

function createWrapper(queryClient: QueryClient) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  };
}

beforeEach(() => {
  queryMocks.getShopApi.mockResolvedValue({
    addresses: { list: queryMocks.listAddresses },
    coupons: {
      list: queryMocks.listCoupons,
      listCheckoutAvailable: queryMocks.listCheckoutAvailable,
    },
    checkout: { preview: queryMocks.preview },
  });
  queryMocks.listAddresses.mockResolvedValue([address]);
  queryMocks.listCoupons.mockResolvedValue([]);
  queryMocks.listCheckoutAvailable.mockResolvedValue([]);
  queryMocks.preview.mockResolvedValue({
    itemAmount: 18000,
    discountAmount: 0,
    shippingFee: 3000,
    remoteAreaFee: 0,
    pointsUsed: 0,
    totalAmount: 21000,
    pointBalance: 0,
    maxUsablePoints: 0,
    couponDiscountAmount: 0,
    businessDiscountAmount: 0,
    firstPurchaseDiscountAmount: 0,
    availableCoupons: [],
    couponWithPointsAllowed: true,
    productAndOrderCouponAllowed: true,
  } satisfies OrderPreview);
  queryMocks.apiMode = 'mock';
  queryMocks.useMemberSession.mockReturnValue({ member, status: 'ready' });
});

const memberCoupon: Coupon = {
  id: 'coupon-1',
  name: '회원 쿠폰',
  discountType: 'amount',
  discountValue: 1000,
  minOrderAmount: 0,
  expiresAt: '2027-01-01T00:00:00+09:00',
  isUsed: false,
  couponType: 'ORDER',
  targetType: 'ALL',
  memberTarget: 'ALL',
  productIds: [],
  categoryIds: [],
};

describe('useAddressesQuery member cache', () => {
  it('uses the current session member in its cache key', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { result } = renderHook(() => useAddressesQuery(), {
      wrapper: createWrapper(queryClient),
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(queryClient.getQueryData(queryKeys.addresses.byMember(member.id))).toEqual([address]);
    expect(queryClient.getQueryData(queryKeys.addresses.all)).toBeUndefined();
  });

  it('does not fetch member addresses without a session member', () => {
    queryMocks.useMemberSession.mockReturnValue({ member: null, status: 'ready' });
    const { result } = renderHook(() => useAddressesQuery(), {
      wrapper: createWrapper(new QueryClient()),
    });

    expect(result.current.isPending).toBe(true);
    expect(queryMocks.listAddresses).not.toHaveBeenCalled();
  });
});

describe('useCouponsQuery member cache', () => {
  it('uses the session member key and fetches coupons for a ready member', async () => {
    queryMocks.listCheckoutAvailable.mockResolvedValue([
      {
        id: 1,
        name: memberCoupon.name,
        discountType: 'AMOUNT',
        discountValue: memberCoupon.discountValue,
        maxDiscountAmount: null,
        minOrderAmount: memberCoupon.minOrderAmount,
        expiresAt: memberCoupon.expiresAt,
        status: 'AVAILABLE',
        couponType: 'ORDER',
        targetType: 'ALL',
        memberTarget: 'ALL',
        productIds: [],
        categoryIds: [],
      } satisfies MemberCheckoutCoupon,
    ]);
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { result } = renderHook(() => useCouponsQuery(), {
      wrapper: createWrapper(queryClient),
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(queryMocks.listCheckoutAvailable).toHaveBeenCalledOnce();
    expect(queryClient.getQueryData(queryKeys.coupons.byMember(member.id))).toEqual([
      {
        id: '1',
        name: memberCoupon.name,
        discountType: 'amount',
        discountValue: memberCoupon.discountValue,
        minOrderAmount: memberCoupon.minOrderAmount,
        expiresAt: memberCoupon.expiresAt,
        isUsed: false,
        couponType: 'ORDER',
        targetType: 'ALL',
        memberTarget: 'ALL',
        productIds: [],
        categoryIds: [],
      },
    ]);
    expect(queryClient.getQueryData(queryKeys.coupons.all)).toBeUndefined();
  });

  it('real mode fetches available member coupons and preserves the numeric server ID', async () => {
    queryMocks.apiMode = 'real';
    queryMocks.listCheckoutAvailable.mockResolvedValue([
      {
        id: 42,
        name: '서버 쿠폰',
        discountType: 'AMOUNT',
        discountValue: 2000,
        maxDiscountAmount: null,
        minOrderAmount: 10000,
        expiresAt: '2027-01-01T00:00:00+09:00',
        status: 'AVAILABLE',
        couponType: 'ORDER',
        targetType: 'ALL',
        memberTarget: 'ALL',
        productIds: [],
        categoryIds: [],
      } satisfies MemberCheckoutCoupon,
    ]);
    const { result } = renderHook(() => useCouponsQuery(), {
      wrapper: createWrapper(new QueryClient({ defaultOptions: { queries: { retry: false } } })),
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(queryMocks.listCheckoutAvailable).toHaveBeenCalledOnce();
    expect(result.current.data).toEqual([
      {
        id: '42',
        name: '서버 쿠폰',
        discountType: 'amount',
        discountValue: 2000,
        minOrderAmount: 10000,
        expiresAt: '2027-01-01T00:00:00+09:00',
        isUsed: false,
        couponType: 'ORDER',
        targetType: 'ALL',
        memberTarget: 'ALL',
        productIds: [],
        categoryIds: [],
      },
    ]);
    expect(queryMocks.listCoupons).not.toHaveBeenCalled();
  });

  it('does not fetch coupons until a ready session member is available', () => {
    queryMocks.useMemberSession.mockReturnValue({ member: null, status: 'ready' });
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { result } = renderHook(() => useCouponsQuery(), {
      wrapper: createWrapper(queryClient),
    });

    expect(result.current.isSuccess).toBe(true);
    expect(result.current.data).toEqual([]);
    expect(queryMocks.listCoupons).not.toHaveBeenCalled();
    expect(queryClient.getQueryData(queryKeys.coupons.byMember('anonymous'))).toBeUndefined();
  });
});

describe('useOrderPreviewQuery', () => {
  it('uses server checkout totals and passes the query AbortSignal to ShopApi', async () => {
    const input: OrderPreviewInput = {
      items: [{ skuId: 123, quantity: 2 }],
      zipCode: '12345',
      memberCouponId: 42,
      pointsToUse: 500,
    };
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { result } = renderHook(() => useOrderPreviewQuery(input, true), {
      wrapper: createWrapper(queryClient),
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(result.current.data?.totalAmount).toBe(21000);
    expect(queryClient.getQueryData(['checkout', 'preview', member.id, input])).toEqual(
      result.current.data,
    );
    expect(queryMocks.preview).toHaveBeenCalledWith(input, {
      signal: expect.any(AbortSignal),
    });
  });

  it('does not fetch server previews without a member and clears the old member cache after switching', async () => {
    const input: OrderPreviewInput = { items: [{ skuId: 12, quantity: 1 }], pointsToUse: 0 };
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    queryMocks.useMemberSession.mockReturnValue({ member, status: 'ready' });
    const hook = renderHook(() => useOrderPreviewQuery(input, true), {
      wrapper: createWrapper(queryClient),
    });
    await waitFor(() => expect(hook.result.current.isSuccess).toBe(true));
    const oldPreviewKey = ['checkout', 'preview', member.id, input] as const;
    expect(queryClient.getQueryData(oldPreviewKey)).toBeDefined();

    const nextMember = { ...member, id: 'next-preview-member' };
    queryMocks.useMemberSession.mockReturnValue({ member: nextMember, status: 'ready' });
    hook.rerender();
    await waitFor(() => expect(queryMocks.preview).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(queryClient.getQueryData(oldPreviewKey)).toBeUndefined());

    queryMocks.useMemberSession.mockReturnValue({ member: null, status: 'ready' });
    hook.rerender();
    expect(hook.result.current.fetchStatus).toBe('idle');
    expect(queryMocks.preview).toHaveBeenCalledTimes(2);
  });
});
