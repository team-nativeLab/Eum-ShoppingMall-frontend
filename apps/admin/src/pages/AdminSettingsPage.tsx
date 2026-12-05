import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useBlocker } from 'react-router';
import { Button } from '@eum/ui/components/Button';
import { Modal } from '@eum/ui/components/Modal';
import {
  AdminError,
  AdminLoading,
  AdminNotice,
  AdminPageHeader,
  AdminPanel,
} from '@/components/AdminUI';
import { validateAdminSettingsDraft } from '@/lib/admin-preview-validation';
import { getShopApi } from '@/lib/shop-api';
import type { AdminShopSettings } from '@eum/api/types';
import type { AdminShippingPolicy } from '@eum/api/types';
import { getAdminApiConfig } from '@/lib/api-config';
import { useMutation } from '@tanstack/react-query';

const INITIAL_SETTINGS = {
  baseShippingFee: '0',
  baseFeeMode: 'customer',
  freeShippingEnabled: 'true',
  freeShippingThreshold: '0',
  freeShippingScope: 'all',
  remoteFeeEnabled: 'true',
  jejuFee: '0',
  islandFee: '0',
  returnFee: '0',
  exchangeFee: '0',
  combineReturnShipping: 'true',
  businessDiscountEnabled: 'true',
  businessDiscountRate: '0',
  businessDiscountScope: 'direct',
  businessCouponStacking: 'false',
  firstPurchaseEnabled: 'true',
  firstPurchaseBenefitType: 'rate',
  firstPurchaseBenefitValue: '0',
  firstPurchaseMaxDiscount: '0',
  firstPurchaseMinimumOrder: '0',
  firstPurchasePaymentScope: 'all',
};

type SettingsDraft = typeof INITIAL_SETTINGS;
type SettingKey = keyof SettingsDraft;
interface SettingField {
  key: SettingKey;
  label: string;
  suffix?: string;
}

const SECTION_FIELDS: { title: string; fields: SettingField[] }[] = [
  { title: '기본 배송비', fields: [{ key: 'baseShippingFee', label: '기본 배송비(원)' }] },
  {
    title: '무료배송 기준',
    fields: [{ key: 'freeShippingThreshold', label: '무료배송 기준 금액(원)' }],
  },
  {
    title: '지역 추가 배송비',
    fields: [
      { key: 'jejuFee', label: '제주 추가 배송비(원)' },
      { key: 'islandFee', label: '도서·산간 추가 배송비(원)' },
    ],
  },
  {
    title: '반품·교환 배송비',
    fields: [
      { key: 'returnFee', label: '반품 배송비(편도, 원)' },
      { key: 'exchangeFee', label: '교환 배송비(왕복, 원)' },
    ],
  },
  {
    title: '사업자 회원 할인',
    fields: [{ key: 'businessDiscountRate', label: '할인율(%)', suffix: '%' }],
  },
  {
    title: '첫 구매 할인',
    fields: [
      { key: 'firstPurchaseBenefitValue', label: '할인값' },
      { key: 'firstPurchaseMaxDiscount', label: '최대 할인 금액(원)' },
      { key: 'firstPurchaseMinimumOrder', label: '최소 주문 금액(원)' },
    ],
  },
];
const NUMERIC_SETTING_KEYS = [
  'baseShippingFee',
  'freeShippingThreshold',
  'jejuFee',
  'islandFee',
  'returnFee',
  'exchangeFee',
  'businessDiscountRate',
  'firstPurchaseBenefitValue',
  'firstPurchaseMaxDiscount',
  'firstPurchaseMinimumOrder',
] as const;

