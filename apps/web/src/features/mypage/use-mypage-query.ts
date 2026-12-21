'use client';
import { ApiError } from '@eum/api/errors';
import { queryKeys } from '@eum/api/query-keys';
import { useQuery } from '@tanstack/react-query';
import type { ApiProductDetail, Product, ProductDetailItem } from '@eum/api/types';
import { getShopApi } from '@/lib/shop-api';
import type { MyPageData, MyPageDataScope } from './mypage-data';

function isProductGone(reason: unknown): boolean {
  return reason instanceof ApiError && reason.code === 'NOT_FOUND';
}

function mapApiProductDetailToProduct(detail: ApiProductDetail): Product {
  const optionId = 'server-sku';
  const getSkuPriceDelta = (skuPrice: number | null) =>
    detail.price !== null && skuPrice !== null ? skuPrice - detail.price : 0;
  const options =
    detail.skus.length > 1
      ? [
          {
            id: optionId,
            label: '옵션',
            required: true,
            choices: detail.skus.map((sku) => ({
              id: sku.id,
              label: sku.optionName,
              priceDelta: getSkuPriceDelta(sku.price),
            })),
          },
        ]
      : [];

  return {
    id: detail.id,
    name: detail.name,
    brand: detail.brand ?? '',
    categoryId: detail.categoryId ?? '',
    price: detail.price,
    listPrice: detail.listPrice,
    priceVisible: detail.priceVisible,
    stockStatus: detail.stockStatus,
    thumbnailUrl: detail.thumbnailUrl,
    summary: detail.summary ?? '',
    detailDescription: detail.detailDescription,
    detailDescriptionFormat: detail.detailDescriptionFormat,
    modelName: detail.modelName,
    images: detail.images,
    options,
    skus: detail.skus.map((sku) => ({
      id: sku.id,
      optionLabels: detail.skus.length > 1 ? [`옵션: ${sku.optionName}`] : [],
      priceDelta: getSkuPriceDelta(sku.price),
      isAvailable: !sku.soldOut && sku.price !== null,
      imageUrl: null,
    })),
    specifications: detail.specifications,
    certifications: detail.certifications,
    shipping: {
      method: '',
      estimate: detail.shippingEstimate ?? '',
      fee: 0,
      countryOfOrigin: detail.countryOfOrigin ?? '',
      policy: '',
    },
    purchaseNotices: [],
    rating: detail.rating,
    reviewCount: detail.reviewCount,
    createdAt: '',
    isFeatured: detail.isFeatured,
  };
}

export function toCollectionProduct(detail: ProductDetailItem): Product {
  return 'kind' in detail ? mapApiProductDetailToProduct(detail) : detail;
}

