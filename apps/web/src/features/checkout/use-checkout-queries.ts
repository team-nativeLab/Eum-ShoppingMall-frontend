'use client';

import { queryKeys } from '@eum/api/query-keys';
import { useQuery } from '@tanstack/react-query';
import { useMemberSession } from '@/features/auth/member-session';
import { getShopApi } from '@/lib/shop-api';
import type { OrderPreviewInput } from '@eum/api/types';
import type { Coupon } from '@eum/api/types';
import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';

export function useCheckoutOptionsQuery() {
  return useQuery({
    queryKey: queryKeys.checkout.options,
    queryFn: async ({ signal }) => (await getShopApi()).checkout.getOptions({ signal }),
  });
}

export function useAddressesQuery() {
  const { member, status } = useMemberSession();
  return useQuery({
    queryKey: queryKeys.addresses.byMember(member?.id ?? 'anonymous'),
    queryFn: async ({ signal }) => (await getShopApi()).addresses.list({ signal }),
    enabled: status === 'ready' && Boolean(member),
  });
}

export function useCouponsQuery() {
  const { member, status } = useMemberSession();
  const memberId = member?.id;
  return useQuery({
    queryKey: queryKeys.coupons.byMember(memberId ?? 'anonymous'),
    queryFn: async ({ signal }): Promise<Coupon[]> => {
      const api = await getShopApi();
      const coupons = await api.coupons.listCheckoutAvailable({ signal });
      return coupons.map((coupon) => ({
        id: String(coupon.id),
        name: coupon.name,
        discountType: coupon.discountType === 'AMOUNT' ? ('amount' as const) : ('rate' as const),
        discountValue: coupon.discountValue,
        maxDiscountAmount: coupon.maxDiscountAmount ?? undefined,
        minOrderAmount: coupon.minOrderAmount,
        expiresAt: coupon.expiresAt,
        isUsed: false,
        couponType: coupon.couponType,
        targetType: coupon.targetType,
        memberTarget: coupon.memberTarget,
        productIds: coupon.productIds,
        categoryIds: coupon.categoryIds,
      }));
    },
    enabled: status === 'ready' && Boolean(memberId),
    placeholderData: status === 'ready' && !memberId ? [] : undefined,
  });
}

export function useOrderPreviewQuery(input: OrderPreviewInput, enabled: boolean) {
  const { member, status } = useMemberSession();
  const memberId = member?.id;
  const queryClient = useQueryClient();
  const previousMemberIdRef = useRef<string | null>(memberId ?? null);
  useEffect(() => {
    if (status === 'loading') return;
    const previousMemberId = previousMemberIdRef.current;
    if (previousMemberId && previousMemberId !== memberId) {
      const previousPreviewKey = ['checkout', 'preview', previousMemberId] as const;
      void queryClient.cancelQueries({ queryKey: previousPreviewKey }).finally(() => {
        queryClient.removeQueries({ queryKey: previousPreviewKey });
      });
    }
    previousMemberIdRef.current = memberId ?? null;
  }, [memberId, queryClient, status]);
  return useQuery({
    queryKey: ['checkout', 'preview', memberId ?? 'anonymous', input] as const,
    enabled: enabled && status === 'ready' && Boolean(memberId) && input.items.length > 0,
    queryFn: async ({ signal }) => (await getShopApi()).checkout.preview(input, { signal }),
    staleTime: 0,
  });
}

export function useRemoteAreaQuery(zipCode: string, enabled: boolean) {
  const { member, status } = useMemberSession();
  const sessionZipCode = status === 'ready' && member ? zipCode : '';
  return useQuery({
    queryKey: ['shipping-policy', 'remote-area', sessionZipCode] as const,
    enabled: enabled && Boolean(member) && status === 'ready' && /^\d{5}$/.test(sessionZipCode),
    queryFn: async ({ signal }) =>
      (await getShopApi()).shippingPolicy!.getRemoteArea(sessionZipCode, { signal }),
    staleTime: 60_000,
  });
}
