import { Button, buttonClassName } from '@eum/ui/components/Button';
import { Modal } from '@eum/ui/components/Modal';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  useEffect,
  useId,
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
export const PRODUCT_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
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
const STOCK_REFRESH_FAILED_SUFFIX = ' 최신 재고를 불러오지 못했습니다. 다시 새로고침해 주세요.';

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

function FormattedNumberInput({
  value,
  onChange,
  unit,
  name,
  id,
  label,
  describedBy,
  required = false,
  ariaRequired = false,
  disabled = false,
  className = '',
}: {
  value: string;
  onChange: (value: string) => void;
  unit: '원' | '개';
  name?: string;
  id?: string;
  label?: string;
  describedBy?: string;
  required?: boolean;
  ariaRequired?: boolean;
  disabled?: boolean;
  className?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const unitId = useId();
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
        id={id}
        aria-label={label}
        aria-describedby={[unitId, describedBy].filter(Boolean).join(' ')}
        type="text"
        inputMode="numeric"
        required={required}
        aria-required={ariaRequired || undefined}
        disabled={disabled}
        value={value.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}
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
          onChange(before + after);
        }}
        onChange={(event) => {
          const raw = event.target.value.replace(/,/g, '');
          if (/^\d*$/.test(raw)) {
            digitsBeforeCaret.current = event.target.value
              .slice(0, event.target.selectionStart ?? event.target.value.length)
              .replace(/,/g, '').length;
            onChange(raw);
          }
        }}
        className={`h-40 min-w-0 flex-1 rounded-8 border border-line-control px-8 text-body-s ${className}`}
      />
      <span id={unitId} className="text-body-s">
        {unit}
      </span>
    </span>
  );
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
  return (
    <FormattedNumberInput
      name={name}
      label={name === 'basePrice' ? '기본 가격' : '정가'}
      value={value}
      onChange={(nextValue) => {
        if (Number(nextValue) <= 1_000_000_000_000) setValue(nextValue);
      }}
      unit="원"
      required={required}
    />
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
  const [isImageDragActive, setIsImageDragActive] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [uploadError, setUploadError] = useState('');
  const [selectedImages, setSelectedImages] = useState<{ file: File; url: string }[]>([]);
  const selectedImagesRef = useRef<{ file: File; url: string }[]>([]);
  const [adjustIndex, setAdjustIndex] = useState<number | null>(null);
  useEffect(
    () => () => {
      selectedImagesRef.current.forEach(({ url }) => URL.revokeObjectURL(url));
    },
    [],
  );
  const replaceSelectedImages = (files: File[]) => {
    if (busy || !files.length) return;
    if (
      files.length > 10 ||
      files.some(
        (file) => !PRODUCT_IMAGE_TYPES.includes(file.type) || file.size > PRODUCT_IMAGE_MAX_BYTES,
      )
    ) {
      setUploadError('JPG, PNG, GIF, WebP 파일을 각각 5MB 이하, 최대 10장까지 선택해 주세요.');
      return;
    }
    const next = files.map((file) => ({ file, url: URL.createObjectURL(file) }));
    selectedImagesRef.current.forEach(({ url }) => URL.revokeObjectURL(url));
    selectedImagesRef.current = next;
    setSelectedImages(next);
    setUploadError('');
  };
  const removeSelectedImage = (index: number) => {
    const current = selectedImagesRef.current;
    const removed = current[index];
    if (removed) URL.revokeObjectURL(removed.url);
    const next = current.filter((_, i) => i !== index);
    selectedImagesRef.current = next;
    setSelectedImages(next);
  };
  const confirmImageAdjustment = async (file: File): Promise<string | null> => {
    if (adjustIndex === null) return '이미지를 선택해 주세요.';
    if (!PRODUCT_IMAGE_TYPES.includes(file.type) || file.size > PRODUCT_IMAGE_MAX_BYTES) {
      return '이미지는 5MB 이하여야 합니다.';
    }
    const next = [...selectedImagesRef.current];
    const previous = next[adjustIndex];
    if (!previous) return '이미지를 찾을 수 없습니다.';
    URL.revokeObjectURL(previous.url);
    next[adjustIndex] = { file, url: URL.createObjectURL(file) };
    selectedImagesRef.current = next;
    setSelectedImages(next);
    setAdjustIndex(null);
    return null;
  };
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
  const uploadImage = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = '';
    replaceSelectedImages(files);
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
    replaceSelectedImages(Array.from(event.dataTransfer.files));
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
    if (submitGuard.current || uncertainCreate) return;
    if (uploadError) {
      setError('이미지 선택 오류를 해결한 뒤 저장해 주세요.');
      return;
    }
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
    if (
      !isNew &&
      selectedImages.length &&
      !window.confirm('새 이미지를 저장하면 기존 이미지 전체가 교체됩니다. 계속할까요?')
    )
      return;
    submitGuard.current = true;
    setBusy(true);
    setError('');
    setSuccess('');
    setFieldErrors({});
    try {
      const api = await getShopApi();
      const imageOptions = { imageFiles: selectedImages.map(({ file }) => file) };
      const saved = isNew
        ? selectedImages.length
          ? await api.products.createAdmin(input as AdminProductCreateInput, imageOptions)
          : await api.products.createAdmin(input as AdminProductCreateInput)
        : selectedImages.length
          ? await api.products.updateAdmin(
              productId!,
              input as AdminProductUpdateInput,
              imageOptions,
            )
          : await api.products.updateAdmin(productId!, input as AdminProductUpdateInput);
      selectedImagesRef.current.forEach(({ url }) => URL.revokeObjectURL(url));
      selectedImagesRef.current = [];
      setSelectedImages([]);
      queryClient.setQueryData(['admin', 'product-detail', saved.id], saved);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin', 'products'] }),
        queryClient.invalidateQueries({ queryKey: ['admin', 'product-detail'] }),
        queryClient.invalidateQueries({ queryKey: ['products'] }),
        queryClient.invalidateQueries({ queryKey: ['home', 'content'] }),
      ]);
      // 등록 자체는 완료됐을 수 있으므로 이미지가 빠진 응답에서 재등록을 유도하지 않습니다.
      const previousImageUrls = new Set([
        ...(product?.images?.map((image) => image.url) ?? []),
        ...(product?.imageUrl ? [product.imageUrl] : []),
      ]);
      const savedImageUrls =
        saved.images?.map((image) => image.url) ?? (saved.imageUrl ? [saved.imageUrl] : []);
      const hasSavedImages =
        savedImageUrls.length >= selectedImages.length &&
        savedImageUrls.every((url) => Boolean(url?.trim()) && !previousImageUrls.has(url));
      if (selectedImages.length && !hasSavedImages) {
        if (isNew) setUncertainCreate(true);
        setError(
          isNew
            ? '상품은 등록됐을 수 있지만 이미지 저장을 확인하지 못했습니다. 상품 목록에서 확인한 뒤 상품 수정에서 이미지를 다시 등록해 주세요.'
            : '이미지 저장을 확인하지 못했습니다. 상품을 새로고침해 확인한 뒤 이미지를 다시 선택해 주세요.',
        );
        return;
      }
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
              <span className="text-text-3">
                상품 기본 가격입니다. 구매와 주문에는 옵션별 최종 판매가가 적용됩니다. 기존 상품의
                옵션 판매가는 아래 옵션에서 별도로 저장해 주세요.
              </span>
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
            <legend className="text-heading-xs mb-4 px-4">상품 이미지</legend>
            {selectedImages.length ? (
              <div className="grid gap-8">
                {selectedImages.map(({ file, url }, index) => (
                  <div key={url} className="grid gap-8 rounded-8 bg-surface p-12">
                    <p className="text-caption text-text-2">
                      {index === 0 ? '대표 이미지' : `상세 이미지 ${index + 1}`}
                    </p>
                    <img
                      src={url}
                      alt={`선택한 이미지 ${index + 1}: ${file.name}`}
                      className="aspect-[4/3] w-full object-contain"
                    />
                    <div className="flex flex-wrap gap-8">
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={busy}
                        onClick={() => setAdjustIndex(index)}
                      >
                        이미지 조정
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={busy}
                        onClick={() => removeSelectedImage(index)}
                      >
                        선택 취소
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            ) : product?.images?.length ? (
              <div className="grid gap-8">
                {product.images.map((image, index) => (
                  <div key={image.id} className="grid gap-4">
                    <p className="text-caption text-text-2">
                      {index === 0 ? '기존 대표 이미지' : `기존 상세 이미지 ${index + 1}`}
                    </p>
                    <img
                      src={image.url}
                      alt={image.alt || `기존 이미지 ${index + 1}`}
                      className="aspect-[4/3] w-full rounded-8 bg-surface object-contain"
                    />
                  </div>
                ))}
              </div>
            ) : product?.imageUrl ? (
              <img
                src={product.imageUrl}
                alt="기존 대표 이미지"
                className="aspect-[4/3] w-full rounded-8 bg-surface object-contain"
              />
            ) : (
              <p className="text-caption text-text-3">선택한 이미지가 없습니다.</p>
            )}
            <div
              role="group"
              aria-label="상품 이미지 선택"
              aria-describedby="product-image-upload-help"
              onDragOver={handleImageDragOver}
              onDragLeave={handleImageDragLeave}
              onDrop={handleImageDrop}
              className={`grid gap-8 rounded-8 border border-dashed p-12 transition-colors ${
                isImageDragActive ? 'border-info bg-info-tint' : 'border-line-strong'
              }`}
            >
              <p id="product-image-upload-help" className="text-caption text-text-2">
                JPG, PNG, GIF, WebP · 각 5MB 이하 · 최대 10장. 저장할 때 전송됩니다. 파일을 다시
                선택하거나 끌어 놓으면 이전에 선택한 파일 전체가 바뀝니다. 첫 번째 파일이 대표
                이미지가 됩니다.
                {isNew
                  ? ''
                  : ' 새로 선택하면 기존 이미지 전체를 교체합니다. 미선택 시 유지되며 전체 삭제는 지원하지 않습니다.'}
              </p>
              <label className="grid gap-4 text-caption">
                이미지 파일 선택
                <input
                  type="file"
                  multiple
                  accept={PRODUCT_IMAGE_TYPES.join(',')}
                  disabled={busy}
                  onChange={uploadImage}
                  className="text-body-xs"
                />
              </label>
            </div>
            {uploadError ? (
              <div className="grid gap-4">
                <p role="alert" className="text-caption text-danger">
                  {uploadError}
                </p>
                <Button type="button" variant="secondary" onClick={() => setUploadError('')}>
                  잘못된 선택 취소
                </Button>
              </div>
            ) : null}
          </fieldset>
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
                    {field === 'name' ? (
                      <input
                        aria-required="true"
                        maxLength={100}
                        value={option.name}
                        onChange={(event) => {
                          const name = event.target.value;
                          setInitialOptions((previous) =>
                            previous.map((item, i) => (i === index ? { ...item, name } : item)),
                          );
                        }}
                        className="h-40 rounded-8 border border-line-control px-8 text-body-s"
                      />
                    ) : (
                      <FormattedNumberInput
                        value={option[field]}
                        unit={field === 'price' ? '원' : '개'}
                        ariaRequired
                        onChange={(nextValue) =>
                          setInitialOptions((previous) =>
                            previous.map((item, i) =>
                              i === index ? { ...item, [field]: nextValue } : item,
                            ),
                          )
                        }
                      />
                    )}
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
      <Button type="submit" disabled={busy || uncertainCreate}>
        {busy ? '저장 중' : isNew ? '상품 등록' : '상품 정보 저장'}
      </Button>
      {uncertainCreate ? (
        <Link to="/products" className="text-body-s underline">
          상품 목록에서 등록 여부 확인
        </Link>
      ) : null}
      <AdminImageAdjustmentDialog
        file={adjustIndex === null ? null : (selectedImages[adjustIndex]?.file ?? null)}
        selectionId={adjustIndex ?? 0}
        busy={busy}
        onClose={() => setAdjustIndex(null)}
        onConfirm={confirmImageAdjustment}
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
  const [adjustments, setAdjustments] = useState<
    Record<string, { direction: '' | 'in' | 'out'; quantity: string; reason: string }>
  >({});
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
      setDrafts((previous) => {
        const next = { ...previous };
        delete next[skuId];
        return next;
      });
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
    if (!adjustment?.direction) {
      setError('입고 또는 차감을 선택해 주세요.');
      return;
    }
    if (!/^\d+$/.test(adjustment.quantity)) {
      setError('재고 조정 수량을 정수로 입력해 주세요.');
      return;
    }
    const quantity = Number(adjustment.quantity);
    if (quantity === 0) {
      setError('재고 조정 수량은 0이 아닌 정수로 입력해 주세요.');
      return;
    }
    if (!Number.isSafeInteger(quantity) || quantity > 1_000_000 || adjustment.reason.length > 200) {
      setError('조정 수량은 1~1,000,000 사이의 정수이며 사유는 200자 이내여야 합니다.');
      return;
    }
    const delta = adjustment.direction === 'out' ? -quantity : quantity;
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
        [skuId]: { direction: '', quantity: '', reason: '' },
      }));
      setSkuMessage('재고를 조정했습니다.');
    } catch (cause) {
      const message = getAdminWriteErrorMessage(cause);
      setError(message);
      if (cause instanceof ApiError && cause.serverCode === 'OUT_OF_STOCK') {
        const latestDetail = await detailQuery.refetch({ cancelRefetch: true });
        if (latestDetail.isError) {
          setError(`${message}${STOCK_REFRESH_FAILED_SUFFIX}`);
        }
      }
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
  if (!detailQuery.data)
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
      {detailQuery.isRefetchError ? (
        <div role="status">
          <AdminNotice
            tone="warning"
            className="mt-12"
            action={
              <Button
                type="button"
                size="s"
                variant="secondary"
                disabled={detailQuery.isFetching}
                onClick={() => {
                  void detailQuery.refetch().then((result) => {
                    if (!result.isError) {
                      setError((previous) => previous.replace(STOCK_REFRESH_FAILED_SUFFIX, ''));
                    }
                  });
                }}
              >
                {detailQuery.isFetching ? '불러오는 중' : '다시 불러오기'}
              </Button>
            }
          >
            최신 상품 정보를 불러오지 못했습니다. 표시된 가격과 재고가 실제와 다를 수 있습니다.
          </AdminNotice>
        </div>
      ) : null}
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
              const adjustment = adjustments[sku.id] ?? { direction: '', quantity: '', reason: '' };
              const quantity = Number(adjustment.quantity);
              const previewStock =
                adjustment.direction &&
                adjustment.quantity &&
                Number.isSafeInteger(quantity) &&
                quantity > 0
                  ? sku.stock + (adjustment.direction === 'out' ? -quantity : quantity)
                  : null;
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
                        <label htmlFor={`sku-price-${sku.id}`} className="grid gap-4 text-caption">
                          최종 판매가
                          <FormattedNumberInput
                            id={`sku-price-${sku.id}`}
                            label="최종 판매가"
                            describedBy={`sku-price-preview-${sku.id}`}
                            disabled={pending}
                            value={draft.price}
                            unit="원"
                            onChange={(nextPrice) =>
                              setDrafts((previous) => ({
                                ...previous,
                                [sku.id]: { ...draft, price: nextPrice },
                              }))
                            }
                            required
                            className="w-144"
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
                      <p
                        id={`sku-price-preview-${sku.id}`}
                        aria-live="polite"
                        className="mt-4 text-caption text-text-3"
                      >
                        {draft.price !== '' && Number(draft.price) !== sku.price
                          ? `판매가 변경: ${sku.price.toLocaleString('ko-KR')}원 → ${Number(draft.price).toLocaleString('ko-KR')}원`
                          : ''}
                      </p>
                      <form
                        className="mt-12 flex flex-wrap items-end gap-8"
                        onSubmit={(event) => {
                          event.preventDefault();
                          void handleAdjustStock(sku.id);
                        }}
                      >
                        <label className="grid gap-4 text-caption">
                          재고 조정 방향
                          <AdminSelect
                            disabled={pending}
                            value={adjustment.direction}
                            aria-describedby={`sku-stock-preview-${sku.id}`}
                            onChange={(event) =>
                              setAdjustments((previous) => ({
                                ...previous,
                                [sku.id]: {
                                  ...adjustment,
                                  direction:
                                    event.target.value === 'in'
                                      ? 'in'
                                      : event.target.value === 'out'
                                        ? 'out'
                                        : '',
                                },
                              }))
                            }
                            className="h-40 rounded-8 border border-line-control bg-bg px-8 text-body-s"
                          >
                            <option value="">선택</option>
                            <option value="in">입고</option>
                            <option value="out">차감</option>
                          </AdminSelect>
                        </label>
                        <label
                          htmlFor={`sku-quantity-${sku.id}`}
                          className="grid gap-4 text-caption"
                        >
                          재고 조정 수량
                          <FormattedNumberInput
                            id={`sku-quantity-${sku.id}`}
                            label="재고 조정 수량"
                            describedBy={`sku-stock-preview-${sku.id}`}
                            disabled={pending}
                            value={adjustment.quantity}
                            unit="개"
                            onChange={(quantity) =>
                              setAdjustments((previous) => ({
                                ...previous,
                                [sku.id]: { ...adjustment, quantity },
                              }))
                            }
                            className="w-144"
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
                      <p
                        id={`sku-stock-preview-${sku.id}`}
                        aria-live="polite"
                        className={`mt-4 text-caption ${previewStock !== null && previewStock < 0 ? 'text-danger' : 'text-text-3'}`}
                      >
                        {previewStock !== null
                          ? `변경 후 재고: ${sku.stock.toLocaleString('ko-KR')}개 → ${previewStock.toLocaleString('ko-KR')}개${previewStock < 0 ? ' (현재 표시된 재고보다 차감 수량이 많습니다.)' : ''}`
                          : ''}
                      </p>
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
            <label htmlFor="new-sku-price" className="grid gap-4 text-caption">
              최종 판매가
              <FormattedNumberInput
                id="new-sku-price"
                label="최종 판매가"
                disabled={busy}
                value={price}
                onChange={setPrice}
                unit="원"
                required
                className="w-144 bg-bg"
              />
            </label>
            <label htmlFor="new-sku-stock" className="grid gap-4 text-caption">
              초기 재고
              <FormattedNumberInput
                id="new-sku-stock"
                label="초기 재고"
                disabled={busy}
                value={stock}
                onChange={setStock}
                unit="개"
                required
                className="w-144 bg-bg"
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
