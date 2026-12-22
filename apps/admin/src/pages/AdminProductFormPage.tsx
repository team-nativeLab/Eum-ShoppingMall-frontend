import { Button, buttonClassName } from '@eum/ui/components/Button';
import { Modal } from '@eum/ui/components/Modal';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  useLayoutEffect,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type FormEvent,
} from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { AdminImageAdjustmentDialog } from '@/components/AdminImageAdjustmentDialog';
import {
  AdminError,
  AdminLoading,
  AdminEmpty,
  AdminNotice,
  AdminPageHeader,
  AdminSelect,
} from '@/components/AdminUI';
import { getShopApi } from '@/lib/shop-api';
import type { AdminBrand, AdminProductDetailResponse, Category } from '@eum/api/types';
import type { AdminProductCreateInput, AdminProductUpdateInput } from '@eum/api/shop-api';
import { ApiError } from '@eum/api/errors';

/** 실패 문구는 고정 문구만 씁니다. 서버 message 원문과 fieldErrors의 reason은 화면에 쓰지 않습니다. */
const REQUEST_FAILED_MESSAGE = '요청을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.';
const INPUT_CHECK_MESSAGE = '입력한 값을 확인해 주세요.';
const NOT_FOUND_MESSAGE = '대상을 찾을 수 없습니다. 목록을 새로고침해 주세요.';
const CONFLICT_MESSAGE = '현재 상태에서는 처리할 수 없습니다. 새로고침한 뒤 다시 확인해 주세요.';
const PRODUCT_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
const PRODUCT_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
const FIELD_LABELS: Readonly<Record<string, string>> = {
  name: '상품명',
  basePrice: '기본 가격',
  listPrice: '정가',
  categoryId: '카테고리',
  description: '상품 설명',
  imageUrl: '대표 이미지',
  brand: '브랜드',
  modelName: '모델명',
  summary: '요약',
  countryOfOrigin: '원산지',
  shippingEstimate: '배송 예상',
  status: '판매 상태',
};
const SERVER_CODE_MESSAGES: Record<string, string> = {
  PRODUCT_CODE_DUPLICATED: '이미 사용 중인 상품 코드입니다.',
  PRODUCT_NOT_FOUND: '상품을 찾을 수 없습니다. 목록을 새로고침해 주세요.',
  OUT_OF_STOCK: '재고가 0개 아래로 내려갈 수 없습니다. 조정 수량을 확인해 주세요.',
  STOCK_LIMIT_EXCEEDED: '재고는 10억 개를 넘을 수 없습니다.',
  INVALID_INPUT: INPUT_CHECK_MESSAGE,
  UNAUTHORIZED: '관리자 인증 정보가 없어 저장할 수 없습니다.',
  TOKEN_EXPIRED: '관리자 인증이 만료되었습니다.',
  FORBIDDEN: '이 작업을 할 권한이 없습니다.',
};

/** 상품·SKU 쓰기 실패를 고정 문구로 바꿉니다. 분기는 클라이언트 검증 → serverCode → HTTP 상태 순서입니다. */
function getAdminWriteErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === 'VALIDATION' || error.fieldErrors?.length) return INPUT_CHECK_MESSAGE;
    const byCode = error.serverCode ? SERVER_CODE_MESSAGES[error.serverCode] : undefined;
    if (byCode) return byCode;
    if (error.status === 404) return NOT_FOUND_MESSAGE;
    if (error.status === 409) return CONFLICT_MESSAGE;
  }
  return REQUEST_FAILED_MESSAGE;
}

function getProductFieldErrors(error: unknown): Record<string, string> {
  if (!(error instanceof ApiError) || !error.fieldErrors?.length) return {};
  return error.fieldErrors.reduce<Record<string, string>>((result, { field }) => {
    const label = FIELD_LABELS[field];
    if (label) result[field] = `${label} 항목을 확인해 주세요.`;
    return result;
  }, {});
}

function buildBrandOptions(brands: AdminBrand[], currentBrand: string | null | undefined) {
  const options = brands.map((brand) => ({ value: brand.name, label: brand.name }));
  if (currentBrand && !brands.some((brand) => brand.name === currentBrand)) {
    options.unshift({ value: currentBrand, label: `${currentBrand} (현재 등록값)` });
  }
  return options;
}

const SKU_NAME_REQUIRED_MESSAGE = '옵션명을 입력해 주세요.';
const SKU_PRICE_REQUIRED_MESSAGE = '판매가를 입력해 주세요.';
const SKU_STOCK_REQUIRED_MESSAGE = '초기 재고를 입력해 주세요.';
const SKU_CREATE_RANGE_MESSAGE =
  '옵션명은 100자 이내, 판매가는 0~1조 원, 초기 재고는 0~10억 사이의 정수로 입력해 주세요.';
const SKU_UPDATE_RANGE_MESSAGE =
  '옵션명은 100자 이내, 판매가는 0~1조 원 사이의 정수로 입력해 주세요.';

/** 카테고리 선택지를 만듭니다. 하위 카테고리는 "상위 > 하위"로 표시하고, 목록에 없는 현재 값도 잃지 않게 넣습니다. */
function buildCategoryOptions(
  categories: Category[],
  currentCategoryId: string | number | null | undefined,
): { value: string; label: string }[] {
  const byId = new Map(categories.map((category) => [category.id, category]));
  const options = categories.map((category) => {
    const parent = category.parentId ? byId.get(category.parentId) : undefined;
    return {
      value: category.id,
      label: parent ? `${parent.name} > ${category.name}` : category.name,
    };
  });
  if (currentCategoryId != null && !byId.has(String(currentCategoryId))) {
    options.unshift({
      value: String(currentCategoryId),
      label: `현재 카테고리 (ID ${currentCategoryId})`,
    });
  }
  return options;
}

