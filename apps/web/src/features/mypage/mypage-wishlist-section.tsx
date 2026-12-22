'use client';
import type { ProductListItem } from '@eum/api/types';
import { Button } from '@eum/ui/components/Button';
import { Checkbox } from '@eum/ui/components/Checkbox';
import { EmptyState } from '@eum/ui/components/EmptyState';
import { NoticeInline } from '@eum/ui/components/NoticeInline';
import { Pagination } from '@eum/ui/components/Pagination';
import { Heart } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useCartActions, useCartStatus } from '@/features/cart/cart-context';
import { ProductCard } from '@/features/products/product-card';
import { useWishlistPage } from '@/features/wishlist/use-wishlist-queries';
import { useWishlist } from '@/features/wishlist/wishlist-context';
import { getShopApi } from '@/lib/shop-api';
import { MyPageActionLink } from './mypage-shell';
import { PageErrorState, PageLoadingState } from './mypage-ui';
import { toCollectionProduct } from './use-mypage-query';

const WISHLIST_PAGE_SIZE = 20;

/**
 * 찜 카드의 장바구니 버튼. 목록은 서버 요약만 쓰고, 클릭할 때만 상품 상세 1건을 조회해 기존 담기 로직을 씁니다.
 * 진행 중에는 다시 눌러도 요청을 보내지 않습니다.
 */
function WishlistCartButton({ product }: { product: ProductListItem }) {
  const router = useRouter();
  const { addToCart } = useCartActions();
  const { isOrderPending } = useCartStatus();
  const [isAdding, setIsAdding] = useState(false);
  const [announcement, setAnnouncement] = useState('');
  const isSoldOut = product.stockStatus === 'soldOut';

  const handleAdd = async () => {
    if (isAdding || isOrderPending || isSoldOut) return;
    setIsAdding(true);
    setAnnouncement('');
    try {
      const detail = await (await getShopApi()).products.getDetailById(product.id);
      if ('kind' in detail && detail.skus.length === 0) {
        setAnnouncement('지금은 장바구니에 담을 수 없는 상품입니다.');
        return;
      }
      const cartProduct = toCollectionProduct(detail);
      if (cartProduct.options.some((productOption) => productOption.required)) {
        router.push(`/products/${encodeURIComponent(product.id)}`);
        return;
      }
      const result = await addToCart(cartProduct);
      setAnnouncement(
        result.status === 'added'
          ? `${product.name}을(를) 장바구니에 담았습니다.`
          : result.status === 'unknown'
            ? '장바구니 반영 여부를 확인하지 못했습니다. 장바구니에서 확인해 주세요.'
            : '장바구니에 추가하지 못했습니다. 다시 시도해 주세요.',
      );
    } catch {
      setAnnouncement('장바구니에 추가하지 못했습니다. 다시 시도해 주세요.');
    } finally {
      setIsAdding(false);
    }
  };

  return (
    <div className="mt-8">
      <Button
        size="s"
        variant="secondary"
        className="w-full"
        disabled={isSoldOut || isOrderPending}
        aria-busy={isAdding}
        aria-label={`${product.name} 장바구니 담기`}
        onClick={() => void handleAdd()}
      >
        {isSoldOut ? '품절' : isAdding ? '담는 중…' : '장바구니 담기'}
      </Button>
      <p role="status" className="mt-4 text-caption text-text-2">
        {announcement}
      </p>
    </div>
  );
}