/** 현재 화면에서 사용하는 API만 요청해 무관한 실패가 화면에 섞이지 않게 합니다. */
export function useMyPageData(
  productIds: string[],
  scope: MyPageDataScope,
  memberId: string | null,
  orderNo?: string,
) {
  const uniqueProductIds = [...new Set(productIds)].sort();
  // 찜은 서버 목록(useWishlistPage)이 따로 맡아 상품 상세 N+1 조회를 하지 않습니다.
  const isCollection = scope === 'recent';
  return useQuery({
    queryKey: isCollection
      ? [...queryKeys.members.all, 'mypage', scope, uniqueProductIds]
      : [...queryKeys.myPage.byMember(memberId ?? 'anonymous'), scope, uniqueProductIds],
    enabled: scope !== 'wishlist' && (isCollection || Boolean(memberId)),
    queryFn: async ({ signal }): Promise<MyPageData> => {
      const api = await getShopApi();
      const uniqueProductIds = [...new Set(productIds)];

      if (isCollection) {
        // 404 한 번만으로 삭제라고 단정하지 않습니다. 404면 한 번 더 조회하고, 다시 404일 때만 삭제 후보로 봅니다.
        const fetchCollectionProduct = async (productId: string) => {
          try {
            return await api.products.getDetailById(productId, { signal });
          } catch (error) {
            if (!isProductGone(error) || signal.aborted) throw error;
            return api.products.getDetailById(productId, { signal });
          }
        };
        const productResults = await Promise.allSettled(
          uniqueProductIds.map((productId) => fetchCollectionProduct(productId)),
        );
        if (signal.aborted) {
          const rejectedProduct = productResults.find((result) => result.status === 'rejected');
          if (rejectedProduct?.status === 'rejected') throw rejectedProduct.reason;
        }
        const products: Product[] = [];
        const unavailableProductIds: string[] = [];
        const deletedProductIds: string[] = [];
        productResults.forEach((result, index) => {
          const productId = uniqueProductIds[index];
          if (!productId) return;
          if (result.status === 'rejected') {
            // 재조회까지 404인 상품은 삭제·판매 중지 후보입니다(사용자가 정리를 누를 때만 목록에서 빠집니다).
            // 그 밖의 실패(네트워크·서버 오류)는 다시 시도할 수 있도록 남깁니다.
            if (isProductGone(result.reason)) deletedProductIds.push(productId);
            else unavailableProductIds.push(productId);
            return;
          }
          if ('kind' in result.value && result.value.skus.length === 0) {
            unavailableProductIds.push(productId);
            return;
          }
          products.push(toCollectionProduct(result.value));
        });

        return {
          member: null,
          orders: [],
          claims: [],
          coupons: [],
          couponOffers: [],
          points: [],
          addresses: [],
          products,
          unavailableProductIds,
          deletedProductIds,
          loadWarnings: unavailableProductIds.length
            ? [
                '일부 상품 정보를 불러오지 못했습니다. 다시 시도하거나 해당 항목을 목록에서 삭제할 수 있습니다.',
              ]
            : [],
        };
      }

      const member = await api.members.getCurrent({ signal });
      if (scope === 'orders' || scope === 'dashboard') {
        if (!api.orders.listBuyerSummaries)
          throw new Error('실제 주문 목록 API를 사용할 수 없습니다.');
        const buyerOrders = await api.orders.listBuyerSummaries(0, { signal });
        return {
          member,
          buyerOrders,
          orders: [],
          claims: [],
          coupons: [],
          couponOffers: [],
          points: [],
          addresses: [],
          products: [],
          unavailableProductIds: [],
          loadWarnings: [],
        };
      }
      if (scope === 'order-detail' && orderNo) {
        if (!api.orders.getBuyerDetail) throw new Error('실제 주문 상세 API를 사용할 수 없습니다.');
        const buyerOrderDetail = await api.orders.getBuyerDetail(orderNo, { signal });
        return {
          member,
          buyerOrders: [],
          buyerOrderDetail,
          orders: [],
          claims: [],
          coupons: [],
          couponOffers: [],
          points: [],
          addresses: [],
          products: [],
          unavailableProductIds: [],
          loadWarnings: [],
        };
      }

      if (scope === 'claims') {
        if (!api.claims.listBuyerPage) throw new Error('실제 신청 목록 API를 사용할 수 없습니다.');
        const [claimsPage, orders] = await Promise.all([
          api.claims.listBuyerPage(0, 20, { signal }),
          api.orders.listByMember(member.id, { signal }),
        ]);
        return {
          member,
          orders,
          claims: claimsPage.items,
          claimsPage,
          coupons: [],
          couponOffers: [],
          points: [],
          addresses: [],
          products: [],
          unavailableProductIds: [],
          loadWarnings: [],
        };
      }
      if (scope === 'claim-new') {
        if (!api.orders.listBuyerDetailsPage)
          throw new Error('실제 주문 페이지 API를 사용할 수 없습니다.');
        const [buyerOrderPage, addresses] = await Promise.all([
          api.orders.listBuyerDetailsPage(0, 20, { signal }),
          api.addresses.list({ signal }),
        ]);
        return {
          member,
          orders: buyerOrderPage.items,
          buyerOrderPage,
          claims: [],
          coupons: [],
          couponOffers: [],
          points: [],
          addresses,
          products: [],
          unavailableProductIds: [],
          loadWarnings: [],
        };
      }
      if (scope === 'coupons') {
        const [coupons, couponOffers] = await Promise.all([
          api.coupons.historyList({ signal }),
          api.coupons.availableList({ signal }),
        ]);
        return {
          member,
          orders: [],
          claims: [],
          coupons,
          couponOffers,
          points: [],
          addresses: [],
          products: [],
          unavailableProductIds: [],
          loadWarnings: [],
        };
      }
      if (scope === 'points') {
        if (!api.points.listBuyerPage)
          throw new Error('실제 적립금 페이지 API를 사용할 수 없습니다.');
        const [pointsPage, pointsBalance] = await Promise.all([
          api.points.listBuyerPage(0, 20, { signal }),
          api.points.getBuyerBalance?.({ signal }) ?? Promise.resolve(undefined),
        ]);
        return {
          member,
          orders: [],
          claims: [],
          coupons: [],
          couponOffers: [],
          points: pointsPage.items,
          pointsPage,
          pointsBalance,
          addresses: [],
          products: [],
          unavailableProductIds: [],
          loadWarnings: [],
        };
      }

      const addresses = scope === 'addresses' ? await api.addresses.list({ signal }) : [];

      return {
        member,
        orders: [],
        claims: [],
        coupons: [],
        couponOffers: [],
        points: [],
        addresses,
        products: [],
        unavailableProductIds: [],
        loadWarnings: [],
      };
    },
  });
}