function PriceInput({
  name,
  initialValue,
  required = false,
}: {
  name: string;
  initialValue: number | null | undefined;
  required?: boolean;
}) {
  const [value, setValue] = useState(initialValue == null ? '' : String(initialValue));
  const inputRef = useRef<HTMLInputElement>(null);
  const digitsBeforeCaret = useRef<number | null>(null);
  useLayoutEffect(() => {
    const input = inputRef.current;
    const count = digitsBeforeCaret.current;
    if (!input || count === null) return;
    let position = 0;
    let digits = 0;
    while (position < input.value.length && digits < count) {
      if (/\d/.test(input.value[position]!)) digits++;
      position++;
    }
    input.setSelectionRange(position, position);
    digitsBeforeCaret.current = null;
  }, [value]);
  return (
    <span className="flex items-center gap-8">
      <input
        ref={inputRef}
        name={name}
        aria-label={name === 'basePrice' ? '기본 가격' : '정가'}
        type="text"
        inputMode="numeric"
        required={required}
        pattern="(?:[0-9]{1,3}(?:,[0-9]{3})*|1000000000000)"
        value={value ? Number(value).toLocaleString('ko-KR') : ''}
        onKeyDown={(event) => {
          const input = event.currentTarget;
          const start = input.selectionStart;
          if (start === null || start !== input.selectionEnd) return;
          const backward = event.key === 'Backspace';
          if (!backward && event.key !== 'Delete') return;
          const commaIndex = backward ? start - 1 : start;
          if (input.value[commaIndex] !== ',') return;
          event.preventDefault();
          const digitIndex = backward ? commaIndex - 1 : commaIndex + 1;
          const before = input.value.slice(0, digitIndex).replace(/,/g, '');
          const after = input.value.slice(digitIndex + 1).replace(/,/g, '');
          digitsBeforeCaret.current = before.length;
          setValue(before + after);
        }}
        onChange={(event) => {
          const raw = event.target.value.replace(/,/g, '');
          if (/^\d*$/.test(raw) && Number(raw) <= 1_000_000_000_000) {
            digitsBeforeCaret.current = event.target.value
              .slice(0, event.target.selectionStart ?? event.target.value.length)
              .replace(/,/g, '').length;
            setValue(raw);
          }
        }}
        className="h-40 min-w-0 flex-1 rounded-8 border border-line-control px-8 text-body-s"
      />
      <span aria-hidden="true" className="text-body-s">
        원
      </span>
    </span>
  );
}

