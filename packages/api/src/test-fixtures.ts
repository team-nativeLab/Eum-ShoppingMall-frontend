import type { MockApiConfig } from './config';
import type { CartItem, Product } from './types';

/** 테스트용 상품을 만드는 함수. 필요한 값만 덮어씁니다. */
export function buildProduct(overrides: Partial<Product> = {}): Product {
  return {
    id: 'prd-test',
    name: '테스트 상품',
    brand: '테스트 브랜드',
    categoryId: 'cat-test',
    price: 10000,
    listPrice: null,
    priceVisible: true,
    stockStatus: 'inStock',
    thumbnailUrl: null,
    summary: '',
    modelName: null,
    images: [],
    options: [],
    specifications: [],
    certifications: [],
    shipping: {
      method: '일반 배송',
      estimate: '2~3일 이내 출고',
      fee: 0,
      countryOfOrigin: '대한민국',
      policy: '',
    },
    purchaseNotices: [],
    rating: null,
    reviewCount: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
    isFeatured: false,
    ...overrides,
  };
}

/** 테스트용 장바구니 항목을 만드는 함수 */
export function buildCartItem(product: Product, quantity = 1): CartItem {
  return {
    id: `cart-${product.id}`,
    productId: product.id,
    quantity,
    optionId: null,
    optionLabel: null,
    product,
  };
}

/** 테스트용 mock adapter 설정(응답 지연 0) */
export function buildMockConfig(overrides: Partial<MockApiConfig> = {}): MockApiConfig {
  return {
    mode: 'mock',
    baseUrl: '',
    mockLatencyMs: 0,
    mockScenario: 'normal',
    isProduction: false,
    isMockAllowedInProduction: false,
    ...overrides,
  };
}