/** 마이페이지 찜한 상품. 서버 찜 목록을 페이지(0부터) 단위로 보여 줍니다. */
export function MyPageWishlistSection() {
  const [page, setPage] = useState(0);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [failedRemoveCount, setFailedRemoveCount] = useState(0);
  const [isRemoving, setIsRemoving] = useState(false);
  const { remove } = useWishlist();
  const query = useWishlistPage(page, WISHLIST_PAGE_SIZE);
  const { data } = query;

  // 마지막 항목을 지워 현재 페이지가 비면 이전 페이지로 이동합니다.
  if (data && !query.isPlaceholderData && data.items.length === 0 && page > 0) {
    setPage(page - 1);
  }

  if (query.isPending) return <PageLoadingState />;
  if (query.isError && !data) return <PageErrorState onRetry={() => void query.refetch()} />;
  if (!data) return <PageLoadingState />;

  const items = data.items;
  const pageIds = items.map((item) => item.product.id);
  const visibleSelectedIds = selectedIds.filter((id) => pageIds.includes(id));
  const allSelected = pageIds.length > 0 && visibleSelectedIds.length === pageIds.length;
  const totalPages = Math.ceil(data.totalCount / WISHLIST_PAGE_SIZE);

  const removeSelected = async () => {
    if (isRemoving) return;
    setIsRemoving(true);
    try {
      // 실패한 항목은 서버 목록에 그대로 남고, provider가 실패 안내를 보여 줍니다. 성공한 항목만 목록에서 빠집니다.
      const results = await Promise.all(
        visibleSelectedIds.map(async (productId) => ({
          productId,
          isRemoved: await remove(productId),
        })),
      );
      const failedIds = results
        .filter((result) => !result.isRemoved)
        .map((result) => result.productId);
      setSelectedIds(failedIds);
      setFailedRemoveCount(failedIds.length);
    } finally {
      setIsRemoving(false);
    }
  };

  if (data.totalCount === 0) {
    return (
      <EmptyState
        icon={Heart}
        title="찜한 상품이 없습니다."
        description="마음에 드는 상품을 찜해 두면 여기에서 확인할 수 있습니다."
        action={
          <MyPageActionLink href="/" variant="primary">
            상품 보러 가기
          </MyPageActionLink>
        }
      />
    );
  }

  return (
    <div>
      <div className="mb-16 flex flex-wrap items-center justify-between gap-12">
        <p className="text-body-s text-text-2">찜한 상품 {data.totalCount}개</p>
        <div className="flex items-center gap-12">
          <Checkbox
            aria-label="현재 페이지 상품 전체 선택"
            checked={allSelected}
            isIndeterminate={visibleSelectedIds.length > 0 && !allSelected}
            onChange={(event) => setSelectedIds(event.target.checked ? pageIds : [])}
          >
            전체 선택
          </Checkbox>
          <Button
            size="s"
            variant="secondary"
            disabled={!visibleSelectedIds.length || query.isPlaceholderData || isRemoving}
            onClick={() => void removeSelected()}
          >
            선택 삭제
          </Button>
        </div>
      </div>
      {failedRemoveCount > 0 ? (
        <NoticeInline tone="danger" role="status" className="mb-16">
          {failedRemoveCount}개를 삭제하지 못했어요. 선택을 유지했으니 다시 시도해 주세요.
        </NoticeInline>
      ) : null}
      <div className="grid grid-cols-2 gap-12 sm:grid-cols-3 lg:grid-cols-4 lg:gap-16">
        {items.map(({ product }) => (
          <div key={product.id} className="relative min-w-0">
            <div className="absolute top-8 left-8 z-10 flex size-32 items-center justify-center rounded-4 bg-bg/90">
              <Checkbox
                aria-label={`${product.name} 선택`}
                checked={visibleSelectedIds.includes(product.id)}
                onChange={(event) =>
                  setSelectedIds((previous) =>
                    event.target.checked
                      ? [...previous, product.id]
                      : previous.filter((id) => id !== product.id),
                  )
                }
              />
            </div>
            <ProductCard product={product} className="pt-8" />
            <WishlistCartButton product={product} />
          </div>
        ))}
      </div>
      <Pagination
        currentPage={page + 1}
        totalPages={totalPages}
        onPageChange={(nextPage) => {
          setSelectedIds([]);
          setFailedRemoveCount(0);
          setPage(nextPage - 1);
        }}
      />
    </div>
  );
}
