import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@eum/ui/components/Button';
import { Modal } from '@eum/ui/components/Modal';
import {
  AdminError,
  AdminLoading,
  AdminNotice,
  AdminPageHeader,
} from '@/components/AdminUI';
import { getShopApi } from '@/lib/shop-api';
import type { AdminShippingPolicy } from '@eum/api/types';
import { useMutation } from '@tanstack/react-query';

export function AdminSettingsPage() {
  return <RealShippingPolicySettings />;
}

function RealShippingPolicySettings() {
  const queryClient = useQueryClient();
  const policyQuery = useQuery({
    queryKey: ['admin', 'shipping-policy'],
    queryFn: async ({ signal }) => {
      const api = await getShopApi();
      if (!api.shippingPolicy?.adminGet)
        throw new Error('실제 배송 정책 API를 사용할 수 없습니다.');
      return api.shippingPolicy.adminGet({ signal });
    },
  });
  const [draft, setDraft] = useState<AdminShippingPolicy | null>(null);
  const [message, setMessage] = useState('');
  const activeDraft = draft ?? policyQuery.data ?? null;
  const save = useMutation({
    mutationFn: async () => {
      if (!activeDraft) throw new Error('배송 정책을 불러오지 못했습니다.');
      const api = await getShopApi();
      if (!api.shippingPolicy?.saveAdmin)
        throw new Error('실제 배송 정책 API를 사용할 수 없습니다.');
      return api.shippingPolicy.saveAdmin({
        shippingFee: activeDraft.shippingFee,
        freeShippingThreshold: activeDraft.freeShippingThreshold,
        remoteAreaFeeEnabled: activeDraft.remoteAreaFeeEnabled,
        jejuExtraFee: activeDraft.jejuExtraFee,
        islandExtraFee: activeDraft.islandExtraFee,
        islandZipRanges: activeDraft.islandZipRanges,
        returnShippingFee: activeDraft.returnShippingFee,
        exchangeShippingFee: activeDraft.exchangeShippingFee,
        combineReturnShipping: activeDraft.combineReturnShipping,
      });
    },
    onSuccess: async (value) => {
      setDraft(value);
      setMessage('배송 정책을 저장했습니다. 새 주문부터 적용됩니다.');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin', 'shipping-policy'] }),
        queryClient.invalidateQueries({ queryKey: ['shipping-policy'] }),
        queryClient.invalidateQueries({ queryKey: ['checkout', 'options'] }),
      ]);
    },
    onError: (error: unknown) =>
      setMessage(error instanceof Error ? error.message : '배송 정책을 저장하지 못했습니다.'),
  });
  if (policyQuery.isPending) return <AdminLoading label="배송 정책을 불러오고 있습니다." />;
  if (policyQuery.isError || !activeDraft)
    return (
      <AdminError
        title="배송 정책을 불러오지 못했습니다"
        onRetry={() => void policyQuery.refetch()}
      />
    );
  const numeric = (key: keyof AdminShippingPolicy, label: string, nullable = false) => (
    <label key={key} className="grid gap-6 text-label-s">
      {label}
      <input
        type="number"
        min="0"
        value={activeDraft[key] === null ? '' : String(activeDraft[key])}
        onChange={(event) =>
          setDraft({
            ...activeDraft,
            [key]: nullable && event.target.value === '' ? null : Number(event.target.value),
          } as AdminShippingPolicy)
        }
        className="h-40 rounded-8 border border-line-control bg-bg px-12 text-body-s"
      />
    </label>
  );
  return (
    <section>
      <AdminPageHeader title="배송 정책" description="공통 배송비 정책을 관리합니다." />
      <AdminNotice tone="warning" className="mb-16">
        서버 계약에는 할인 설정이 없어 이 화면에서는 할인 항목을 수정할 수 없습니다. 변경한 배송비는
        새 주문에 적용됩니다.
      </AdminNotice>
      {message ? (
        <p role="status" className="mb-16 text-body-s text-info">
          {message}
        </p>
      ) : null}
      <form
        className="grid gap-16 rounded-12 border border-line bg-bg p-20 md:grid-cols-2"
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate();
        }}
      >
        {numeric('shippingFee', '기본 배송비(원)')}
        {numeric('freeShippingThreshold', '무료배송 기준 금액(원)', true)}
        {numeric('jejuExtraFee', '제주 추가 배송비(원)')}
        {numeric('islandExtraFee', '도서·산간 추가 배송비(원)')}
        {numeric('returnShippingFee', '반품 배송비(원)')}
        {numeric('exchangeShippingFee', '교환 배송비(원)')}
        <label className="grid gap-6 text-label-s md:col-span-2">
          도서·산간 우편번호 범위
          <textarea
            value={activeDraft.islandZipRanges}
            onChange={(event) => setDraft({ ...activeDraft, islandZipRanges: event.target.value })}
            className="min-h-80 rounded-8 border border-line-control bg-bg p-12 text-body-s"
          />
        </label>
        <label className="flex items-center gap-8 text-body-s">
          <input
            type="checkbox"
            checked={activeDraft.remoteAreaFeeEnabled}
            onChange={(event) =>
              setDraft({ ...activeDraft, remoteAreaFeeEnabled: event.target.checked })
            }
          />
          지역 추가 배송비 사용
        </label>
        <label className="flex items-center gap-8 text-body-s">
          <input
            type="checkbox"
            checked={activeDraft.combineReturnShipping}
            onChange={(event) =>
              setDraft({ ...activeDraft, combineReturnShipping: event.target.checked })
            }
          />
          묶음 반품은 배송비 1회 부과
        </label>
        <Button type="submit" disabled={save.isPending} className="md:col-span-2">
          {save.isPending ? '저장 중…' : '배송 정책 저장'}
        </Button>
      </form>
    </section>
  );
}
