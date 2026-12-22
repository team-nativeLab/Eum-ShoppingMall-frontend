import { Button, buttonClassName } from '@eum/ui/components/Button';
import { Pagination } from '@eum/ui/components/Pagination';
import { Modal } from '@eum/ui/components/Modal';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import {
  AdminEmpty,
  AdminError,
  AdminLoading,
  AdminNotice,
  AdminPageHeader,
  AdminSelect,
  formatAdminCurrency,
  formatAdminDate,
} from '@/components/AdminUI';
import { getShopApi } from '@/lib/shop-api';
import type { AdminProductStatus, AdminProductSummaryResponse } from '@eum/api/types';
import { ApiError } from '@eum/api/errors';

const REAL_STATUSES: { value: AdminProductStatus | ''; label: string }[] = [
  { value: '', label: '전체 상태' },
  { value: 'ON_SALE', label: '판매중·노출' },
  { value: 'SOLD_OUT', label: '품절' },
  { value: 'HIDDEN', label: '판매중지·비노출' },
  { value: 'DELETED', label: '삭제됨' },
];

function realStatusLabel(status: AdminProductStatus): string {
  return REAL_STATUSES.find((item) => item.value === status)?.label ?? '알 수 없는 상태';
}

function RealAdminProductsPage() {
  const [keyword, setKeyword] = useState('');
  const [submittedKeyword, setSubmittedKeyword] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [status, setStatus] = useState<AdminProductStatus | ''>('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [sort, setSort] = useState('id,DESC');
  const [deleteTarget, setDeleteTarget] = useState<AdminProductSummaryResponse | null>(null);
  const [deleteError, setDeleteError] = useState('');
  const [deleteBusy, setDeleteBusy] = useState(false);
  const queryClient = useQueryClient();
  const categoriesQuery = useQuery({
    queryKey: ['admin', 'categories'],
    queryFn: async ({ signal }) => (await getShopApi()).categories.adminList({ signal }),
  });
  const productsQuery = useQuery({
    queryKey: [
      'admin',
      'products',
      'real',
      submittedKeyword,
      categoryId,
      status,
      page,
      pageSize,
      sort,
    ],
    // 필터·페이지를 바꿔도 이전 결과를 유지해 검색 폼이 로딩 화면으로 바뀌지 않게 합니다.
    placeholderData: keepPreviousData,
    queryFn: async ({ signal }) =>
      (await getShopApi()).products.adminPage(
        {
          keyword: submittedKeyword || undefined,
          categoryId: categoryId || undefined,
          status: status || undefined,
          page: page - 1,
          pageSize,
          sort: [sort],
        },
        { signal },
      ),
  });
  const products = productsQuery.data?.items ?? [];
  const totalCount = productsQuery.data?.totalCount ?? 0;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const categoryNames = new Map(
    (categoriesQuery.data ?? []).map((category) => [category.id, category.name]),
  );

  const applySearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPage(1);
    setSubmittedKeyword(keyword.trim());
    void queryClient.invalidateQueries({ queryKey: ['admin', 'products', 'real'] });
  };

  // 로딩·오류는 검색 폼 아래 목록 영역에만 표시해 검색 입력의 포커스와 입력 값을 유지합니다.
  const isListLoading = productsQuery.isPending || categoriesQuery.isPending;
  const isListFailed = productsQuery.isError || categoriesQuery.isError;
  return (
    <section>
      <AdminPageHeader
        title="상품 관리"
        titleAdornment={
          <span className="text-caption text-text-3">
            총 {totalCount.toLocaleString('ko-KR')}개
          </span>
        }
        description="서버 상품명·카테고리·상태 필터를 사용합니다."
        action={
          <Link to="/products/new" className={buttonClassName({ variant: 'primary' })}>
            상품 등록
          </Link>
        }
      />
      <AdminNotice className="mb-16">
        목록의 재고 수량 표시는 목록 응답에 재고 필드가 없어 제공하지 않습니다. 상품 삭제는 서버
        API로 처리합니다.
      </AdminNotice>
      <form
        onSubmit={applySearch}
        className="mt-16 flex flex-wrap items-center gap-8 rounded-12 border border-line bg-bg p-12"
      >
        <label className="sr-only" htmlFor="admin-product-keyword">
          상품명 검색
        </label>
        <input
          id="admin-product-keyword"
          value={keyword}
          onChange={(event) => setKeyword(event.target.value)}
          placeholder="상품명 검색"
          className="h-40 rounded-8 border border-line-control bg-bg px-12 text-body-s"
        />
        <label className="sr-only" htmlFor="admin-product-category">
          카테고리
        </label>
        <AdminSelect
          id="admin-product-category"
          value={categoryId}
          onChange={(event) => {
            setCategoryId(event.target.value);
            setPage(1);
          }}
          className="h-40 rounded-8 border border-line-control bg-bg px-12 text-body-s"
        >
          <option value="">전체 카테고리</option>
          {(categoriesQuery.data ?? []).map((category) => (
            <option key={category.id} value={category.id}>
              {category.name}
            </option>
          ))}
        </AdminSelect>
        <label className="sr-only" htmlFor="admin-product-status">
          상품 상태
        </label>
        <AdminSelect
          id="admin-product-status"
          value={status}
          onChange={(event) => {
            setStatus(event.target.value as AdminProductStatus | '');
            setPage(1);
          }}
          className="h-40 rounded-8 border border-line-control bg-bg px-12 text-body-s"
        >
          {REAL_STATUSES.map((item) => (
            <option key={item.value || 'all'} value={item.value}>
              {item.label}
            </option>
          ))}
        </AdminSelect>
        <Button type="submit" size="s">
          검색
        </Button>
        <Button
          type="button"
          variant="secondary"
          size="s"
          onClick={() => {
            setKeyword('');
            setSubmittedKeyword('');
            setCategoryId('');
            setStatus('');
            setPage(1);
          }}
        >
          초기화
        </Button>
      </form>
      <section
        className="mt-16 overflow-hidden rounded-12 border border-line bg-bg"
        aria-label="상품 목록"
      >
        <div className="flex items-center justify-between gap-12 border-b border-line px-20 py-12">
          <p className="text-body-s text-text-2">
            검색 결과 {totalCount.toLocaleString('ko-KR')}개
          </p>
          <div className="flex items-center gap-8">
            <label className="sr-only" htmlFor="admin-product-sort">
              정렬
            </label>
            <AdminSelect
              id="admin-product-sort"
              value={sort}
              onChange={(event) => {
                setSort(event.target.value);
                setPage(1);
              }}
              className="h-36 rounded-8 border border-line-control bg-bg px-12 text-body-s"
            >
              <option value="id,DESC">상품 ID 내림차순</option>
              <option value="id,ASC">상품 ID 오름차순</option>
            </AdminSelect>
            <label className="sr-only" htmlFor="admin-product-page-size">
              페이지당 표시 수
            </label>
            <AdminSelect
              id="admin-product-page-size"
              value={pageSize}
              onChange={(event) => {
                setPageSize(Number(event.target.value));
                setPage(1);
              }}
              className="h-36 rounded-8 border border-line-control bg-bg px-12 text-body-s"
            >
              <option value={10}>10개씩</option>
              <option value={20}>20개씩</option>
              <option value={50}>50개씩</option>
            </AdminSelect>
          </div>
        </div>
        {isListLoading ? (
          <AdminLoading label="상품 목록을 불러오고 있습니다." />
        ) : isListFailed ? (
          <AdminError
            onRetry={() => {
              void productsQuery.refetch();
              void categoriesQuery.refetch();
            }}
          />
        ) : products.length === 0 ? (
          <AdminEmpty
            title="검색 결과가 없습니다"
            description="검색 조건을 바꿔 다시 확인해 주세요."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-640 text-left text-body-s">
              <thead className="bg-bg-subtle text-caption text-text-3">
                <tr>
                  <th className="px-16 py-12">상품</th>
                  <th className="px-16 py-12">카테고리</th>
                  <th className="px-16 py-12 text-right">판매가</th>
                  <th className="px-16 py-12 whitespace-nowrap">금액 표시</th>
                  <th className="px-16 py-12">상태</th>
                  <th className="px-16 py-12">등록일</th>
                  <th className="px-16 py-12">작업</th>
                </tr>
              </thead>
              <tbody>
                {products.map((product: AdminProductSummaryResponse) => (
                  <tr key={product.id} className="border-t border-line">
                    <td className="px-16 py-12">
                      <Link
                        to={`/products/${product.id}`}
                        className="font-medium text-text-1 underline-offset-4 hover:underline"
                      >
                        {product.name}
                      </Link>
                      <p className="mt-4 text-caption text-text-3">
                        {product.brand ?? ''}
                        {product.productCode ? ` · ${product.productCode}` : ''}
                      </p>
                    </td>
                    <td className="px-16 py-12">
                      {product.categoryId
                        ? (categoryNames.get(product.categoryId) ?? '카테고리 정보 없음')
                        : '분류 정보 없음'}
                    </td>
                    <td className="px-16 py-12 text-right">
                      {formatAdminCurrency(product.basePrice)}
                    </td>
                    <td className="px-16 py-12 whitespace-nowrap">
                      {product.priceVisible ? '표시' : '미표시'}
                    </td>
                    <td className="px-16 py-12">{realStatusLabel(product.status)}</td>
                    <td className="px-16 py-12">{formatAdminDate(product.createdAt)}</td>
                    <td className="px-16 py-12">
                      <Button
                        type="button"
                        size="s"
                        variant="secondary"
                        onClick={() => {
                          setDeleteError('');
                          setDeleteTarget(product);
                        }}
                      >
                        삭제
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Pagination
          currentPage={page}
          totalPages={totalPages}
          onPageChange={setPage}
          className="flex justify-center border-t border-line p-12"
        />
        <Modal
          isOpen={deleteTarget !== null}
          onClose={() => {
            if (!deleteBusy) setDeleteTarget(null);
          }}
          title="상품 삭제 확인"
          description={deleteTarget ? `${deleteTarget.name} 상품을 삭제할까요?` : undefined}
          actions={
            <>
              <Button
                type="button"
                variant="secondary"
                disabled={deleteBusy}
                onClick={() => setDeleteTarget(null)}
              >
                취소
              </Button>
              <Button
                type="button"
                variant="danger"
                disabled={deleteBusy}
                onClick={async () => {
                  if (!deleteTarget) return;
                  setDeleteBusy(true);
                  setDeleteError('');
                  try {
                    await (await getShopApi()).products.deleteAdmin(deleteTarget.id);
                    await Promise.all([
                      queryClient.invalidateQueries({ queryKey: ['admin', 'products'] }),
                      queryClient.invalidateQueries({ queryKey: ['admin', 'product-detail'] }),
                      queryClient.invalidateQueries({ queryKey: ['products'] }),
                      queryClient.invalidateQueries({ queryKey: ['home', 'content'] }),
                    ]);
                    setDeleteTarget(null);
                  } catch (cause) {
                    const serverCode = cause instanceof ApiError ? cause.serverCode : undefined;
                    const knownMessages: Record<string, string> = {
                      PRODUCT_NOT_FOUND:
                        '상품이 이미 삭제되었거나 존재하지 않습니다. 목록을 새로고침해 주세요.',
                      UNAUTHORIZED: '관리자 인증 정보가 없어 삭제할 수 없습니다.',
                      TOKEN_EXPIRED: '관리자 인증이 만료되었습니다.',
                      FORBIDDEN: '상품을 삭제할 권한이 없습니다.',
                      INVALID_INPUT: '상품 식별 정보를 확인해 주세요.',
                    };
                    setDeleteError(
                      (serverCode && knownMessages[serverCode]) ||
                        (cause instanceof Error ? cause.message : '상품을 삭제하지 못했습니다.'),
                    );
                  } finally {
                    setDeleteBusy(false);
                  }
                }}
              >
                {deleteBusy ? '삭제 중' : '삭제'}
              </Button>
            </>
          }
        >
          {deleteError ? (
            <p role="alert" className="mt-12 text-body-s text-danger">
              {deleteError}
            </p>
          ) : null}
        </Modal>
      </section>
    </section>
  );
}

export function AdminProductsPage() {
  return <RealAdminProductsPage />;
}