function RealAdminProductWriteForm({
  product,
  productId,
}: {
  product?: AdminProductDetailResponse;
  productId?: string;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [createdModalOpen, setCreatedModalOpen] = useState(false);
  const submitGuard = useRef(false);
  const [busy, setBusy] = useState(false);
  const [uncertainCreate, setUncertainCreate] = useState(false);
  const [initialOptions, setInitialOptions] = useState([{ name: '', price: '', stock: '' }]);
  const [optionErrors, setOptionErrors] = useState('');
  const [uploading, setUploading] = useState(false);
  const [isImageDragActive, setIsImageDragActive] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [uploadError, setUploadError] = useState('');
  const [imageUrl, setImageUrl] = useState(product?.imageUrl ?? '');
  const [pendingImageUpload, setPendingImageUpload] = useState<{
    file: File;
    form: HTMLFormElement | null;
    selectionId: number;
  } | null>(null);
  const uploadRequestIdRef = useRef(0);
  const isNew = !productId;
  // 삭제된 상품은 판매 상태 select에 옵션이 없어 보내면 다른 상태로 되살아날 수 있으므로 상태를 보내지 않습니다.
  const isStatusEditable = isNew || product?.status !== 'DELETED';
  // 카테고리는 자유 입력 대신 관리자 카테고리 목록에서 고릅니다.
  const categoriesQuery = useQuery({
    queryKey: ['admin', 'categories', 'list'],
    queryFn: async ({ signal }) => (await getShopApi()).categories.adminList({ signal }),
  });
  const brandsQuery = useQuery({
    queryKey: ['admin', 'brands'],
    queryFn: async ({ signal }) => (await getShopApi()).brands.adminList({ signal }),
  });
  const uploadImageFile = async (
    file: File,
    form: HTMLFormElement | null,
  ): Promise<string | null> => {
    if (busy) return '상품을 저장하는 동안에는 이미지를 업로드할 수 없습니다.';
    const requestId = ++uploadRequestIdRef.current;
    if (!PRODUCT_IMAGE_TYPES.includes(file.type) || file.size > PRODUCT_IMAGE_MAX_BYTES) {
      const errorMessage = 'JPG, PNG, GIF, WebP 파일을 5MB 이하로 선택해 주세요.';
      setUploadError(errorMessage);
      setUploading(false);
      return errorMessage;
    }
    setUploading(true);
    setUploadError('');
    try {
      const url = await (await getShopApi()).adminUploads.uploadImage(file);
      if (requestId !== uploadRequestIdRef.current) return null;
      setImageUrl(url);
      const input = form?.elements.namedItem('imageUrl');
      if (input instanceof HTMLInputElement) {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
        setter?.call(input, url);
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
      }
      setPendingImageUpload(null);
      return null;
    } catch {
      const errorMessage = '이미지를 업로드하지 못했습니다. 다시 시도해 주세요.';
      if (requestId === uploadRequestIdRef.current) setUploadError(errorMessage);
      return errorMessage;
    } finally {
      if (requestId === uploadRequestIdRef.current) setUploading(false);
    }
  };

  const requestImageAdjustment = (file: File, form: HTMLFormElement | null) => {
    if (busy || uploading) return;
    if (!PRODUCT_IMAGE_TYPES.includes(file.type) || file.size > PRODUCT_IMAGE_MAX_BYTES) {
      setUploadError('JPG, PNG, GIF, WebP 파일을 5MB 이하로 선택해 주세요.');
      return;
    }
    setUploadError('');
    setPendingImageUpload({ file, form, selectionId: ++uploadRequestIdRef.current });
  };

  const confirmImageUpload = (file: File) =>
    uploadImageFile(file, pendingImageUpload?.form ?? null);

  const uploadImage = (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = '';
    if (file) requestImageAdjustment(file, input.form);
  };
  const handleImageDragOver = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsImageDragActive(true);
  };
  const handleImageDragLeave = (event: DragEvent<HTMLDivElement>) => {
    const nextTarget = event.relatedTarget;
    if (!(nextTarget instanceof Node) || !event.currentTarget.contains(nextTarget)) {
      setIsImageDragActive(false);
    }
  };
  const handleImageDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsImageDragActive(false);
    if (busy || uploading) return;
    const files = Array.from(event.dataTransfer.files);
    if (files.length !== 1) {
      setUploadError('이미지 파일을 한 개씩 선택해 주세요.');
      return;
    }
    const form = event.currentTarget.closest('form');
    requestImageAdjustment(files[0]!, form);
  };
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitGuard.current || createdModalOpen) return;
    // 목록을 못 받은 상태에서 저장하면 기존 카테고리가 비워질 수 있어 막습니다(신규 등록 실패 시에는 비워 둘 수 있습니다).
    if (
      categoriesQuery.isPending ||
      brandsQuery.isPending ||
      categoriesQuery.isError ||
      brandsQuery.isError
    ) {
      setError('카테고리와 브랜드 목록을 불러온 뒤 다시 저장해 주세요.');
      return;
    }
    if (uploading || pendingImageUpload) {
      setError('이미지 업로드가 끝난 뒤 저장해 주세요.');
      return;
    }
    if (submitGuard.current || uncertainCreate) return;
    if (isNew) {
      const missing = initialOptions.flatMap((option, index) => [
        ...(!option.name.trim() ? [`옵션 ${index + 1} 옵션명`] : []),
        ...(option.price === '' ? [`옵션 ${index + 1} 최종 판매가`] : []),
        ...(option.stock === '' ? [`옵션 ${index + 1} 초기 재고`] : []),
      ]);
      if (missing.length) {
        setOptionErrors(`필수 항목을 입력해 주세요. ${missing.join(', ')}`);
        return;
      }
      if (
        initialOptions.some(
          (o) =>
            o.name.trim().length > 100 ||
            !Number.isSafeInteger(Number(o.price)) ||
            Number(o.price) < 0 ||
            Number(o.price) > 1e12 ||
            !Number.isSafeInteger(Number(o.stock)) ||
            Number(o.stock) < 0 ||
            Number(o.stock) > 1e9,
        )
      ) {
        setOptionErrors('옵션명, 최종 판매가 및 초기 재고의 입력 범위를 확인해 주세요.');
        return;
      }
      setOptionErrors('');
    }
    const data = new FormData(event.currentTarget);
    const name = String(data.get('name') ?? '').trim();
    const basePrice = Number(String(data.get('basePrice') ?? '').replace(/,/g, ''));
    const status = (
      isNew ? 'HIDDEN' : String(data.get('status'))
    ) as AdminProductCreateInput['status'];
    const input = {
      name,
      ...(isNew
        ? {
            skus: initialOptions.map((o) => ({
              optionName: o.name.trim(),
              price: Number(o.price),
              stock: Number(o.stock),
            })),
          }
        : {}),
      basePrice,
      ...(isStatusEditable ? { status } : {}),
      categoryId: String(data.get('categoryId') ?? '') ? Number(data.get('categoryId')) : undefined,
      description: String(data.get('description') ?? '') || (isNew ? undefined : ''),
      imageUrl: String(data.get('imageUrl') ?? '') || (isNew ? undefined : ''),
      brand: String(data.get('brand') ?? '') || (isNew ? undefined : ''),
      modelName: String(data.get('modelName') ?? '') || (isNew ? undefined : ''),
      summary: String(data.get('summary') ?? '') || (isNew ? undefined : ''),
      countryOfOrigin: String(data.get('countryOfOrigin') ?? '') || (isNew ? undefined : ''),
      shippingEstimate: String(data.get('shippingEstimate') ?? '') || (isNew ? undefined : ''),
      listPrice: String(data.get('listPrice') ?? '')
        ? Number(String(data.get('listPrice')).replace(/,/g, ''))
        : isNew
          ? undefined
          : 0,
      priceVisible: data.get('priceVisible') === 'on',
    };
    submitGuard.current = true;
    setBusy(true);
    setError('');
    setSuccess('');
    setFieldErrors({});
    try {
      const api = await getShopApi();
      const saved = isNew
        ? await api.products.createAdmin(input as AdminProductCreateInput)
        : await api.products.updateAdmin(productId!, input as AdminProductUpdateInput);
      queryClient.setQueryData(['admin', 'product-detail', saved.id], saved);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin', 'products'] }),
        queryClient.invalidateQueries({ queryKey: ['admin', 'product-detail'] }),
        queryClient.invalidateQueries({ queryKey: ['products'] }),
        queryClient.invalidateQueries({ queryKey: ['home', 'content'] }),
      ]);
      setSuccess(isNew ? '상품을 등록했습니다.' : '상품 정보를 수정했습니다.');
      if (isNew) setCreatedModalOpen(true);
    } catch (cause) {
      const unknownResult =
        isNew &&
        (!(cause instanceof ApiError) ||
          cause.status === undefined ||
          cause.status === 408 ||
          cause.status >= 500);
      if (unknownResult) setUncertainCreate(true);
      setError(
        unknownResult
          ? '등록 결과를 확인하지 못했습니다. 상품 목록에서 등록 여부를 확인한 뒤 다시 시도해 주세요.'
          : getAdminWriteErrorMessage(cause),
      );
      setFieldErrors(getProductFieldErrors(cause));
    } finally {
      submitGuard.current = false;
      setBusy(false);
    }
  };
  return (
    <form onSubmit={(event) => void submit(event)} className="mt-24 grid gap-16">
      <div className="grid gap-4">
        <h2 className="text-heading-s">{isNew ? '상품 등록' : '상품 정보 수정'}</h2>
        <p className="text-caption text-text-3">
          {isNew
            ? '상품 기본 정보와 옵션·초기 재고를 함께 등록합니다.'
            : '상품 기본 정보만 수정합니다. 옵션과 재고는 아래 "옵션" 영역에서 관리합니다.'}
        </p>
      </div>
      <div className="grid items-start gap-24 min-[920px]:grid-cols-[minmax(0,1fr)_320px]">
        <div className="grid min-w-0 gap-16">
          <fieldset className="grid min-w-0 gap-12 rounded-12 border border-line bg-bg p-24">
            <legend className="text-heading-xs mb-4 px-4">기본 정보</legend>
            <label className="grid gap-4 text-caption">
              상품명
              <input
                name="name"
                required
                maxLength={200}
                defaultValue={product?.name ?? ''}
                className="h-40 rounded-8 border border-line-control px-8 text-body-s"
              />
            </label>
            {isNew ? (
              <div className="grid gap-4 text-caption">
                판매 상태
                <p className="rounded-8 bg-surface px-12 py-10 text-body-s">
                  비공개 · 옵션과 재고 등록 후 변경 가능
                </p>
                <input type="hidden" name="status" value="HIDDEN" />
              </div>
            ) : (
              <label className="grid gap-4 text-caption">
                판매 상태
                <AdminSelect
                  name="status"
                  disabled={!isStatusEditable}
                  wrapperClassName="w-full"
                  defaultValue={product?.status ?? 'HIDDEN'}
                  className="h-40 rounded-8 border border-line-control bg-bg px-8 text-body-s"
                >
                  <option value="ON_SALE">판매중</option>
                  <option value="SOLD_OUT">품절</option>
                  <option value="HIDDEN">비공개</option>
                  {isStatusEditable ? null : <option value="DELETED">삭제됨</option>}
                </AdminSelect>
              </label>
            )}
            {isStatusEditable ? null : (
              <p className="text-caption text-text-3">
                삭제된 상품의 판매 상태는 이 화면에서 바꿀 수 없습니다.
              </p>
            )}
            <label className="grid gap-4 text-caption">
              카테고리
              {/* 목록이 도착하면 key가 바뀌어 defaultValue가 다시 적용됩니다. */}
              <AdminSelect
                key={categoriesQuery.data ? 'categories-loaded' : 'categories-pending'}
                name="categoryId"
                wrapperClassName="w-full"
                disabled={categoriesQuery.isPending}
                defaultValue={product?.categoryId != null ? String(product.categoryId) : ''}
                className="h-40 rounded-8 border border-line-control bg-bg px-8 text-body-s"
              >
                <option value="">
                  {categoriesQuery.isPending
                    ? '카테고리 불러오는 중'
                    : categoriesQuery.isError
                      ? '카테고리를 불러오지 못했습니다'
                      : '선택 안 함'}
                </option>
                {buildCategoryOptions(categoriesQuery.data ?? [], product?.categoryId).map(
                  (option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ),
                )}
              </AdminSelect>
            </label>
            <label className="grid gap-4 text-caption">
              브랜드
              <AdminSelect
                key={brandsQuery.data ? 'brands-loaded' : 'brands-pending'}
                name="brand"
                wrapperClassName="w-full"
                disabled={brandsQuery.isPending || brandsQuery.isError}
                defaultValue={product?.brand ?? ''}
                className="h-40 rounded-8 border border-line-control bg-bg px-8 text-body-s"
              >
                <option value="">
                  {brandsQuery.isPending
                    ? '브랜드 불러오는 중'
                    : brandsQuery.isError
                      ? '브랜드 목록 오류'
                      : '브랜드 선택'}
                </option>
                {buildBrandOptions(brandsQuery.data ?? [], product?.brand).map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </AdminSelect>
            </label>
            <label className="grid gap-4 text-caption">
              모델명
              <input
                name="modelName"
                maxLength={100}
                defaultValue={product?.modelName ?? ''}
                className="h-40 rounded-8 border border-line-control px-8 text-body-s"
              />
            </label>
          </fieldset>
          <fieldset className="grid min-w-0 gap-12 rounded-12 border border-line bg-bg p-24">
            <legend className="text-heading-xs mb-4 px-4">가격 설정</legend>
            <div className="grid gap-4 text-caption">
              기본 가격
              <PriceInput name="basePrice" initialValue={product?.basePrice} required />
            </div>
            <div className="grid gap-4 text-caption">
              정가
              <PriceInput name="listPrice" initialValue={product?.listPrice} />
            </div>
            <label className="flex h-40 items-center gap-8 text-body-s">
              <input
                name="priceVisible"
                type="checkbox"
                defaultChecked={product?.priceVisible ?? true}
              />
              금액 표시
            </label>
          </fieldset>
          <fieldset className="grid min-w-0 gap-12 rounded-12 border border-line bg-bg p-24">
            <legend className="text-heading-xs mb-4 px-4">상품 설명</legend>
            <label className="grid gap-4 text-caption">
              요약
              <input
                name="summary"
                placeholder="예: 충격 흡수 기능을 갖춘 산업용 안전모"
                maxLength={300}
                defaultValue={product?.summary ?? ''}
                className="h-40 rounded-8 border border-line-control px-8 text-body-s"
              />
            </label>
            <label className="grid gap-4 text-caption">
              설명
              <textarea
                name="description"
                placeholder="주요 특징, 사용 용도, 주의사항을 입력해 주세요."
                maxLength={20000}
                rows={7}
                defaultValue={product?.description ?? ''}
                className="rounded-8 border border-line-control p-8 text-body-s"
              />
            </label>
          </fieldset>
        </div>
        <aside className="grid min-w-0 content-start gap-16">
          <fieldset className="grid min-w-0 gap-12 rounded-12 border border-line bg-bg p-24">
            <legend className="text-heading-xs mb-4 px-4">배송 안내</legend>
            <div className="grid gap-4 text-caption">
              <label htmlFor="product-country-of-origin">원산지</label>
              <input
                id="product-country-of-origin"
                name="countryOfOrigin"
                placeholder="예: 대한민국"
                aria-describedby="product-country-of-origin-help"
                maxLength={50}
                defaultValue={product?.countryOfOrigin ?? ''}
                className="h-40 rounded-8 border border-line-control px-8 text-body-s"
              />
              <p id="product-country-of-origin-help" className="text-text-2">
                상품의 제조 국가를 입력해 주세요.
              </p>
            </div>
            <div className="grid gap-4 text-caption">
              <label htmlFor="product-shipping-estimate">배송 예상</label>
              <input
                id="product-shipping-estimate"
                name="shippingEstimate"
                placeholder="예: 결제 후 2~3영업일"
                aria-describedby="product-shipping-estimate-help"
                maxLength={100}
                defaultValue={product?.shippingEstimate ?? ''}
                className="h-40 rounded-8 border border-line-control px-8 text-body-s"
              />
              <p id="product-shipping-estimate-help" className="text-text-2">
                출고 또는 배송까지 걸리는 예상 기간을 입력해 주세요.
              </p>
            </div>
          </fieldset>
          <fieldset className="grid min-w-0 gap-12 rounded-12 border border-line bg-bg p-24">
            <legend className="text-heading-xs mb-4 px-4">대표 이미지</legend>
            <div className="flex aspect-[4/3] items-center justify-center overflow-hidden rounded-8 bg-surface">
              {imageUrl ? (
                <img
                  src={imageUrl}
                  alt="상품 대표 이미지 미리보기"
                  className="max-h-full max-w-full object-contain"
                />
              ) : (
                <span className="text-caption text-text-3">대표 이미지 미리보기</span>
              )}
            </div>
            {imageUrl ? (
              <Button
                type="button"
                variant="secondary"
                onClick={() => setImageUrl('')}
                disabled={uploading}
              >
                대표 이미지 제거
              </Button>
            ) : null}
            <div
              role="group"
              aria-label="대표 이미지 업로드"
              aria-describedby="product-image-upload-help"
              onDragOver={handleImageDragOver}
              onDragLeave={handleImageDragLeave}
              onDrop={handleImageDrop}
              className={`grid gap-8 rounded-8 border border-dashed p-12 transition-colors ${
                isImageDragActive ? 'border-info bg-info-tint' : 'border-line-strong'
              }`}
            >
              <p id="product-image-upload-help" className="text-caption text-text-2">
                이미지를 끌어 놓거나 파일 선택을 사용하세요. JPG, PNG, GIF, WebP · 5MB 이하
              </p>
              <label className="grid gap-4 text-caption">
                이미지 파일 선택
                <input
                  type="file"
                  accept={PRODUCT_IMAGE_TYPES.join(',')}
                  disabled={busy || uploading}
                  onChange={uploadImage}
                  className="text-body-xs"
                />
              </label>
            </div>
            <output
              aria-label="상품 이미지 URL"
              className="rounded-8 bg-surface px-12 py-10 text-caption break-all text-text-2"
            >
              {imageUrl || '이미지를 업로드해 주세요.'}
            </output>
            {uploading ? (
              <p role="status" className="text-caption text-text-3">
                이미지 업로드 중…
              </p>
            ) : null}
            {uploadError ? (
              <p role="alert" className="text-caption text-danger">
                {uploadError}
              </p>
            ) : null}
          </fieldset>
          <input type="hidden" name="imageUrl" value={imageUrl} />
        </aside>
      </div>
      {Object.keys(fieldErrors).length ? (
        <div
          role="alert"
          className="grid gap-4 rounded-8 border border-danger bg-bg p-12 text-caption text-danger"
        >
          <p>다음 항목을 확인해 주세요.</p>
          {Object.entries(fieldErrors).map(([field, message]) => (
            <p key={field}>{message}</p>
          ))}
        </div>
      ) : null}
      {error ? (
        <p role="alert" className="text-body-s text-danger">
          {error}
        </p>
      ) : null}
      {success ? (
        <p role="status" className="text-body-s text-success">
          {success}
        </p>
      ) : null}
      {isNew ? (
        <fieldset className="grid gap-12 rounded-12 border border-line bg-bg p-24">
          <legend className="text-heading-xs px-4">상품 옵션</legend>
          {initialOptions.map((option, index) => (
            <div key={index} className="grid gap-8 rounded-8 border border-line p-12">
              <div className="flex items-center justify-between">
                <span className="text-label-s">옵션 {index + 1}</span>
                {initialOptions.length > 1 ? (
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() =>
                      setInitialOptions((previous) => previous.filter((_, i) => i !== index))
                    }
                  >
                    옵션 제거
                  </Button>
                ) : null}
              </div>
              <div className="grid items-end gap-8 lg:grid-cols-3">
                {(['name', 'price', 'stock'] as const).map((field) => (
                  <label key={field} className="grid gap-4 text-caption">
                    <span>
                      {{ name: '옵션명', price: '최종 판매가', stock: '초기 재고' }[field]}{' '}
                      <span aria-hidden="true" className="text-danger">
                        *
                      </span>
                    </span>
                    <input
                      aria-required="true"
                      type={field === 'name' ? 'text' : 'number'}
                      maxLength={field === 'name' ? 100 : undefined}
                      min={field === 'name' ? undefined : 0}
                      max={field === 'price' ? 1e12 : field === 'stock' ? 1e9 : undefined}
                      step={field === 'name' ? undefined : 1}
                      value={option[field]}
                      onChange={(event) => {
                        const value = event.target.value;
                        setInitialOptions((previous) =>
                          previous.map((item, i) =>
                            i === index ? { ...item, [field]: value } : item,
                          ),
                        );
                      }}
                      className="h-40 rounded-8 border border-line-control px-8 text-body-s"
                    />
                  </label>
                ))}
              </div>
            </div>
          ))}
          <Button
            type="button"
            variant="secondary"
            onClick={() =>
              setInitialOptions((previous) => [...previous, { name: '', price: '', stock: '' }])
            }
          >
            옵션 추가
          </Button>
          {optionErrors ? (
            <p role="alert" className="text-caption text-danger">
              {optionErrors}
            </p>
          ) : null}
        </fieldset>
      ) : null}
      <Button type="submit" disabled={busy || uploading || uncertainCreate}>
        {busy ? '저장 중' : isNew ? '상품 등록' : '상품 정보 저장'}
      </Button>
      {uncertainCreate ? (
        <Link to="/products" className="text-body-s underline">
          상품 목록에서 등록 여부 확인
        </Link>
      ) : null}
      <AdminImageAdjustmentDialog
        file={pendingImageUpload?.file ?? null}
        selectionId={pendingImageUpload?.selectionId ?? 0}
        busy={uploading}
        onClose={() => {
          if (!uploading) setPendingImageUpload(null);
        }}
        onConfirm={confirmImageUpload}
      />
      <Modal
        isOpen={createdModalOpen}
        title="상품 등록 완료"
        description="상품이 등록되었습니다. 확인을 누르면 상품 목록으로 이동합니다."
        onClose={() => navigate('/products')}
        actions={
          <Button type="button" onClick={() => navigate('/products')}>
            확인
          </Button>
        }
      />
    </form>
  );
}

