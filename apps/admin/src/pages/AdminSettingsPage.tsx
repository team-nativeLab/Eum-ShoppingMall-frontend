import { useRef, useState, type FormEvent } from 'react';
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
  /** 필드 아래에 보여 줄 의미 설명. 라벨에 넣지 않아 접근 가능한 이름은 라벨 텍스트와 같게 유지합니다. */
  help: string;
}

const SHIPPING_FEE_FIELD: ShippingNumericField = {
  key: 'shippingFee',
  label: '기본 배송비(원)',
  nullable: false,
  help: '모든 지역 주문에 공통으로 붙는 배송비입니다. 0원이면 배송비를 받지 않습니다.',
};
const FREE_SHIPPING_THRESHOLD_FIELD: ShippingNumericField = {
  key: 'freeShippingThreshold',
  label: '무료배송 기준 금액(원)',
  nullable: true,
  help: '이 금액 이상 주문은 기본 배송비가 없습니다. 비워 두면 무료배송 기준이 없어 모든 주문에 기본 배송비가 붙습니다.',
};
const JEJU_EXTRA_FEE_FIELD: ShippingNumericField = {
  key: 'jejuExtraFee',
  label: '제주 추가 배송비(원)',
  nullable: false,
  help: '제주 지역 주문에 기본 배송비 외에 더 붙는 금액입니다. 0원이면 추가 없음.',
};
const ISLAND_EXTRA_FEE_FIELD: ShippingNumericField = {
  key: 'islandExtraFee',
  label: '도서·산간 추가 배송비(원)',
  nullable: false,
  help: '아래 도서·산간 우편번호 범위에 해당하는 주문에 더 붙는 금액입니다. 0원이면 추가 없음.',
};
const RETURN_SHIPPING_FEE_FIELD: ShippingNumericField = {
  key: 'returnShippingFee',
  label: '반품 배송비(원)',
  nullable: false,
  help: '반품 1건에 적용하는 배송비입니다. 0원이면 부과하지 않습니다.',
};
const EXCHANGE_SHIPPING_FEE_FIELD: ShippingNumericField = {
  key: 'exchangeShippingFee',
  label: '교환 배송비(원)',
  nullable: false,
  help: '교환 1건에 적용하는 배송비입니다. 0원이면 부과하지 않습니다.',
};

const SHIPPING_NUMERIC_FIELDS: readonly ShippingNumericField[] = [
  SHIPPING_FEE_FIELD,
  FREE_SHIPPING_THRESHOLD_FIELD,
  JEJU_EXTRA_FEE_FIELD,
  ISLAND_EXTRA_FEE_FIELD,
  RETURN_SHIPPING_FEE_FIELD,
  EXCHANGE_SHIPPING_FEE_FIELD,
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

/** 저장된 숫자를 입력 문자열로 바꿉니다. null은 빈 입력입니다. */
function amountText(value: number | null): string {
  return value === null ? '' : String(value);
}

function formatWon(value: number): string {
  return `${value.toLocaleString('ko-KR')}원`;
}

/** 요약 문장용 표기. 1만 원 단위는 '10만원'처럼 줄입니다. */
function formatShortWon(value: number): string {
  if (value >= 10000 && value % 10000 === 0) return `${value / 10000}만원`;
  return formatWon(value);
}

function formatSavedAt(iso: string | null): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleString('ko-KR', { dateStyle: 'medium', timeStyle: 'short' });
}

/** 입력이 유효할 때만 천 단위 미리보기를 만듭니다. 계산할 수 없으면 null입니다. */
function amountPreview(field: ShippingNumericField, text: string): string | null {
  const parsed = parseShippingAmount(text, field.label, field.nullable);
  if (!parsed.ok) return null;
  if (parsed.value === null) return '미리보기: 없음 (무료배송 기준 없이 저장)';
  return `미리보기: ${formatWon(parsed.value)}`;
}

