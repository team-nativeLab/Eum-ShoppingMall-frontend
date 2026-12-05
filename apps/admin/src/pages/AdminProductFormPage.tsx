import { Button, buttonClassName } from '@eum/ui/components/Button';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import {
  AdminError,
  AdminLoading,
  AdminEmpty,
  AdminNotice,
  AdminPageHeader,
  AdminSelect,
} from '@/components/AdminUI';
import { getShopApi } from '@/lib/shop-api';
import type { AdminProductDetailResponse } from '@eum/api/types';
import type { AdminProductCreateInput, AdminProductUpdateInput } from '@eum/api/shop-api';
import { ApiError } from '@eum/api/errors';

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
  const [busy, setBusy] = useState(false);
  const isNew = !productId;
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const name = String(data.get('name') ?? '').trim();
    const basePrice = Number(data.get('basePrice'));
    const status = String(data.get('status')) as AdminProductCreateInput['status'];
    const input = {
      name,
      basePrice,
      ...(isNew ? { status } : {}),
      categoryId: String(data.get('categoryId') ?? '') ? Number(data.get('categoryId')) : undefined,
      description: String(data.get('description') ?? '') || (isNew ? undefined : ''),
      imageUrl: String(data.get('imageUrl') ?? '') || (isNew ? undefined : ''),
      brand: String(data.get('brand') ?? '') || (isNew ? undefined : ''),
      modelName: String(data.get('modelName') ?? '') || (isNew ? undefined : ''),
      summary: String(data.get('summary') ?? '') || (isNew ? undefined : ''),
      countryOfOrigin: String(data.get('countryOfOrigin') ?? '') || (isNew ? undefined : ''),
      shippingEstimate: String(data.get('shippingEstimate') ?? '') || (isNew ? undefined : ''),
      listPrice: String(data.get('listPrice') ?? '')
        ? Number(data.get('listPrice'))
        : isNew
          ? undefined
          : 0,
      priceVisible: data.get('priceVisible') === 'on',
    };
    setBusy(true);
    setError('');
    setSuccess('');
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
      if (isNew) navigate(`/products/${saved.id}`);
    } catch (cause) {
      const serverCode = cause instanceof ApiError ? cause.serverCode : undefined;
      const fieldErrors = cause instanceof ApiError ? cause.fieldErrors : undefined;
      const knownMessages: Record<string, string> = {
        PRODUCT_CODE_DUPLICATED: '이미 사용 중인 상품 코드입니다.',
        PRODUCT_NOT_FOUND: '상품을 찾을 수 없습니다. 목록을 새로고침해 주세요.',
        UNAUTHORIZED: '관리자 인증 정보가 없어 저장할 수 없습니다.',
        TOKEN_EXPIRED: '관리자 인증이 만료되었습니다.',
        FORBIDDEN: '상품을 저장할 권한이 없습니다.',
        INVALID_INPUT: '입력한 상품 정보를 확인해 주세요.',
      };
      setError(
        fieldErrors?.length
          ? fieldErrors.map(({ field, reason }) => `${field}: ${reason}`).join(' · ')
          : (serverCode && knownMessages[serverCode]) ||
              (cause instanceof Error
                ? cause.message
                : '저장하지 못했습니다. 입력 내용을 유지했습니다.'),
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <form
      onSubmit={(event) => void submit(event)}
      className="mt-16 grid gap-12 rounded-12 border border-line bg-bg p-16"
    >
      <h2 className="text-heading-s">{isNew ? '상품 등록' : '상품 정보 수정'}</h2>
      <AdminNotice tone="warning">
        Swagger DTO에 배송비·배송정책과 파일 업로드가 없습니다. 이미지에는 업로드 API가 반환한 URL만
        입력할 수 있습니다.
      </AdminNotice>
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
      <label className="grid gap-4 text-caption">
        기본 가격
        <input
          name="basePrice"
          type="number"
          min="0"
          required
          defaultValue={product?.basePrice ?? ''}
          className="h-40 rounded-8 border border-line-control px-8 text-body-s"
        />
      </label>
      <label className="grid gap-4 text-caption">
        상태
        <AdminSelect
          name="status"
          disabled={!isNew}
          wrapperClassName="w-full"
          defaultValue={product?.status ?? 'HIDDEN'}
          className="h-40 rounded-8 border border-line-control bg-bg px-8 text-body-s"
        >
          <option value="ON_SALE">판매중</option>
          <option value="SOLD_OUT">품절</option>
          <option value="HIDDEN">비공개</option>
        </AdminSelect>
      </label>
      <label className="grid gap-4 text-caption">
        카테고리 ID
        <input
          name="categoryId"
          defaultValue={product?.categoryId ?? ''}
          className="h-40 rounded-8 border border-line-control px-8 text-body-s"
        />
      </label>
      <label className="grid gap-4 text-caption">
        브랜드
        <input
          name="brand"
          defaultValue={product?.brand ?? ''}
          className="h-40 rounded-8 border border-line-control px-8 text-body-s"
        />
      </label>
      <label className="grid gap-4 text-caption">
        이미지 URL
        <input
          name="imageUrl"
          type="text"
          defaultValue={product?.imageUrl ?? ''}
          className="h-40 rounded-8 border border-line-control px-8 text-body-s"
        />
      </label>
      <label className="grid gap-4 text-caption">
        설명
        <textarea
          name="description"
          defaultValue={product?.description ?? ''}
          className="rounded-8 border border-line-control p-8 text-body-s"
        />
      </label>
      <label className="grid gap-4 text-caption">
        모델명
        <input
          name="modelName"
          defaultValue={product?.modelName ?? ''}
          className="h-40 rounded-8 border border-line-control px-8 text-body-s"
        />
      </label>
      <label className="grid gap-4 text-caption">
        요약
        <input
          name="summary"
          defaultValue={product?.summary ?? ''}
          className="h-40 rounded-8 border border-line-control px-8 text-body-s"
        />
      </label>
      <label className="grid gap-4 text-caption">
        원산지
        <input
          name="countryOfOrigin"
          defaultValue={product?.countryOfOrigin ?? ''}
          className="h-40 rounded-8 border border-line-control px-8 text-body-s"
        />
      </label>
      <label className="grid gap-4 text-caption">
        배송 예상
        <input
          name="shippingEstimate"
          defaultValue={product?.shippingEstimate ?? ''}
          className="h-40 rounded-8 border border-line-control px-8 text-body-s"
        />
      </label>
      <label className="grid gap-4 text-caption">
        정가
        <input
          name="listPrice"
          type="number"
          min="0"
          defaultValue={product?.listPrice ?? ''}
          className="h-40 rounded-8 border border-line-control px-8 text-body-s"
        />
      </label>
      <label className="flex items-center gap-8">
        <input name="priceVisible" type="checkbox" defaultChecked={product?.priceVisible ?? true} />
        금액 표시
      </label>
      {isNew ? (
        <AdminNotice tone="info">
          SKU 필드 의미가 확정되기 전까지 이 화면에서 SKU를 등록할 수 없습니다.
        </AdminNotice>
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
      <Button type="submit" disabled={busy}>
        {busy ? '저장 중' : isNew ? '상품 등록' : '상품 정보 저장'}
      </Button>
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
  const [busy, setBusy] = useState(false);
  const [busySkuId, setBusySkuId] = useState<string | null>(null);

  const refresh = async (detail: AdminProductDetailResponse) => {
    queryClient.setQueryData(['admin', 'product-detail', productId], detail);
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['admin', 'products', 'real'] }),
      queryClient.invalidateQueries({ queryKey: ['admin', 'product-editor', productId] }),
    ]);
  };
  const handleCreateSku = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!productId) return;
    const parsedPrice = Number(price);
    const parsedStock = Number(stock);
    if (
      optionName.length > 100 ||
      !Number.isSafeInteger(parsedPrice) ||
      parsedPrice < 0 ||
      parsedPrice > 1_000_000_000_000 ||
      !Number.isInteger(parsedStock) ||
      parsedStock < 0 ||
      parsedStock > 1_000_000_000
    ) {
      setError(
        '옵션명은 100자 이내, 판매가는 0~1조 원, 초기 재고는 0~10억 사이의 정수로 입력해 주세요.',
      );
      return;
    }
    setBusy(true);
    setError('');
    try {
      const detail = await (
        await getShopApi()
      ).products.createAdminSku(productId, {
        optionName,
        price: parsedPrice,
        stock: parsedStock,
      });
      await refresh(detail);
      setOptionName('');
      setPrice('');
      setStock('');
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : 'SKU를 추가하지 못했습니다. 입력 내용은 유지했습니다.',
      );
    } finally {
      setBusy(false);
    }
  };
  const handleUpdateSku = async (skuId: string) => {
    if (!productId) return;
    const draft = drafts[skuId];
    if (!draft) return;
    const parsedPrice = Number(draft.price);
    if (
      draft.optionName.length > 100 ||
      !Number.isSafeInteger(parsedPrice) ||
      parsedPrice < 0 ||
      parsedPrice > 1_000_000_000_000
    ) {
      setError('옵션명은 100자 이내, 판매가는 0~1조 원 사이의 정수로 입력해 주세요.');
      return;
    }
    setBusySkuId(skuId);
    setError('');
    try {
      const detail = await (
        await getShopApi()
      ).products.updateAdminSku(productId, skuId, {
        optionName: draft.optionName,
        price: parsedPrice,
      });
      await refresh(detail);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : 'SKU를 수정하지 못했습니다. 입력 내용은 유지했습니다.',
      );
    } finally {
      setBusySkuId(null);
    }
  };
  const handleAdjustStock = async (skuId: string) => {
    if (!productId) return;
    const adjustment = adjustments[skuId];
    if (!adjustment || !/^-?\d+$/.test(adjustment.delta)) {
      setError('재고 조정 수량을 정수로 입력해 주세요.');
      return;
    }
    const delta = Number(adjustment.delta);
    if (
      !Number.isSafeInteger(delta) ||
      delta < -1_000_000 ||
      delta > 1_000_000 ||
      adjustment.reason.length > 200
    ) {
      setError('조정 수량은 -1,000,000~1,000,000 사이의 정수이며 사유는 200자 이내여야 합니다.');
      return;
    }
    setBusySkuId(skuId);
    setError('');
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
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : '재고를 조정하지 못했습니다. 입력 내용은 유지했습니다.',
      );
    } finally {
      setBusySkuId(null);
    }
  };
  const handleDeactivateSku = async (skuId: string) => {
    if (!productId || !window.confirm('이 SKU 판매를 중지할까요?')) return;
    setBusySkuId(skuId);
    setError('');
    try {
      const detail = await (await getShopApi()).products.deactivateAdminSku(productId, skuId);
      await refresh(detail);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'SKU 판매를 중지하지 못했습니다.');
    } finally {
      setBusySkuId(null);
    }
  };

  if (isNew)
    return (
      <section>
        <AdminPageHeader title="상품 등록" />
        <RealAdminProductWriteForm />
        <Link to="/products" className={buttonClassName({ variant: 'secondary' })}>
          상품 목록으로
        </Link>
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
        description="Swagger 상세 응답으로 조회한 SKU와 재고를 관리합니다."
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
      <section
        className="mt-16 rounded-12 border border-line bg-bg p-16"
        aria-labelledby="admin-product-skus-heading"
      >
        <h2 id="admin-product-skus-heading" className="text-heading-s">
          옵션 / SKU
        </h2>
        <p className="mt-4 text-body-s text-text-3">
          단일 SKU 행으로 표시합니다. 옵션 그룹 의미는 제공되지 않습니다.
        </p>
        <AdminNotice tone="info" className="mt-12">
          SKU 가격 의미와 재고 표시·변경은 확인 전까지 보류합니다.
        </AdminNotice>
        {detail.skus.length === 0 ? (
          <AdminEmpty
            title="등록된 SKU가 없습니다"
            description="SKU 필드 의미가 확인되면 등록할 수 있습니다."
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
                  <p className="mt-4 text-body-s text-text-2">
                    SKU 가격·재고 표시는 보류 중입니다.
                  </p>
                  {sku.active ? (
                    <>
                      <form
                        className="mt-12 flex flex-wrap items-end gap-8"
                        onSubmit={(event) => {
                          event.preventDefault();
                          void handleUpdateSku(sku.id);
                        }}
                      >
                        <label className="grid gap-4 text-caption">
                          옵션명
                          <input
                            disabled
                            value={draft.optionName}
                            onChange={(event) =>
                              setDrafts((previous) => ({
                                ...previous,
                                [sku.id]: { ...draft, optionName: event.target.value },
                              }))
                            }
                            maxLength={100}
                            className="h-40 rounded-8 border border-line-control px-8 text-body-s"
                          />
                        </label>
                        <label className="grid gap-4 text-caption">
                          최종 판매가
                          <input
                            disabled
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
                        <Button type="submit" size="s" disabled>
                          {pending ? '저장 중' : 'SKU 저장'}
                        </Button>
                        <Button
                          type="button"
                          size="s"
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
                            disabled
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
                            disabled
                            value={adjustment.reason}
                            maxLength={200}
                            onChange={(event) =>
                              setAdjustments((previous) => ({
                                ...previous,
                                [sku.id]: { ...adjustment, reason: event.target.value },
                              }))
                            }
                            className="h-40 rounded-8 border border-line-control px-8 text-body-s"
                          />
                        </label>
                        <Button type="submit" size="s" variant="secondary" disabled>
                          {pending ? '처리 중' : '재고 조정'}
                        </Button>
                      </form>
                    </>
                  ) : (
                    <p className="mt-8 text-caption text-text-3">
                      판매 중지된 SKU는 추가 변경을 할 수 없습니다.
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
          <h3 className="text-label-m">SKU 추가</h3>
          <div className="mt-8 flex flex-wrap items-end gap-8">
            <label className="grid gap-4 text-caption">
              옵션명
              <input
                disabled
                value={optionName}
                onChange={(event) => setOptionName(event.target.value)}
                maxLength={100}
                className="h-40 rounded-8 border border-line-control bg-bg px-8 text-body-s"
              />
            </label>
            <label className="grid gap-4 text-caption">
              최종 판매가
              <input
                disabled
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
                disabled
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
            <Button type="submit" disabled>
              {busy ? '추가 중' : 'SKU 추가'}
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