function toSettingsDraft(settings: AdminShopSettings): SettingsDraft {
  return {
    baseShippingFee: String(settings.baseShippingFee),
    baseFeeMode: settings.baseFeeMode,
    freeShippingEnabled: String(settings.freeShippingEnabled),
    freeShippingThreshold: String(settings.freeShippingThreshold),
    freeShippingScope: settings.freeShippingScope,
    remoteFeeEnabled: String(settings.remoteFeeEnabled),
    jejuFee: String(settings.jejuFee),
    islandFee: String(settings.islandFee),
    returnFee: String(settings.returnFee),
    exchangeFee: String(settings.exchangeFee),
    combineReturnShipping: String(settings.combineReturnShipping),
    businessDiscountEnabled: String(settings.businessDiscountEnabled),
    businessDiscountRate: String(settings.businessDiscountRate),
    businessDiscountScope: settings.businessDiscountScope,
    businessCouponStacking: String(settings.businessCouponStacking),
    firstPurchaseEnabled: String(settings.firstPurchaseEnabled),
    firstPurchaseBenefitType: settings.firstPurchaseBenefitType,
    firstPurchaseBenefitValue: String(settings.firstPurchaseBenefitValue),
    firstPurchaseMaxDiscount: String(settings.firstPurchaseMaxDiscount),
    firstPurchaseMinimumOrder: String(settings.firstPurchaseMinimumOrder),
    firstPurchasePaymentScope: settings.firstPurchasePaymentScope,
  };
}

function toShopSettings(draft: SettingsDraft): AdminShopSettings {
  return {
    baseShippingFee: Number(draft.baseShippingFee),
    baseFeeMode: draft.baseFeeMode === 'included' ? 'included' : 'customer',
    freeShippingEnabled: draft.freeShippingEnabled === 'true',
    freeShippingThreshold: Number(draft.freeShippingThreshold),
    freeShippingScope: draft.freeShippingScope === 'cart' ? 'cart' : 'all',
    remoteFeeEnabled: draft.remoteFeeEnabled === 'true',
    jejuFee: Number(draft.jejuFee),
    islandFee: Number(draft.islandFee),
    returnFee: Number(draft.returnFee),
    exchangeFee: Number(draft.exchangeFee),
    combineReturnShipping: draft.combineReturnShipping === 'true',
    businessDiscountEnabled: draft.businessDiscountEnabled === 'true',
    businessDiscountRate: Number(draft.businessDiscountRate),
    businessDiscountScope: draft.businessDiscountScope === 'category' ? 'category' : 'direct',
    businessCouponStacking: draft.businessCouponStacking === 'true',
    firstPurchaseEnabled: draft.firstPurchaseEnabled === 'true',
    firstPurchaseBenefitType: draft.firstPurchaseBenefitType === 'amount' ? 'amount' : 'rate',
    firstPurchaseBenefitValue: Number(draft.firstPurchaseBenefitValue),
    firstPurchaseMaxDiscount: Number(draft.firstPurchaseMaxDiscount),
    firstPurchaseMinimumOrder: Number(draft.firstPurchaseMinimumOrder),
    firstPurchasePaymentScope: draft.firstPurchasePaymentScope === 'newOnly' ? 'newOnly' : 'all',
  };
}

/** 운영 설정의 상세 항목과 화면 내 임시 미리보기만 제공합니다. */
export function AdminSettingsPage() {
  return getAdminApiConfig().mode === 'real' ? (
    <RealShippingPolicySettings />
  ) : (
    <MockAdminSettingsPage />
  );
}

