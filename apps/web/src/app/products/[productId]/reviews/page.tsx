import type { Metadata } from 'next';
import { ProductReviewsPage } from '@/features/products/product-reviews-page';

export const metadata: Metadata = { title: '상품 리뷰' };

export default async function ProductReviewsRoute({
  params,
  searchParams,
}: {
  params: Promise<{ productId: string }>;
  searchParams: Promise<{ orderItemId?: string | string[] }>;
}) {
  const routeParams = await params;
  const routeSearchParams = await searchParams;
  const initialOrderItemId =
    typeof routeSearchParams.orderItemId === 'string' ? routeSearchParams.orderItemId : undefined;
  return (
    <ProductReviewsPage productId={routeParams.productId} initialOrderItemId={initialOrderItemId} />
  );
}
