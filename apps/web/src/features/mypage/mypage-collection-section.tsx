'use client';
import type { Product } from '@eum/api/types';
import { Button } from '@eum/ui/components/Button';
import { EmptyState } from '@eum/ui/components/EmptyState';
import { NoticeInline } from '@eum/ui/components/NoticeInline';
import { Clock3, Package, X } from 'lucide-react';
import { ProductCard } from '@/features/products/product-card';
import { useLocalCollections } from '@/features/products/local-collections-context';
import { MyPageActionLink } from './mypage-shell';
import { formatMyPageDate } from './mypage-data';

export function ProductCollectionView({
  products,
  unavailableProductIds,
  deletedProductIds = [],
  onRetry,
}: {
  products: Product[];
  unavailableProductIds: string[];
  /** 재조회까지 404인 삭제·판매 중지 후보입니다. 사용자가 정리를 누를 때만 목록에서 뺍니다. */
  deletedProductIds?: string[];
  /** 일시 실패한 항목을 다시 불러옵니다. 목록 상단 한 곳에서만 제공합니다. */
  onRetry?: () => void;
}) {
  const { recentIds, recentViewedAt, removeRecent, clearRecent, pruneProductIds } =
    useLocalCollections();
  const productById = new Map(products.map((product) => [product.id, product]));
  const unavailableIdSet = new Set(unavailableProductIds);
  const orderedProducts = recentIds
    .map((id) => productById.get(id))
    .filter((product): product is Product => product !== undefined);
  const recentGroupsByDate = new Map<
    string,
    { products: Product[]; unavailableProductIds: string[] }
  >();
  for (const productId of recentIds) {
    const product = productById.get(productId);
    if (!product && !unavailableIdSet.has(productId)) continue;
    const viewedAt = recentViewedAt[productId];
    const groupLabel = viewedAt ? formatMyPageDate(viewedAt) : '날짜 정보 미제공';
    const group = recentGroupsByDate.get(groupLabel) ?? {
      products: [],
      unavailableProductIds: [],
    };
    if (product) group.products.push(product);
    else group.unavailableProductIds.push(productId);
    recentGroupsByDate.set(groupLabel, group);
  }
  const productGroups = [...recentGroupsByDate.entries()].map(([label, group]) => ({
    label,
    ...group,
  }));
  const removeProduct = (productId: string) => removeRecent(productId);
  return (
    <div>
      <div className="mb-16 flex flex-wrap items-center justify-between gap-12">
        <p className="text-body-s text-text-2">
          {orderedProducts.length + unavailableProductIds.length}개 상품
        </p>
        <Button size="s" variant="ghost" onClick={clearRecent}>
          전체 삭제
        </Button>
      </div>
      <NoticeInline className="mb-16">
        최근 본 상품은 최대 20개까지 브라우저에 보관됩니다. 삭제 내용은 이 브라우저에 저장됩니다.
      </NoticeInline>
      {deletedProductIds.length > 0 ? (
        <NoticeInline tone="warning" role="status" className="mb-16">
          <div className="flex flex-wrap items-center justify-between gap-8">
            <span>삭제되었거나 판매 중지된 상품 {deletedProductIds.length}개가 있습니다.</span>
            <Button size="s" variant="secondary" onClick={() => pruneProductIds(deletedProductIds)}>
              목록에서 정리
            </Button>
          </div>
        </NoticeInline>
      ) : null}
      {unavailableProductIds.length > 0 && onRetry ? (
        <NoticeInline tone="warning" role="status" className="mb-16">
          <div className="flex flex-wrap items-center justify-between gap-8">
            <span>일부 상품 정보를 불러오지 못했습니다. 다시 시도해 주세요.</span>
            <Button size="s" variant="secondary" onClick={onRetry}>
              다시 시도
            </Button>
          </div>
        </NoticeInline>
      ) : null}
      {!orderedProducts.length && !unavailableProductIds.length && !deletedProductIds.length ? (
        <EmptyState
          icon={Clock3}
          title="최근 본 상품이 없습니다."
          description="상품을 확인하면 최근 본 상품에 표시됩니다."
          action={
            <MyPageActionLink href="/" variant="primary">
              상품 보러 가기
            </MyPageActionLink>
          }
        />
      ) : (
        productGroups.map((group) => (
          <section key={group.label} className="mb-24 last:mb-0">
            <div className="mb-12 flex flex-wrap items-center justify-between gap-8 border-b border-line pb-10">
              <h2 className="text-label-m">{group.label}</h2>
              {group.label === '날짜 정보 미제공' ? (
                <span className="text-caption text-text-3">이전 방문일은 저장되지 않았습니다.</span>
              ) : null}
            </div>
            <div className="grid grid-cols-2 gap-12 sm:grid-cols-3 lg:grid-cols-4 lg:gap-16">
              {group.products.map((product) => (
                <div key={product.id} className="relative min-w-0">
                  <Button
                    aria-label={`${product.name} 최근 본 상품에서 삭제`}
                    size="s"
                    variant="secondary"
                    className="absolute top-8 right-8 z-10 size-32 !p-0"
                    onClick={() => removeProduct(product.id)}
                  >
                    <X size={16} aria-hidden="true" />
                  </Button>
                  <ProductCard product={product} className="[&>div:first-child>button]:hidden" />
                </div>
              ))}
              {group.unavailableProductIds.map((productId, index) => (
                <div
                  key={`unavailable-${productId}`}
                  role="group"
                  aria-label="상품 정보를 불러올 수 없는 항목"
                  className="flex min-h-260 flex-col items-center justify-center rounded-12 border border-line bg-surface p-16 text-center"
                >
                  <Package size={28} aria-hidden="true" className="text-text-3" />
                  <p className="mt-12 text-label-m">상품 정보를 불러오지 못했습니다.</p>
                  <p className="mt-4 text-caption text-text-3">
                    상단에서 다시 시도하거나 목록에서 삭제할 수 있습니다.
                  </p>
                  <Button
                    className="mt-16"
                    size="s"
                    variant="secondary"
                    aria-label={`최근 본 불러올 수 없는 상품 ${index + 1} 삭제`}
                    onClick={() => removeProduct(productId)}
                  >
                    목록에서 삭제
                  </Button>
                </div>
              ))}
            </div>
          </section>
        ))
      )}
    </div>
  );
}
