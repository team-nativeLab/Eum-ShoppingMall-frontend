'use client';
import { queryKeys } from '@eum/api/query-keys';
import { useQuery } from '@tanstack/react-query';
import type { ApiProductDetail, Product, ProductDetailItem } from '@eum/api/types';
import { getShopApi } from '@/lib/shop-api';
import { getWebApiConfig } from '@/lib/api-config';
import type { MyPageData, MyPageDataScope } from './mypage-data';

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

function toCollectionProduct(detail: ProductDetailItem): Product {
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
  const isCollection = scope === 'wishlist' || scope === 'recent';
  return useQuery({
    queryKey: isCollection
      ? [...queryKeys.members.all, 'mypage', scope, uniqueProductIds]
      : [...queryKeys.myPage.byMember(memberId ?? 'anonymous'), scope, uniqueProductIds],
    enabled: isCollection || Boolean(memberId),
    queryFn: async ({ signal }): Promise<MyPageData> => {
      const api = await getShopApi();
      const uniqueProductIds = [...new Set(productIds)];

      if (isCollection) {
        const productResults = await Promise.allSettled(
          uniqueProductIds.map((productId) => api.products.getDetailById(productId, { signal })),
        );
        if (signal.aborted) {
          const rejectedProduct = productResults.find((result) => result.status === 'rejected');
          if (rejectedProduct?.status === 'rejected') throw rejectedProduct.reason;
        }
        const products: Product[] = [];
        const unavailableProductIds: string[] = [];
        productResults.forEach((result, index) => {
          const productId = uniqueProductIds[index];
          if (result.status === 'rejected') {
            if (productId) unavailableProductIds.push(productId);
            return;
          }
          if ('kind' in result.value && result.value.skus.length === 0) {
            if (productId) unavailableProductIds.push(productId);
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
          loadWarnings: unavailableProductIds.length
            ? [
                '일부 상품 정보를 불러오지 못했습니다. 다시 시도하거나 해당 항목을 목록에서 삭제할 수 있습니다.',
              ]
            : [],
        };
      }

      const member = await api.members.getCurrent({ signal });
      const isRealMode = getWebApiConfig().mode === 'real';
      if (isRealMode && (scope === 'orders' || scope === 'dashboard')) {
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
      if (isRealMode && scope === 'order-detail' && orderNo) {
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

      if (isRealMode && scope === 'claims') {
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
      if (isRealMode && scope === 'claim-new') {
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
      if (isRealMode && scope === 'coupons') {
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
      if (isRealMode && scope === 'points') {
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

      const needsOrders =
        (!isRealMode && scope === 'dashboard') ||
        scope === 'orders' ||
        scope === 'order-detail' ||
        (!isRealMode && (scope === 'claims' || scope === 'claim-new'));
      const needsClaims = !isRealMode && scope === 'claims';
      const needsCoupons = !isRealMode && (scope === 'dashboard' || scope === 'coupons');
      const needsPoints = !isRealMode && scope === 'points' && member.pointBalance !== undefined;
      const needsAddresses = scope === 'addresses' || scope === 'claim-new';
      const [orders, claims, coupons, points, addresses] = await Promise.all([
        needsOrders ? api.orders.listByMember(member.id, { signal }) : Promise.resolve([]),
        needsClaims ? api.claims.listByMember(member.id, { signal }) : Promise.resolve([]),
        needsCoupons
          ? scope === 'coupons'
            ? api.coupons.historyList({ signal })
            : api.coupons.list({ signal })
          : Promise.resolve([]),
        needsPoints ? api.points.list({ signal }) : Promise.resolve([]),
        needsAddresses ? api.addresses.list({ signal }) : Promise.resolve([]),
      ]);
      const couponOffers = scope === 'coupons' ? await api.coupons.availableList({ signal }) : [];

      return {
        member,
        orders,
        claims,
        coupons,
        couponOffers,
        points,
        addresses,
        products: [],
        unavailableProductIds: [],
        loadWarnings: [],
      };
    },
  });
}