function RealAdminProductSkuPage({ productId }: { productId: string | undefined }) {
  const isNew = !productId || productId === 'new';
  const queryClient = useQueryClient();
  const detailQuery = useQuery({
    queryKey: ['admin', 'product-detail', productId ?? 'new'],
    queryFn: async ({ signal }) => {
      if (!productId || productId === 'new') return null;
      return (await getShopApi()).products.getAdminById(productId, { signal });
    },
    enabled: !isNew,
  });
  const [optionName, setOptionName] = useState('');
  const [price, setPrice] = useState('');
  const [stock, setStock] = useState('');
  const [drafts, setDrafts] = useState<Record<string, { optionName: string; price: string }>>({});
  const [adjustments, setAdjustments] = useState<Record<string, { delta: string; reason: string }>>(
    {},
  );
  const [error, setError] = useState('');
  // 상품 등록 직후에는 옵션을 추가할 차례임을 안내합니다(등록 화면에서 넘어온 상태만 사용).
  const location = useLocation();
  const [skuMessage, setSkuMessage] = useState(() =>
    (location.state as { created?: boolean } | null)?.created
      ? '상품을 등록했습니다. 아래 옵션에서 옵션과 재고를 추가해 주세요.'
      : '',
  );
  const [busy, setBusy] = useState(false);
  const [busySkuId, setBusySkuId] = useState<string | null>(null);
  // 연타로 같은 SKU 변경이 두 번 나가지 않도록 state 갱신 전에 재진입을 막습니다(주문 화면과 같은 방식).
  const skuMutationGuardRef = useRef(false);

  const refresh = async (detail: AdminProductDetailResponse) => {
    queryClient.setQueryData(['admin', 'product-detail', productId], detail);
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['admin', 'products', 'real'] }),
      queryClient.invalidateQueries({ queryKey: ['admin', 'product-editor', productId] }),
    ]);
  };
  const handleCreateSku = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!productId || skuMutationGuardRef.current) return;
    const trimmedName = optionName.trim();
    // 빈 값은 Number 변환 전에 거절합니다(Number('')는 0이라 범위 검사를 통과하므로).
    if (!trimmedName) {
      setError(SKU_NAME_REQUIRED_MESSAGE);
      return;
    }
    if (price.trim() === '') {
      setError(SKU_PRICE_REQUIRED_MESSAGE);
      return;
    }
    if (stock.trim() === '') {
      setError(SKU_STOCK_REQUIRED_MESSAGE);
      return;
    }
    const parsedPrice = Number(price);
    const parsedStock = Number(stock);
    if (
      trimmedName.length > 100 ||
      !Number.isSafeInteger(parsedPrice) ||
      parsedPrice < 0 ||
      parsedPrice > 1_000_000_000_000 ||
      !Number.isInteger(parsedStock) ||
      parsedStock < 0 ||
      parsedStock > 1_000_000_000
    ) {
      setError(SKU_CREATE_RANGE_MESSAGE);
      return;
    }
    skuMutationGuardRef.current = true;
    setBusy(true);
    setError('');
    setSkuMessage('');
    try {
      const detail = await (
        await getShopApi()
      ).products.createAdminSku(productId, {
        optionName: trimmedName,
        price: parsedPrice,
        stock: parsedStock,
      });
      await refresh(detail);
      setOptionName('');
      setPrice('');
      setStock('');
      setSkuMessage('옵션을 추가했습니다.');
    } catch (cause) {
      setError(getAdminWriteErrorMessage(cause));
    } finally {
      skuMutationGuardRef.current = false;
      setBusy(false);
    }
  };
  const handleUpdateSku = async (skuId: string, draft: { optionName: string; price: string }) => {
    if (!productId || skuMutationGuardRef.current) return;
    const trimmedName = draft.optionName.trim();
    if (!trimmedName) {
      setError(SKU_NAME_REQUIRED_MESSAGE);
      return;
    }
    if (draft.price.trim() === '') {
      setError(SKU_PRICE_REQUIRED_MESSAGE);
      return;
    }
    const parsedPrice = Number(draft.price);
    if (
      trimmedName.length > 100 ||
      !Number.isSafeInteger(parsedPrice) ||
      parsedPrice < 0 ||
      parsedPrice > 1_000_000_000_000
    ) {
      setError(SKU_UPDATE_RANGE_MESSAGE);
      return;
    }
    skuMutationGuardRef.current = true;
    setBusySkuId(skuId);
    setError('');
    setSkuMessage('');
    try {
      const detail = await (
        await getShopApi()
      ).products.updateAdminSku(productId, skuId, {
        optionName: trimmedName,
        price: parsedPrice,
      });
      await refresh(detail);
      setSkuMessage('옵션 정보를 저장했습니다.');
    } catch (cause) {
      setError(getAdminWriteErrorMessage(cause));
    } finally {
      skuMutationGuardRef.current = false;
      setBusySkuId(null);
    }
  };
  const handleAdjustStock = async (skuId: string) => {
    if (!productId || skuMutationGuardRef.current) return;
    const adjustment = adjustments[skuId];
    if (!adjustment || !/^-?\d+$/.test(adjustment.delta)) {
      setError('재고 조정 수량을 정수로 입력해 주세요.');
      return;
    }
    const delta = Number(adjustment.delta);
    if (delta === 0) {
      setError('재고 조정 수량은 0이 아닌 정수로 입력해 주세요.');
      return;
    }
    if (
      !Number.isSafeInteger(delta) ||
      delta < -1_000_000 ||
      delta > 1_000_000 ||
      adjustment.reason.length > 200
    ) {
      setError('조정 수량은 -1,000,000~1,000,000 사이의 정수이며 사유는 200자 이내여야 합니다.');
      return;
    }
    skuMutationGuardRef.current = true;
    setBusySkuId(skuId);
    setError('');
    setSkuMessage('');
    try {
      const detail = await (
        await getShopApi()
      ).products.adjustAdminSkuStock(productId, skuId, {
        delta,
        ...(adjustment.reason ? { reason: adjustment.reason } : {}),
      });
      await refresh(detail);
      setAdjustments((previous) => ({
        ...previous,
        [skuId]: { ...previous[skuId], delta: '', reason: '' },
      }));
      setSkuMessage('재고를 조정했습니다.');
    } catch (cause) {
      setError(getAdminWriteErrorMessage(cause));
    } finally {
      skuMutationGuardRef.current = false;
      setBusySkuId(null);
    }
  };
  const handleDeactivateSku = async (skuId: string) => {
    if (!productId || skuMutationGuardRef.current || !window.confirm('이 옵션 판매를 중지할까요?'))
      return;
    skuMutationGuardRef.current = true;
    setBusySkuId(skuId);
    setError('');
    setSkuMessage('');
    try {
      const detail = await (await getShopApi()).products.deactivateAdminSku(productId, skuId);
      await refresh(detail);
      setSkuMessage('옵션 판매를 중지했습니다.');
    } catch (cause) {
      setError(getAdminWriteErrorMessage(cause));
    } finally {
      skuMutationGuardRef.current = false;
      setBusySkuId(null);
    }
  };

  if (isNew)
    return (
      <section>
        <AdminPageHeader title="상품 등록" />
        <RealAdminProductWriteForm />
        <div className="mt-12">
          <Link to="/products" className={buttonClassName({ variant: 'secondary' })}>
            상품 목록으로
          </Link>
        </div>
      </section>
    );
  if (detailQuery.isPending) return <AdminLoading label="상품 상세를 불러오고 있습니다." />;
  if (detailQuery.isError || !detailQuery.data)
    return (
      <AdminError
        title="상품 상세를 불러오지 못했습니다"
        onRetry={() => void detailQuery.refetch()}
      />
    );
  const detail = detailQuery.data;
  return (
    <section>
      <AdminPageHeader
        title={detail.name}
        description="상품 기본 정보와 옵션·재고를 관리합니다."
        action={
          <Link to="/products" className={buttonClassName({ variant: 'secondary' })}>
            목록으로
          </Link>
        }
      />
      <RealAdminProductWriteForm product={detail} productId={detail.id} />
      {error ? (
        <p role="alert" className="bg-danger-subtle mt-12 rounded-8 p-12 text-body-s text-danger">
          {error}
        </p>
      ) : null}
      {skuMessage ? (
        <p role="status" className="mt-12 text-body-s text-success">
          {skuMessage}
        </p>
      ) : null}
      <section
        className="mt-16 rounded-12 border border-line bg-bg p-16"
        aria-labelledby="admin-product-skus-heading"
      >
        <h2 id="admin-product-skus-heading" className="text-heading-s">
          옵션
        </h2>
        <p className="mt-4 text-body-s text-text-3">
          옵션은 그룹 없이 하나씩 표시합니다. 옵션마다 판매가와 재고를 따로 관리합니다.
        </p>
        <AdminNotice tone="info" className="mt-12">
          가격은 옵션의 최종 판매가로 저장하고, 재고는 입고·차감 수량으로만 조정합니다.
        </AdminNotice>
        {detail.skus.length === 0 ? (
          <AdminEmpty
            title="등록된 옵션이 없습니다"
            description="아래에서 옵션을 추가할 수 있습니다."
          />
        ) : (
          <div className="mt-12 grid gap-12">
            {detail.skus.map((sku) => {
              const draft = drafts[sku.id] ?? {
                optionName: sku.optionName,
                price: String(sku.price),
              };
              const adjustment = adjustments[sku.id] ?? { delta: '', reason: '' };
              const pending = busySkuId === sku.id;
              return (
                <article key={sku.id} className="rounded-8 border border-line p-12">
                  <div className="flex flex-wrap items-center justify-between gap-8">
                    <strong>{sku.optionName}</strong>
                    <span className={sku.active ? 'text-success' : 'text-text-3'}>
                      {sku.active ? '판매중' : '판매중지'}
                    </span>
                  </div>
                  <p className="mt-4 text-body-s text-text-3">
                    현재 재고: {sku.stock.toLocaleString('ko-KR')}개
                  </p>
                  {sku.active ? (
                    <>
                      <form
                        className="mt-12 flex flex-wrap items-end gap-8"
                        onSubmit={(event) => {
                          event.preventDefault();
                          void handleUpdateSku(sku.id, draft);
                        }}
                      >
                        <label className="grid gap-4 text-caption">
                          옵션명
                          <input
                            disabled={pending}
                            value={draft.optionName}
                            onChange={(event) =>
                              setDrafts((previous) => ({
                                ...previous,
                                [sku.id]: { ...draft, optionName: event.target.value },
                              }))
                            }
                            maxLength={100}
                            className="h-40 w-168 max-w-full rounded-8 border border-line-control px-8 text-body-s"
                          />
                        </label>
                        <label className="grid gap-4 text-caption">
                          최종 판매가
                          <input
                            disabled={pending}
                            type="number"
                            min="0"
                            max="1000000000000"
                            step="1"
                            value={draft.price}
                            onChange={(event) =>
                              setDrafts((previous) => ({
                                ...previous,
                                [sku.id]: { ...draft, price: event.target.value },
                              }))
                            }
                            required
                            className="h-40 w-144 rounded-8 border border-line-control px-8 text-body-s"
                          />
                        </label>
                        <Button type="submit" size="s" className="h-40" disabled={pending}>
                          {pending ? '저장 중' : '옵션 저장'}
                        </Button>
                        <Button
                          type="button"
                          size="s"
                          className="h-40"
                          variant="secondary"
                          disabled
                          onClick={() => void handleDeactivateSku(sku.id)}
                        >
                          판매 중지
                        </Button>
                      </form>
                      <form
                        className="mt-12 flex flex-wrap items-end gap-8"
                        onSubmit={(event) => {
                          event.preventDefault();
                          void handleAdjustStock(sku.id);
                        }}
                      >
                        <label className="grid gap-4 text-caption">
                          재고 증감
                          <input
                            disabled={pending}
                            type="number"
                            min="-1000000"
                            max="1000000"
                            step="1"
                            value={adjustment.delta}
                            onChange={(event) =>
                              setAdjustments((previous) => ({
                                ...previous,
                                [sku.id]: { ...adjustment, delta: event.target.value },
                              }))
                            }
                            required
                            className="h-40 w-144 rounded-8 border border-line-control px-8 text-body-s"
                          />
                        </label>
                        <label className="grid gap-4 text-caption">
                          조정 사유
                          <input
                            disabled={pending}
                            value={adjustment.reason}
                            maxLength={200}
                            onChange={(event) =>
                              setAdjustments((previous) => ({
                                ...previous,
                                [sku.id]: { ...adjustment, reason: event.target.value },
                              }))
                            }
                            className="h-40 w-168 max-w-full rounded-8 border border-line-control px-8 text-body-s"
                          />
                        </label>
                        <Button
                          type="submit"
                          size="s"
                          className="h-40"
                          variant="secondary"
                          disabled={pending}
                        >
                          {pending ? '처리 중' : '재고 조정'}
                        </Button>
                      </form>
                    </>
                  ) : (
                    <p className="mt-8 text-caption text-text-3">
                      판매 중지된 옵션은 추가 변경을 할 수 없습니다.
                    </p>
                  )}
                </article>
              );
            })}
          </div>
        )}
        <form
          onSubmit={(event) => void handleCreateSku(event)}
          className="mt-16 rounded-8 border border-line bg-bg-subtle p-12"
        >
          <h3 className="text-label-m">옵션 추가</h3>
          <div className="mt-8 flex flex-wrap items-end gap-8">
            <label className="grid gap-4 text-caption">
              옵션명
              <input
                disabled={busy}
                value={optionName}
                onChange={(event) => setOptionName(event.target.value)}
                maxLength={100}
                className="h-40 rounded-8 border border-line-control bg-bg px-8 text-body-s"
              />
            </label>
            <label className="grid gap-4 text-caption">
              최종 판매가
              <input
                disabled={busy}
                type="number"
                min="0"
                max="1000000000000"
                step="1"
                value={price}
                onChange={(event) => setPrice(event.target.value)}
                required
                className="h-40 w-144 rounded-8 border border-line-control bg-bg px-8 text-body-s"
              />
            </label>
            <label className="grid gap-4 text-caption">
              초기 재고
              <input
                disabled={busy}
                type="number"
                min="0"
                max="1000000000"
                step="1"
                value={stock}
                onChange={(event) => setStock(event.target.value)}
                required
                className="h-40 w-144 rounded-8 border border-line-control bg-bg px-8 text-body-s"
              />
            </label>
            <Button type="submit" disabled={busy}>
              {busy ? '추가 중' : '옵션 추가'}
            </Button>
          </div>
        </form>
      </section>
    </section>
  );
}

export function AdminProductFormPage() {
  const { productId } = useParams();
  return <RealAdminProductSkuPage productId={productId} />;
}