function MockAdminSettingsPage() {
  const queryClient = useQueryClient();
  const settingsQuery = useQuery({
    queryKey: ['admin', 'settings', 'shipping-discount'],
    queryFn: async ({ signal }) => (await getShopApi()).settings.getAdmin({ signal }),
  });
  const [draft, setDraft] = useState<SettingsDraft>(INITIAL_SETTINGS);
  const [savedPreview, setSavedPreview] = useState<SettingsDraft>(INITIAL_SETTINGS);
  const [announcement, setAnnouncement] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const numericDraft = Object.fromEntries(NUMERIC_SETTING_KEYS.map((key) => [key, draft[key]]));
  if (draft.firstPurchaseEnabled === 'true' && draft.firstPurchaseBenefitType === 'rate') {
    numericDraft.firstPurchaseRate = draft.firstPurchaseBenefitValue;
  }
  const validationErrors = validateAdminSettingsDraft(numericDraft);
  const isDirty = Object.keys(draft).some(
    (key) => draft[key as SettingKey] !== savedPreview[key as SettingKey],
  );
  const blocker = useBlocker(isDirty);

  useEffect(() => {
    if (settingsQuery.data) {
      const loadedDraft = toSettingsDraft(settingsQuery.data);
      setDraft(loadedDraft);
      setSavedPreview(loadedDraft);
    }
  }, [settingsQuery.data]);

  useEffect(() => {
    if (!isDirty) return;
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isDirty]);

  const update = (key: SettingKey, value: string) => {
    setDraft((current) => ({ ...current, [key]: value }));
    setAnnouncement('');
  };
  const reset = () => {
    setDraft(savedPreview);
    setAnnouncement('변경 사항을 취소하고 현재 화면의 저장 미리보기로 되돌렸습니다.');
  };
  const previewSave = async () => {
    const values = Object.fromEntries(NUMERIC_SETTING_KEYS.map((key) => [key, draft[key]]));
    if (draft.firstPurchaseEnabled === 'true' && draft.firstPurchaseBenefitType === 'rate')
      values.firstPurchaseRate = draft.firstPurchaseBenefitValue;
    const errors = validateAdminSettingsDraft(values);
    if (errors.length) {
      setAnnouncement('입력 오류를 수정한 뒤 다시 저장해 주세요.');
      return;
    }
    setIsSaving(true);
    try {
      const settings = await (await getShopApi()).settings.saveAdmin(toShopSettings(draft));
      const savedDraft = toSettingsDraft(settings);
      setSavedPreview(savedDraft);
      setDraft(savedDraft);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin', 'settings', 'shipping-discount'] }),
        queryClient.invalidateQueries({ queryKey: ['checkout', 'options'] }),
      ]);
      setAnnouncement(
        '배송·할인 설정을 목 API에 저장했습니다. 주문서 화면도 같은 mock API 인스턴스의 배송비 정책을 사용합니다.',
      );
    } catch (error) {
      setAnnouncement(error instanceof Error ? error.message : '운영 설정을 저장하지 못했습니다.');
    } finally {
      setIsSaving(false);
    }
  };
  const input = (field: SettingField) => (
    <label key={field.key} className="grid gap-6 text-body-s">
      {field.label}
      <div className="flex items-center gap-8">
        <input
          aria-label={field.label}
          type="number"
          min="0"
          max={field.key.toLowerCase().includes('rate') ? 100 : undefined}
          value={draft[field.key]}
          onChange={(event) => update(field.key, event.target.value)}
          className="h-40 w-full max-w-320 rounded-8 border border-line-control bg-bg px-12"
        />
        {field.suffix ? <span className="text-text-3">{field.suffix}</span> : null}
      </div>
    </label>
  );
  const toggle = (key: SettingKey, label: string) => (
    <label className="flex items-center gap-8 text-body-s">
      <input
        type="checkbox"
        checked={draft[key] === 'true'}
        onChange={(event) => update(key, String(event.target.checked))}
      />
      {label}
    </label>
  );
  const choice = (key: SettingKey, label: string, options: [string, string][]) => (
    <fieldset className="grid gap-8 text-body-s">
      <legend>{label}</legend>
      <div className="flex flex-wrap gap-16">
        {options.map(([value, optionLabel]) => (
          <label key={value} className="flex items-center gap-6">
            <input
              type="radio"
              name={key}
              checked={draft[key] === value}
              onChange={() => update(key, value)}
            />
            {optionLabel}
          </label>
        ))}
      </div>
    </fieldset>
  );

  if (settingsQuery.isPending) return <AdminLoading label="배송·할인 설정을 불러오고 있습니다." />;
  if (settingsQuery.isError) return <AdminError onRetry={() => void settingsQuery.refetch()} />;

  return (
    <section aria-label="배송·할인 설정">
      <AdminPageHeader
        title="배송·할인 설정"
        description="배송비와 할인 기준을 수정하고 화면에서 미리봅니다."
      />
      <AdminNotice className="mb-16" tone="warning">
        입력한 값과 미리보기는 현재 화면에만 유지되며 실제 주문 계산·운영 설정에 반영되지 않습니다.
      </AdminNotice>
      <div className="grid items-start gap-32 xl:grid-cols-[minmax(0,2.14fr)_minmax(280px,1fr)]">
        <div className="min-w-0">
          {SECTION_FIELDS.map((section) => (
            <AdminPanel
              key={section.title}
              className="mb-16"
              title={section.title}
              description={
                isDirty ? '저장되지 않은 변경 사항이 있습니다.' : '현재 목 API에 저장된 설정입니다.'
              }
              action={
                section.title.includes('무료') ||
                section.title.includes('지역') ||
                section.title.includes('사업자') ||
                section.title.includes('첫 구매')
                  ? toggle(
                      (
                        {
                          '무료배송 기준': 'freeShippingEnabled',
                          '지역 추가 배송비': 'remoteFeeEnabled',
                          '사업자 회원 할인': 'businessDiscountEnabled',
                          '첫 구매 할인': 'firstPurchaseEnabled',
                        } as Record<string, SettingKey>
                      )[section.title] ?? 'freeShippingEnabled',
                      '표시',
                    )
                  : undefined
              }
            >
              <div className="grid gap-16 p-20 md:grid-cols-2">
                {section.fields.map(input)}
                {section.title === '기본 배송비'
                  ? choice('baseFeeMode', '기본 배송비 처리', [
                      ['customer', '주문자 별도 부담'],
                      ['included', '상품별 부과'],
                    ])
                  : null}
                {section.title === '무료배송 기준' ? (
                  <>
                    {choice('freeShippingScope', '무료배송 적용 범위', [
                      ['all', '할인 전 금액 기준'],
                      ['cart', '장바구니 금액 기준'],
                    ])}
                  </>
                ) : null}
                {section.title === '지역 추가 배송비' ? (
                  <p className="text-caption text-text-3">
                    지역별 추가 배송비는 데모 설정 두 항목으로만 미리봅니다.
                  </p>
                ) : null}
                {section.title === '반품·교환 배송비'
                  ? toggle('combineReturnShipping', '무료배송 주문 반품 시 최초 배송비 청구')
                  : null}
                {section.title === '사업자 회원 할인' ? (
                  <>
                    {choice('businessDiscountScope', '적용 범위', [
                      ['direct', '금액 표시 상품 전체'],
                      ['category', '카테고리 선택'],
                    ])}
                    {toggle('businessCouponStacking', '쿠폰과 중복 적용')}
                  </>
                ) : null}
                {section.title === '첫 구매 할인' ? (
                  <>
                    {choice('firstPurchaseBenefitType', '혜택 유형', [
                      ['rate', '정률(%)'],
                      ['amount', '정액(원)'],
                    ])}
                    {choice('firstPurchasePaymentScope', '결제 적용 범위', [
                      ['all', '결제 시 사용 적용'],
                      ['newOnly', '가입 시 쿠폰 발급'],
                    ])}
                  </>
                ) : null}
              </div>
            </AdminPanel>
          ))}
          {validationErrors.length ? (
            <ul role="alert" className="mt-12 grid gap-4 text-body-s text-danger">
              {validationErrors.map((error) => (
                <li key={error}>{error}</li>
              ))}
            </ul>
          ) : null}
        </div>
        <aside className="xl:sticky xl:top-16">
          <AdminPanel title="고객 화면 미리보기" description="저장된 설정을 기준으로 표시합니다.">
            <div className="grid gap-16 p-16">
              <div className="flex rounded-8 bg-surface p-4 text-caption">
                <span className="flex-1 rounded-6 bg-bg px-8 py-6 text-center text-text-1">
                  상품 화면
                </span>
                <span className="flex-1 px-8 py-6 text-center text-text-3">장바구니</span>
              </div>
              <div className="rounded-8 border border-line p-16">
                <p className="text-label-s">배송 안내</p>
                <p className="mt-8 text-body-s text-text-2">
                  {savedPreview.baseShippingFee}원 배송비 ·{' '}
                  {savedPreview.baseFeeMode === 'customer' ? '주문자 별도 부담' : '상품별 부과'}
                </p>
                <p className="mt-4 text-caption text-text-3">
                  {savedPreview.freeShippingEnabled === 'true'
                    ? `${Number(savedPreview.freeShippingThreshold).toLocaleString('ko-KR')}원 이상 ${savedPreview.freeShippingScope === 'all' ? '무료배송' : '장바구니 기준 무료배송'}`
                    : '무료배송 혜택을 제공하지 않습니다.'}
                </p>
              </div>
              <div className="rounded-8 border border-line p-16">
                <p className="text-label-s">지역 추가 배송비</p>
                <dl className="mt-8 grid grid-cols-[1fr_auto] gap-y-8 text-body-s">
                  <dt className="text-text-2">제주</dt>
                  <dd>
                    {savedPreview.remoteFeeEnabled === 'true'
                      ? `${Number(savedPreview.jejuFee).toLocaleString('ko-KR')}원`
                      : '적용 안 함'}
                  </dd>
                  <dt className="text-text-2">도서·산간</dt>
                  <dd>
                    {savedPreview.remoteFeeEnabled === 'true'
                      ? `${Number(savedPreview.islandFee).toLocaleString('ko-KR')}원`
                      : '적용 안 함'}
                  </dd>
                </dl>
              </div>
              <div className="rounded-8 border border-line p-16">
                <p className="text-label-s">할인 혜택</p>
                <p className="mt-8 text-body-s text-text-2">
                  {savedPreview.businessDiscountEnabled === 'true'
                    ? `사업자 회원 ${savedPreview.businessDiscountRate}% 할인`
                    : '사업자 회원 할인 미적용'}
                </p>
                <p className="mt-4 text-body-s text-text-2">
                  {savedPreview.firstPurchaseEnabled === 'true'
                    ? `첫 구매 ${savedPreview.firstPurchaseBenefitValue}${savedPreview.firstPurchaseBenefitType === 'rate' ? '%' : '원'} 혜택`
                    : '첫 구매 혜택 미적용'}
                </p>
              </div>
              <p className="text-caption text-text-3">
                배송비와 할인 혜택은 주문 단계에서 최종 확인됩니다.
              </p>
            </div>
          </AdminPanel>
        </aside>
      </div>
      <div className="sticky bottom-0 z-10 mt-16 flex justify-end gap-8 border border-line bg-bg/95 p-12 shadow-1 backdrop-blur">
        <span className="mr-auto self-center text-caption text-text-3">
          {isDirty ? '저장되지 않은 변경 사항이 있습니다.' : '설정은 목 API에 저장됩니다.'}
        </span>
        <Button variant="secondary" onClick={reset} disabled={!isDirty}>
          변경 취소
        </Button>
        <Button
          onClick={() => void previewSave()}
          disabled={!isDirty || validationErrors.length > 0 || isSaving}
        >
          {isSaving ? '저장 중…' : '설정 저장'}
        </Button>
      </div>
      <p role="status" aria-live="polite" className="mt-8 text-body-s text-text-2">
        {announcement}
      </p>
      <Modal
        isOpen={blocker.state === 'blocked'}
        onClose={() => blocker.reset?.()}
        title="저장하지 않은 변경 사항이 있습니다"
        actions={
          <>
            <Button variant="secondary" onClick={() => blocker.reset?.()}>
              계속 편집
            </Button>
            <Button
              onClick={() => {
                reset();
                blocker.proceed?.();
              }}
            >
              변경 취소 후 이동
            </Button>
          </>
        }
      >
        <p className="mt-16 text-body-s text-text-2">
          현재 변경한 값은 저장되지 않았습니다. 이동하면 현재 화면의 입력값이 사라집니다.
        </p>
      </Modal>
    </section>
  );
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
