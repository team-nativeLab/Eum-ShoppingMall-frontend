import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@eum/ui/components/Button';
import { AdminError, AdminLoading, AdminNotice, AdminPageHeader } from '@/components/AdminUI';
import { getShopApi } from '@/lib/shop-api';
import type { AdminShippingPolicy } from '@eum/api/types';

/** 숫자로 저장하는 배송비 필드. 입력 중에는 문자열 초안으로만 보관합니다. */
type ShippingNumericKey =
  | 'shippingFee'
  | 'freeShippingThreshold'
  | 'jejuExtraFee'
  | 'islandExtraFee'
  | 'returnShippingFee'
  | 'exchangeShippingFee';

interface ShippingNumericField {
  key: ShippingNumericKey;
  label: string;
  /** true이면 빈 값을 '없음(null)'으로 저장합니다. 그 밖의 빈 값은 필수 입력 오류입니다. */
  nullable: boolean;
}

const SHIPPING_NUMERIC_FIELDS: readonly ShippingNumericField[] = [
  { key: 'shippingFee', label: '기본 배송비(원)', nullable: false },
  { key: 'freeShippingThreshold', label: '무료배송 기준 금액(원)', nullable: true },
  { key: 'jejuExtraFee', label: '제주 추가 배송비(원)', nullable: false },
  { key: 'islandExtraFee', label: '도서·산간 추가 배송비(원)', nullable: false },
  { key: 'returnShippingFee', label: '반품 배송비(원)', nullable: false },
  { key: 'exchangeShippingFee', label: '교환 배송비(원)', nullable: false },
];

type ParsedShippingAmount = { ok: true; value: number | null } | { ok: false; message: string };
type ShippingAmounts = Pick<AdminShippingPolicy, ShippingNumericKey>;

/**
 * 배송비 입력 문자열을 검사합니다. 0 이상의 정수만 통과하며, 빈 값은 nullable 필드에서만 null로 바꿉니다.
 * 빈 값을 0으로 바꾸지 않으므로 입력 실수가 조용히 0원으로 저장되지 않습니다.
 */
export function parseShippingAmount(
  text: string,
  label: string,
  nullable: boolean,
): ParsedShippingAmount {
  const trimmed = text.trim();
  if (trimmed === '') {
    return nullable
      ? { ok: true, value: null }
      : { ok: false, message: `${label}을(를) 입력해 주세요.` };
  }
  if (!/^\d+$/.test(trimmed)) {
    return { ok: false, message: `${label}은(는) 0 이상의 숫자로 입력해 주세요.` };
  }
  const value = Number(trimmed);
  if (!Number.isSafeInteger(value)) {
    return { ok: false, message: `${label}이(가) 허용 범위를 넘었습니다.` };
  }
  return { ok: true, value };
}

/**
 * 검사를 통과한 값들로 저장 입력을 만듭니다. 값이 하나라도 빠지면 null을 돌려 저장하지 않습니다.
 * nullable 필드만 null을 허용하므로, 빈 입력이 0으로 바뀌어 저장되는 일이 없습니다.
 */
export function buildShippingAmounts(
  parsed: Partial<Record<ShippingNumericKey, number | null>>,
): ShippingAmounts | null {
  const { shippingFee, freeShippingThreshold, jejuExtraFee, islandExtraFee } = parsed;
  const { returnShippingFee, exchangeShippingFee } = parsed;
  if (
    typeof shippingFee !== 'number' ||
    typeof jejuExtraFee !== 'number' ||
    typeof islandExtraFee !== 'number' ||
    typeof returnShippingFee !== 'number' ||
    typeof exchangeShippingFee !== 'number' ||
    freeShippingThreshold === undefined
  ) {
    return null;
  }
  return {
    shippingFee,
    freeShippingThreshold,
    jejuExtraFee,
    islandExtraFee,
    returnShippingFee,
    exchangeShippingFee,
  };
}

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
  // 숫자 필드의 입력 중 문자열. 키가 없으면 서버 값에서 만든 문자열을 씁니다.
  const [numericTexts, setNumericTexts] = useState<Partial<Record<ShippingNumericKey, string>>>({});
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<ShippingNumericKey, string>>>({});
  const [message, setMessage] = useState('');
  const activeDraft = draft ?? policyQuery.data ?? null;
  const save = useMutation({
    mutationFn: async (amounts: ShippingAmounts) => {
      if (!activeDraft) throw new Error('배송 정책을 불러오지 못했습니다.');
      const api = await getShopApi();
      if (!api.shippingPolicy?.saveAdmin)
        throw new Error('실제 배송 정책 API를 사용할 수 없습니다.');
      return api.shippingPolicy.saveAdmin({
        ...amounts,
        remoteAreaFeeEnabled: activeDraft.remoteAreaFeeEnabled,
        islandZipRanges: activeDraft.islandZipRanges,
        combineReturnShipping: activeDraft.combineReturnShipping,
      });
    },
    onSuccess: async (value) => {
      setDraft(value);
      setNumericTexts({});
      setFieldErrors({});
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
  const numericText = (field: ShippingNumericField): string =>
    numericTexts[field.key] ??
    (activeDraft[field.key] === null ? '' : String(activeDraft[field.key]));
  const numeric = (field: ShippingNumericField) => {
    const errorId = `shipping-${field.key}-error`;
    const error = fieldErrors[field.key];
    return (
      <label key={field.key} className="grid gap-6 text-label-s">
        {field.label}
        <input
          type="text"
          inputMode="numeric"
          value={numericText(field)}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          onChange={(event) => {
            const nextText = event.target.value;
            setNumericTexts((previous) => ({ ...previous, [field.key]: nextText }));
          }}
          className="h-40 rounded-8 border border-line-control bg-bg px-12 text-body-s"
        />
        {error ? (
          <span id={errorId} role="alert" className="text-caption text-danger">
            {error}
          </span>
        ) : null}
      </label>
    );
  };
  return (
    <section>
      <AdminPageHeader title="배송 정책" description="공통 배송비 정책을 관리합니다." />
      <AdminNotice tone="warning" className="mb-16">
        현재 배송 정책에는 할인 설정이 없어 이 화면에서는 할인 항목을 수정할 수 없습니다. 변경한
        배송비는 새 주문에 적용됩니다.
      </AdminNotice>
      {message ? (
        <p role="status" className="mb-16 text-body-s text-info">
          {message}
        </p>
      ) : null}
      <form
        className="grid gap-16 rounded-12 border border-line bg-bg p-20 md:grid-cols-2"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          const nextErrors: Partial<Record<ShippingNumericKey, string>> = {};
          const parsedAmounts: Partial<Record<ShippingNumericKey, number | null>> = {};
          for (const field of SHIPPING_NUMERIC_FIELDS) {
            const parsed = parseShippingAmount(numericText(field), field.label, field.nullable);
            if (parsed.ok) {
              parsedAmounts[field.key] = parsed.value;
            } else {
              nextErrors[field.key] = parsed.message;
            }
          }
          setFieldErrors(nextErrors);
          const amounts = buildShippingAmounts(parsedAmounts);
          if (Object.keys(nextErrors).length > 0 || !amounts) {
            setMessage('입력 값을 확인해 주세요.');
            return;
          }
          save.mutate(amounts);
        }}
      >
        {SHIPPING_NUMERIC_FIELDS.map(numeric)}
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