/** 기본 배송비와 무료배송 기준으로 한 줄 요약을 만듭니다. 계산할 수 없으면 null입니다. */
function buildShippingSummary(feeText: string, thresholdText: string): string | null {
  const fee = parseShippingAmount(feeText, '기본 배송비', false);
  const threshold = parseShippingAmount(thresholdText, '무료배송 기준 금액', true);
  if (!fee.ok || !threshold.ok || fee.value === null) return null;
  if (fee.value === 0) return '기본 배송비가 0원이라 모든 주문에 배송비가 없습니다.';
  if (threshold.value === null)
    return `무료배송 기준이 없어 모든 주문에 ${formatWon(fee.value)}이 부과됩니다.`;
  if (threshold.value === 0) return '무료배송 기준이 0원이라 모든 주문이 무료배송입니다.';
  return `${formatShortWon(threshold.value)} 이상 구매 시 무료, 미만은 ${formatWon(fee.value)}`;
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
  // 마지막으로 저장에 성공한 값. 서버 재조회가 끝나기 전에도 변경 여부를 정확히 보기 위해 따로 둡니다.
  const [savedPolicy, setSavedPolicy] = useState<AdminShippingPolicy | null>(null);
  // 숫자 필드의 입력 중 문자열. 키가 없으면 서버 값에서 만든 문자열을 씁니다.
  const [numericTexts, setNumericTexts] = useState<Partial<Record<ShippingNumericKey, string>>>({});
  // blur한 필드만 오류를 보여 주어, 입력 도중에 처음부터 빨간 오류가 뜨지 않게 합니다.
  const [touchedKeys, setTouchedKeys] = useState<Partial<Record<ShippingNumericKey, boolean>>>({});
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [message, setMessage] = useState('');
  const numericInputs = useRef<Partial<Record<ShippingNumericKey, HTMLInputElement | null>>>({});
  const activeDraft = draft ?? policyQuery.data ?? null;
  const baseline = savedPolicy ?? policyQuery.data ?? null;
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
      setSavedPolicy(value);
      setDraft(value);
      setNumericTexts({});
      setTouchedKeys({});
      setSubmitAttempted(false);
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
    numericTexts[field.key] ?? amountText(activeDraft[field.key]);
  // blur했거나 제출을 시도한 필드만 오류를 보여 줍니다. 값이 고쳐지면 같은 규칙으로 즉시 사라집니다.
  const numericError = (field: ShippingNumericField): string | null => {
    if (!touchedKeys[field.key] && !submitAttempted) return null;
    const parsed = parseShippingAmount(numericText(field), field.label, field.nullable);
    return parsed.ok ? null : parsed.message;
  };
  const isNumericDirty = (field: ShippingNumericField): boolean =>
    baseline !== null && numericText(field) !== amountText(baseline[field.key]);
  const isDirty =
    baseline !== null &&
    (SHIPPING_NUMERIC_FIELDS.some(isNumericDirty) ||
      activeDraft.remoteAreaFeeEnabled !== baseline.remoteAreaFeeEnabled ||
      activeDraft.combineReturnShipping !== baseline.combineReturnShipping ||
      activeDraft.islandZipRanges !== baseline.islandZipRanges);
  const summary = buildShippingSummary(
    numericText(SHIPPING_FEE_FIELD),
    numericText(FREE_SHIPPING_THRESHOLD_FIELD),
  );
  const savedAt = baseline ? formatSavedAt(baseline.updatedAt) : null;

  const renderNumeric = (field: ShippingNumericField) => {
    const inputId = `shipping-${field.key}`;
    const helpId = `${inputId}-help`;
    const previewId = `${inputId}-preview`;
    const errorId = `${inputId}-error`;
    const text = numericText(field);
    const error = numericError(field);
    const preview = error ? null : amountPreview(field, text);
    const describedBy = [helpId, preview ? previewId : null, error ? errorId : null]
      .filter(Boolean)
      .join(' ');
    return (
      <div key={field.key} className="grid content-start gap-6">
        <div className="flex items-center gap-8">
          <label htmlFor={inputId} className="text-label-s">
            {field.label}
          </label>
          <span className="text-caption text-text-3">{field.nullable ? '선택' : '필수'}</span>
        </div>
        <input
          id={inputId}
          ref={(node) => {
            numericInputs.current[field.key] = node;
          }}
          type="text"
          inputMode="numeric"
          value={text}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          onChange={(event) => {
            const nextText = event.target.value;
            setNumericTexts((previous) => ({ ...previous, [field.key]: nextText }));
          }}
          onBlur={() => setTouchedKeys((previous) => ({ ...previous, [field.key]: true }))}
          className="h-40 rounded-8 border border-line-control bg-bg px-12 text-body-s"
        />
        <p id={helpId} className="text-caption text-text-2">
          {field.help}
        </p>
        {preview ? (
          <p id={previewId} className="text-caption text-text-1">
            {preview}
          </p>
        ) : null}
        {error ? (
          <span id={errorId} role="alert" className="text-caption text-danger">
            {error}
          </span>
        ) : null}
      </div>
    );
  };

  const renderCheckbox = (
    id: string,
    checked: boolean,
    onChange: (checked: boolean) => void,
    title: string,
    help: string,
  ) => (
    <div className="flex items-start gap-8">
      <input
        id={id}
        type="checkbox"
        className="mt-4 h-16 w-16 shrink-0"
        checked={checked}
        aria-describedby={`${id}-help`}
        onChange={(event) => onChange(event.target.checked)}
      />
      <div className="grid gap-4">
        <label htmlFor={id} className="text-body-s">
          {title}
        </label>
        <p id={`${id}-help`} className="text-caption text-text-2">
          {help}
        </p>
      </div>
    </div>
  );

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitAttempted(true);
    const parsedAmounts: Partial<Record<ShippingNumericKey, number | null>> = {};
    let firstInvalid: ShippingNumericField | null = null;
    for (const field of SHIPPING_NUMERIC_FIELDS) {
      const parsed = parseShippingAmount(numericText(field), field.label, field.nullable);
      if (parsed.ok) {
        parsedAmounts[field.key] = parsed.value;
      } else if (!firstInvalid) {
        firstInvalid = field;
      }
    }
    const amounts = buildShippingAmounts(parsedAmounts);
    if (firstInvalid || !amounts) {
      setMessage('입력 값을 확인해 주세요.');
      if (firstInvalid) numericInputs.current[firstInvalid.key]?.focus();
      return;
    }
    save.mutate(amounts);
  };

  const revert = () => {
    setDraft(baseline);
    setNumericTexts({});
    setTouchedKeys({});
    setSubmitAttempted(false);
    setMessage('저장된 값으로 되돌렸습니다.');
  };

  return (
    <section>
      <AdminPageHeader title="배송 정책" description="공통 배송비 정책을 관리합니다." />
      <AdminNotice tone="info" className="mb-16">
        할인 설정은 이 화면에서 수정하지 않습니다.
      </AdminNotice>
      {message ? (
        <p role="status" className="mb-16 text-body-s text-info">
          {message}
        </p>
      ) : null}
      <form
        className="grid gap-24 rounded-12 border border-line bg-bg p-20"
        noValidate
        onSubmit={handleSubmit}
      >
        <fieldset className="min-w-0 border-0 p-0">
          <legend className="mb-12 text-label-m">기본 배송비</legend>
          <div className="grid gap-16 md:grid-cols-2">
            {renderNumeric(SHIPPING_FEE_FIELD)}
            {renderNumeric(FREE_SHIPPING_THRESHOLD_FIELD)}
            {summary ? (
              <p className="rounded-8 bg-surface p-12 text-body-s text-text-1 md:col-span-2">
                <span className="text-label-s">요약</span> {summary}
              </p>
            ) : null}
          </div>
        </fieldset>
        <fieldset className="min-w-0 border-0 p-0">
          <legend className="mb-4 text-label-m">추가 배송비</legend>
          <p className="mb-12 text-caption text-text-2">
            지역 추가 배송비를 끄면 제주·도서산간 금액은 주문에 적용되지 않습니다. 금액은 그대로
            저장됩니다.
          </p>
          <div className="grid gap-16 md:grid-cols-2">
            <div className="md:col-span-2">
              {renderCheckbox(
                'shipping-remote-area-fee-enabled',
                activeDraft.remoteAreaFeeEnabled,
                (checked) => setDraft({ ...activeDraft, remoteAreaFeeEnabled: checked }),
                '지역 추가 배송비 사용',
                '체크를 해제하면 아래 제주·도서산간 추가 배송비가 적용되지 않습니다.',
              )}
            </div>
            {renderNumeric(JEJU_EXTRA_FEE_FIELD)}
            {renderNumeric(ISLAND_EXTRA_FEE_FIELD)}
            <div className="grid gap-6 md:col-span-2">
              <label htmlFor="shipping-island-zip-ranges" className="text-label-s">
                도서·산간 우편번호 범위
              </label>
              <textarea
                id="shipping-island-zip-ranges"
                value={activeDraft.islandZipRanges}
                placeholder="예: 40200-40240"
                aria-describedby="shipping-island-zip-ranges-help"
                onChange={(event) =>
                  setDraft({ ...activeDraft, islandZipRanges: event.target.value })
                }
                className="min-h-80 rounded-8 border border-line-control bg-bg p-12 text-body-s"
              />
              <p id="shipping-island-zip-ranges-help" className="text-caption text-text-2">
                5자리 우편번호 범위를 &apos;시작-끝&apos;으로 입력합니다. 예: 40200-40240. 여러
                범위를 나누는 구분 방식은 서버 기준이라 이 화면에서 검사하지 않습니다.
              </p>
            </div>
          </div>
        </fieldset>
        <fieldset className="min-w-0 border-0 p-0">
          <legend className="mb-12 text-label-m">반품·교환 배송비</legend>
          <div className="grid gap-16 md:grid-cols-2">
            {renderNumeric(RETURN_SHIPPING_FEE_FIELD)}
            {renderNumeric(EXCHANGE_SHIPPING_FEE_FIELD)}
            <div className="md:col-span-2">
              {renderCheckbox(
                'shipping-combine-return',
                activeDraft.combineReturnShipping,
                (checked) => setDraft({ ...activeDraft, combineReturnShipping: checked }),
                '묶음 반품은 배송비 1회 부과',
                '같은 주문의 상품을 한 번에 반품하면 반품 배송비를 한 번만 부과합니다.',
              )}
            </div>
          </div>
        </fieldset>
        <div className="flex flex-wrap items-center justify-between gap-12 border-t border-line pt-16">
          <div className="grid gap-4">
            {isDirty ? (
              <span className="text-label-s text-warning">변경 사항 있음</span>
            ) : (
              <span className="text-body-s text-text-2">
                {savedAt ? `마지막 저장: ${savedAt}` : '저장된 변경 사항이 없습니다.'}
              </span>
            )}
            <span className="text-caption text-text-3">
              변경한 배송비는 새 주문부터 적용됩니다.
            </span>
          </div>
          <div className="flex gap-8">
            <Button
              type="button"
              variant="secondary"
              disabled={!isDirty || save.isPending}
              onClick={revert}
            >
              되돌리기
            </Button>
            <Button type="submit" disabled={!isDirty || save.isPending}>
              {save.isPending ? '저장 중…' : '배송 정책 저장'}
            </Button>
          </div>
        </div>
      </form>
    </section>
  );
}
