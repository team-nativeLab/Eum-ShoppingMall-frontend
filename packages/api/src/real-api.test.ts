import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, InquirySubmitUnconfirmedError } from './errors';
import { createRealApi as createRealApiWithoutAdminAuth } from './real-api';
import { buildMockConfig } from './test-fixtures';
import type { AdminBrandInput, AdminOrderUpdate, AdminSupplierInput } from './shop-api';
import type { Address, CompanyInfo, CreateOrderInput } from './types';

/** 일반 API 계약 테스트는 격리된 테스트용 Admin 자격 증명을 사용합니다. */
function createRealApi(
  config: Parameters<typeof createRealApiWithoutAdminAuth>[0],
  options: Parameters<typeof createRealApiWithoutAdminAuth>[1] = {},
) {
  return createRealApiWithoutAdminAuth(config, {
    getAdminAuthorizationHeader: async () => 'Bearer test-admin-token',
    ...options,
  });
}

afterEach(() => vi.unstubAllGlobals());

describe('Admin claim response mapping', () => {
  const validAdminClaim = {
    id: 12,
    orderNo: 'EUM-12',
    type: 'RETURN',
    status: 'PROCESSING',
    requestedAt: '2026-12-01T00:00:00Z',
    items: [],
    statusHistory: [],
  };

  it.each(['toString', '__proto__'])('rejects inherited status key %s', (status) => {
    const maliciousClaim = JSON.parse(JSON.stringify({ ...validAdminClaim, status })) as unknown;
    stubApiResponse(maliciousClaim);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );

    return expect(api.claims.adminGetById('12')).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
  });

  it.each(['toString', '__proto__'])('rejects inherited status history key %s', (status) => {
    const maliciousClaim = {
      ...validAdminClaim,
      statusHistory: [
        {
          status,
          occurredAt: '2026-12-01T00:00:00Z',
        },
      ],
    };
    stubApiResponse(maliciousClaim);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );

    return expect(api.claims.adminGetById('12')).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
  });
});

describe('real claims.completeAdmin cancellation mapping', () => {
  it('validates the current claim type and sends only reason plus refundAccount', async () => {
    const currentClaim = {
      id: 12,
      orderNo: 'EUM-12',
      type: 'CANCEL',
      status: 'PROCESSING',
      reason: '단순 변심',
      requestedAt: '2026-12-01T00:00:00Z',
      items: [],
      statusHistory: [],
    };
    const completedClaim = { ...currentClaim, status: 'COMPLETED' };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        rawJsonResponse({ success: true, code: 'SUCCESS', message: 'OK', data: currentClaim }, 200),
      )
      .mockResolvedValueOnce(
        rawJsonResponse(
          { success: true, code: 'SUCCESS', message: 'OK', data: completedClaim },
          200,
        ),
      );
    vi.stubGlobal('fetch', fetchMock);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );

    await expect(
      api.claims.completeAdmin('12', {
        claimType: 'cancel',
        reason: '단순 변심',
        refundAccount: {
          bankCode: '004',
          accountNumber: '0123456789',
          holderName: '홍길동',
        },
      }),
    ).resolves.toMatchObject({ id: '12', type: 'cancel', status: 'completed' });

    const [url, request] = fetchMock.mock.calls[1] ?? [];
    expect(String(url)).toBe('https://api.example.test/api/v1/admin/claims/12/complete');
    expect(request?.method).toBe('POST');
    expect(JSON.parse(String(request?.body))).toEqual({
      reason: '단순 변심',
      refundAccount: {
        bankCode: '004',
        accountNumber: '0123456789',
        holderName: '홍길동',
      },
    });
  });

  it.each([
    [
      '성공 envelope',
      { success: true, code: 'CANCEL_PENDING_CONFIRMATION', message: '확인 중', data: null },
    ],
    ['오류 envelope', { success: false, code: 'CANCEL_PENDING_CONFIRMATION', message: '확인 중' }],
  ])('202 %s는 pending 오류로 반환하고 재전송하지 않는다', async (_label, envelope) => {
    const currentClaim = {
      id: 12,
      orderNo: 'EUM-12',
      type: 'CANCEL',
      status: 'PROCESSING',
      reason: '단순 변심',
      requestedAt: '2026-12-01T00:00:00Z',
      items: [],
      statusHistory: [],
    };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        rawJsonResponse({ success: true, code: 'SUCCESS', message: 'OK', data: currentClaim }, 200),
      )
      .mockResolvedValueOnce(rawJsonResponse(envelope, 202));
    vi.stubGlobal('fetch', fetchMock);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );

    await expect(
      api.claims.completeAdmin('12', { claimType: 'cancel', reason: '단순 변심' }),
    ).rejects.toMatchObject({ status: 202, serverCode: 'CANCEL_PENDING_CONFIRMATION' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does not label a non-cancel 202 response as cancel pending confirmation', async () => {
    const currentClaim = {
      id: 12,
      orderNo: 'EUM-12',
      type: 'RETURN',
      status: 'PROCESSING',
      reason: '상품 불량',
      requestedAt: '2026-12-01T00:00:00Z',
      items: [],
      statusHistory: [],
    };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        rawJsonResponse({ success: true, code: 'SUCCESS', message: 'OK', data: currentClaim }, 200),
      )
      .mockResolvedValueOnce(
        rawJsonResponse(
          { success: true, code: 'CANCEL_PENDING_CONFIRMATION', message: '확인 중', data: null },
          202,
        ),
      );
    vi.stubGlobal('fetch', fetchMock);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );

    await expect(
      api.claims.completeAdmin('12', { claimType: 'return', reason: '상품 불량' }),
    ).rejects.toMatchObject({ status: 202, serverCode: 'CLAIM_COMPLETION_PENDING' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe('buyer claim attachment request mapping', () => {
  it('preserves the uploaded fileKey when submitting a buyer claim', async () => {
    const claimResponse = {
      id: 23,
      orderNo: 'EUM-1',
      type: 'RETURN',
      status: 'REQUESTED',
      reason: '상품 불량·파손',
      description: '포장 손상',
      requestedAt: '2026-12-12T09:00:00+09:00',
      items: [],
      returnMethod: 'PICKUP',
      returnAddress: {
        recipient: '회원',
        recipientPhone: '01000000000',
        zipCode: '00000',
        address: '서울',
        addressDetail: null,
      },
      attachments: [{ fileName: 'damage.jpg', mimeType: 'image/jpeg', sizeBytes: 512 }],
    };
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, _options?: RequestInit) =>
        new Response(JSON.stringify({ success: true, data: claimResponse }), { status: 201 }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
      { getAuthorizationHeader: async () => 'Bearer web-member' },
    );

    await api.claims.submitBuyer?.('EUM-1', {
      orderId: 'EUM-1',
      type: 'return',
      reason: '상품 불량·파손',
      description: '포장 손상',
      items: [{ productId: '12', orderItemId: '99', quantity: 1 }],
      returnMethod: 'pickup',
      returnAddress: {
        recipientName: '회원',
        phone: '01000000000',
        postalCode: '00000',
        address1: '서울',
        address2: '',
      },
      attachments: [
        {
          fileName: 'damage.jpg',
          mimeType: 'image/jpeg',
          sizeBytes: 512,
          fileKey: 'claim-photo-key',
        },
      ],
    });

    const request = fetchMock.mock.calls[0]?.[1];
    expect(JSON.parse(String(request?.body))).toMatchObject({
      items: [{ orderItemId: 99, quantity: 1 }],
      attachments: [{ fileName: 'damage.jpg', fileKey: 'claim-photo-key' }],
    });
  });
});

function stubApiResponse(data: unknown) {
  const fetchMock = vi.fn(
    async (_input: RequestInfo | URL, _options?: RequestInit) =>
      new Response(JSON.stringify({ success: true, data }), { status: 200 }),
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function brandDetailResponse(overrides: Record<string, unknown> = {}) {
  return {
    id: 12,
    name: '이음 안전',
    englishName: null,
    logoUrl: null,
    logoSettings: { fit: 'contain', width: 240, height: 96 },
    accentColor: '#1D4ED8',
    tagline: '현장 안전',
    productCount: 3,
    coverImageUrl: 'https://images.example.test/cover.jpg',
    coverSettings: { fit: 'cover', width: 1200, height: 704 },
    mainField: '안전모',
    originCountry: '대한민국',
    certification: 'KC 인증',
    story: { title: '브랜드 스토리', body: '본문' },
    ...overrides,
  };
}

function inquiryResponse(overrides: Record<string, unknown> = {}) {
  return {
    id: 77,
    inquiryType: '배송',
    title: '배송 문의',
    content: '언제 출고되나요?',
    answer: null,
    status: 'RECEIVED',
    createdAt: '2026-12-01T09:00:00+09:00',
    ...overrides,
  };
}

function rawJsonResponse(body: unknown, status: number) {
  return new Response(JSON.stringify(body), { status });
}

function productDetailResponse(overrides: Record<string, unknown> = {}) {
  return {
    id: 12,
    categoryId: null,
    name: '안전모',
    brand: null,
    description: '상품 설명',
    imageUrl: 'https://images.example.test/main.jpg',
    price: 12000,
    listPrice: 15000,
    priceVisible: true,
    certifications: [{ code: 'KCS', label: 'KCs 안전인증' }],
    status: 'ON_SALE',
    soldOut: false,
    skus: [{ id: 1201, optionName: '기본', price: 12000, soldOut: false }],
    rating: 4.5,
    reviewCount: 3,
    modelName: null,
    summary: null,
    countryOfOrigin: '대한민국',
    shippingEstimate: '3일 이내 출고',
    descriptionFormat: 'RICH_V1',
    images: [{ url: 'https://images.example.test/gallery.jpg', alt: '안전모 옆면' }],
    specifications: [{ label: '재질', value: '합성수지' }],
    featured: false,
    todayDeal: false,
    ...overrides,
  };
}

function couponScopeResponse(overrides: Record<string, unknown> = {}) {
  return {
    couponType: 'ORDER',
    targetType: 'ALL',
    memberTarget: 'ALL',
    productIds: [],
    categoryIds: [],
    ...overrides,
  };
}

function homeResponse(overrides: Record<string, unknown> = {}) {
  return {
    heroSlides: [
      {
        id: 1,
        eyebrow: '현장 안전',
        title: ['안전한 하루'],
        description: '설명',
        tagline: [],
        imageUrl: 'https://images.example.test/hero.jpg',
        destination: '/about',
        ctaLabel: '보기',
        secondaryCta: {
          label: '안내',
          destination: 'https://evil.example/path',
        },
      },
    ],
    promoBanners: [
      {
        id: 2,
        title: ['프로모션'],
        description: '설명',
        imageUrl: 'https://images.example.test/promo.jpg',
      },
    ],
    serviceBenefits: [{ id: 3, title: '배송 안내', description: '설명', visible: true }],
    featuredProducts: [
      {
        id: 12,
        name: '안전모',
        brand: null,
        categoryId: null,
        imageUrl: null,
        price: 12000,
        listPrice: null,
        priceVisible: true,
        status: 'ON_SALE',
        soldOut: false,
        optionRequired: true,
        certifications: [],
        rating: null,
        reviewCount: 0,
        featured: true,
        todayDeal: false,
      },
    ],
    newProducts: [
      {
        id: 13,
        name: '안전화',
        brand: '이음',
        categoryId: 3,
        imageUrl: null,
        price: 30000,
        listPrice: null,
        priceVisible: true,
        status: 'ON_SALE',
        soldOut: false,
        optionRequired: false,
        defaultSkuId: 130,
        certifications: [],
        rating: null,
        reviewCount: 0,
        featured: false,
        todayDeal: false,
      },
    ],
    banners: [{ id: 999 }],
    ...overrides,
  };
}

function adminHomeLayoutResponse(overrides: Record<string, unknown> = {}) {
  return {
    heroSlides: [
      {
        id: 'hero-main',
        eyebrow: '현장 안전',
        title: ['안전한 하루'],
        description: '설명',
        tagline: ['안전', '신뢰'],
        imageUrl: '/assets/hero.jpg',
        destination: 'https://shop.example.test/safety',
        ctaLabel: '둘러보기',
        secondaryCta: {
          label: '안내',
          destination: 'https://shop.example.test/guide',
        },
      },
    ],
    promoBanners: [
      {
        id: 'promo-spring',
        title: ['프로모션'],
        description: '프로모션 설명',
        imageUrl: 'https://images.example.test/promo.jpg',
      },
    ],
    serviceBenefits: [
      {
        id: 'shipping-benefit',
        title: '배송 안내',
        description: '서비스 설명',
        visible: false,
      },
    ],
    featuredProductIds: [12, 34],
    ...overrides,
  };
}

function adminDashboardResponse(overrides: Record<string, unknown> = {}) {
  return {
    period: 'WEEK',
    from: '2026-11-23T00:00:00.000Z',
    paidOrderCount: 12,
    salesAmount: 345000,
    newMemberCount: 4,
    pendingInquiryCount: 3,
    ...overrides,
  };
}

function adminCategoryResponse(overrides: Record<string, unknown> = {}) {
  return {
    id: 17,
    parentId: null,
    name: '안전용품',
    slug: 'safety-supplies',
    description: null,
    iconKey: null,
    sortOrder: 0,
    active: true,
    ...overrides,
  };
}

function adminBrandResponse(overrides: Record<string, unknown> = {}) {
  return {
    id: 28,
    name: '안전 브랜드',
    englishName: 'Safety Brand',
    logoUrl: 'https://cdn.example.test/logo.png',
    tagline: '현장 안전',
    coverImageUrl: 'https://cdn.example.test/cover.png',
    mainField: '보호구',
    originCountry: '대한민국',
    certification: 'KCs',
    storyTitle: null,
    storyBody: null,
    visible: true,
    featured: true,
    sortOrder: 4,
    productCount: 3,
    accentColor: '#2F6F62',
    logoSettings: { fit: 'contain', width: 240, height: 96 },
    coverSettings: { fit: 'cover', width: 1200, height: 704 },
    ...overrides,
  };
}

function purchaseGroupResponse(overrides: Record<string, unknown> = {}) {
  return {
    supplierId: 39,
    supplierName: '한결 자재',
    orderDeadlineDays: 2,
    autoOrderEnabled: false,
    windowStartedAt: '2026-12-07T10:00:00+09:00',
    windowClosesAt: '2026-12-09T10:00:00+09:00',
    windowState: 'waiting',
    lines: [
      {
        orderId: 901,
        lineIndex: 0,
        orderNumber: 'ORD-901',
        orderedAt: '2026-12-07T10:00:00+09:00',
        productName: '안전모',
        optionName: '흰색',
        quantity: 2,
        orderStatus: 'paid',
        sentAt: null,
        purchaseStage: 'waiting',
      },
    ],
    ...overrides,
  };
}

function unassignedPurchaseGroupResponse() {
  return {
    supplierId: null,
    supplierName: '발주처 미지정',
    orderDeadlineDays: null,
    autoOrderEnabled: false,
    windowStartedAt: null,
    windowClosesAt: null,
    windowState: 'empty',
    lines: [],
  };
}

function adminOrderDetailResponse(overrides: Record<string, unknown> = {}) {
  return {
    id: 7,
    orderNo: 'O-7',
    memberId: 4,
    status: 'PREPARING',
    orderName: '안전모',
    itemAmount: 12000,
    discountAmount: 0,
    shippingFee: 0,
    totalAmount: 12000,
    createdAt: '2026-01-01T00:00:00Z',
    paidAt: null,
    shippingAddress: null,
    courier: null,
    trackingNumber: null,
    items: [],
    payment: null,
    cancelReason: null,
    cancelledByMemberId: null,
    cancelledAt: null,
    adminMemo: null,
    statusHistory: [],
    ...overrides,
  };
}

function adminSupplierResponse(overrides: Record<string, unknown> = {}) {
  return {
    id: 39,
    companyName: '안전 발주처',
    contactName: '담당자',
    contactPhone: '02-1234-5678',
    contactEmail: 'contact@example.test',
    orderChannel: 'EMAIL',
    orderEmail: 'orders@example.test',
    orderFax: null,
    address: '서울시',
    memo: '납기 확인',
    ...overrides,
  };
}

describe('real ShopApi stubs', () => {
  it('uses buyer refund, claim, coupon, point, and event endpoints with validated data', async () => {
    const paths: string[] = [];
    const coupon = {
      id: 3,
      couponId: 8,
      name: '신규 쿠폰',
      discountType: 'AMOUNT',
      discountValue: 1000,
      maxDiscountAmount: null,
      minOrderAmount: 0,
      expiresAt: '2026-12-31T23:59:00+09:00',
      status: 'AVAILABLE',
      issuedAt: '2026-12-01T09:00:00+09:00',
      usedAt: null,
      ...couponScopeResponse({
        couponType: 'PRODUCT',
        targetType: 'PRODUCTS',
        memberTarget: 'BUSINESS',
        productIds: [12, 13],
      }),
    };
    const event = {
      id: 4,
      title: '이벤트',
      subtitle: '',
      status: 'ONGOING',
      startAt: '2026-12-01T00:00:00+09:00',
      endAt: '2026-12-31T23:59:00+09:00',
      eyebrow: '',
      heroTitle: ['이벤트'],
      heroDescription: '',
      body: '',
      sections: [],
      searchKeyword: '',
    };
    const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
      const url = new URL(String(input));
      paths.push(`${url.pathname}${url.search}`);
      let data: unknown = [];
      if (url.pathname === '/api/v1/refund-banks') data = [{ code: '88', name: '신한은행' }];
      if (url.pathname.endsWith('/refund-account/verify')) data = { valid: false };
      if (url.pathname === '/api/v1/me/claims')
        data = {
          content: [],
          page: 0,
          size: 20,
          totalElements: 0,
          totalPages: 0,
        };
      if (url.pathname === '/api/v1/me/coupons') data = [coupon];
      if (url.pathname === '/api/v1/me/coupons/offers')
        data = [
          {
            id: 8,
            name: '신규 쿠폰',
            discountType: 'AMOUNT',
            discountValue: 1000,
            maxDiscountAmount: null,
            minOrderAmount: 0,
            expiresAt: '2026-12-31T23:59:00+09:00',
            issueMethod: 'DOWNLOAD',
            acquired: false,
            ...couponScopeResponse({ targetType: 'CATEGORIES', categoryIds: [3] }),
          },
          {
            id: 9,
            name: '운영 지급 쿠폰',
            discountType: 'RATE',
            discountValue: 10,
            maxDiscountAmount: 5000,
            minOrderAmount: 0,
            expiresAt: '2026-12-31T23:59:00+09:00',
            issueMethod: 'ADMIN',
            acquired: true,
            ...couponScopeResponse(),
          },
        ];
      if (url.pathname === '/api/v1/me/points')
        data = {
          balance: 2500,
          history: {
            content: [],
            page: 0,
            size: 20,
            totalElements: 0,
            totalPages: 0,
          },
        };
      if (url.pathname === '/api/v1/events') data = [event];
      return new Response(
        JSON.stringify({
          success: true,
          code: 'SUCCESS',
          message: 'OK',
          data,
        }),
        {
          status: 200,
        },
      );
    });
    vi.stubGlobal('fetch', fetchMock);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
      { getAuthorizationHeader: async () => 'Bearer web-member' },
    );
    await expect(api.orders.listRefundBanks?.()).resolves.toEqual([
      { code: '88', name: '신한은행' },
    ]);
    await expect(
      api.orders.verifyRefundAccount?.('EUM-123', {
        bankCode: '88',
        accountNumber: '12345678',
        holderName: '홍길동',
      }),
    ).resolves.toBe(false);
    await expect(api.claims.listBuyerPage?.()).resolves.toMatchObject({
      items: [],
      page: 0,
    });
    await expect(api.coupons.historyList()).resolves.toMatchObject([
      {
        id: '3',
        status: 'available',
        couponType: 'PRODUCT',
        targetType: 'PRODUCTS',
        memberTarget: 'BUSINESS',
        productIds: ['12', '13'],
        categoryIds: [],
        issuedAt: '2026-12-01T09:00:00+09:00',
        usedAt: null,
      },
    ]);
    await expect(api.coupons.availableList()).resolves.toMatchObject([
      {
        id: '8',
        issueMethod: 'download',
        isAcquired: false,
        targetType: 'CATEGORIES',
        categoryIds: ['3'],
      },
      { id: '9', issueMethod: 'admin', isAcquired: true, couponType: 'ORDER' },
    ]);
    await expect(api.points.getBuyerBalance?.()).resolves.toBe(2500);
    await expect(api.points.list()).resolves.toEqual([]);
    await expect(api.events.list()).resolves.toMatchObject([{ id: '4', status: 'ongoing' }]);
    expect(paths).toContain('/api/v1/me/claims?page=0&size=20&sort=requestedAt%2Cdesc');
    expect(fetchMock.mock.calls.every(([, init]) => init?.credentials === 'omit')).toBe(true);
  });

  it('preserves buyer page metadata and sends requested zero-based page and size', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      const page = Number(url.searchParams.get('page'));
      const size = Number(url.searchParams.get('size'));
      const data = url.pathname.endsWith('/points')
        ? {
            balance: 500,
            history: {
              content: [],
              page,
              size,
              totalElements: 27,
              totalPages: Math.ceil(27 / size),
            },
          }
        : {
            content: [],
            page,
            size,
            totalElements: 27,
            totalPages: Math.ceil(27 / size),
          };
      return rawJsonResponse({ success: true, code: 'SUCCESS', message: 'OK', data }, 200);
    });
    vi.stubGlobal('fetch', fetchMock);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
      { getAuthorizationHeader: async () => 'Bearer web-member' },
    );

    await expect(api.claims.listBuyerPage?.(1, 7)).resolves.toMatchObject({
      page: 1,
      pageSize: 7,
      totalCount: 27,
    });
    await expect(api.points.listBuyerPage?.(2, 9)).resolves.toMatchObject({
      page: 2,
      pageSize: 9,
      totalCount: 27,
    });
    expect(
      fetchMock.mock.calls.map(([input]) => new URL(String(input)).searchParams.get('page')),
    ).toEqual(['1', '2']);
  });

  it('finds buyer claim details across server-reported pages', async () => {
    const responseClaim = (id: number) => ({
      id,
      orderNo: 'EUM-CLAIM-1',
      type: 'RETURN',
      status: 'PROCESSING',
      reason: '상품 불량',
      description: '상세 설명',
      items: [
        {
          orderItemId: 10,
          productId: 12,
          skuId: 120,
          productName: '안전화',
          optionName: '270',
          orderPrice: 25000,
          quantity: 1,
        },
      ],
      returnMethod: 'DIRECT',
      returnAddress: null,
      attachments: [],
      requestedAt: '2026-12-01T09:00:00+09:00',
    });
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      const page = Number(url.searchParams.get('page'));
      const content = page === 0 ? [responseClaim(70)] : [responseClaim(81)];
      return rawJsonResponse(
        {
          success: true,
          code: 'SUCCESS',
          message: 'OK',
          data: { content, page, size: 20, totalElements: 21, totalPages: 2 },
        },
        200,
      );
    });
    vi.stubGlobal('fetch', fetchMock);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
      { getAuthorizationHeader: async () => 'Bearer web-member' },
    );

    await expect(api.claims.getBuyerById?.('81')).resolves.toMatchObject({
      id: '81',
      items: [
        {
          orderItemId: '10',
          productId: '12',
          skuId: '120',
          productName: '안전화',
          optionName: '270',
          unitPrice: 25000,
        },
      ],
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(
      fetchMock.mock.calls.map(([input]) => new URL(String(input)).searchParams.get('page')),
    ).toEqual(['0', '1']);
  });

  it('marks a successful claim response with malformed data as unconfirmed', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        rawJsonResponse({ success: true, code: 'SUCCESS', message: 'OK' }, 201),
      )
      .mockResolvedValueOnce(
        rawJsonResponse({ success: true, code: 'SUCCESS', message: 'OK', data: {} }, 201),
      );
    vi.stubGlobal('fetch', fetchMock);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
      { getAuthorizationHeader: async () => 'Bearer web-member' },
    );
    const input = {
      orderId: 'EUM-1',
      type: 'cancel' as const,
      reason: '주문 변경',
      description: '주문 취소 요청',
      items: [],
    };
    await expect(api.claims.submitBuyer?.('EUM-1', input)).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
      status: 201,
    });
    await expect(api.claims.submitBuyer?.('EUM-1', input)).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
      serverCode: 'CLAIM_ACCEPTED_UNVERIFIED',
    });
  });

  it('maps buyer orders and sends cancel only through the cancellable endpoint', async () => {
    const summary = {
      orderNo: 'EUM-123',
      status: 'PAID',
      orderName: '안전모 외 1건',
      totalAmount: 15000,
      createdAt: '2026-11-30T09:00:00+09:00',
      cancellable: true,
    };
    const detail = {
      ...summary,
      refundAccountRequired: false,
      itemAmount: 10000,
      discountAmount: 0,
      couponDiscountAmount: 0,
      businessDiscountAmount: 0,
      firstPurchaseDiscountAmount: 0,
      pointsUsed: 0,
      shippingFee: 5000,
      shippingAddress: {
        recipient: '홍길동',
        recipientPhone: '01012345678',
        zipCode: '12345',
        address: '서울',
        addressDetail: null,
        deliveryRequest: null,
      },
      courier: null,
      trackingNumber: null,
      items: [
        {
          id: 4,
          skuId: 8,
          productName: '안전모',
          optionName: 'L',
          orderPrice: 10000,
          quantity: 1,
          returnedQuantity: 0,
          status: 'ORDERED',
        },
      ],
    };
    const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
      const url = String(input);
      const response = url.endsWith('/cancel')
        ? { ...detail, status: 'CANCEL_REQUESTED', cancellable: false }
        : url.endsWith('/EUM-123')
          ? detail
          : {
              content: [summary],
              page: Number(new URL(url).searchParams.get('page') ?? 0),
              size: 20,
              totalElements: 1,
              totalPages: 1,
            };
      return new Response(JSON.stringify({ success: true, data: response }), {
        status: 200,
      });
    });
    vi.stubGlobal('fetch', fetchMock);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
      {
        getAuthorizationHeader: async () => 'Bearer member-access',
      },
    );
    await expect(api.orders.listBuyerSummaries?.(0)).resolves.toMatchObject({
      items: [{ orderNo: 'EUM-123', cancellable: true }],
      page: 0,
      pageSize: 20,
      totalCount: 1,
    });
    await expect(api.orders.listBuyerSummaries?.(1)).resolves.toMatchObject({
      items: [{ orderNo: 'EUM-123', cancellable: true }],
      page: 1,
      pageSize: 20,
      totalCount: 1,
    });
    await expect(api.orders.getBuyerDetail?.('EUM-123')).resolves.toMatchObject({
      items: [{ skuId: '8' }],
    });
    const mappedOrder = await api.orders.getById('EUM-123');
    expect(mappedOrder.lines[0]).toMatchObject({
      orderItemId: '4',
      skuId: '8',
      productName: '안전모',
    });
    expect(mappedOrder.lines[0]).not.toHaveProperty('productId');
    await expect(api.orders.cancelBuyerOrder?.('EUM-123')).resolves.toMatchObject({
      status: 'CANCEL_REQUESTED',
      cancellable: false,
    });
    expect(fetchMock.mock.calls.at(-1)?.[1]?.method).toBe('POST');
    expect(String(fetchMock.mock.calls[1]?.[0])).toContain('/api/v1/orders?page=1&size=20');
    for (const [, init] of fetchMock.mock.calls) {
      expect(new Headers(init?.headers).get('authorization')).toBe('Bearer member-access');
      expect(init?.credentials).toBe('omit');
    }
  });

  it('wraps the refund account in the OrderCancelRequest body', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      rawJsonResponse(
        {
          success: true,
          code: 'SUCCESS',
          message: 'OK',
          data: {
            orderNo: 'EUM-CANCEL-1',
            status: 'CANCEL_REQUESTED',
            orderName: '안전모',
            totalAmount: 12000,
            createdAt: '2026-12-01T09:00:00+09:00',
            cancellable: false,
            refundAccountRequired: true,
            itemAmount: 12000,
            discountAmount: 0,
            couponDiscountAmount: 0,
            businessDiscountAmount: 0,
            firstPurchaseDiscountAmount: 0,
            pointsUsed: 0,
            shippingFee: 0,
            shippingAddress: null,
            courier: null,
            trackingNumber: null,
            items: [],
          },
        },
        200,
      ),
    );
    vi.stubGlobal('fetch', fetchMock);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
      { getAuthorizationHeader: async () => 'Bearer web-member' },
    );

    await expect(
      api.orders.cancelBuyerOrderWithRefundAccount?.('EUM-CANCEL-1', {
        bankCode: '88',
        accountNumber: '12345678',
        holderName: '홍길동',
      }),
    ).resolves.toMatchObject({ status: 'CANCEL_REQUESTED' });
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toEqual({
      refundAccount: {
        bankCode: '88',
        accountNumber: '12345678',
        holderName: '홍길동',
      },
    });
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(
      'https://api.example.test/api/v1/orders/EUM-CANCEL-1/cancel',
    );
  });

  it('maps public buyer reviews, summaries, and questions', async () => {
    const responses: unknown[] = [
      {
        content: [
          {
            id: 12,
            authorName: '홍*동',
            rating: 5,
            content: '좋아요',
            optionLabel: 'L',
            createdAt: '2026-11-30T09:00:00+09:00',
            adminReply: null,
            adminRepliedAt: null,
            isMine: false,
          },
        ],
        page: 0,
        size: 20,
        totalElements: 1,
        totalPages: 1,
      },
      {
        productId: 12,
        averageRating: 5,
        totalCount: 1,
        ratingCounts: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 1 },
        photoReviewCount: 0,
      },
      {
        content: [
          {
            id: 21,
            authorName: '김*수',
            title: '문의',
            content: '기밀',
            isPrivate: true,
            status: 'WAITING',
            createdAt: '2026-11-30T09:00:00+09:00',
            answer: '비공개 답변',
            answeredAt: null,
            isMine: false,
          },
        ],
        page: 0,
        size: 20,
        totalElements: 1,
      },
    ];
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) =>
        new Response(JSON.stringify({ success: true, data: responses.shift() }), { status: 200 }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
      {
        getAuthorizationHeader: async () => 'Bearer member-access',
      },
    );
    const reviews = await api.products.listReviews('12');
    expect(reviews.items[0]).toMatchObject({
      productId: '12',
      content: '좋아요',
    });
    expect(reviews.items[0]).not.toHaveProperty('adminReply');
    await expect(api.products.getReviewSummary('12')).resolves.toMatchObject({
      productId: '12',
      totalCount: 1,
      ratingCounts: { 5: 1 },
    });
    await expect(api.products.listQuestions('12')).resolves.toMatchObject({
      items: [
        {
          productId: '12',
          isPrivate: true,
          title: '비밀 문의입니다.',
          body: '',
          answer: null,
        },
      ],
      page: 0,
      pageSize: 20,
      totalCount: 1,
    });
    expect(new Headers(fetchMock.mock.calls[0]?.[1]?.headers).get('authorization')).toBeNull();
    expect(new Headers(fetchMock.mock.calls[2]?.[1]?.headers).get('authorization')).toBe(
      'Bearer member-access',
    );
    expect(fetchMock.mock.calls[2]?.[1]?.credentials).toBe('omit');
  });

  it('converts one-based review UI pages to zero-based API pages', async () => {
    const fetchMock = stubApiResponse({
      content: [],
      page: 0,
      size: 5,
      totalElements: 0,
      totalPages: 0,
    });
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );
    await api.products.listReviews('12', { page: 1, pageSize: 5 });
    await api.products.listReviews('12', { page: 2, pageSize: 5 });
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('/reviews?page=0&size=5');
    expect(String(fetchMock.mock.calls[1]?.[0])).toContain('/reviews?page=1&size=5');
  });

  it('protects buyer order requests and fails closed without an access token', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', fetchMock);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );
    await expect(api.orders.listBuyerSummaries?.()).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('allows anonymous questions and includes optional Bearer auth without cookies', async () => {
    const fetchMock = stubApiResponse({
      content: [
        {
          id: 1,
          authorName: '홍*동',
          title: '비밀 문의입니다.',
          content: null,
          isPrivate: true,
          isMine: false,
          status: 'WAITING',
          createdAt: '2026-11-30T09:00:00+09:00',
          answer: null,
        },
      ],
      page: 0,
      size: 20,
      totalElements: 1,
    });
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
      {
        getAuthorizationHeader: async () => null,
      },
    );
    await expect(api.products.listQuestions('1')).resolves.toMatchObject({
      items: [{ title: '비밀 문의입니다.', body: '', answer: null }],
    });
    expect(fetchMock.mock.calls[0]?.[1]?.credentials).toBe('omit');
    expect(new Headers(fetchMock.mock.calls[0]?.[1]?.headers).get('authorization')).toBeNull();
  });

  it('attaches the optional member Bearer to public product questions and preserves owner content', async () => {
    const fetchMock = stubApiResponse({
      content: [
        {
          id: 2,
          authorName: '나*',
          title: '내 문의',
          content: '내 비밀 내용',
          isPrivate: true,
          isMine: true,
          status: 'ANSWERED',
          createdAt: '2026-11-30T09:00:00+09:00',
          answer: '내 답변',
        },
      ],
      page: 0,
      size: 20,
      totalElements: 1,
    });
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
      {
        getAuthorizationHeader: async () => 'Bearer optional-member',
      },
    );
    await expect(api.products.listQuestions('2')).resolves.toMatchObject({
      items: [
        {
          title: '내 문의',
          body: '내 비밀 내용',
          answer: '내 답변',
          isPrivate: true,
        },
      ],
    });
    expect(new Headers(fetchMock.mock.calls[0]?.[1]?.headers).get('authorization')).toBe(
      'Bearer optional-member',
    );
    expect(fetchMock.mock.calls[0]?.[1]?.credentials).toBe('omit');
  });

  it('maps address CRUD requests to the member address contract and attaches bearer auth', async () => {
    const savedAddress = {
      id: 3,
      label: '집',
      recipient: '홍길동',
      recipientPhone: '01012345678',
      zipCode: '12345',
      address: '서울',
      addressDetail: '1층',
      isDefault: true,
    };
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const method = init?.method;
      const data =
        method === 'DELETE' ? null : { ...savedAddress, label: method === 'PUT' ? '회사' : '집' };
      return new Response(JSON.stringify({ success: true, data }), {
        status: 200,
      });
    });
    vi.stubGlobal('fetch', fetchMock);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
      {
        getAuthorizationHeader: async () => 'Bearer member-access',
      },
    );
    const input = {
      label: '집',
      recipientName: '홍길동',
      phone: '01012345678',
      postalCode: '12345',
      address1: '서울',
      address2: '',
      isDefault: true,
    };
    await expect(api.addresses.create?.(input)).resolves.toMatchObject({
      id: '3',
      isDefault: true,
    });
    await expect(api.addresses.update?.('3', { ...input, label: '회사' })).resolves.toMatchObject({
      label: '회사',
    });
    await expect(api.addresses.delete?.('3')).resolves.toBeUndefined();
    for (const [, init] of fetchMock.mock.calls) {
      expect(new Headers(init?.headers).get('authorization')).toBe('Bearer member-access');
      expect(init?.credentials).toBe('omit');
    }
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toEqual({
      label: '집',
      recipient: '홍길동',
      recipientPhone: '01012345678',
      zipCode: '12345',
      address: '서울',
      isDefault: true,
    });
  });

  it('updates the current member profile only through the authenticated profile endpoint', async () => {
    const fetchMock = vi.fn<typeof fetch>(
      async () =>
        new Response(
          JSON.stringify({
            success: true,
            data: { id: 7, name: '이름', phone: '01012345678' },
          }),
          { status: 200 },
        ),
    );
    vi.stubGlobal('fetch', fetchMock);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
      {
        getAuthorizationHeader: async () => 'Bearer member-access',
      },
    );

    await api.members.updateCurrentProfile?.({ name: '이름' });

    const [input, init] = fetchMock.mock.calls[0]!;
    expect(String(input)).toContain('/api/v1/me');
    expect(init?.method).toBe('PATCH');
    // 휴대폰은 프로필 변경 입력에서 빠졌으므로 요청 body에도 없어야 합니다.
    expect(JSON.parse(String(init?.body))).toEqual({ name: '이름' });
    expect(new Headers(init?.headers).get('authorization')).toBe('Bearer member-access');
    expect(init?.credentials).toBe('omit');
  });

  it('does not send profile fields outside the allowlist in the PATCH body', async () => {
    const fetchMock = vi.fn<typeof fetch>(
      async () =>
        new Response(
          JSON.stringify({
            success: true,
            data: { id: 7, name: '이름', phone: '01012345678' },
          }),
          { status: 200 },
        ),
    );
    vi.stubGlobal('fetch', fetchMock);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
      {
        getAuthorizationHeader: async () => 'Bearer member-access',
      },
    );

    // 변수로 넘겨 호출 타입의 초과 속성 검사를 피하고, 런타임 허용 목록만 검증한다.
    const profileInputWithExtraField = { name: '이름', phone: '01012345678' };
    await api.members.updateCurrentProfile?.(profileInputWithExtraField);

    const [, init] = fetchMock.mock.calls[0]!;
    expect(JSON.parse(String(init?.body))).toEqual({ name: '이름' });
    expect(String(init?.body)).not.toContain('phone');
    expect(String(init?.body)).not.toContain('01012345678');
  });

  it('maps buyer checkout choices and preserves a null free shipping threshold', async () => {
    const fetchMock = stubApiResponse({
      shippingFee: 5000,
      freeShippingThreshold: null,
      freeShippingScope: 'cart',
      baseFeeMode: 'customer',
      deliveryRequests: [{ id: 'call', label: '배송 전 연락' }],
      shippingMethods: [{ id: 'standard', label: '일반 배송', description: '영업일 기준' }],
      paymentMethods: [{ id: 'creditCard', label: '신용카드' }],
    });
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
      {
        getAuthorizationHeader: async () => 'Bearer member-access',
      },
    );
    await expect(api.checkout.getOptions()).resolves.toMatchObject({
      shippingFee: 5000,
      freeShippingThreshold: null,
      shippingMethods: [{ id: 'standard' }],
    });
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('/api/v1/checkout/options');
  });

  it('maps the public shop shipping fee policy without requiring member auth', async () => {
    const fetchMock = stubApiResponse({
      shippingFee: 5000,
      freeShippingThreshold: null,
      updatedAt: null,
    });
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );
    await expect(api.shippingPolicy?.get()).resolves.toEqual({
      shippingFee: 5000,
      freeShippingThreshold: null,
      updatedAt: null,
    });
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('/api/v1/shipping-policy');
    expect(fetchMock.mock.calls[0]?.[1]?.credentials).toBe('omit');
    expect(new Headers(fetchMock.mock.calls[0]?.[1]?.headers).get('authorization')).toBeNull();
  });

  it('maps authenticated cart, server preview and available member coupons', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
      const path = String(input);
      const data = path.includes('/cart')
        ? {
            items: [
              {
                skuId: 15,
                productId: 8,
                productName: '상품',
                optionName: '기본',
                imageUrl: null,
                priceVisible: true,
                price: 1200,
                quantity: 2,
                amount: 2400,
                selected: true,
                status: 'ORDERABLE',
              },
            ],
            orderableCount: 1,
            itemAmount: 2400,
            shippingFee: 3000,
            paymentAmount: 5400,
            totalAmount: 5400,
          }
        : path.includes('/coupons')
          ? [
              {
                id: 12,
                name: '회원 쿠폰',
                discountType: 'AMOUNT',
                discountValue: 500,
                maxDiscountAmount: null,
                minOrderAmount: 1000,
                expiresAt: '2027-01-01T00:00:00Z',
                status: 'AVAILABLE',
                ...couponScopeResponse(),
              },
            ]
          : {
              itemAmount: 2400,
              discountAmount: 0,
              couponDiscountAmount: 0,
              businessDiscountAmount: 0,
              firstPurchaseDiscountAmount: 0,
              availableCoupons: [],
              couponWithPointsAllowed: true,
              productAndOrderCouponAllowed: true,
              shippingFee: 3000,
              remoteAreaFee: 0,
              pointsUsed: 0,
              totalAmount: 5400,
              pointBalance: 0,
              maxUsablePoints: 2400,
            };
      return new Response(JSON.stringify({ success: true, data }), {
        status: 200,
      });
    });
    vi.stubGlobal('fetch', fetchMock);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
      { getAuthorizationHeader: async () => 'Bearer member-access' },
    );
    await expect(api.cart?.get()).resolves.toMatchObject({
      totalAmount: 5400,
      items: [{ skuId: 15 }],
    });
    await expect(
      api.checkout.preview?.({
        items: [{ skuId: 15, quantity: 2 }],
        pointsToUse: 0,
      }),
    ).resolves.toMatchObject({ totalAmount: 5400 });
    await expect(api.coupons.listCheckoutAvailable?.()).resolves.toMatchObject([
      { id: 12, status: 'AVAILABLE' },
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(new Headers(fetchMock.mock.calls[0]?.[1]?.headers).get('authorization')).toBe(
      'Bearer member-access',
    );
  });

  it('uses member auth for cart mutations and maps remote-area enums', async () => {
    const cart = {
      items: [],
      orderableCount: 0,
      itemAmount: 0,
      shippingFee: 0,
      paymentAmount: 0,
      totalAmount: 0,
    };
    const fetchMock = stubApiResponse(cart);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
      { getAuthorizationHeader: async () => 'Bearer member-access' },
    );
    await api.cart?.add({ skuId: 15, quantity: 1 });
    await api.cart?.update(15, { selected: false });
    await api.cart?.delete(15);
    expect(fetchMock.mock.calls.map((call) => new URL(String(call[0])).pathname)).toEqual([
      '/api/v1/cart/items',
      '/api/v1/cart/items/15',
      '/api/v1/cart/items/15',
    ]);
    expect(fetchMock.mock.calls.map((call) => call[1]?.method)).toEqual([
      'POST',
      'PATCH',
      'DELETE',
    ]);
    expect(new Headers(fetchMock.mock.calls[0]?.[1]?.headers).get('authorization')).toBe(
      'Bearer member-access',
    );
    const remoteFetch = stubApiResponse({
      zipCode: '12345',
      area: 'JEJU',
      extraFee: 5000,
    });
    const remoteApi = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
      { getAuthorizationHeader: async () => 'Bearer member-access' },
    );
    await expect(remoteApi.shippingPolicy?.getRemoteArea('12345')).resolves.toEqual({
      zipCode: '12345',
      area: 'JEJU',
      extraFee: 5000,
    });
    expect(String(remoteFetch.mock.calls[0]?.[0])).toContain('zipCode=12345');
  });

  it('maps buyer FAQs, notices, address lists, and published legal documents', async () => {
    const responses: unknown[] = [
      [
        {
          id: 1,
          category: '배송',
          question: '질문',
          answer: '답변',
          sortOrder: 0,
        },
      ],
      {
        content: [
          {
            id: 2,
            title: '공지',
            content: null,
            pinned: false,
            publishedAt: '2026-11-30T09:00:00+09:00',
          },
        ],
        page: 0,
        size: 20,
        totalElements: 1,
      },
      [
        {
          id: 3,
          label: '집',
          recipient: '홍길동',
          recipientPhone: '01012345678',
          zipCode: '12345',
          address: '서울',
          addressDetail: null,
          isDefault: true,
        },
      ],
      {
        type: 'shipping',
        title: '배송 안내',
        version: '1.0',
        effectiveAt: '2026-11-30',
        body: '내용',
      },
    ];
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) =>
        new Response(JSON.stringify({ success: true, data: responses.shift() }), { status: 200 }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
      {
        getAuthorizationHeader: async () => 'Bearer member-access',
      },
    );
    await expect(api.faqs.list()).resolves.toMatchObject([{ id: '1', answer: '답변' }]);
    await expect(api.notices.list()).resolves.toMatchObject([
      { id: '2', body: '', isPinned: false },
    ]);
    await expect(api.addresses.list()).resolves.toMatchObject([
      { id: '3', address2: '', isDefault: true },
    ]);
    const addressRequest = fetchMock.mock.calls[2]?.[1];
    expect(new Headers(addressRequest?.headers).get('authorization')).toBe('Bearer member-access');
    expect(addressRequest?.credentials).toBe('omit');
    await expect(api.legalDocuments.getPublished('shipping')).resolves.toMatchObject({
      id: 'shipping',
      body: '내용',
    });
  });
  it('forwards member lookup options to the injected buyer auth client', async () => {
    const currentMember = {
      id: 'member-1',
      email: 'member@example.test',
      name: '회원',
      phone: null,
    };
    const getCurrentMember = vi.fn(async () => currentMember);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
      { getCurrentMember },
    );
    const controller = new AbortController();

    await expect(api.members.getCurrent({ signal: controller.signal })).resolves.toBe(
      currentMember,
    );
    expect(getCurrentMember).toHaveBeenCalledWith({
      signal: controller.signal,
    });
  });

  it('requests admin dashboard metrics for the selected period and forwards AbortSignal', async () => {
    const fetchMock = stubApiResponse(adminDashboardResponse());
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );
    const abortController = new AbortController();

    await expect(
      api.dashboard.getAdminSummary('WEEK', { signal: abortController.signal }),
    ).resolves.toEqual(adminDashboardResponse());

    const requestUrl = new URL(fetchMock.mock.calls[0]?.[0] as string);
    expect(requestUrl.pathname).toBe('/api/v1/admin/dashboard');
    expect(requestUrl.searchParams.get('period')).toBe('WEEK');
    expect(fetchMock.mock.calls[0]?.[1]?.signal).toBe(abortController.signal);
  });

  it('maps omitted dashboard metrics and start date to null without changing zero values', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', fetchMock);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );
    const responseWithoutOptionalFields = {
      ...adminDashboardResponse(),
      from: undefined,
      paidOrderCount: undefined,
      salesAmount: undefined,
      newMemberCount: 0,
      pendingInquiryCount: undefined,
    };
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, data: responseWithoutOptionalFields }), {
        status: 200,
      }),
    );

    await expect(api.dashboard.getAdminSummary('WEEK')).resolves.toEqual({
      period: 'WEEK',
      from: null,
      paidOrderCount: null,
      salesAmount: null,
      newMemberCount: 0,
      pendingInquiryCount: null,
    });
  });

  it('maps an explicit null dashboard metric while preserving the remaining response values', async () => {
    stubApiResponse(adminDashboardResponse({ salesAmount: null }));
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );

    await expect(api.dashboard.getAdminSummary('WEEK')).resolves.toEqual({
      period: 'WEEK',
      from: '2026-11-23T00:00:00.000Z',
      paidOrderCount: 12,
      salesAmount: null,
      newMemberCount: 4,
      pendingInquiryCount: 3,
    });
  });

  it('adds the Admin bearer to protected dashboard requests when Admin auth is configured', async () => {
    const fetchMock = stubApiResponse(adminDashboardResponse({ period: 'TODAY' }));
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
      {
        getAdminAuthorizationHeader: async () => 'Bearer admin-memory-token',
      },
    );
    await api.dashboard.getAdminSummary('TODAY');
    expect(new Headers(fetchMock.mock.calls[0]?.[1]?.headers).get('authorization')).toBe(
      'Bearer admin-memory-token',
    );
    expect(fetchMock.mock.calls[0]?.[1]?.credentials).toBe('omit');
  });

  it('rejects protected Admin requests when no Admin auth callback is configured', async () => {
    const fetchMock = stubApiResponse(adminDashboardResponse());
    const api = createRealApiWithoutAdminAuth(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );

    await expect(api.dashboard.getAdminSummary('WEEK')).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
    });
    await expect(
      api.products.createAdmin({
        name: '신규 안전모',
        basePrice: 12000,
        imageUrl: '/uploads/safety-helmet.png',
        status: 'ON_SALE',
        skus: [{ optionName: '기본', price: 12000, stock: 4 }],
      }),
    ).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('maps company, legal document, and shipping policy contracts and preserves nullable company fields', async () => {
    const companyResponse = {
      companyName: '이음',
      representative: '홍길동',
      businessRegistrationNumber: '123-45-67890',
      mailOrderSalesNumber: '',
      address: '서울시',
      email: 'info@example.test',
      quoteEmail: null,
      privacyOfficer: '',
      customerCenterPhone: '02-1234-5678',
      customerCenterTel: null,
      customerCenterHours: '평일 9-18시',
    };
    const legalDocument = {
      id: 1,
      type: 'terms',
      version: '1.0',
      title: '이용약관',
      effectiveAt: '2026-12-01',
      body: '문서 본문',
      published: true,
      locked: false,
      updatedAt: '2026-12-01T00:00:00Z',
    };
    const shippingPolicy = {
      shippingFee: 5000,
      freeShippingThreshold: 100000,
      remoteAreaFeeEnabled: true,
      jejuExtraFee: 3000,
      islandExtraFee: 5000,
      islandZipRanges: '40200-40240',
      returnShippingFee: 6000,
      exchangeShippingFee: 6000,
      combineReturnShipping: true,
      updatedAt: '2026-12-01T00:00:00Z',
    };
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const pathname = new URL(String(input)).pathname;
      if (pathname === '/api/v1/admin/company')
        return new Response(JSON.stringify({ success: true, data: companyResponse }));
      if (pathname === '/api/v1/admin/legal-documents')
        return new Response(JSON.stringify({ success: true, data: [legalDocument] }));
      if (pathname.startsWith('/api/v1/admin/legal-documents/'))
        return new Response(JSON.stringify({ success: true, data: legalDocument }));
      if (pathname === '/api/v1/admin/shipping-policy')
        return new Response(JSON.stringify({ success: true, data: shippingPolicy }));
      throw new Error(`Unexpected request: ${pathname}`);
    });
    vi.stubGlobal('fetch', fetchMock);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );
    const companyInput: CompanyInfo = {
      ...companyResponse,
      quoteEmail: 'quotes@example.test',
      customerCenterTel: '',
    };

    await expect(api.company.saveAdminInfo(companyInput)).resolves.toMatchObject({
      quoteEmail: null,
      customerCenterTel: null,
    });
    const companyWrite = fetchMock.mock.calls[0]?.[1];
    expect(JSON.parse(String(companyWrite?.body))).toMatchObject({
      quoteEmail: 'quotes@example.test',
      customerCenterTel: null,
    });
    await expect(api.legalDocuments.adminList()).resolves.toMatchObject([
      { id: 'terms', isPublished: true, locked: false },
    ]);
    await api.legalDocuments.saveAdmin({
      id: 'terms',
      title: '이용약관',
      version: '1.0',
      effectiveAt: '2026-12-01',
      body: '문서 본문',
      isPublished: true,
    });
    const legalWrite = fetchMock.mock.calls[2]?.[1];
    expect(JSON.parse(String(legalWrite?.body))).toEqual({
      version: '1.0',
      title: '이용약관',
      body: '문서 본문',
      effectiveAt: '2026-12-01',
      published: true,
    });
    await expect(api.shippingPolicy?.adminGet?.()).resolves.toMatchObject(shippingPolicy);
    await api.shippingPolicy?.saveAdmin?.(shippingPolicy);
    const shippingWrite = fetchMock.mock.calls[4]?.[1];
    expect(JSON.parse(String(shippingWrite?.body))).toMatchObject({
      shippingFee: 5000,
      freeShippingThreshold: 100000,
      remoteAreaFeeEnabled: true,
      jejuExtraFee: 3000,
      islandExtraFee: 5000,
      islandZipRanges: '40200-40240',
      returnShippingFee: 6000,
      exchangeShippingFee: 6000,
      combineReturnShipping: true,
    });
    expect(JSON.parse(String(shippingWrite?.body))).not.toHaveProperty('updatedAt');
    expect(String(fetchMock.mock.calls[4]?.[0])).toContain('/api/v1/admin/shipping-policy');
  });

  it('preserves LEGAL_DOCUMENT_LOCKED server error code on Admin document save', async () => {
    const fetchMock = vi.fn<typeof fetch>(
      async () =>
        new Response(
          JSON.stringify({
            success: false,
            code: 'LEGAL_DOCUMENT_LOCKED',
            message: 'locked',
          }),
          { status: 409 },
        ),
    );
    vi.stubGlobal('fetch', fetchMock);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );

    await expect(
      api.legalDocuments.saveAdmin({
        id: 'terms',
        title: '이용약관',
        version: '1.0',
        effectiveAt: '2026-12-01',
        body: '문서 본문',
        isPublished: true,
      }),
    ).rejects.toMatchObject({
      status: 409,
      serverCode: 'LEGAL_DOCUMENT_LOCKED',
    });
  });

  it.each([
    ['company GET', (api: ReturnType<typeof createRealApi>) => api.company.getAdminInfo()],
    [
      'company PUT',
      (api: ReturnType<typeof createRealApi>) =>
        api.company.saveAdminInfo({
          companyName: '이음',
          representative: '홍길동',
          businessRegistrationNumber: '123-45-67890',
          mailOrderSalesNumber: '',
          address: '서울시',
          email: 'info@example.test',
          quoteEmail: null,
          privacyOfficer: '',
          customerCenterPhone: '02-1234-5678',
          customerCenterTel: null,
          customerCenterHours: '평일 9-18시',
        }),
    ],
    ['legal GET', (api: ReturnType<typeof createRealApi>) => api.legalDocuments.adminList()],
    [
      'legal PUT',
      (api: ReturnType<typeof createRealApi>) =>
        api.legalDocuments.saveAdmin({
          id: 'terms',
          title: '이용약관',
          version: '1.0',
          effectiveAt: '2026-12-01',
          body: '문서 본문',
          isPublished: true,
        }),
    ],
    ['shipping GET', (api: ReturnType<typeof createRealApi>) => api.shippingPolicy!.adminGet!()],
    [
      'shipping PUT',
      (api: ReturnType<typeof createRealApi>) =>
        api.shippingPolicy!.saveAdmin!({
          shippingFee: 5000,
          freeShippingThreshold: 100000,
          remoteAreaFeeEnabled: true,
          jejuExtraFee: 3000,
          islandExtraFee: 5000,
          islandZipRanges: '40200-40240',
          returnShippingFee: 6000,
          exchangeShippingFee: 6000,
          combineReturnShipping: true,
        }),
    ],
  ])('%s rejects malformed success data as INVALID_RESPONSE', async (_label, invoke) => {
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>(async () => rawJsonResponse({ success: true, data: {} }, 200)),
    );
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );

    await expect(invoke(api)).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
  });

  it.each([
    ['company GET', (api: ReturnType<typeof createRealApi>) => api.company.getAdminInfo()],
    [
      'company PUT',
      (api: ReturnType<typeof createRealApi>) =>
        api.company.saveAdminInfo({
          companyName: '이음',
          representative: '홍길동',
          businessRegistrationNumber: '123-45-67890',
          mailOrderSalesNumber: '',
          address: '서울시',
          email: 'info@example.test',
          quoteEmail: null,
          privacyOfficer: '',
          customerCenterPhone: '02-1234-5678',
          customerCenterTel: null,
          customerCenterHours: '평일 9-18시',
        }),
    ],
    ['legal GET', (api: ReturnType<typeof createRealApi>) => api.legalDocuments.adminList()],
    [
      'legal PUT',
      (api: ReturnType<typeof createRealApi>) =>
        api.legalDocuments.saveAdmin({
          id: 'terms',
          title: '이용약관',
          version: '1.0',
          effectiveAt: '2026-12-01',
          body: '문서 본문',
          isPublished: true,
        }),
    ],
    ['shipping GET', (api: ReturnType<typeof createRealApi>) => api.shippingPolicy!.adminGet!()],
    [
      'shipping PUT',
      (api: ReturnType<typeof createRealApi>) =>
        api.shippingPolicy!.saveAdmin!({
          shippingFee: 5000,
          freeShippingThreshold: 100000,
          remoteAreaFeeEnabled: true,
          jejuExtraFee: 3000,
          islandExtraFee: 5000,
          islandZipRanges: '40200-40240',
          returnShippingFee: 6000,
          exchangeShippingFee: 6000,
          combineReturnShipping: true,
        }),
    ],
  ])('%s preserves the server FORBIDDEN code', async (_label, invoke) => {
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>(async () =>
        rawJsonResponse(
          {
            success: false,
            code: 'FORBIDDEN',
            message: 'forbidden',
          },
          403,
        ),
      ),
    );
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );

    await expect(invoke(api)).rejects.toMatchObject({
      code: 'HTTP',
      status: 403,
      serverCode: 'FORBIDDEN',
    });
  });

  it('rejects dashboard summaries with mismatched periods, invalid dates, or invalid counts', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', fetchMock);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );
    const invalidSummaries = [
      adminDashboardResponse({ period: 'YEAR' }),
      adminDashboardResponse({ period: 'TODAY' }),
      adminDashboardResponse({ from: 'not-a-date' }),
      adminDashboardResponse({ paidOrderCount: -1 }),
      adminDashboardResponse({ newMemberCount: 1.5 }),
      adminDashboardResponse({ salesAmount: Number.MAX_SAFE_INTEGER + 1 }),
    ];

    for (const summary of invalidSummaries) {
      fetchMock.mockResolvedValueOnce(
        new Response(JSON.stringify({ success: true, data: summary }), {
          status: 200,
        }),
      );
      await expect(api.dashboard.getAdminSummary('WEEK')).rejects.toMatchObject({
        code: 'INVALID_RESPONSE',
      });
    }
  });

  it('requires the success/data envelope for the admin dashboard', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', fetchMock);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );

    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify(adminDashboardResponse()), { status: 200 }),
    );

    await expect(api.dashboard.getAdminSummary('WEEK')).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
  });

  it('maps home fields to current UI models without promo navigation, ignores extra sections, and forwards AbortSignal', async () => {
    const fetchMock = stubApiResponse(homeResponse());
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );
    const abortController = new AbortController();

    const home = await api.home.getContent({ signal: abortController.signal });

    expect(home.heroSlides[0]).toMatchObject({
      id: '1',
      destination: '/about',
    });
    expect(home.heroSlides[0]?.secondaryCta).toBeUndefined();
    expect(home.promoBanners[0]).not.toHaveProperty('destination');
    expect(home.serviceBenefits[0]?.isVisible).toBe(true);
    expect(home.featuredProducts[0]).toMatchObject({
      kind: 'summary',
      id: '12',
      optionRequired: true,
    });
    expect('banners' in home).toBe(false);
    expect(home.newProducts).toHaveLength(1);
    expect(home.newProducts[0]).toMatchObject({
      kind: 'summary',
      id: '13',
      categoryId: '3',
      defaultSkuId: '130',
    });
    // defaultSkuId가 없는 응답은 null로 읽습니다.
    expect(home.featuredProducts[0]).toMatchObject({ defaultSkuId: null });
    expect(new URL(fetchMock.mock.calls[0]?.[0] as string).pathname).toBe('/api/v1/home');
    expect(fetchMock.mock.calls[0]?.[1]?.signal).toBe(abortController.signal);
  });

  it('preserves string IDs from the public home content contract', async () => {
    stubApiResponse({
      heroSlides: [
        {
          id: 'mock-hero-1',
          eyebrow: '안내',
          title: ['홈 배너'],
          imageUrl: '/hero.png',
          destination: '/',
          ctaLabel: '둘러보기',
        },
      ],
      promoBanners: [
        {
          id: 'mock-promo-1',
          title: ['프로모션'],
          imageUrl: '/promo.png',
        },
      ],
      serviceBenefits: [{ id: 'mock-benefit-1', title: '배송' }],
      featuredProducts: [],
    });
    // newProducts가 응답에 없으면 빈 목록입니다.
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );

    await expect(api.home.getContent()).resolves.toMatchObject({
      heroSlides: [{ id: 'mock-hero-1' }],
      promoBanners: [{ id: 'mock-promo-1' }],
      serviceBenefits: [{ id: 'mock-benefit-1' }],
      newProducts: [],
    });
  });

  it('omits empty promo slots and preserves only the first three fixed positions', async () => {
    const emptySlot = { id: 1, title: [], description: '', imageUrl: '' };
    stubApiResponse(
      homeResponse({
        promoBanners: [
          emptySlot,
          { id: 2, title: ['두 번째'], description: '', imageUrl: '/promo-2.png' },
          { id: 3, title: ['세 번째'], description: '', imageUrl: '/promo-3.png' },
          { id: 4, title: ['네 번째'], description: '', imageUrl: '/promo-4.png' },
          { id: 5, title: ['초과 슬롯'], description: '', imageUrl: '/promo-5.png' },
        ],
      }),
    );
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );

    await expect(api.home.getContent()).resolves.toMatchObject({
      promoBanners: [{ id: '2' }, { id: '3' }],
    });
  });

  it('requires a success/data envelope for home and rejects raw, missing, and malformed envelopes', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', fetchMock);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );
    const invalidResponses: unknown[] = [
      homeResponse(),
      {},
      { success: true },
      { success: true, data: null },
    ];

    for (const body of invalidResponses) {
      fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(body), { status: 200 }));
      await expect(api.home.getContent()).rejects.toMatchObject({
        code: 'INVALID_RESPONSE',
      });
    }
  });

  it('preserves success:false server errors on strict home requests', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          success: false,
          code: 'HOME_UNAVAILABLE',
          message: '일시 오류',
        }),
        {
          status: 503,
        },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );

    await expect(api.home.getContent()).rejects.toMatchObject({
      code: 'HTTP',
      status: 503,
      serverCode: 'HOME_UNAVAILABLE',
      message: '일시 오류',
    });
  });

  it('maps the admin home layout contract without changing ids, external destinations, order, or optional fields', async () => {
    const upperCaseHttpsHero = {
      ...adminHomeLayoutResponse().heroSlides[0],
      destination: 'HTTPS://shop.example.test/safety',
      secondaryCta: {
        label: '안내',
        destination: 'HTTPS://shop.example.test/guide',
      },
    };
    const response = adminHomeLayoutResponse({
      heroSlides: [
        {
          id: 'hero-second',
          eyebrow: '',
          title: [],
          imageUrl: '/assets/empty.jpg',
          destination: '/',
          ctaLabel: '',
          secondaryCta: null,
        },
        upperCaseHttpsHero,
      ],
      promoBanners: [],
      serviceBenefits: [{ id: 'benefit-1', title: '안내' }],
      featuredProductIds: [34, 12],
    });
    const fetchMock = stubApiResponse(response);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );
    const abortController = new AbortController();

    const content = await api.home.getAdminContent({
      signal: abortController.signal,
    });

    expect(content).toEqual({
      heroSlides: [
        {
          id: 'hero-second',
          eyebrow: '',
          title: [],
          imageUrl: '/assets/empty.jpg',
          destination: '/',
          ctaLabel: '',
          secondaryCta: null,
        },
        upperCaseHttpsHero,
      ],
      promoBanners: [],
      serviceBenefits: [{ id: 'benefit-1', title: '안내' }],
      featuredProductIds: ['34', '12'],
    });
    const requestUrl = new URL(fetchMock.mock.calls[0]?.[0] as string);
    expect(requestUrl.pathname).toBe('/api/v1/admin/home');
    expect(fetchMock.mock.calls[0]?.[1]?.method ?? 'GET').toBe('GET');
    expect(fetchMock.mock.calls[0]?.[1]?.signal).toBe(abortController.signal);
  });

  it('saves the complete admin home layout and translates only contract-specific fields', async () => {
    const fetchMock = stubApiResponse(adminHomeLayoutResponse());
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );
    const abortController = new AbortController();
    const content = {
      heroSlides: [
        {
          id: 'hero-main',
          eyebrow: '현장 안전',
          title: ['안전한 하루'],
          description: '설명',
          tagline: ['안전', '신뢰'],
          imageUrl: '/assets/hero.jpg',
          destination: 'HTTPS://shop.example.test/safety',
          ctaLabel: '둘러보기',
          secondaryCta: {
            label: '안내',
            destination: 'HTTPS://shop.example.test/guide',
          },
        },
      ],
      promoBanners: [
        {
          id: 'promo-spring',
          title: ['프로모션'],
          description: '프로모션 설명',
          imageUrl: 'https://images.example.test/promo.jpg',
        },
      ],
      serviceBenefits: [
        {
          id: 'shipping-benefit',
          title: '배송 안내',
          description: '서비스 설명',
          isVisible: false,
        },
      ],
      featuredProductIds: ['12', '34'],
    };

    await api.home.saveAdminContent(content, {
      signal: abortController.signal,
    });

    const requestUrl = new URL(fetchMock.mock.calls[0]?.[0] as string);
    const requestOptions = fetchMock.mock.calls[0]?.[1];
    expect(requestUrl.pathname).toBe('/api/v1/admin/home');
    expect(requestOptions?.method).toBe('PUT');
    expect(requestOptions?.signal).toBe(abortController.signal);
    expect(JSON.parse(String(requestOptions?.body))).toEqual(
      adminHomeLayoutResponse({
        heroSlides: [
          {
            ...adminHomeLayoutResponse().heroSlides[0],
            destination: 'HTTPS://shop.example.test/safety',
            secondaryCta: {
              label: '안내',
              destination: 'HTTPS://shop.example.test/guide',
            },
          },
        ],
      }),
    );
  });

  it('rejects malformed admin home layouts and unsafe featured product ids', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', fetchMock);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );
    const invalidLayouts = [
      adminHomeLayoutResponse({ heroSlides: null }),
      adminHomeLayoutResponse({
        featuredProductIds: [Number.MAX_SAFE_INTEGER + 1],
      }),
      adminHomeLayoutResponse({ featuredProductIds: [-1] }),
      adminHomeLayoutResponse({ featuredProductIds: [1.5] }),
      adminHomeLayoutResponse({
        heroSlides: [{ ...adminHomeLayoutResponse().heroSlides[0], id: 'invalid id' }],
      }),
      adminHomeLayoutResponse({
        heroSlides: [
          {
            ...adminHomeLayoutResponse().heroSlides[0],
            destination: 'javascript:alert(1)',
          },
        ],
      }),
      adminHomeLayoutResponse({
        promoBanners: [
          {
            ...adminHomeLayoutResponse().promoBanners[0],
            title: '잘못된 제목 형식',
          },
        ],
      }),
      adminHomeLayoutResponse({
        heroSlides: [
          {
            ...adminHomeLayoutResponse().heroSlides[0],
            destination: 'https://user:pass@shop.example.test/path',
          },
        ],
      }),
      adminHomeLayoutResponse({
        serviceBenefits: [{ id: 'benefit', title: 12 }],
      }),
    ];

    for (const layout of invalidLayouts) {
      fetchMock.mockResolvedValueOnce(
        new Response(JSON.stringify({ success: true, data: layout }), {
          status: 200,
        }),
      );
      await expect(api.home.getAdminContent()).rejects.toMatchObject({
        code: 'INVALID_RESPONSE',
      });
    }

    expect(fetchMock).toHaveBeenCalledTimes(invalidLayouts.length);
  });

  it('rejects admin home layouts beyond Swagger collection limits', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', fetchMock);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );
    const hero = adminHomeLayoutResponse().heroSlides[0];
    const promo = adminHomeLayoutResponse().promoBanners[0];
    const benefit = adminHomeLayoutResponse().serviceBenefits[0];
    const invalidLayouts = [
      adminHomeLayoutResponse({
        heroSlides: Array.from({ length: 6 }, () => hero),
      }),
      adminHomeLayoutResponse({
        promoBanners: Array.from({ length: 7 }, () => promo),
      }),
      adminHomeLayoutResponse({
        serviceBenefits: Array.from({ length: 9 }, () => benefit),
      }),
      adminHomeLayoutResponse({
        featuredProductIds: Array.from({ length: 101 }, (_, index) => index),
      }),
    ];

    for (const layout of invalidLayouts) {
      fetchMock.mockResolvedValueOnce(
        new Response(JSON.stringify({ success: true, data: layout }), {
          status: 200,
        }),
      );
      await expect(api.home.getAdminContent()).rejects.toMatchObject({
        code: 'INVALID_RESPONSE',
      });
    }
  });

  it('requires the success/data envelope for admin home get and save calls', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', fetchMock);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );
    const content = {
      heroSlides: [],
      promoBanners: [],
      serviceBenefits: [],
      featuredProductIds: [],
    };

    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify(adminHomeLayoutResponse()), { status: 200 }),
    );
    await expect(api.home.getAdminContent()).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });

    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify(adminHomeLayoutResponse()), { status: 200 }),
    );
    await expect(api.home.saveAdminContent(content)).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
  });

  it('propagates Admin home API failure responses for reads and writes', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', fetchMock);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          code: 'FORBIDDEN',
          message: '권한이 없습니다.',
        }),
        {
          status: 403,
        },
      ),
    );
    await expect(api.home.getAdminContent()).rejects.toMatchObject({
      code: 'HTTP',
      status: 403,
      serverCode: 'FORBIDDEN',
    });
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          code: 'INVALID_HOME',
          message: '홈 편성이 올바르지 않습니다.',
        }),
        {
          status: 400,
        },
      ),
    );
    await expect(
      api.home.saveAdminContent({
        heroSlides: [],
        promoBanners: [],
        serviceBenefits: [],
        featuredProductIds: [],
      }),
    ).rejects.toMatchObject({
      code: 'HTTP',
      status: 400,
      serverCode: 'INVALID_HOME',
    });
  });

  it('requires a success/data envelope for popups and rejects raw, missing, and malformed envelopes', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', fetchMock);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );
    const invalidResponses: unknown[] = [[], {}, { success: true }, { success: true, data: {} }];

    for (const body of invalidResponses) {
      fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(body), { status: 200 }));
      await expect(api.popups.list()).rejects.toMatchObject({
        code: 'INVALID_RESPONSE',
      });
    }
  });

  it('maps an empty popup data array and defaults optional home collections and fields', async () => {
    stubApiResponse([]);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );
    await expect(api.popups.list()).resolves.toEqual([]);

    stubApiResponse({
      heroSlides: [
        {
          id: 1,
          eyebrow: '안내',
          title: ['제목'],
          imageUrl: 'https://images.example.test/hero.jpg',
          destination: '/',
          ctaLabel: '보기',
        },
      ],
      promoBanners: [
        {
          id: 2,
          title: ['프로모션'],
          imageUrl: 'https://images.example.test/promo.jpg',
        },
      ],
      serviceBenefits: [{ id: 3, title: '배송' }],
    });
    const homeApi = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );
    await expect(homeApi.home.getContent()).resolves.toMatchObject({
      heroSlides: [{ description: '', tagline: [] }],
      promoBanners: [{ description: '' }],
      serviceBenefits: [{ description: '', isVisible: true }],
      featuredProducts: [],
    });
  });

  it('rejects malformed home arrays, unknown enum values, and unsafe product status', async () => {
    const fetchMock = stubApiResponse(
      homeResponse({
        promoBanners: [{ ...homeResponse().promoBanners[0], title: '잘못된 제목 형식' }],
      }),
    );
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );
    await expect(api.home.getContent()).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
    fetchMock.mockImplementation(
      async () =>
        new Response(
          JSON.stringify({
            success: true,
            data: homeResponse({
              featuredProducts: [{ ...homeResponse().featuredProducts[0], status: 'PAUSED' }],
            }),
          }),
          { status: 200 },
        ),
    );
    await expect(api.home.getContent()).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
    fetchMock.mockImplementation(
      async () =>
        new Response(
          JSON.stringify({
            success: true,
            data: homeResponse({ serviceBenefits: null }),
          }),
          { status: 200 },
        ),
    );
    await expect(api.home.getContent()).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
  });

  it('maps popup order and nullable images while forwarding AbortSignal', async () => {
    const fetchMock = stubApiResponse([
      { id: 8, title: '첫째', imageUrl: null, body: '본문' },
      { id: 7, imageUrl: '/popup.jpg' },
    ]);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );
    const abortController = new AbortController();
    const popups = await api.popups.list({ signal: abortController.signal });
    expect(popups.map(({ id }) => id)).toEqual(['8', '7']);
    expect(popups[0]?.imageUrl).toBeNull();
    expect(popups[1]?.imageUrl).toBe('/popup.jpg');
    expect(popups[1]).toMatchObject({ title: '', body: '' });
    expect(fetchMock.mock.calls[0]?.[1]?.signal).toBe(abortController.signal);
  });

  it('maps product detail fields, preserves image order, and forwards the request signal', async () => {
    const fetchMock = stubApiResponse(productDetailResponse());
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );
    const abortController = new AbortController();

    const product = await api.products.getDetailById('12', {
      signal: abortController.signal,
    });

    expect(product).toMatchObject({
      kind: 'api-detail',
      id: '12',
      categoryId: null,
      brand: null,
      price: 12000,
      listPrice: 15000,
      priceVisible: true,
      stockStatus: 'inStock',
      summary: null,
      detailDescription: '상품 설명',
      detailDescriptionFormat: 'rich-v1',
      modelName: null,
      countryOfOrigin: '대한민국',
      shippingEstimate: '3일 이내 출고',
      certifications: ['KCs 안전인증'],
      specifications: [{ label: '재질', value: '합성수지' }],
    });
    expect(product.images.map(({ url }) => url)).toEqual([
      'https://images.example.test/gallery.jpg',
    ]);
    expect(product.images[0]?.id).toBe('api-12-image-0');
    const requestUrl = new URL(fetchMock.mock.calls[0]?.[0] as string);
    expect(requestUrl.pathname).toBe('/api/v1/products/12');
    expect(fetchMock.mock.calls[0]?.[1]?.signal).toBe(abortController.signal);
  });

  it('hides all prices for private-price products and uses imageUrl when no gallery images exist', async () => {
    stubApiResponse(
      productDetailResponse({
        priceVisible: false,
        price: 12000,
        listPrice: 15000,
        skus: [{ id: 1201, optionName: '기본', price: 13500, soldOut: false }],
        images: [],
      }),
    );
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );

    const product = await api.products.getDetailById('12');

    expect(product).toMatchObject({
      priceVisible: false,
      price: null,
      listPrice: null,
      thumbnailUrl: 'https://images.example.test/main.jpg',
      images: [],
      skus: [{ id: '1201', optionName: '기본', price: null, soldOut: false }],
    });
  });

  it('rejects a missing visible SKU price but redacts prices for hidden-price products', async () => {
    const fetchMock = stubApiResponse(
      productDetailResponse({
        skus: [{ id: 1201, optionName: '기본', price: null, soldOut: false }],
      }),
    );
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );

    await expect(api.products.getDetailById('12')).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });

    fetchMock.mockImplementation(
      async () =>
        new Response(
          JSON.stringify({
            success: true,
            data: productDetailResponse({
              priceVisible: false,
              skus: [{ id: 1201, optionName: '기본', price: 13500, soldOut: false }],
            }),
          }),
          { status: 200 },
        ),
    );
    const hiddenPriceProduct = await api.products.getDetailById('12');
    expect(hiddenPriceProduct).toMatchObject({
      kind: 'api-detail',
      skus: [{ price: null }],
    });
  });

  it('rejects unsafe, malformed, or mismatched product IDs before exposing detail data', async () => {
    const fetchMock = stubApiResponse(productDetailResponse());
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );

    await expect(api.products.getDetailById('12/../outside')).rejects.toMatchObject({
      code: 'VALIDATION',
    });
    await expect(api.products.getDetailById('9007199254740992')).rejects.toMatchObject({
      code: 'VALIDATION',
    });
    await expect(api.products.getDetailById('13')).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each(['HIDDEN', 'DELETED'])('maps %s details to NOT_FOUND', async (status) => {
    stubApiResponse(productDetailResponse({ status }));
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );

    await expect(api.products.getDetailById('12')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('rejects unknown status, sold-out mismatch, and visible products without a price', async () => {
    const fetchMock = stubApiResponse(productDetailResponse({ status: 'PAUSED' }));
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );

    await expect(api.products.getDetailById('12')).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });

    fetchMock.mockImplementation(
      async () =>
        new Response(
          JSON.stringify({
            success: true,
            data: productDetailResponse({ status: 'SOLD_OUT', soldOut: false }),
          }),
          { status: 200 },
        ),
    );
    await expect(api.products.getDetailById('12')).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });

    fetchMock.mockImplementation(
      async () =>
        new Response(
          JSON.stringify({
            success: true,
            data: productDetailResponse({ price: null }),
          }),
          {
            status: 200,
          },
        ),
    );
    await expect(api.products.getDetailById('12')).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
  });

  it('rejects unsupported description formats and unsafe image URLs', async () => {
    const fetchMock = stubApiResponse(productDetailResponse({ descriptionFormat: 'HTML' }));
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );

    await expect(api.products.getDetailById('12')).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });

    fetchMock.mockImplementation(
      async () =>
        new Response(
          JSON.stringify({
            success: true,
            data: productDetailResponse({
              imageUrl: 'javascript:alert(1)',
              images: [],
            }),
          }),
          { status: 200 },
        ),
    );
    await expect(api.products.getDetailById('12')).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });

    fetchMock.mockImplementation(
      async () =>
        new Response(
          JSON.stringify({
            success: true,
            data: productDetailResponse({
              images: [{ url: '//images.example.test/image.jpg', alt: '이미지' }],
            }),
          }),
          { status: 200 },
        ),
    );
    await expect(api.products.getDetailById('12')).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
  });

  it('maps catalog summaries without inventing full Product fields and serializes browse filters', async () => {
    const fetchMock = stubApiResponse({
      content: [
        {
          id: 9007199254740991,
          categoryId: 17,
          name: '안전모',
          brand: null,
          imageUrl: null,
          price: null,
          listPrice: null,
          priceVisible: false,
          rating: null,
          defaultSkuId: null,
          certifications: [{ code: 'KCS', label: 'KCS' }],
          status: 'ON_SALE',
          soldOut: false,
          optionRequired: false,
          reviewCount: 0,
          featured: true,
          todayDeal: false,
        },
      ],
      page: 1,
      size: 12,
      totalElements: 25,
      totalPages: 3,
    });
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );

    const page = await api.products.listCatalog({
      categoryId: '17',
      keyword: '안전모',
      brand: ['브랜드 A', '브랜드 B'],
      certification: ['KCS', 'TYPE_APPROVAL'],
      minPrice: 1000,
      maxPrice: 9000,
      excludeSoldOut: true,
      sortBy: 'popular',
      collection: 'featured',
      page: 2,
      pageSize: 12,
    });
    const requestUrl = new URL(fetchMock.mock.calls[0]?.[0] as string);
    expect(requestUrl.pathname).toBe('/api/v1/products');
    expect(requestUrl.searchParams.get('query')).toBe('안전모');
    expect(requestUrl.searchParams.getAll('brand')).toEqual(['브랜드 A', '브랜드 B']);
    expect(requestUrl.searchParams.getAll('certification')).toEqual(['KCS', 'TYPE_APPROVAL']);
    expect(requestUrl.searchParams.get('page')).toBe('1');
    expect(requestUrl.searchParams.get('size')).toBe('12');
    expect(requestUrl.searchParams.get('sort')).toBe('popular');
    expect(requestUrl.searchParams.has('today')).toBe(false);
    expect(page).toMatchObject({ page: 2, pageSize: 12, totalCount: 25 });
    expect(page.items[0]).toMatchObject({
      kind: 'summary',
      id: '9007199254740991',
      categoryId: '17',
      stockStatus: 'inStock',
      certifications: ['KCS'],
    });
    expect(page.items[0]).not.toHaveProperty('options');
  });

  it.each([
    'javascript:alert(1)',
    '//images.example.test/image.jpg',
    '/\\\\images.example.test/image.jpg',
    'https://user:password@images.example.test/image.jpg',
  ])('rejects unsafe catalog summary image URL %s', async (imageUrl) => {
    stubApiResponse({
      content: [
        {
          id: 12,
          categoryId: null,
          name: '안전모',
          brand: null,
          imageUrl,
          price: null,
          listPrice: null,
          priceVisible: false,
          rating: null,
          certifications: [],
          status: 'ON_SALE',
          soldOut: false,
          optionRequired: false,
          reviewCount: 0,
          featured: false,
          todayDeal: false,
        },
      ],
      page: 0,
      size: 12,
      totalElements: 1,
    });
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );

    await expect(api.products.listCatalog()).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
  });

  it('caps discovery recommendation limits at the Swagger maximum', async () => {
    const fetchMock = stubApiResponse([]);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );

    await api.products.listCatalogRecommended({ limit: 48 });

    const requestUrl = new URL(fetchMock.mock.calls[0]?.[0] as string);
    expect(requestUrl.pathname).toBe('/api/v1/products/recommended');
    expect(requestUrl.searchParams.get('limit')).toBe('20');
  });

  it('maps related product summaries, bounds the limit, and forwards cancellation', async () => {
    const fetchMock = stubApiResponse([
      {
        id: 21,
        categoryId: null,
        name: '안전장갑',
        brand: null,
        imageUrl: null,
        price: null,
        listPrice: null,
        priceVisible: false,
        rating: null,
        certifications: [],
        status: 'ON_SALE',
        soldOut: false,
        optionRequired: false,
        reviewCount: 0,
        featured: false,
        todayDeal: false,
      },
    ]);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );
    const abortController = new AbortController();

    await expect(
      api.products.listRelated('12', { limit: 48 }, { signal: abortController.signal }),
    ).resolves.toMatchObject([
      {
        kind: 'summary',
        id: '21',
        categoryId: null,
        price: null,
        priceVisible: false,
        stockStatus: 'inStock',
      },
    ]);

    const requestUrl = new URL(fetchMock.mock.calls[0]?.[0] as string);
    expect(requestUrl.pathname).toBe('/api/v1/products/12/related');
    expect(requestUrl.searchParams.get('limit')).toBe('20');
    expect(fetchMock.mock.calls[0]?.[1]?.signal).toBe(abortController.signal);
  });

  it('uses the related endpoint default limit and rejects non-numeric or unsafe product IDs', async () => {
    const fetchMock = stubApiResponse([]);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );

    await expect(api.products.listRelated('8')).resolves.toEqual([]);
    const requestUrl = new URL(fetchMock.mock.calls[0]?.[0] as string);
    expect(requestUrl.searchParams.get('limit')).toBe('10');

    await expect(api.products.listRelated('8', { limit: 0 })).resolves.toEqual([]);
    const boundedRequestUrl = new URL(fetchMock.mock.calls[1]?.[0] as string);
    expect(boundedRequestUrl.searchParams.get('limit')).toBe('1');

    await expect(api.products.listRelated('8/../../outside')).rejects.toMatchObject({
      code: 'VALIDATION',
    });
    await expect(api.products.listRelated('9007199254740992')).rejects.toMatchObject({
      code: 'VALIDATION',
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('rejects invalid related summaries and maps a hidden source product 404', async () => {
    stubApiResponse([{ id: 21, status: 'HIDDEN' }]);
    const invalidApi = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );
    await expect(invalidApi.products.listRelated('12')).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });

    const notFoundFetch = vi.fn(
      async () =>
        new Response(JSON.stringify({ success: false, code: 'NOT_FOUND' }), {
          status: 404,
        }),
    );
    vi.stubGlobal('fetch', notFoundFetch);
    const notFoundApi = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );
    await expect(notFoundApi.products.listRelated('12')).rejects.toMatchObject({
      code: 'NOT_FOUND',
      status: 404,
    });
  });

  it('keeps an uncategorized product summary when the API categoryId is null', async () => {
    stubApiResponse({
      content: [
        {
          id: 81,
          categoryId: null,
          name: '분류 전 상품',
          brand: null,
          imageUrl: null,
          price: null,
          listPrice: null,
          priceVisible: false,
          rating: null,
          defaultSkuId: null,
          certifications: [],
          status: 'ON_SALE',
          soldOut: false,
          optionRequired: false,
          reviewCount: 0,
          featured: false,
          todayDeal: false,
        },
      ],
      page: 0,
      size: 24,
      totalElements: 1,
      totalPages: 1,
    });
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );

    await expect(api.products.listCatalog()).resolves.toMatchObject({
      items: [{ kind: 'summary', id: '81', categoryId: null }],
      totalCount: 1,
    });
  });

  it('rejects unsafe IDs and buyer-hidden catalog items', async () => {
    stubApiResponse({
      content: [{ id: 9007199254740992 }],
      page: 0,
      size: 24,
      totalElements: 1,
      totalPages: 1,
    });
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );
    await expect(api.products.listCatalog()).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });

    stubApiResponse({
      content: [{ id: 1, categoryId: 1, status: 'HIDDEN' }],
      page: 0,
      size: 24,
      totalElements: 1,
      totalPages: 1,
    });
    const hiddenApi = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );
    await expect(hiddenApi.products.listCatalog()).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
  });

  it('maps discovery endpoints with numeric IDs and existing UI categories', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const path = new URL(String(input)).pathname;
      const data = path.endsWith('/categories')
        ? [
            {
              id: 2,
              parentId: null,
              name: '안전용품',
              slug: 'safety',
              description: null,
              iconKey: null,
            },
          ]
        : path.endsWith('/brands')
          ? [
              {
                id: 3,
                name: '브랜드',
                englishName: null,
                logoUrl: null,
                tagline: null,
                productCount: 4,
              },
            ]
          : path.endsWith('/suggestions')
            ? [{ productId: 4, name: '상품', brand: null }]
            : path.endsWith('/recommended-keywords')
              ? ['안전모']
              : {
                  totalCount: 1,
                  keywordTotalCount: 2,
                  categories: [{ value: 2, label: '안전용품', count: 1 }],
                  brands: [],
                  certifications: [],
                };
      return new Response(JSON.stringify({ success: true, data }), {
        status: 200,
      });
    });
    vi.stubGlobal('fetch', fetchMock);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );

    await expect(api.categories.list()).resolves.toMatchObject([
      { id: '2', slug: 'safety', description: null },
    ]);
    await expect(api.brands.list()).resolves.toMatchObject([{ id: '3', productCount: 4 }]);
    await expect(api.products.suggest('안전')).resolves.toMatchObject([
      { productId: '4', brand: '' },
    ]);
    await expect(api.products.facets({ categoryId: '2' })).resolves.toMatchObject({
      totalCount: 1,
      categories: [{ value: '2', label: '안전용품', count: 1 }],
    });
    await expect(api.search.recommendedKeywords()).resolves.toEqual(['안전모']);
  });

  it('maps buyer event list and detail from the public endpoints', async () => {
    const event = {
      id: 4,
      title: '이벤트',
      subtitle: '',
      status: 'ONGOING',
      startAt: '2026-12-01T00:00:00+09:00',
      endAt: '2026-12-31T23:59:00+09:00',
      eyebrow: '',
      heroTitle: ['이벤트'],
      heroDescription: '',
      body: '',
      sections: [],
      searchKeyword: '',
    };
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL) =>
        new Response(
          JSON.stringify({
            success: true,
            data: String(input).endsWith('/4') ? event : [event],
          }),
          { status: 200 },
        ),
    );
    vi.stubGlobal('fetch', fetchMock);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );

    await expect(api.events.list()).resolves.toMatchObject([{ id: '4', status: 'ongoing' }]);
    await expect(api.events.getById('4')).resolves.toMatchObject({
      id: '4',
      title: '이벤트',
    });
  });

  it('uploads popup data URLs as multipart and persists only the returned URL', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            data: { url: 'https://cdn.example.test/popup.png' },
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            data: {
              id: 19,
              title: '팝업',
              body: '본문',
              imageUrl: 'https://cdn.example.test/popup.png',
              visible: true,
              sortOrder: 2,
            },
          }),
          { status: 200 },
        ),
      );
    vi.stubGlobal('fetch', fetchMock);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );
    const saved = await api.popups.saveAdmin({
      title: '팝업',
      body: '본문',
      imageUrl: 'data:image/png;base64,aGVsbG8=',
      isVisible: true,
      sortOrder: 2,
    });
    expect(saved.imageUrl).toBe('https://cdn.example.test/popup.png');
    expect(new URL(String(fetchMock.mock.calls[0]?.[0])).pathname).toBe('/api/v1/uploads');
    expect(fetchMock.mock.calls[0]?.[1]?.body).toBeInstanceOf(FormData);
    expect(fetchMock.mock.calls[1]?.[1]?.method).toBe('POST');
    expect(new URL(String(fetchMock.mock.calls[1]?.[0])).pathname).toBe('/api/v1/admin/popups');
    const payload = JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body)) as Record<
      string,
      unknown
    >;
    expect(payload.imageUrl).toBe('https://cdn.example.test/popup.png');
    expect(payload.imageUrl).not.toContain('data:');
  });

  it('saves an image-only popup without editable title or body fields', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            id: 20,
            title: '',
            body: '',
            imageUrl: '/assets/popup.png',
            visible: true,
            sortOrder: 0,
          },
        }),
        { status: 200 },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );

    await api.popups.saveAdmin({ imageUrl: '/assets/popup.png', isVisible: true, sortOrder: 0 });

    const payload = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as Record<
      string,
      unknown
    >;
    expect(payload).toMatchObject({ imageUrl: '/assets/popup.png', visible: true, sortOrder: 0 });
    expect(payload).not.toHaveProperty('title');
    expect(payload).not.toHaveProperty('body');
  });

  it('preserves optional company fields and legal document locked state', async () => {
    const company = {
      companyName: '상호',
      representative: '대표',
      businessRegistrationNumber: '1',
      mailOrderSalesNumber: '2',
      address: '주소',
      email: 'a@b.test',
      privacyOfficer: '담당',
      customerCenterPhone: '전화',
      customerCenterHours: '시간',
      quoteEmail: null,
      customerCenterTel: null,
    };
    const fetchMock = stubApiResponse(company);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );
    await expect(api.company.getAdminInfo()).resolves.toMatchObject({
      quoteEmail: null,
      customerCenterTel: null,
    });
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, data: company }), {
        status: 200,
      }),
    );
    const abortController = new AbortController();
    await api.company.saveAdminInfo(
      { ...company, quoteEmail: null, customerCenterTel: null },
      { signal: abortController.signal },
    );
    const companyRequest = fetchMock.mock.calls[1];
    expect(new URL(String(companyRequest?.[0])).pathname).toBe('/api/v1/admin/company');
    expect(companyRequest?.[1]?.method).toBe('PUT');
    expect(companyRequest?.[1]?.signal).toBe(abortController.signal);
    expect(JSON.parse(String(companyRequest?.[1]?.body))).toMatchObject({
      quoteEmail: null,
      customerCenterTel: null,
    });
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: [
            {
              type: 'terms',
              version: '1',
              title: '약관',
              body: '본문',
              effectiveAt: '2026-01-01',
              published: true,
              locked: true,
              updatedAt: '2026-01-01T00:00:00Z',
            },
          ],
        }),
        { status: 200 },
      ),
    );
    await expect(api.legalDocuments.adminList()).resolves.toMatchObject([
      { id: 'terms', isPublished: true, locked: true },
    ]);
  });

  it('defaults omitted Admin popup title and body for image-only contract responses', async () => {
    stubApiResponse([{ id: 19, imageUrl: '/popup.jpg', visible: true, sortOrder: 2 }]);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );

    await expect(api.popups.adminList()).resolves.toEqual([
      {
        id: '19',
        title: '',
        imageUrl: '/popup.jpg',
        body: '',
        isVisible: true,
        sortOrder: 2,
      },
    ]);
  });

  it('rejects company responses missing a screen-required field', async () => {
    stubApiResponse({
      companyName: '상호',
      representative: '대표',
      businessRegistrationNumber: '1',
      mailOrderSalesNumber: '2',
      address: '주소',
      email: 'a@b.test',
      privacyOfficer: '담당',
      customerCenterPhone: '전화',
      quoteEmail: null,
      customerCenterTel: null,
    });
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );

    await expect(api.company.getAdminInfo()).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
  });

  it('rejects Admin legal document responses missing a screen-required field', async () => {
    stubApiResponse([
      {
        type: 'terms',
        version: '1',
        body: '본문',
        effectiveAt: '2026-01-01',
        published: true,
        locked: false,
      },
    ]);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );

    await expect(api.legalDocuments.adminList()).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
  });

  it('maps the server purchase-order groups as-is without regrouping lines on the client', async () => {
    const fetchMock = stubApiResponse([purchaseGroupResponse(), unassignedPurchaseGroupResponse()]);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );

    const groups = await api.purchaseOrders.getCollection();

    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('/api/v1/admin/purchase-orders');
    expect(groups).toEqual([
      {
        supplierId: '39',
        supplierName: '한결 자재',
        orderDeadlineDays: 2,
        autoOrderEnabled: false,
        windowStartedAt: '2026-12-07T10:00:00+09:00',
        windowClosesAt: '2026-12-09T10:00:00+09:00',
        windowState: 'waiting',
        lines: [
          {
            key: { orderId: '901', lineIndex: 0 },
            orderNumber: 'ORD-901',
            orderedAt: '2026-12-07T10:00:00+09:00',
            productName: '안전모',
            optionName: '흰색',
            quantity: 2,
            orderStatus: 'paid',
            sentAt: null,
            purchaseStage: 'waiting',
          },
        ],
      },
      {
        supplierId: null,
        supplierName: '발주처 미지정',
        orderDeadlineDays: null,
        autoOrderEnabled: false,
        windowStartedAt: null,
        windowClosesAt: null,
        windowState: 'empty',
        lines: [],
      },
    ]);
  });

  it('rejects purchase-order groups with an unknown window state or a deadline outside 1-14', async () => {
    stubApiResponse([purchaseGroupResponse({ windowState: 'pending' })]);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );
    await expect(api.purchaseOrders.getCollection()).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });

    stubApiResponse([purchaseGroupResponse({ orderDeadlineDays: 15 })]);
    await expect(api.purchaseOrders.getCollection()).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
  });

  it('sends mark-sent with numeric ids and maps the server skipped reasons', async () => {
    const fetchMock = stubApiResponse({
      updated: 1,
      skipped: 1,
      sentAt: '2026-12-08T09:00:00+09:00',
      updatedLines: [{ orderId: 901, lineIndex: 0 }],
      skippedLines: [{ orderId: 902, lineIndex: 0, reason: 'NOT_WAITING' }],
    });
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );

    await expect(
      api.purchaseOrders.markSent({
        supplierId: '39',
        lineKeys: [
          { orderId: '901', lineIndex: 0 },
          { orderId: '902', lineIndex: 0 },
        ],
      }),
    ).resolves.toEqual({
      updated: 1,
      skipped: 1,
      sentAt: '2026-12-08T09:00:00+09:00',
      updatedLines: [{ orderId: '901', lineIndex: 0 }],
      skippedLines: [{ key: { orderId: '902', lineIndex: 0 }, reason: 'NOT_WAITING' }],
    });
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain(
      '/api/v1/admin/purchase-orders/mark-sent',
    );
    expect(fetchMock.mock.calls[0]?.[1]?.method).toBe('POST');
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toEqual({
      supplierId: 39,
      lineKeys: [
        { orderId: 901, lineIndex: 0 },
        { orderId: 902, lineIndex: 0 },
      ],
    });
  });

  it('rejects empty, oversized, or non-numeric mark-sent requests before sending', async () => {
    const fetchMock = stubApiResponse({});
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );

    await expect(
      api.purchaseOrders.markSent({ supplierId: '39', lineKeys: [] }),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
    await expect(
      api.purchaseOrders.markSent({
        supplierId: '39',
        lineKeys: Array.from({ length: 501 }, (_, lineIndex) => ({ orderId: '901', lineIndex })),
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
    await expect(
      api.purchaseOrders.markSent({
        supplierId: 'supplier-a',
        lineKeys: [{ orderId: '901', lineIndex: 0 }],
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('keeps the SUPPLIER_NOT_FOUND server code when mark-sent targets a missing supplier', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>(
        async () =>
          new Response(
            JSON.stringify({
              success: false,
              code: 'SUPPLIER_NOT_FOUND',
              message: '발주처를 찾을 수 없습니다.',
            }),
            { status: 404 },
          ),
      ),
    );
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );

    await expect(
      api.purchaseOrders.markSent({
        supplierId: '39',
        lineKeys: [{ orderId: '901', lineIndex: 0 }],
      }),
    ).rejects.toMatchObject({
      code: 'NOT_FOUND',
      status: 404,
      serverCode: 'SUPPLIER_NOT_FOUND',
    });
  });

  it('keeps mapping admin supplier responses that omit the mock-only purchase settings', async () => {
    const fetchMock = vi.fn<typeof fetch>(
      async () =>
        new Response(JSON.stringify({ success: true, data: [adminSupplierResponse()] }), {
          status: 200,
        }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );

    const suppliers = await api.suppliers.adminList();

    expect(suppliers).toHaveLength(1);
    expect(suppliers[0]).toMatchObject({
      id: '39',
      orderChannel: 'email',
      orderEmail: 'orders@example.test',
      orderFax: null,
    });
    expect(suppliers[0]?.orderDeadlineDays).toBeUndefined();
    expect(suppliers[0]?.autoOrderEnabled).toBeUndefined();
  });

  it('rejects an admin supplier whose orderDeadlineDays is null as an invalid response', async () => {
    stubApiResponse([adminSupplierResponse({ id: 39, orderDeadlineDays: null })]);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );

    await expect(api.suppliers.adminList()).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
  });

  it('maps the order deadline and auto-order settings and sends them only when set', async () => {
    const fetchMock = vi.fn<typeof fetch>(
      async () =>
        new Response(
          JSON.stringify({
            success: true,
            data: adminSupplierResponse({ orderDeadlineDays: 14, autoOrderEnabled: true }),
          }),
          { status: 200 },
        ),
    );
    vi.stubGlobal('fetch', fetchMock);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );
    const supplierInput = {
      companyName: '안전 발주처',
      contactName: '담당자',
      contactPhone: '02-1234-5678',
      contactEmail: 'contact@example.test',
      orderChannel: 'email' as const,
      orderEmail: 'orders@example.test',
      orderFax: null,
      address: '',
      memo: '',
    };

    const saved = await api.suppliers.saveAdmin({
      ...supplierInput,
      orderDeadlineDays: 7,
      autoOrderEnabled: true,
    });
    expect(saved).toMatchObject({ orderDeadlineDays: 14, autoOrderEnabled: true });
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toMatchObject({
      orderDeadlineDays: 7,
      autoOrderEnabled: true,
    });

    await api.suppliers.saveAdmin({ ...supplierInput, id: '39' });
    const updateBody = JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body));
    expect(updateBody).not.toHaveProperty('orderDeadlineDays');
    expect(updateBody).not.toHaveProperty('autoOrderEnabled');
  });

  it('rejects order deadlines outside 1-14 integers before sending a supplier request', async () => {
    const fetchMock = stubApiResponse(adminSupplierResponse());
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );
    const supplierInput = {
      companyName: '안전 발주처',
      contactName: '담당자',
      contactPhone: '02-1234-5678',
      contactEmail: 'contact@example.test',
      orderChannel: 'email' as const,
      orderEmail: 'orders@example.test',
      orderFax: null,
      address: '',
      memo: '',
    };

    for (const orderDeadlineDays of [0, 15, 1.5]) {
      await expect(
        api.suppliers.saveAdmin({ ...supplierInput, orderDeadlineDays, autoOrderEnabled: false }),
      ).rejects.toMatchObject({ code: 'VALIDATION' });
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('loads a buyer brand detail anonymously and maps the optional detail fields', async () => {
    const fetchMock = stubApiResponse(brandDetailResponse());
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
      { getAuthorizationHeader: async () => 'Bearer member-access' },
    );

    await expect(api.brands.getById('12')).resolves.toMatchObject({
      id: '12',
      name: '이음 안전',
      coverImageUrl: 'https://images.example.test/cover.jpg',
      coverSettings: { fit: 'cover', width: 1200, height: 704 },
      mainField: '안전모',
      originCountry: '대한민국',
      certification: 'KC 인증',
      story: { title: '브랜드 스토리', body: '본문' },
    });
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(new URL(String(url)).pathname).toBe('/api/v1/brands/12');
    expect(new Headers(init?.headers).has('Authorization')).toBe(false);
  });

  it('keeps the brand story only when both title and body are present', async () => {
    const storyCases: unknown[] = [
      null,
      undefined,
      'not-an-object',
      { title: '제목만' },
      { body: '본문만' },
      { title: '', body: '본문' },
      { title: '제목', body: '   ' },
    ];
    for (const story of storyCases) {
      const response: Record<string, unknown> = brandDetailResponse();
      if (story === undefined) {
        delete response.story;
      } else {
        response.story = story;
      }
      stubApiResponse(response);
      // 클라이언트는 생성 시점의 fetch를 잡으므로 스텁 이후에 API 객체를 만듭니다.
      const api = createRealApi(
        buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
      );
      await expect(api.brands.getById('12')).resolves.toMatchObject({
        story: null,
      });
    }
  });

  it('treats a missing brand and an unsafe brand id as NOT_FOUND', async () => {
    const notFoundFetch = vi.fn<typeof fetch>(async () =>
      rawJsonResponse({ success: false, code: 'BRAND_NOT_FOUND', message: '없음' }, 404),
    );
    vi.stubGlobal('fetch', notFoundFetch);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );

    await expect(api.brands.getById('999')).rejects.toMatchObject({
      code: 'NOT_FOUND',
      status: 404,
      serverCode: 'BRAND_NOT_FOUND',
    });

    const unsafeFetch = stubApiResponse(brandDetailResponse());
    for (const brandId of ['', 'abc', '1.5', '-1', '01', '9007199254740993']) {
      await expect(api.brands.getById(brandId)).rejects.toMatchObject({
        code: 'NOT_FOUND',
      });
    }
    expect(unsafeFetch).not.toHaveBeenCalled();
  });

  it('rejects a brand detail response without the API envelope as INVALID_RESPONSE', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>(async () => rawJsonResponse(brandDetailResponse(), 200)),
    );
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );

    await expect(api.brands.getById('12')).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
  });

  it('keeps member submit failures from withAuthorization and never sends them anonymously', async () => {
    const tokenlessFetch = vi.fn<typeof fetch>(async () => rawJsonResponse(inquiryResponse(), 201));
    vi.stubGlobal('fetch', tokenlessFetch);
    const tokenlessApi = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
      {
        withAuthorization: async () => {
          throw new ApiError('INVALID_CREDENTIALS', '로그인이 필요합니다.');
        },
      },
    );
    await expect(
      tokenlessApi.inquiries.submit({
        memberId: 'mem-001',
        title: '문의',
        body: '내용',
        inquiryType: '기타',
        privacyAgreed: true,
      }),
    ).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    expect(tokenlessFetch).not.toHaveBeenCalled();

    const expiredFetch = vi.fn<typeof fetch>(async () =>
      rawJsonResponse({ success: false, code: 'UNAUTHORIZED', message: '만료' }, 401),
    );
    vi.stubGlobal('fetch', expiredFetch);
    const expiredApi = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
      { withAuthorization: (request) => request('Bearer expired-member') },
    );
    await expect(
      expiredApi.inquiries.submit({
        memberId: 'mem-001',
        title: '문의',
        body: '내용',
        inquiryType: '기타',
        privacyAgreed: true,
      }),
    ).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
      message: '로그인 상태를 확인한 뒤 다시 시도해 주세요.',
    });
    expect(expiredFetch).toHaveBeenCalledTimes(1);
    for (const [, init] of expiredFetch.mock.calls) {
      expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer expired-member');
    }
  });

  it('maps brand detail 5xx, 401, and network failures without attaching a token', async () => {
    const config = buildMockConfig({
      mode: 'real',
      baseUrl: 'https://api.example.test',
    });
    const serverErrorFetch = vi.fn<typeof fetch>(async () =>
      rawJsonResponse({ success: false, code: 'INTERNAL', message: '서버 오류' }, 500),
    );
    vi.stubGlobal('fetch', serverErrorFetch);
    await expect(createRealApi(config).brands.getById('12')).rejects.toMatchObject({
      code: 'HTTP',
      status: 500,
    });

    const unauthorizedFetch = vi.fn<typeof fetch>(async () =>
      rawJsonResponse({ success: false, code: 'UNAUTHORIZED', message: '만료' }, 401),
    );
    vi.stubGlobal('fetch', unauthorizedFetch);
    await expect(
      createRealApi(config, {
        getAuthorizationHeader: async () => 'Bearer member-access',
      }).brands.getById('12'),
    ).rejects.toMatchObject({ code: 'HTTP', status: 401 });
    expect(new Headers(unauthorizedFetch.mock.calls[0]?.[1]?.headers).has('Authorization')).toBe(
      false,
    );

    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>(async () => {
        throw new TypeError('network down');
      }),
    );
    await expect(createRealApi(config).brands.getById('12')).rejects.toMatchObject({
      code: 'NETWORK',
    });
  });

  it('rejects brand cover settings with an unknown fit as INVALID_RESPONSE', async () => {
    stubApiResponse(
      brandDetailResponse({
        coverSettings: { fit: 'stretch', width: 1200, height: 704 },
      }),
    );
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );

    await expect(api.brands.getById('12')).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
  });

  it('sends guest inquiries with an email contact only and checks the email before any request', async () => {
    const fetchMock = stubApiResponse(inquiryResponse());
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );
    const guestBase = { title: '배송 문의', body: '내용', inquiryType: '배송' };

    // 답변 받을 이메일이 없으면 서버 호출 전에 거절합니다.
    await expect(api.inquiries.submit({ ...guestBase, privacyAgreed: true })).rejects.toMatchObject(
      { code: 'VALIDATION' },
    );
    // 동의하지 않았거나 이메일 형식이 틀리면 서버 호출 전에 거절합니다.
    await expect(
      api.inquiries.submit({ ...guestBase, contactEmail: 'guest@example.test' }),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
    await expect(
      api.inquiries.submit({ ...guestBase, contactEmail: 'not-an-email', privacyAgreed: true }),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
    expect(fetchMock).not.toHaveBeenCalled();

    await api.inquiries.submit({
      ...guestBase,
      contactEmail: 'guest@example.test',
      privacyAgreed: true,
    });
    const emailBody = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(emailBody).toEqual({
      inquiryType: '배송',
      title: '배송 문의',
      content: '내용',
      contactEmail: 'guest@example.test',
      privacyAgreed: true,
    });
    expect(emailBody).not.toHaveProperty('contactPhone');
    expect(emailBody).not.toHaveProperty('memberId');
  });

  it('attaches the member token and never sends memberId, contactEmail, or privacyAgreed for member inquiries', async () => {
    const fetchMock = stubApiResponse(
      inquiryResponse({ status: 'ANSWERED', answer: '출고 안내드립니다.' }),
    );
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
      { getAuthorizationHeader: async () => 'Bearer member-access' },
    );

    const result = await api.inquiries.submit({
      memberId: 'mem-001',
      title: '문의',
      body: '내용',
      inquiryType: '상품',
      contactEmail: 'ignored@example.test',
      privacyAgreed: true,
    });

    expect(result).toMatchObject({
      id: '77',
      status: 'answered',
      answer: '출고 안내드립니다.',
    });
    expect('memberId' in result).toBe(false);
    const [, init] = fetchMock.mock.calls[0] ?? [];
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer member-access');
    const sent = JSON.parse(String(init?.body)) as Record<string, unknown>;
    expect(sent).toEqual({
      inquiryType: '상품',
      title: '문의',
      content: '내용',
    });
    expect(sent).not.toHaveProperty('privacyAgreed');
    expect(sent).not.toHaveProperty('contactEmail');
    expect(sent).not.toHaveProperty('memberId');
  });

  it('fails member inquiries without a token instead of sending them anonymously', async () => {
    const fetchMock = stubApiResponse(inquiryResponse());
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
      { getAuthorizationHeader: async () => null },
    );

    await expect(
      api.inquiries.submit({
        memberId: 'mem-001',
        title: '문의',
        body: '내용',
        inquiryType: '기타',
      }),
    ).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('maps server 400, 401, and 429 to fixed copy without echoing server text', async () => {
    const consoleSpies = [
      vi.spyOn(console, 'log'),
      vi.spyOn(console, 'warn'),
      vi.spyOn(console, 'error'),
    ];
    const memberInput = {
      memberId: 'mem-001',
      title: '배송 문의',
      body: '내용',
      inquiryType: '배송',
    };
    const buildApi = () =>
      createRealApi(buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }), {
        getAuthorizationHeader: async () => 'Bearer member-access',
      });

    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>(async () =>
        rawJsonResponse(
          {
            success: false,
            code: 'INVALID_INPUT',
            message: '서버 원문 메시지',
            errors: [{ field: 'title', reason: '서버 원문 사유' }],
          },
          400,
        ),
      ),
    );
    const badRequest = await buildApi()
      .inquiries.submit(memberInput)
      .catch((error: unknown) => error);
    expect(badRequest).toMatchObject({
      code: 'VALIDATION',
      message: '입력 내용을 확인해 주세요.',
      serverCode: 'INVALID_INPUT',
      fieldErrors: [{ field: 'title', reason: '' }],
    });
    expect((badRequest as Error).message).not.toContain('서버 원문');

    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>(async () =>
        rawJsonResponse({ success: false, code: 'UNAUTHORIZED', message: '만료 원문' }, 401),
      ),
    );
    await expect(buildApi().inquiries.submit(memberInput)).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
      message: '로그인 상태를 확인한 뒤 다시 시도해 주세요.',
    });

    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>(async () =>
        rawJsonResponse({ success: false, code: 'TOO_MANY_REQUESTS', message: '많음 원문' }, 429),
      ),
    );
    await expect(buildApi().inquiries.submit(memberInput)).rejects.toMatchObject({
      code: 'HTTP',
      message: '요청이 많습니다. 잠시 후 다시 시도해 주세요.',
    });

    for (const spy of consoleSpies) {
      expect(spy).not.toHaveBeenCalled();
      spy.mockRestore();
    }
  });

  it('maps 4xx responses with non-JSON bodies by status and does not lock them', async () => {
    const cases: [number, string, string][] = [
      [400, 'VALIDATION', '입력 내용을 확인해 주세요.'],
      [401, 'INVALID_CREDENTIALS', '로그인 상태를 확인한 뒤 다시 시도해 주세요.'],
      [429, 'HTTP', '요청이 많습니다. 잠시 후 다시 시도해 주세요.'],
    ];
    for (const [status, code, message] of cases) {
      const fetchMock = vi.fn<typeof fetch>(
        async () => new Response('<html>blocked</html>', { status }),
      );
      vi.stubGlobal('fetch', fetchMock);
      const api = createRealApi(
        buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
        { getAuthorizationHeader: async () => 'Bearer member-access' },
      );

      const error = await api.inquiries
        .submit({
          memberId: 'mem-001',
          title: '문의',
          body: '내용',
          inquiryType: '배송',
        })
        .catch((reason: unknown) => reason);
      expect(error, String(status)).toMatchObject({ code, message, status });
      expect(error, String(status)).not.toBeInstanceOf(InquirySubmitUnconfirmedError);
      expect(fetchMock, String(status)).toHaveBeenCalledTimes(1);
    }
  });

  it('checks inquiry input before any request and rejects oversized or blank values', async () => {
    const fetchMock = stubApiResponse(inquiryResponse());
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );
    const validMember = {
      memberId: 'mem-001',
      title: '문의',
      body: '내용',
      inquiryType: '배송',
    };
    const invalidInputs = [
      { ...validMember, inquiryType: '' },
      { ...validMember, title: '   ' },
      { ...validMember, title: 'a'.repeat(201) },
      { ...validMember, body: ' ' },
      { ...validMember, body: 'x'.repeat(5001) },
    ];
    for (const input of invalidInputs) {
      await expect(api.inquiries.submit(input)).rejects.toMatchObject({
        code: 'VALIDATION',
      });
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('accepts title and body exactly at their length limits', async () => {
    const fetchMock = stubApiResponse(inquiryResponse());
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
      { getAuthorizationHeader: async () => 'Bearer member-access' },
    );

    await api.inquiries.submit({
      memberId: 'mem-001',
      title: 'a'.repeat(200),
      body: 'x'.repeat(5000),
      inquiryType: '배송',
    });

    const sent = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as Record<string, string>;
    expect(sent.title).toHaveLength(200);
    expect(sent.content).toHaveLength(5000);
  });

  it('reports a received inquiry whose response cannot be mapped as unconfirmed', async () => {
    const fetchMock = stubApiResponse({
      ...inquiryResponse(),
      id: 'not-a-number',
    });
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
      { getAuthorizationHeader: async () => 'Bearer member-access' },
    );

    await expect(
      api.inquiries.submit({
        memberId: 'mem-001',
        title: '문의',
        body: '내용',
        inquiryType: '배송',
      }),
    ).rejects.toBeInstanceOf(InquirySubmitUnconfirmedError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('locks the submission when the request may have reached the server', async () => {
    const memberInput = {
      memberId: 'mem-001',
      title: '문의',
      body: '내용',
      inquiryType: '배송',
    };
    const unreadableBody = () =>
      new ReadableStream<Uint8Array>({
        pull(controller) {
          controller.error(new TypeError('connection reset'));
        },
      });
    const cases: [string, () => Response][] = [
      ['201 with a non-JSON body', () => new Response('<html>ok</html>', { status: 201 })],
      ['201 without the API envelope', () => rawJsonResponse(inquiryResponse(), 201)],
      [
        '201 with an envelope success false',
        () => rawJsonResponse({ success: false, code: 'DENIED', message: '거절' }, 201),
      ],
      [
        '5xx server error',
        () => rawJsonResponse({ success: false, code: 'INTERNAL', message: '서버 오류' }, 503),
      ],
      [
        'network failure after the headers were received',
        () => new Response(unreadableBody(), { status: 201 }),
      ],
      [
        'network failure before the response headers',
        () => {
          throw new TypeError('connection reset');
        },
      ],
      [
        'request aborted after fetch started',
        () => {
          throw new DOMException('aborted', 'AbortError');
        },
      ],
    ];
    for (const [label, makeResponse] of cases) {
      const fetchMock = vi.fn<typeof fetch>(async () => makeResponse());
      vi.stubGlobal('fetch', fetchMock);
      const api = createRealApi(
        buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
        { getAuthorizationHeader: async () => 'Bearer member-access' },
      );

      await expect(api.inquiries.submit(memberInput), label).rejects.toBeInstanceOf(
        InquirySubmitUnconfirmedError,
      );
      expect(fetchMock, label).toHaveBeenCalledTimes(1);
    }
  });

  it('keeps pre-send failures and definitive server rejections retryable', async () => {
    const memberInput = {
      memberId: 'mem-001',
      title: '문의',
      body: '내용',
      inquiryType: '배송',
      privacyAgreed: true,
    };
    const config = buildMockConfig({
      mode: 'real',
      baseUrl: 'https://api.example.test',
    });

    // 요청 전 검증 실패와 인증 없음: fetch 없이 재시도 허용
    const untouchedFetch = vi.fn<typeof fetch>(async () => rawJsonResponse({}, 200));
    vi.stubGlobal('fetch', untouchedFetch);
    const validationError = await createRealApi(config)
      .inquiries.submit({ ...memberInput, title: '   ' })
      .catch((error: unknown) => error);
    expect(validationError).toMatchObject({ code: 'VALIDATION' });
    expect(validationError).not.toBeInstanceOf(InquirySubmitUnconfirmedError);
    const tokenlessError = await createRealApi(config, {
      getAuthorizationHeader: async () => null,
    })
      .inquiries.submit(memberInput)
      .catch((error: unknown) => error);
    expect(tokenlessError).toMatchObject({ code: 'INVALID_CREDENTIALS' });
    expect(tokenlessError).not.toBeInstanceOf(InquirySubmitUnconfirmedError);
    expect(untouchedFetch).not.toHaveBeenCalled();

    // 서버의 명시적 4xx 거절: 접수되지 않은 것으로 보고 재시도 허용
    for (const status of [400, 429]) {
      vi.stubGlobal(
        'fetch',
        vi.fn<typeof fetch>(async () =>
          rawJsonResponse({ success: false, code: 'REJECTED', message: '거절' }, status),
        ),
      );
      const rejected = await createRealApi(config, {
        getAuthorizationHeader: async () => 'Bearer member-access',
      })
        .inquiries.submit(memberInput)
        .catch((error: unknown) => error);
      expect(rejected, String(status)).not.toBeInstanceOf(InquirySubmitUnconfirmedError);
    }
  });

  it('maps admin category lists using signed int32 sort order', async () => {
    const fetchMock = stubApiResponse([adminCategoryResponse({ sortOrder: -2_147_483_648 })]);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );

    await expect(api.categories.adminList()).resolves.toMatchObject([
      { id: '17', sortOrder: -2_147_483_648, isVisible: true },
    ]);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('/api/v1/admin/categories');
    expect(fetchMock.mock.calls[0]?.[1]?.method).toBe('GET');
  });

  it('rejects category sort orders outside the Swagger int32 response range', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', fetchMock);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );

    for (const sortOrder of [-2_147_483_649, 2_147_483_648, 1.5]) {
      fetchMock.mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            data: [adminCategoryResponse({ sortOrder })],
          }),
          { status: 200 },
        ),
      );
      await expect(api.categories.adminList()).rejects.toMatchObject({
        code: 'INVALID_RESPONSE',
      });
    }
  });

  it('maps supplier channels and uses the admin supplier CRUD contracts', async () => {
    const fetchMock = vi.fn<typeof fetch>(async (_input, options) => {
      const method = options?.method ?? 'GET';
      const data =
        method === 'GET'
          ? [adminSupplierResponse()]
          : adminSupplierResponse({
              orderChannel: 'FAX',
              orderEmail: null,
              orderFax: '02-9876-5432',
            });
      return new Response(JSON.stringify({ success: true, data }), {
        status: 200,
      });
    });
    vi.stubGlobal('fetch', fetchMock);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );
    const faxSupplier: AdminSupplierInput = {
      companyName: '안전 발주처',
      contactName: '담당자',
      contactPhone: '02-1234-5678',
      contactEmail: 'contact@example.test',
      orderChannel: 'fax',
      orderEmail: null,
      orderFax: '02-9876-5432',
      address: '서울시',
      memo: '납기 확인',
    };

    await expect(api.suppliers.adminList()).resolves.toMatchObject([
      {
        id: '39',
        orderChannel: 'email',
        orderEmail: 'orders@example.test',
        orderFax: null,
      },
    ]);
    await expect(api.suppliers.saveAdmin(faxSupplier)).resolves.toMatchObject({
      orderChannel: 'fax',
      orderEmail: null,
      orderFax: '02-9876-5432',
    });
    await api.suppliers.saveAdmin({
      ...faxSupplier,
      id: '39',
      orderChannel: 'email',
    });
    await api.suppliers.deleteAdmin('39');

    expect(fetchMock.mock.calls[1]?.[1]?.method).toBe('POST');
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toMatchObject({
      orderChannel: 'FAX',
      orderEmail: '',
      orderFax: '02-9876-5432',
    });
    expect(new URL(String(fetchMock.mock.calls[2]?.[0])).pathname).toBe(
      '/api/v1/admin/suppliers/39',
    );
    expect(fetchMock.mock.calls[2]?.[1]?.method).toBe('PUT');
    expect(fetchMock.mock.calls[3]?.[1]?.method).toBe('DELETE');
  });

  it('preserves a brand update image allowlist and featured status from the server response', async () => {
    const existingBrand = adminBrandResponse();
    const fetchMock = vi.fn<typeof fetch>(async (input, _options) => {
      const requestUrl = new URL(String(input));
      const data =
        requestUrl.pathname === '/api/v1/admin/brands'
          ? [existingBrand]
          : adminBrandResponse({ coverImageUrl: null });
      return new Response(JSON.stringify({ success: true, data }), {
        status: 200,
      });
    });
    vi.stubGlobal('fetch', fetchMock);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );
    const update: AdminBrandInput = {
      id: '28',
      name: '안전 브랜드',
      englishName: 'Safety Brand',
      logoUrl: 'https://cdn.example.test/logo.png',
      tagline: '현장 안전',
      coverImageUrl: '',
      mainField: '보호구',
      originCountry: '대한민국',
      certification: 'KCs',
      story: null,
      isVisible: true,
      sortOrder: 4,
      logoSettings: { fit: 'contain', width: 240, height: 96 },
      coverSettings: { fit: 'cover', width: 1200, height: 704 },
      accentColor: '#2F6F62',
    };

    await expect(api.brands.adminList()).resolves.toMatchObject([
      { id: '28', isVisible: true, productCount: 3 },
    ]);
    await expect(api.brands.saveAdmin(update)).resolves.toMatchObject({
      id: '28',
      logoUrl: 'https://cdn.example.test/logo.png',
    });
    await api.brands.deleteAdmin('28');
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(fetchMock.mock.calls[0]?.[1]?.method ?? 'GET').toBe('GET');
    expect(fetchMock.mock.calls[2]?.[1]?.method).toBe('PUT');
    expect(new URL(String(fetchMock.mock.calls[2]?.[0])).pathname).toBe('/api/v1/admin/brands/28');
    expect(JSON.parse(String(fetchMock.mock.calls[2]?.[1]?.body))).toMatchObject({
      logoUrl: 'https://cdn.example.test/logo.png',
      coverImageUrl: '',
      featured: true,
      visible: true,
    });
    expect(fetchMock.mock.calls[3]?.[1]?.method).toBe('DELETE');
  });

  it('uploads new brand images before create and rejects arbitrary image URLs', async () => {
    const uploadedImageUrl = 'https://cdn.example.test/uploaded-logo.png';
    const fetchMock = vi.fn<typeof fetch>(async (input, _options) => {
      const requestUrl = new URL(String(input));
      if (requestUrl.pathname === '/api/v1/uploads') {
        return new Response(JSON.stringify({ success: true, data: { url: uploadedImageUrl } }), {
          status: 200,
        });
      }
      return new Response(
        JSON.stringify({
          success: true,
          data: adminBrandResponse({ id: 52, logoUrl: uploadedImageUrl }),
        }),
        { status: 201 },
      );
    });
    vi.stubGlobal('fetch', fetchMock);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );
    const createInput: AdminBrandInput = {
      name: '새 브랜드',
      englishName: null,
      logoUrl: 'data:image/png;base64,aGVsbG8=',
      tagline: '현장 안전',
      coverImageUrl: null,
      mainField: null,
      originCountry: null,
      certification: null,
      story: null,
      isVisible: true,
      sortOrder: 0,
      logoSettings: { fit: 'contain', width: 240, height: 96 },
      coverSettings: { fit: 'cover', width: 1200, height: 704 },
      accentColor: '#2F6F62',
    };

    await api.brands.saveAdmin(createInput);
    expect(new URL(String(fetchMock.mock.calls[0]?.[0])).pathname).toBe('/api/v1/uploads');
    const uploadBody = fetchMock.mock.calls[0]?.[1]?.body;
    expect(uploadBody).toBeInstanceOf(FormData);
    expect((uploadBody as FormData).get('file')).toMatchObject({
      type: 'image/png',
      name: 'brand-image.png',
    });
    expect(fetchMock.mock.calls[1]?.[1]?.method).toBe('POST');
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toMatchObject({
      logoUrl: uploadedImageUrl,
      coverImageUrl: '',
      featured: false,
    });

    const invalidFetch = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', invalidFetch);
    await expect(
      api.brands.saveAdmin({
        ...createInput,
        logoUrl: 'https://other.example.test/logo.png',
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
    expect(invalidFetch).not.toHaveBeenCalled();
  });

  it('saves brand images returned by the admin upload on create and update', async () => {
    const existingLogoUrl = 'https://cdn.example.test/existing-logo.png';
    const existingCoverUrl = 'https://cdn.example.test/existing-cover.png';
    const uploadedUrls = [
      'https://cdn.example.test/new-logo.png',
      'https://cdn.example.test/new-cover.png',
      'https://cdn.example.test/replaced-cover.png',
    ];
    let uploadCount = 0;
    const fetchMock = vi.fn<typeof fetch>(async (input, options) => {
      const requestUrl = new URL(String(input));
      if (requestUrl.pathname === '/api/v1/uploads') {
        const url = uploadedUrls[uploadCount];
        uploadCount += 1;
        return new Response(JSON.stringify({ success: true, data: { url } }), { status: 200 });
      }
      if (options?.method === 'POST')
        return new Response(
          JSON.stringify({ success: true, data: adminBrandResponse({ id: 52 }) }),
          { status: 201 },
        );
      if (options?.method === 'PUT')
        return new Response(JSON.stringify({ success: true, data: adminBrandResponse() }), {
          status: 200,
        });
      return new Response(
        JSON.stringify({
          success: true,
          data: [adminBrandResponse({ logoUrl: existingLogoUrl, coverImageUrl: existingCoverUrl })],
        }),
        { status: 200 },
      );
    });
    vi.stubGlobal('fetch', fetchMock);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );
    const baseInput: AdminBrandInput = {
      name: '새 브랜드',
      englishName: null,
      logoUrl: null,
      tagline: '현장 안전',
      coverImageUrl: null,
      mainField: null,
      originCountry: null,
      certification: null,
      story: null,
      isVisible: true,
      sortOrder: 0,
      logoSettings: { fit: 'contain', width: 240, height: 96 },
      coverSettings: { fit: 'cover', width: 1200, height: 704 },
      accentColor: '#2F6F62',
    };

    const logoUrl = await api.adminUploads.uploadImage(
      new File(['logo'], 'logo.png', { type: 'image/png' }),
    );
    const coverImageUrl = await api.adminUploads.uploadImage(
      new File(['cover'], 'cover.png', { type: 'image/png' }),
    );
    await api.brands.saveAdmin({ ...baseInput, logoUrl, coverImageUrl });
    const createBody = JSON.parse(String(fetchMock.mock.calls.at(-1)?.[1]?.body));
    expect(createBody).toMatchObject({
      logoUrl: uploadedUrls[0],
      coverImageUrl: uploadedUrls[1],
    });
    expect(uploadCount).toBe(2);

    fetchMock.mockClear();
    await api.brands.saveAdmin({
      ...baseInput,
      id: '28',
      logoUrl: existingLogoUrl,
      coverImageUrl: existingCoverUrl,
    });
    const keepCalls = fetchMock.mock.calls.map(([input, options]) => [
      new URL(String(input)).pathname,
      options?.method ?? 'GET',
    ]);
    expect(keepCalls).not.toContainEqual(['/api/v1/uploads', 'POST']);
    expect(keepCalls.at(-1)).toEqual(['/api/v1/admin/brands/28', 'PUT']);
    expect(JSON.parse(String(fetchMock.mock.calls.at(-1)?.[1]?.body))).toMatchObject({
      logoUrl: existingLogoUrl,
      coverImageUrl: existingCoverUrl,
    });
    expect(uploadCount).toBe(2);

    const replacedCoverUrl = await api.adminUploads.uploadImage(
      new File(['cover2'], 'cover2.png', { type: 'image/png' }),
    );
    fetchMock.mockClear();
    await api.brands.saveAdmin({
      ...baseInput,
      id: '28',
      logoUrl: existingLogoUrl,
      coverImageUrl: replacedCoverUrl,
    });
    expect(JSON.parse(String(fetchMock.mock.calls.at(-1)?.[1]?.body))).toMatchObject({
      logoUrl: existingLogoUrl,
      coverImageUrl: uploadedUrls[2],
    });
    expect(uploadCount).toBe(3);
  });

  it('rejects arbitrary and non-HTTPS brand image URLs even after an upload', async () => {
    const fetchMock = vi.fn<typeof fetch>(async (input, options) => {
      const requestUrl = new URL(String(input));
      if (requestUrl.pathname === '/api/v1/uploads')
        return new Response(
          JSON.stringify({ success: true, data: { url: 'http://cdn.example.test/plain.png' } }),
          { status: 200 },
        );
      return new Response(
        JSON.stringify({
          success: true,
          data:
            options?.method === 'POST' ? adminBrandResponse({ id: 53 }) : [adminBrandResponse()],
        }),
        { status: 200 },
      );
    });
    vi.stubGlobal('fetch', fetchMock);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );
    const baseInput: AdminBrandInput = {
      name: '새 브랜드',
      englishName: null,
      logoUrl: null,
      tagline: '현장 안전',
      coverImageUrl: null,
      mainField: null,
      originCountry: null,
      certification: null,
      story: null,
      isVisible: true,
      sortOrder: 0,
      logoSettings: { fit: 'contain', width: 240, height: 96 },
      coverSettings: { fit: 'cover', width: 1200, height: 704 },
      accentColor: '#2F6F62',
    };

    const httpUrl = await api.adminUploads.uploadImage(
      new File(['logo'], 'logo.png', { type: 'image/png' }),
    );
    expect(httpUrl).toBe('http://cdn.example.test/plain.png');
    const callsBeforeSave = fetchMock.mock.calls.length;
    await expect(api.brands.saveAdmin({ ...baseInput, logoUrl: httpUrl })).rejects.toMatchObject({
      code: 'VALIDATION',
    });
    await expect(
      api.brands.saveAdmin({ ...baseInput, logoUrl: 'https://other.example.test/logo.png' }),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
    expect(fetchMock.mock.calls.length).toBe(callsBeforeSave);
  });

  it('accepts only JPEG, PNG, GIF, WEBP brand uploads up to the 5MB boundary', async () => {
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const requestUrl = new URL(String(input));
      const data =
        requestUrl.pathname === '/api/v1/uploads'
          ? { url: 'https://cdn.example.test/brand-image.png' }
          : adminBrandResponse();
      return new Response(JSON.stringify({ success: true, data }), {
        status: 200,
      });
    });
    vi.stubGlobal('fetch', fetchMock);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );
    const createInput: AdminBrandInput = {
      name: '새 브랜드',
      englishName: null,
      logoUrl: '',
      tagline: '현장 안전',
      coverImageUrl: null,
      mainField: null,
      originCountry: null,
      certification: null,
      story: null,
      isVisible: true,
      sortOrder: 0,
      logoSettings: { fit: 'contain', width: 240, height: 96 },
      coverSettings: { fit: 'cover', width: 1200, height: 704 },
      accentColor: '#2F6F62',
    };

    for (const mimeType of ['image/jpeg', 'image/png', 'image/gif', 'image/webp']) {
      await api.brands.saveAdmin({
        ...createInput,
        logoUrl: `data:${mimeType};base64,aGVsbG8=`,
      });
    }

    const fiveMegabytes = btoa('x'.repeat(5 * 1024 * 1024));
    await api.brands.saveAdmin({
      ...createInput,
      logoUrl: `data:image/png;base64,${fiveMegabytes}`,
    });
    expect(fetchMock).toHaveBeenCalledTimes(10);
    expect(fetchMock.mock.calls[8]?.[1]?.body).toBeInstanceOf(FormData);

    const requestsBeforeRejectedFiles = fetchMock.mock.calls.length;
    await expect(
      api.brands.saveAdmin({
        ...createInput,
        logoUrl: 'data:image/svg+xml;base64,PHN2Zz4=',
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
    const sixMegabytes = btoa('x'.repeat(5 * 1024 * 1024 + 1));
    await expect(
      api.brands.saveAdmin({
        ...createInput,
        logoUrl: `data:image/png;base64,${sixMegabytes}`,
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
    expect(fetchMock).toHaveBeenCalledTimes(requestsBeforeRejectedFiles);
  });

  it('accepts signed int32 brand response sort order and validates request values from 0 to 9999', async () => {
    const fetchMock = vi.fn<typeof fetch>(async (_input, options) => {
      const body = JSON.parse(String(options?.body ?? '{}')) as {
        sortOrder?: number;
      };
      return new Response(
        JSON.stringify({
          success: true,
          data: adminBrandResponse({ sortOrder: body.sortOrder ?? 0 }),
        }),
        { status: 201 },
      );
    });
    vi.stubGlobal('fetch', fetchMock);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );
    const createInput: AdminBrandInput = {
      name: '새 브랜드',
      englishName: null,
      logoUrl: '',
      tagline: '현장 안전',
      coverImageUrl: null,
      mainField: null,
      originCountry: null,
      certification: null,
      story: null,
      isVisible: true,
      sortOrder: 0,
      logoSettings: { fit: 'contain', width: 240, height: 96 },
      coverSettings: { fit: 'cover', width: 1200, height: 704 },
      accentColor: '#2F6F62',
    };

    for (const sortOrder of [-2_147_483_648, 2_147_483_647]) {
      fetchMock.mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            data: [adminBrandResponse({ sortOrder })],
          }),
          {
            status: 200,
          },
        ),
      );
      await expect(api.brands.adminList()).resolves.toMatchObject([{ sortOrder }]);
    }

    for (const sortOrder of [0, 9999]) {
      await api.brands.saveAdmin({ ...createInput, sortOrder });
      expect(JSON.parse(String(fetchMock.mock.calls.at(-1)?.[1]?.body))).toMatchObject({
        sortOrder,
      });
    }

    const requestCountBeforeInvalidValues = fetchMock.mock.calls.length;
    for (const sortOrder of [-1, 10000, 1.5]) {
      await expect(api.brands.saveAdmin({ ...createInput, sortOrder })).rejects.toMatchObject({
        code: 'VALIDATION',
      });
    }
    expect(fetchMock).toHaveBeenCalledTimes(requestCountBeforeInvalidValues);

    const updateFetch = vi.fn<typeof fetch>(async (_input, options) => {
      const method = options?.method ?? 'GET';
      if (method === 'GET') {
        return new Response(JSON.stringify({ success: true, data: [adminBrandResponse()] }), {
          status: 200,
        });
      }
      const body = JSON.parse(String(options?.body ?? '{}')) as {
        sortOrder?: number;
      };
      return new Response(
        JSON.stringify({
          success: true,
          data: adminBrandResponse({ sortOrder: body.sortOrder }),
        }),
        { status: 200 },
      );
    });
    vi.stubGlobal('fetch', updateFetch);
    const updateApi = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );
    const updateInput = {
      ...createInput,
      id: '28',
      logoUrl: 'https://cdn.example.test/logo.png',
    };
    for (const sortOrder of [0, 9999]) {
      await updateApi.brands.saveAdmin({ ...updateInput, sortOrder });
      expect(updateFetch.mock.calls.at(-1)?.[1]?.method).toBe('PUT');
      expect(JSON.parse(String(updateFetch.mock.calls.at(-1)?.[1]?.body))).toMatchObject({
        sortOrder,
      });
    }
    const updateRequestCountBeforeInvalidValues = updateFetch.mock.calls.length;
    for (const sortOrder of [-1, 10000, 1.5]) {
      await expect(updateApi.brands.saveAdmin({ ...updateInput, sortOrder })).rejects.toMatchObject(
        { code: 'VALIDATION' },
      );
    }
    expect(updateFetch.mock.calls).toHaveLength(updateRequestCountBeforeInvalidValues + 3);
    expect(
      updateFetch.mock.calls
        .slice(updateRequestCountBeforeInvalidValues)
        .every(([, options]) => (options?.method ?? 'GET') === 'GET'),
    ).toBe(true);

    for (const sortOrder of [-2_147_483_649, 2_147_483_648, 1.5]) {
      fetchMock.mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            data: [adminBrandResponse({ sortOrder })],
          }),
          {
            status: 200,
          },
        ),
      );
      await expect(api.brands.adminList()).rejects.toMatchObject({
        code: 'INVALID_RESPONSE',
      });
    }
  });

  it('rejects a changed brand image URL without sending the brand update', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify({ success: true, data: [adminBrandResponse()] }), {
          status: 200,
        }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );

    await expect(
      api.brands.saveAdmin({
        id: '28',
        name: '안전 브랜드',
        englishName: null,
        logoUrl: 'https://untrusted.example.test/new.png',
        tagline: null,
        coverImageUrl: null,
        mainField: null,
        originCountry: null,
        certification: null,
        story: null,
        isVisible: true,
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('maps admin product CRUD and keeps SKU operations on their dedicated endpoints', async () => {
    const summary = {
      id: 12,
      categoryId: 3,
      name: '안전모',
      brand: '한결안전',
      imageUrl: null,
      basePrice: 12000,
      listPrice: null,
      priceVisible: true,
      status: 'ON_SALE',
      createdAt: '2026-11-01T00:00:00Z',
      productCode: null,
      supplierId: 7,
    };
    const detail = {
      ...summary,
      description: '상품 설명',
      skus: [{ id: 1201, optionName: '기본', price: 12000, stock: 4, active: true }],
      updatedAt: '2026-11-02T00:00:00Z',
      modelName: null,
      summary: null,
      countryOfOrigin: null,
      shippingEstimate: null,
    };
    const fetchMock = vi.fn(async (input: RequestInfo | URL, options?: RequestInit) => {
      const url = String(input);
      const method = options?.method ?? 'GET';
      const data =
        url.includes('/stock-adjustments') ||
        method === 'DELETE' ||
        method === 'PATCH' ||
        method === 'POST'
          ? detail
          : url.includes('/admin/products?')
            ? {
                content: [summary],
                page: 1,
                size: 10,
                totalElements: 31,
                totalPages: 4,
              }
            : detail;
      return new Response(JSON.stringify({ success: true, data }), {
        status: 200,
      });
    });
    vi.stubGlobal('fetch', fetchMock);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );

    const page = await api.products.adminPage({
      keyword: '안전',
      categoryId: '3',
      status: 'ON_SALE',
      page: 1,
      pageSize: 10,
    });
    expect(page).toMatchObject({
      page: 2,
      pageSize: 10,
      totalCount: 31,
      items: [{ id: '12', status: 'ON_SALE' }],
    });
    const query = new URL(String(fetchMock.mock.calls[0]?.[0])).searchParams;
    expect(query.get('keyword')).toBe('안전');
    expect(query.get('categoryId')).toBe('3');
    expect(query.get('status')).toBe('ON_SALE');
    expect(query.get('page')).toBe('1');
    expect(query.get('size')).toBe('10');

    const product = await api.products.getAdminById('12');
    expect(product.skus[0]).toMatchObject({
      id: '1201',
      optionName: '기본',
      stock: 4,
      active: true,
    });

    const createInput = {
      name: '신규 안전모',
      basePrice: 12000,
      imageUrl: '/uploads/safety-helmet.png',
      status: 'ON_SALE' as const,
      skus: [{ optionName: '기본', price: 12000, stock: 4 }],
    };
    await api.products.createAdmin(createInput);
    expect(fetchMock.mock.calls.at(-1)?.[1]?.method).toBe('POST');
    expect(String(fetchMock.mock.calls.at(-1)?.[0])).toBe(
      'https://api.example.test/api/v1/admin/products',
    );
    expect(new Headers(fetchMock.mock.calls.at(-1)?.[1]?.headers).get('authorization')).toBe(
      'Bearer test-admin-token',
    );
    expect(JSON.parse(String(fetchMock.mock.calls.at(-1)?.[1]?.body))).toEqual({
      name: createInput.name,
      basePrice: createInput.basePrice,
      status: createInput.status,
      skus: createInput.skus,
    });

    const firstImage = new File(['first'], 'first.png', { type: 'image/png' });
    const secondImage = new File(['second'], 'second.webp', { type: 'image/webp' });
    await api.products.createAdmin(createInput, { imageFiles: [firstImage, secondImage] });
    const multipart = fetchMock.mock.calls.at(-1)?.[1]?.body as FormData;
    expect(multipart.getAll('images').map((file) => (file as File).name)).toEqual([
      'first.png',
      'second.webp',
    ]);
    const requestPart = multipart.get('request') as Blob;
    expect(requestPart.type).toBe('application/json');
    expect(JSON.parse(await requestPart.text())).not.toHaveProperty('imageUrl');
    expect(new Headers(fetchMock.mock.calls.at(-1)?.[1]?.headers).has('content-type')).toBe(false);

    const updateInput = { name: '수정된 안전모', status: 'HIDDEN' as const };
    await api.products.updateAdmin('12', updateInput);
    expect(fetchMock.mock.calls.at(-1)?.[1]?.method).toBe('PATCH');
    expect(String(fetchMock.mock.calls.at(-1)?.[0])).toBe(
      'https://api.example.test/api/v1/admin/products/12',
    );
    expect(new Headers(fetchMock.mock.calls.at(-1)?.[1]?.headers).get('authorization')).toBe(
      'Bearer test-admin-token',
    );
    expect(JSON.parse(String(fetchMock.mock.calls.at(-1)?.[1]?.body))).toEqual(updateInput);

    await api.products.updateAdmin('12', updateInput, { imageFiles: [secondImage, firstImage] });
    const patchRequest = fetchMock.mock.calls.at(-1)?.[1];
    expect(patchRequest?.method).toBe('PATCH');
    const patchForm = patchRequest?.body as FormData;
    const patchJson = patchForm.get('request') as Blob;
    expect(patchJson.type).toBe('application/json');
    expect(JSON.parse(await patchJson.text())).toEqual(updateInput);
    expect(patchForm.getAll('images').map((file) => (file as File).name)).toEqual([
      'second.webp',
      'first.png',
    ]);
    expect(new Headers(patchRequest?.headers).has('content-type')).toBe(false);

    const callsBeforeInvalidStatus = fetchMock.mock.calls.length;
    await expect(
      api.products.createAdmin({
        name: '삭제 상태 상품',
        basePrice: 100,
        status: 'DELETED',
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
    await expect(api.products.updateAdmin('12', { status: 'DELETED' })).rejects.toMatchObject({
      code: 'VALIDATION',
    });
    expect(fetchMock).toHaveBeenCalledTimes(callsBeforeInvalidStatus);

    await api.products.createAdminSku('12', {
      optionName: '대형',
      price: 18000,
      stock: 6,
    });
    expect(fetchMock.mock.calls.at(-1)?.[1]?.method).toBe('POST');
    expect(JSON.parse(String(fetchMock.mock.calls.at(-1)?.[1]?.body))).toEqual({
      optionName: '대형',
      price: 18000,
      stock: 6,
    });
    await api.products.updateAdminSku('12', '1201', {
      optionName: '표준',
      price: 14000,
    });
    expect(fetchMock.mock.calls.at(-1)?.[1]?.method).toBe('PATCH');
    await api.products.deactivateAdminSku('12', '1201');
    expect(fetchMock.mock.calls.at(-1)?.[1]?.method).toBe('DELETE');
    await api.products.adjustAdminSkuStock('12', '1201', {
      delta: -2,
      reason: '실사 차이',
    });
    expect(fetchMock.mock.calls.at(-1)?.[1]?.method).toBe('POST');
    expect(String(fetchMock.mock.calls.at(-1)?.[0])).toContain('/stock-adjustments');
    expect(JSON.parse(String(fetchMock.mock.calls.at(-1)?.[1]?.body))).toEqual({
      delta: -2,
      reason: '실사 차이',
    });

    await api.products.deleteAdmin('12');
    expect(fetchMock.mock.calls.at(-1)?.[1]?.method).toBe('DELETE');
    expect(String(fetchMock.mock.calls.at(-1)?.[0])).toBe(
      'https://api.example.test/api/v1/admin/products/12',
    );
    expect(new Headers(fetchMock.mock.calls.at(-1)?.[1]?.headers).get('authorization')).toBe(
      'Bearer test-admin-token',
    );

    await expect(api.products.saveAdmin({} as never)).rejects.toMatchObject({
      code: 'NOT_IMPLEMENTED',
    });
  });

  it('rejects an admin product detail whose ID differs from the requested product', async () => {
    const fetchMock = stubApiResponse({
      id: 13,
      categoryId: null,
      name: '안전모',
      brand: null,
      imageUrl: null,
      basePrice: 100,
      listPrice: null,
      priceVisible: true,
      status: 'ON_SALE',
      createdAt: '2026-11-01T00:00:00Z',
      productCode: null,
      supplierId: null,
      description: '',
      skus: [{ id: 1301, optionName: '기본', price: 100, stock: 1, active: true }],
      updatedAt: '2026-11-02T00:00:00Z',
      modelName: null,
      summary: null,
      countryOfOrigin: null,
      shippingEstimate: null,
    });
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );

    await expect(api.products.getAdminById('12')).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    {
      name: 'SKU creation',
      invoke: (api: ReturnType<typeof createRealApi>) =>
        api.products.createAdminSku('12', {
          optionName: '기본',
          price: 100,
          stock: 1,
        }),
    },
    {
      name: 'SKU update',
      invoke: (api: ReturnType<typeof createRealApi>) =>
        api.products.updateAdminSku('12', '1201', {
          optionName: '기본',
          price: 100,
        }),
    },
    {
      name: 'SKU deactivation',
      invoke: (api: ReturnType<typeof createRealApi>) =>
        api.products.deactivateAdminSku('12', '1201'),
    },
    {
      name: 'stock adjustment',
      invoke: (api: ReturnType<typeof createRealApi>) =>
        api.products.adjustAdminSkuStock('12', '1201', { delta: 1 }),
    },
  ])('rejects a detail for another product after $name', async ({ invoke }) => {
    const fetchMock = stubApiResponse({
      id: 13,
      categoryId: null,
      name: '안전모',
      brand: null,
      imageUrl: null,
      basePrice: 100,
      listPrice: null,
      priceVisible: true,
      status: 'ON_SALE',
      createdAt: '2026-11-01T00:00:00Z',
      productCode: null,
      supplierId: null,
      description: '',
      skus: [{ id: 1301, optionName: '기본', price: 100, stock: 1, active: true }],
      updatedAt: '2026-11-02T00:00:00Z',
      modelName: null,
      summary: null,
      countryOfOrigin: null,
      shippingEstimate: null,
    });
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );

    await expect(invoke(api)).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('rejects unknown admin product states and malformed SKU fields', async () => {
    const invalidSummary = {
      id: 12,
      categoryId: null,
      name: '안전모',
      brand: null,
      imageUrl: null,
      basePrice: 100,
      listPrice: null,
      priceVisible: true,
      status: 'ACTIVE',
      createdAt: '2026-11-01T00:00:00Z',
      productCode: null,
      supplierId: null,
    };
    const fetchMock = stubApiResponse({
      content: [invalidSummary],
      page: 0,
      size: 20,
      totalElements: 1,
      totalPages: 1,
    });
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );
    await expect(api.products.adminPage()).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            id: 12,
            categoryId: null,
            name: '안전모',
            brand: null,
            imageUrl: null,
            basePrice: 100,
            listPrice: null,
            priceVisible: true,
            status: 'ON_SALE',
            createdAt: '2026-11-01T00:00:00Z',
            productCode: null,
            supplierId: null,
            description: '',
            skus: [
              {
                id: 1,
                optionName: '기본',
                price: 100,
                stock: -1,
                active: true,
              },
            ],
            updatedAt: '2026-11-02T00:00:00Z',
            modelName: null,
            summary: null,
            countryOfOrigin: null,
            shippingEstimate: null,
          },
        }),
        { status: 200 },
      ),
    );
    await expect(api.products.getAdminById('12')).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
  });

  it('rejects out-of-contract filters and SKU boundaries before issuing requests', async () => {
    const fetchMock = stubApiResponse({});
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );
    await expect(api.products.adminPage({ categoryId: '-1' })).rejects.toMatchObject({
      code: 'VALIDATION',
    });
    await expect(api.products.adminPage({ page: -1 })).rejects.toMatchObject({
      code: 'VALIDATION',
    });
    await expect(
      api.products.createAdminSku('12', {
        optionName: '기본',
        price: 1_000_000_000_001,
        stock: 0,
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
    await expect(
      api.products.createAdminSku('12', {
        optionName: '기본',
        price: 100,
        stock: 1_000_000_001,
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
    await expect(
      api.products.adjustAdminSkuStock('12', '1201', { delta: 1_000_001 }),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('maps the first inquiry server page, preserves a null member, and patches only answer and memo', async () => {
    const inquiry = {
      id: 41,
      memberId: null,
      inquiryType: 'ORDER',
      title: '배송 문의',
      content: '문의 내용',
      answer: '',
      status: 'RECEIVED',
      createdAt: '2026-11-01T00:00:00Z',
      adminMemo: '',
      statusHistory: [{ status: 'RECEIVED', occurredAt: '2026-11-01T00:00:00Z', note: '' }],
    };
    const fetchMock = vi.fn(async (input: RequestInfo | URL, options?: RequestInit) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith('/inquiries')) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              content: [
                {
                  id: 41,
                  memberId: null,
                  inquiryType: 'ORDER',
                  title: '배송 문의',
                  status: 'RECEIVED',
                  createdAt: inquiry.createdAt,
                },
              ],
              page: 0,
              size: 20,
              totalElements: 1,
            },
          }),
          { status: 200 },
        );
      }
      if (options?.method === 'PATCH') {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              ...inquiry,
              answer: '답변',
              status: 'ANSWERED',
              adminMemo: '내부 메모',
            },
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ success: true, data: inquiry }), {
        status: 200,
      });
    });
    vi.stubGlobal('fetch', fetchMock);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );

    const page = await api.inquiries.adminListPage({
      page: 1,
      pageSize: 20,
      status: 'waiting',
    });
    expect(page).toMatchObject({
      page: 1,
      pageSize: 20,
      totalCount: 1,
      items: [{ id: '41', memberId: null }],
    });
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('page=0');
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('size=20');
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('status=RECEIVED');
    const detail = await api.inquiries.adminGetById('41');
    expect(detail.memberId).toBeNull();
    await api.inquiries.updateAdmin('41', {
      answer: '답변',
      adminMemo: '내부 메모',
      status: 'answered',
    });
    expect(JSON.parse(String(fetchMock.mock.calls.at(-1)?.[1]?.body))).toEqual({
      answer: '답변',
      adminMemo: '내부 메모',
    });
  });

  it('maps scheduled notice metadata and sends the timezone-qualified publication time', async () => {
    const response = {
      id: 9,
      title: '공지',
      content: '본문',
      pinned: true,
      visible: false,
      sortOrder: 2,
      createdAt: '2026-11-01T00:00:00Z',
      updatedAt: '2026-11-02T00:00:00Z',
      publishedAt: '2026-12-01T09:00:00+09:00',
      status: 'SCHEDULED',
    };
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, options?: RequestInit) => {
      if (options?.method === 'POST' || options?.method === 'PATCH') {
        return new Response(JSON.stringify({ success: true, data: response }), { status: 200 });
      }
      return new Response(
        JSON.stringify({
          success: true,
          data: { content: [response], page: 0, size: 20, totalElements: 1 },
        }),
        { status: 200 },
      );
    });
    vi.stubGlobal('fetch', fetchMock);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );

    const page = await api.notices.adminListPage({ page: 1, pageSize: 20 });
    expect(page.items[0]).toMatchObject({
      id: '9',
      isPinned: true,
      isVisible: false,
      createdAt: response.createdAt,
      publishedAt: response.publishedAt,
      status: 'SCHEDULED',
    });
    await api.notices.saveAdmin({
      title: '공지',
      body: '본문',
      isPinned: true,
      isVisible: false,
      sortOrder: 2,
      publishedAt: '2026-12-01T09:00:00+09:00',
    });
    expect(JSON.parse(String(fetchMock.mock.calls.at(-1)?.[1]?.body))).toEqual({
      title: '공지',
      content: '본문',
      pinned: true,
      visible: false,
      sortOrder: 2,
      publishedAt: '2026-12-01T09:00:00+09:00',
    });

    await api.notices.saveAdmin({
      id: '9',
      title: '공지',
      body: '본문',
      isPinned: true,
      isVisible: false,
      sortOrder: 2,
      publishedAt: '2026-11-30T00:00:00.000Z',
    });
    expect(JSON.parse(String(fetchMock.mock.calls.at(-1)?.[1]?.body))).toMatchObject({
      publishedAt: '2026-11-30T00:00:00.000Z',
    });

    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            content: [{ ...response, status: 'QUEUED' }],
            page: 0,
            size: 20,
            totalElements: 1,
          },
        }),
        { status: 200 },
      ),
    );
    await expect(api.notices.adminListPage({ page: 1, pageSize: 20 })).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });

    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            content: [{ ...response, publishedAt: '2026-12-01 09:00' }],
            page: 0,
            size: 20,
            totalElements: 1,
          },
        }),
        { status: 200 },
      ),
    );
    await expect(api.notices.adminListPage({ page: 1, pageSize: 20 })).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
  });

  it('maps admin notice list items whose publishedAt has no offset as KST', async () => {
    const notice = (id: number, status: 'PUBLISHED' | 'HIDDEN', publishedAt: string | null) => ({
      id,
      title: `공지 ${id}`,
      content: `본문 ${id}`,
      pinned: id === 1,
      visible: status === 'PUBLISHED',
      sortOrder: 0,
      status,
      createdAt: '2026-11-01T00:00:00Z',
      updatedAt: '2026-11-02T00:00:00Z',
      publishedAt,
    });
    const offsetLessNotices = [
      notice(1, 'PUBLISHED', '2026-11-10T11:45:19.702455'),
      notice(2, 'PUBLISHED', '2026-11-10T11:45:19.702455'),
      notice(3, 'PUBLISHED', '2026-11-10T11:45:19.702455'),
      notice(4, 'HIDDEN', '2026-11-10T11:45:19.702455'),
      notice(5, 'HIDDEN', '2026-11-10T11:45:19.702455'),
      notice(6, 'PUBLISHED', '2026-11-10T11:45:19.702455'),
    ];
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            success: true,
            data: {
              content: offsetLessNotices,
              page: 0,
              size: 20,
              totalElements: 6,
            },
          }),
          { status: 200 },
        ),
    );
    vi.stubGlobal('fetch', fetchMock);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );

    const page = await api.notices.adminListPage({ page: 1, pageSize: 20 });
    expect(page).toMatchObject({ page: 1, pageSize: 20, totalCount: 6 });
    expect(page.items).toHaveLength(6);
    expect(page.items[0]).toMatchObject({
      id: '1',
      title: '공지 1',
      body: '본문 1',
      isPinned: true,
      isVisible: true,
      sortOrder: 0,
      status: 'PUBLISHED',
      createdAt: '2026-11-01T00:00:00Z',
      updatedAt: '2026-11-02T00:00:00Z',
      publishedAt: '2026-11-10T11:45:19.702455+09:00',
    });
    expect(page.items[3]).toMatchObject({ id: '4', isVisible: false, status: 'HIDDEN' });

    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            content: [notice(7, 'PUBLISHED', null)],
            page: 0,
            size: 20,
            totalElements: 1,
          },
        }),
        { status: 200 },
      ),
    );
    const nullPage = await api.notices.adminListPage({ page: 1, pageSize: 20 });
    expect(nullPage.items[0]?.publishedAt).toBeUndefined();
  });

  it('maps product question details and rejects a response for a different requested ID', async () => {
    const question = {
      id: 41,
      productId: 12,
      productName: '안전모',
      authorName: '회원',
      title: '문의 제목',
      content: '문의 내용',
      isPrivate: true,
      status: 'ANSWERED',
      createdAt: '2026-11-01T00:00:00Z',
      answer: '답변',
      adminMemo: '내부 메모',
      statusHistory: [
        {
          status: 'ANSWERED',
          occurredAt: '2026-11-02T00:00:00Z',
          note: '답변 등록',
        },
      ],
    };
    let responseQuestion: Record<string, unknown> = question;
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, _options?: RequestInit) =>
        new Response(JSON.stringify({ success: true, data: responseQuestion }), { status: 200 }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );

    await expect(api.products.adminGetQuestionById('41')).resolves.toMatchObject({
      id: '41',
      productId: '12',
      status: 'answered',
      adminMemo: '내부 메모',
    });
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(
      'https://api.example.test/api/v1/admin/product-questions/41',
    );
    await api.products.updateQuestionAdmin('41', {
      answer: '수정 답변',
      adminMemo: '수정 메모',
      status: 'answered',
    });
    expect(String(fetchMock.mock.calls[1]?.[0])).toBe(
      'https://api.example.test/api/v1/admin/product-questions/41',
    );
    expect(fetchMock.mock.calls[1]?.[1]?.method).toBe('PATCH');
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toEqual({
      answer: '수정 답변',
      adminMemo: '수정 메모',
    });
    responseQuestion = { ...question, id: 42 };
    await expect(api.products.adminGetQuestionById('41')).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
  });

  it('requests reviews with the Swagger default sort and maps visibility and admin fields', async () => {
    const review = {
      id: 8,
      productId: 12,
      productName: '안전모',
      authorName: '회원',
      rating: 5,
      content: '리뷰 내용',
      optionLabel: '기본',
      createdAt: '2026-11-01T00:00:00Z',
      visible: false,
      adminReply: '확인했습니다.',
      adminMemo: '검토 완료',
    };
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, options?: RequestInit) =>
        new Response(
          JSON.stringify({
            success: true,
            data:
              options?.method === 'PATCH'
                ? review
                : { content: [review], page: 2, size: 20, totalElements: 41 },
          }),
          { status: 200 },
        ),
    );
    vi.stubGlobal('fetch', fetchMock);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );

    const page = await api.products.adminListReviewsPage({
      page: 3,
      pageSize: 20,
    });
    const requestUrl = new URL(String(fetchMock.mock.calls[0]?.[0]));
    expect(requestUrl.pathname).toBe('/api/v1/admin/reviews');
    expect(Object.fromEntries(requestUrl.searchParams)).toEqual({
      page: '2',
      size: '20',
      sort: 'id,DESC',
    });
    expect(page).toMatchObject({
      page: 3,
      totalCount: 41,
      items: [
        {
          id: '8',
          isVisible: false,
          adminReply: '확인했습니다.',
          adminMemo: '검토 완료',
        },
      ],
    });
    const updateWithUnsupportedField = {
      isVisible: false,
      adminReply: '확인했습니다.',
      adminMemo: '검토 완료',
      rating: 1,
    };
    await api.products.updateReviewAdmin('8', updateWithUnsupportedField);
    expect(String(fetchMock.mock.calls[1]?.[0])).toBe(
      'https://api.example.test/api/v1/admin/reviews/8',
    );
    expect(fetchMock.mock.calls[1]?.[1]?.method).toBe('PATCH');
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toEqual({
      visible: false,
      adminReply: '확인했습니다.',
      adminMemo: '검토 완료',
    });
  });

  it('maps FAQ fields, limits PATCH fields, and surfaces DELETE failures', async () => {
    const faq = {
      id: 5,
      category: '배송',
      question: '질문',
      answer: '답변',
      sortOrder: 2,
      visible: true,
    };
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, options?: RequestInit) => {
      if (options?.method === 'PATCH')
        return new Response(JSON.stringify({ success: true, data: faq }), {
          status: 200,
        });
      if (options?.method === 'DELETE')
        return new Response(JSON.stringify({ success: false, message: '삭제할 수 없습니다.' }), {
          status: 500,
        });
      return new Response(JSON.stringify({ success: true, data: [faq] }), {
        status: 200,
      });
    });
    vi.stubGlobal('fetch', fetchMock);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );

    await expect(api.faqs.adminList()).resolves.toMatchObject([
      {
        id: '5',
        category: '배송',
        question: '질문',
        answer: '답변',
        isVisible: true,
      },
    ]);
    await api.faqs.saveAdmin({
      id: '5',
      category: '배송',
      question: '질문',
      answer: '답변',
      sortOrder: 2,
      isVisible: true,
    });
    expect(String(fetchMock.mock.calls.at(-1)?.[0])).toBe(
      'https://api.example.test/api/v1/admin/faqs/5',
    );
    expect(fetchMock.mock.calls.at(-1)?.[1]?.method).toBe('PATCH');
    expect(JSON.parse(String(fetchMock.mock.calls.at(-1)?.[1]?.body))).toEqual({
      category: '배송',
      question: '질문',
      answer: '답변',
      sortOrder: 2,
      visible: true,
    });
    await expect(api.faqs.deleteAdmin('5')).rejects.toMatchObject({
      code: 'HTTP',
      status: 500,
    });

    fetchMock.mockImplementation(
      async (_input: RequestInfo | URL, options?: RequestInit) =>
        new Response(
          JSON.stringify({
            success: true,
            data:
              options?.method === 'DELETE'
                ? undefined
                : options?.method === 'PATCH'
                  ? faq
                  : [{ ...faq, visible: 'yes' }],
          }),
          { status: 200 },
        ),
    );
    await expect(api.faqs.adminList()).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
  });

  it('accepts void success envelopes without data only for FAQ and notice deletes', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, options?: RequestInit) => {
      const requestUrl = new URL(String(input));
      if (options?.method !== 'DELETE')
        return new Response(JSON.stringify({ success: true, data: [] }), {
          status: 200,
        });
      if (requestUrl.pathname === '/api/v1/admin/faqs/5')
        return new Response(JSON.stringify({ success: true, code: 'SUCCESS', message: 'OK' }), {
          status: 200,
        });
      if (requestUrl.pathname === '/api/v1/admin/notices/9')
        return new Response(JSON.stringify({ success: true, code: 'SUCCESS', message: 'OK' }), {
          status: 200,
        });
      return new Response(JSON.stringify({ success: false, code: 'NOT_FOUND' }), { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );

    await expect(api.faqs.deleteAdmin('5')).resolves.toBeUndefined();
    await expect(api.notices.deleteAdmin('9')).resolves.toBeUndefined();
    expect(fetchMock.mock.calls.map(([input]) => String(input))).toEqual([
      'https://api.example.test/api/v1/admin/faqs/5',
      'https://api.example.test/api/v1/admin/notices/9',
    ]);
    expect(fetchMock.mock.calls.every(([, options]) => options?.method === 'DELETE')).toBe(true);

    fetchMock.mockImplementationOnce(
      async () =>
        new Response(JSON.stringify({ success: false, code: 'CONCURRENT_UPDATE' }), {
          status: 200,
        }),
    );
    await expect(api.faqs.deleteAdmin('5')).rejects.toMatchObject({
      code: 'HTTP',
      serverCode: 'CONCURRENT_UPDATE',
    });

    fetchMock.mockImplementationOnce(
      async () =>
        new Response(JSON.stringify({ success: false, code: 'NOTICE_NOT_FOUND' }), { status: 404 }),
    );
    await expect(api.notices.deleteAdmin('9')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('uses Admin order and member page contracts without coercing buyer models', async () => {
    const page = {
      content: [
        {
          id: 7,
          orderNo: 'O-7',
          memberId: 4,
          status: 'WAITING_DEPOSIT',
          orderName: '안전모',
          totalAmount: 12000,
          createdAt: '2026-01-01T00:00:00Z',
          paidAt: null,
        },
      ],
      page: 2,
      size: 10,
      totalElements: 21,
      totalPages: 3,
    };
    const fetchMock = stubApiResponse(page);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );
    const orders = await api.adminOrders.list({
      page: 2,
      size: 10,
      status: 'WAITING_DEPOSIT',
      orderNo: 'O-7',
    });
    expect(orders).toMatchObject({
      page: 2,
      size: 10,
      totalElements: 21,
      totalPages: 3,
      content: [{ id: '7', memberId: '4', status: 'WAITING_DEPOSIT' }],
    });
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain(
      'page=2&size=10&sort=id%2CDESC&status=WAITING_DEPOSIT&orderNo=O-7',
    );
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            ...page,
            content: [
              {
                id: 11,
                email: 'a@example.test',
                name: '회원',
                role: 'SUPER_ADMIN',
                status: 'WITHDRAWN',
                createdAt: '2026-01-01T00:00:00Z',
              },
            ],
          },
        }),
        { status: 200 },
      ),
    );
    const members = await api.adminMembers.list({
      page: 0,
      size: 20,
      keyword: '회원',
    });
    expect(members.content[0]).toMatchObject({
      id: '11',
      role: 'SUPER_ADMIN',
      status: 'WITHDRAWN',
    });
    expect(String(fetchMock.mock.calls[1]?.[0])).toContain(
      '/api/v1/admin/users?page=0&size=20&sort=id%2CDESC&keyword=',
    );
    expect(new URL(String(fetchMock.mock.calls[1]?.[0])).searchParams.has('status')).toBe(false);

    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            ...page,
            content: [
              {
                id: 11,
                email: 'a@example.test',
                name: '회원',
                role: 'SUPER_ADMIN',
                status: 'WITHDRAWN',
                createdAt: '2026-01-01T00:00:00Z',
              },
            ],
          },
        }),
        { status: 200 },
      ),
    );
    const withdrawnMembers = await api.adminMembers.list({
      page: 0,
      size: 20,
      status: 'WITHDRAWN',
    });
    expect(withdrawnMembers.content[0]?.status).toBe('WITHDRAWN');
    expect(String(fetchMock.mock.calls[2]?.[0])).toContain(
      '/api/v1/admin/users?page=0&size=20&sort=id%2CDESC&status=WITHDRAWN',
    );
  });

  it('accepts nullable Admin detail fields and leaves cancellation unconnected', async () => {
    const detail = {
      id: 7,
      orderNo: 'O-7',
      memberId: 4,
      status: 'EXPIRED',
      orderName: '안전모',
      totalAmount: 12000,
      createdAt: '2026-01-01T00:00:00Z',
      paidAt: null,
      itemAmount: 12000,
      discountAmount: 0,
      shippingFee: 0,
      shippingAddress: null,
      courier: null,
      trackingNumber: null,
      items: [],
      payment: {
        method: '가상계좌',
        status: 'WAITING_DEPOSIT',
        approvedAmount: 12000,
        balanceAmount: 12000,
        approvedAt: null,
        virtualAccount: {
          bankCode: 'BANK_X',
          accountNumber: '00001234',
          customerName: '회원',
          dueDate: '2026-01-02T00:00:00Z',
          expired: false,
        },
      },
      cancelReason: '입금 대기 만료',
      cancelledByMemberId: null,
      cancelledAt: null,
      adminMemo: null,
      statusHistory: [],
      cancellable: true,
      refundAccountRequired: false,
    };
    const fetchMock = stubApiResponse(detail);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );
    const loadedDetail = await api.adminOrders.getById('7');
    expect(loadedDetail.payment?.virtualAccount?.accountNumber).toBe('00001234');
    await expect(api.adminOrders.cancel('7', { reason: ' ' })).rejects.toMatchObject({
      code: 'VALIDATION',
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[1]?.method).toBe('GET');
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            content: [],
            page: -1,
            size: 20,
            totalElements: 0,
            totalPages: 0,
          },
        }),
        { status: 200 },
      ),
    );
    await expect(api.adminOrders.list({ page: 0, size: 20 })).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
  });

  it('uses detail and memo-only PATCH contracts without sending an order status', async () => {
    const orderDetail = {
      id: 7,
      orderNo: 'O-7',
      memberId: 4,
      status: 'SHIPPED',
      orderName: '안전모',
      itemAmount: 12000,
      discountAmount: 0,
      shippingFee: 0,
      totalAmount: 12000,
      createdAt: '2026-01-01T00:00:00Z',
      paidAt: null,
      shippingAddress: null,
      courier: '한진택배',
      trackingNumber: '123456789',
      items: [],
      payment: {
        method: '가상계좌',
        status: 'WAITING_DEPOSIT',
        approvedAmount: 12000,
        balanceAmount: 12000,
        approvedAt: null,
        virtualAccount: {
          bankCode: 'BANK_X',
          accountNumber: '00001234',
          customerName: '회원',
          dueDate: '2026-01-02T00:00:00Z',
          expired: false,
        },
      },
      cancelReason: null,
      cancelledByMemberId: null,
      cancelledAt: null,
      adminMemo: null,
      statusHistory: [],
    };
    const memberDetail = {
      id: 4,
      email: 'member@example.test',
      name: '회원',
      phone: null,
      role: 'USER',
      status: 'SUSPENDED',
      createdAt: '2026-01-01T00:00:00Z',
      withdrawnAt: null,
      suspensionReason: '정책 위반',
      recentOrders: [],
    };
    const fetchMock = stubApiResponse(orderDetail);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );
    const order = await api.adminOrders.getById('7');
    expect(order.payment?.virtualAccount).toMatchObject({
      bankCode: 'BANK_X',
      accountNumber: '00001234',
      expired: false,
    });
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('/api/v1/admin/orders/7');
    await api.adminOrders.update('7', { adminMemo: '' });
    expect(fetchMock.mock.calls[1]?.[1]?.method).toBe('PATCH');
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toEqual({
      adminMemo: '',
    });
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).not.toHaveProperty('status');
    const memberReadsBefore = fetchMock.mock.calls.length;
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, data: memberDetail }), {
        status: 200,
      }),
    );
    const loadedMember = await api.adminMembers.getById('4');
    expect(loadedMember.phone).toBeNull();
    expect(loadedMember.recentOrders).toEqual([]);
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, data: memberDetail }), {
        status: 200,
      }),
    );
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, data: memberDetail }), {
        status: 200,
      }),
    );
    await api.adminMembers.updateStatus('4', 'SUSPENDED', '정책 위반');
    expect(String(fetchMock.mock.calls[memberReadsBefore + 1]?.[0])).toContain(
      '/api/v1/admin/users/4',
    );
    expect(fetchMock.mock.calls[memberReadsBefore + 1]?.[1]?.method).toBe('GET');
    expect(String(fetchMock.mock.calls[memberReadsBefore + 2]?.[0])).toContain(
      '/api/v1/admin/users/4/status',
    );
    expect(fetchMock.mock.calls[memberReadsBefore + 2]?.[1]?.method).toBe('PATCH');
    expect(JSON.parse(String(fetchMock.mock.calls[memberReadsBefore + 2]?.[1]?.body))).toEqual({
      status: 'SUSPENDED',
      reason: '정책 위반',
    });
  });

  it('blocks status changes for withdrawn members and when the preflight detail is unknown', async () => {
    const withdrawnResponse = {
      id: 4,
      email: 'member@example.test',
      name: '회원',
      role: 'USER',
      status: 'WITHDRAWN',
      createdAt: '2026-01-01T00:00:00Z',
    };
    const withdrawnFetch = stubApiResponse(withdrawnResponse);
    const withdrawnApi = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );
    await expect(withdrawnApi.adminMembers.updateStatus('4', 'ACTIVE')).rejects.toMatchObject({
      code: 'VALIDATION',
    });
    expect(withdrawnFetch).toHaveBeenCalledTimes(1);
    expect(withdrawnFetch.mock.calls[0]?.[1]?.method).toBe('GET');

    const unknownStatusFetch = stubApiResponse({
      ...withdrawnResponse,
      status: 'UNKNOWN',
    });
    const unknownStatusApi = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );
    await expect(unknownStatusApi.adminMembers.updateStatus('4', 'ACTIVE')).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
    expect(unknownStatusFetch).toHaveBeenCalledTimes(1);
    expect(unknownStatusFetch.mock.calls[0]?.[1]?.method).toBe('GET');

    const failedDetailFetch = stubApiResponse({});
    failedDetailFetch.mockResolvedValueOnce(
      new Response(JSON.stringify({ success: false, message: '조회 권한이 없습니다.' }), {
        status: 403,
      }),
    );
    const failedDetailApi = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );
    await expect(failedDetailApi.adminMembers.updateStatus('4', 'ACTIVE')).rejects.toMatchObject({
      code: 'HTTP',
      status: 403,
    });
    expect(failedDetailFetch).toHaveBeenCalledTimes(1);
    expect(failedDetailFetch.mock.calls[0]?.[1]?.method).toBe('GET');

    const missingStatusFetch = stubApiResponse({
      id: 4,
      email: 'member@example.test',
      name: '회원',
      role: 'USER',
      createdAt: '2026-01-01T00:00:00Z',
    });
    const missingStatusApi = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );
    await expect(missingStatusApi.adminMembers.updateStatus('4', 'ACTIVE')).rejects.toMatchObject({
      code: 'VALIDATION',
    });
    expect(missingStatusFetch).toHaveBeenCalledTimes(1);
    expect(missingStatusFetch.mock.calls[0]?.[1]?.method).toBe('GET');
  });

  it('blocks status changes when preflight detail belongs to a different member', async () => {
    const fetchMock = stubApiResponse({
      id: 5,
      email: 'other@example.test',
      name: '다른 회원',
      role: 'USER',
      status: 'ACTIVE',
      createdAt: '2026-01-01T00:00:00Z',
    });
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );

    await expect(
      api.adminMembers.updateStatus('4', 'SUSPENDED', '정책 위반'),
    ).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('/api/v1/admin/users/4');
    expect(fetchMock.mock.calls[0]?.[1]?.method).toBe('GET');
  });

  it('rejects unsupported member status values before making a request', async () => {
    const fetchMock = stubApiResponse({});
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );

    await expect(api.adminMembers.updateStatus('4', 'WITHDRAWN' as 'ACTIVE')).rejects.toMatchObject(
      { code: 'VALIDATION' },
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ['missing', undefined],
    ['blank', ' \t '],
  ])('rejects a %s suspension reason before making a request', async (_label, reason) => {
    const fetchMock = stubApiResponse({});
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );

    await expect(api.adminMembers.updateStatus('4', 'SUSPENDED', reason)).rejects.toMatchObject({
      code: 'VALIDATION',
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('preserves absent detail fields separately from explicit null values', async () => {
    const fetchMock = stubApiResponse({});
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );
    const baseOrder = {
      id: 7,
      orderNo: 'O-7',
      memberId: 4,
      status: 'PAID',
      orderName: '안전모',
      totalAmount: 12000,
      createdAt: '2026-01-01T00:00:00Z',
    };
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, data: baseOrder }), {
        status: 200,
      }),
    );
    const missing = await api.adminOrders.getById('7');
    expect(missing.paidAt).toBeUndefined();
    expect(missing.shippingAddress).toBeUndefined();
    expect(missing.payment).toBeUndefined();
    expect(missing.items).toBeUndefined();
    expect(missing.statusHistory).toBeUndefined();
    expect(missing.adminMemo).toBeUndefined();
    expect(missing.itemAmount).toBeUndefined();
    expect(missing.discountAmount).toBeUndefined();
    expect(missing.shippingFee).toBeUndefined();

    const summaryFields = [
      'id',
      'orderNo',
      'memberId',
      'status',
      'orderName',
      'totalAmount',
      'createdAt',
    ];
    const detailWithoutSummaryFields = Object.fromEntries(
      Object.entries(baseOrder).filter(([key]) => !summaryFields.includes(key)),
    );
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, data: detailWithoutSummaryFields }), {
        status: 200,
      }),
    );
    const missingSummaryFields = await api.adminOrders.getById('7');
    expect(missingSummaryFields.id).toBeUndefined();
    expect(missingSummaryFields.orderNo).toBeUndefined();
    expect(missingSummaryFields.memberId).toBeUndefined();
    expect(missingSummaryFields.status).toBeUndefined();
    expect(missingSummaryFields.orderName).toBeUndefined();
    expect(missingSummaryFields.totalAmount).toBeUndefined();
    expect(missingSummaryFields.createdAt).toBeUndefined();

    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            ...baseOrder,
            itemAmount: 12000,
            discountAmount: 0,
            shippingFee: 0,
            paidAt: null,
            shippingAddress: null,
            payment: { virtualAccount: { bankCode: 'BANK_X' } },
            items: [{ productName: '안전모' }],
            statusHistory: [{ status: 'PAID' }],
            adminMemo: null,
          },
        }),
        { status: 200 },
      ),
    );
    const explicitNulls = await api.adminOrders.getById('7');
    expect(explicitNulls.paidAt).toBeNull();
    expect(explicitNulls.shippingAddress).toBeNull();
    expect(explicitNulls.payment?.virtualAccount).toEqual({
      bankCode: 'BANK_X',
    });
    expect(explicitNulls.items?.[0]).toMatchObject({ productName: '안전모' });
    expect(explicitNulls.items?.[0]?.id).toBeUndefined();
    expect(explicitNulls.statusHistory?.[0]).toMatchObject({ status: 'PAID' });
    expect(explicitNulls.statusHistory?.[0]?.note).toBeUndefined();
    expect(explicitNulls.adminMemo).toBeNull();
    expect(explicitNulls.itemAmount).toBe(12000);
    expect(explicitNulls.discountAmount).toBe(0);
    expect(explicitNulls.shippingFee).toBe(0);
    expect(explicitNulls.id).toBe('7');
    expect(explicitNulls.totalAmount).toBe(12000);

    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: { ...baseOrder, itemAmount: null },
        }),
        {
          status: 200,
        },
      ),
    );
    await expect(api.adminOrders.getById('7')).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });

    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            id: 4,
            email: 'member@example.test',
            name: '회원',
            role: 'USER',
            status: 'ACTIVE',
            createdAt: '2026-01-01T00:00:00Z',
          },
        }),
        { status: 200 },
      ),
    );
    const member = await api.adminMembers.getById('4');
    expect(member.phone).toBeUndefined();
    expect(member.recentOrders).toBeUndefined();

    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            id: 4,
            email: 'member@example.test',
            name: '회원',
            role: 'USER',
            status: 'ACTIVE',
            createdAt: '2026-01-01T00:00:00Z',
            phone: null,
            recentOrders: [],
          },
        }),
        { status: 200 },
      ),
    );
    const explicitNullMember = await api.adminMembers.getById('4');
    expect(explicitNullMember.phone).toBeNull();
    expect(explicitNullMember.recentOrders).toEqual([]);

    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            id: 4,
            status: 'WITHDRAWN',
            withdrawnAt: '2026-12-01T09:00:00+09:00',
            withdrawalReason: '개인정보 삭제 요청',
            withdrawalReasonDetail: '계정 정리',
            pointBalance: 1250,
          },
        }),
        { status: 200 },
      ),
    );
    await expect(api.adminMembers.getById('4')).resolves.toMatchObject({
      withdrawnAt: '2026-12-01T09:00:00+09:00',
      withdrawalReason: '개인정보 삭제 요청',
      withdrawalReasonDetail: '계정 정리',
      pointBalance: 1250,
    });

    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, data: { pointBalance: -1 } }), {
        status: 200,
      }),
    );
    await expect(api.adminMembers.getById('4')).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });

    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, data: { recentOrders: [{}] } }), {
        status: 200,
      }),
    );
    const missingMemberFields = await api.adminMembers.getById('4');
    expect(missingMemberFields.id).toBeUndefined();
    expect(missingMemberFields.email).toBeUndefined();
    expect(missingMemberFields.name).toBeUndefined();
    expect(missingMemberFields.role).toBeUndefined();
    expect(missingMemberFields.status).toBeUndefined();
    expect(missingMemberFields.createdAt).toBeUndefined();
    expect(missingMemberFields.recentOrders?.[0]).toEqual({
      id: undefined,
      orderNo: undefined,
      status: undefined,
      orderName: undefined,
      totalAmount: undefined,
      createdAt: undefined,
    });

    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, data: { id: 4, status: null } }), {
        status: 200,
      }),
    );
    await expect(api.adminMembers.getById('4')).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
  });

  it('rejects unsupported Admin enum values and surfaces server errors', async () => {
    const fetchMock = stubApiResponse({
      content: [
        {
          id: 7,
          orderNo: 'O-7',
          memberId: 4,
          status: 'CANCELLED',
          orderName: '안전모',
          totalAmount: 1,
          createdAt: '2026-01-01T00:00:00Z',
          paidAt: null,
        },
      ],
      page: 0,
      size: 20,
      totalElements: 1,
      totalPages: 1,
    });
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );
    await expect(api.adminOrders.list({ page: 0, size: 20 })).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ success: false, message: '권한이 없습니다.' }), {
        status: 403,
      }),
    );
    await expect(api.adminMembers.list({ page: 0, size: 20 })).rejects.toMatchObject({
      code: 'HTTP',
      status: 403,
    });
  });

  it('sends Admin order status and invoice mutations as the server enum and invoice fields', async () => {
    const fetchMock = stubApiResponse(adminOrderDetailResponse({ status: 'SHIPPED' }));
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );

    await api.adminOrders.update('7', {
      status: 'shipping',
      courier: '한진택배',
      trackingNumber: '123456789',
    });
    await api.adminOrders.update('7', { status: 'preparing' });
    await api.adminOrders.update('7', { status: 'delivered' });

    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('/api/v1/admin/orders/7');
    expect(fetchMock.mock.calls[0]?.[1]?.method).toBe('PATCH');
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toEqual({
      status: 'SHIPPED',
      courier: '한진택배',
      trackingNumber: '123456789',
    });
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toEqual({
      status: 'PREPARING',
    });
    expect(JSON.parse(String(fetchMock.mock.calls[2]?.[1]?.body))).toEqual({
      status: 'DELIVERED',
    });
  });

  it('rejects order statuses outside the screen transitions and blank invoice fields before sending', async () => {
    const fetchMock = stubApiResponse({});
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );
    const updateWithUntrustedInput = api.adminOrders.update as unknown as (
      orderId: string,
      update: Record<string, unknown>,
    ) => Promise<unknown>;

    await expect(updateWithUntrustedInput('7', { status: 'SHIPPED' })).rejects.toMatchObject({
      code: 'VALIDATION',
    });
    await expect(updateWithUntrustedInput('7', { status: 'paid' })).rejects.toMatchObject({
      code: 'VALIDATION',
    });
    await expect(
      api.adminOrders.update('7', { status: 'shipping', courier: '   ', trackingNumber: '1' }),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
    await expect(
      api.adminOrders.update('7', {
        status: 'shipping',
        courier: '한진택배',
        trackingNumber: 'x'.repeat(51),
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
    await expect(api.adminOrders.cancel('7', { reason: '' })).rejects.toMatchObject({
      code: 'VALIDATION',
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects inherited object keys as order statuses before sending', async () => {
    const fetchMock = stubApiResponse({});
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );
    const updateWithUntrustedInput = api.adminOrders.update as unknown as (
      orderId: string,
      update: Record<string, unknown>,
    ) => Promise<unknown>;

    for (const inheritedKey of ['constructor', '__proto__', 'toString']) {
      await expect(updateWithUntrustedInput('7', { status: inheritedKey })).rejects.toMatchObject({
        code: 'VALIDATION',
      });
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('requires both courier and tracking number before sending a shipping status', async () => {
    const fetchMock = stubApiResponse({});
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );

    await expect(api.adminOrders.update('7', { status: 'shipping' })).rejects.toMatchObject({
      code: 'VALIDATION',
      message: '배송중으로 바꾸려면 택배사와 송장번호를 입력해 주세요.',
    });
    await expect(
      api.adminOrders.update('7', { status: 'shipping', courier: '한진택배' }),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
    await expect(
      api.adminOrders.update('7', { status: 'shipping', trackingNumber: '123456789' }),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
    await expect(
      api.adminOrders.update('7', { status: 'shipping', courier: '   ', trackingNumber: '123' }),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
    await expect(
      api.adminOrders.update('7', {
        status: 'shipping',
        courier: '한진택배',
        trackingNumber: '   ',
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sends the shipping status with SHIPPED and both invoice values when they are present', async () => {
    const fetchMock = stubApiResponse(adminOrderDetailResponse({ status: 'SHIPPED' }));
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );

    await api.adminOrders.update('7', {
      status: 'shipping',
      courier: '한진택배',
      trackingNumber: '123456789',
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[1]?.method).toBe('PATCH');
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toEqual({
      status: 'SHIPPED',
      courier: '한진택배',
      trackingNumber: '123456789',
    });
  });

  it('does not require invoice fields for preparing or delivered statuses', async () => {
    const fetchMock = stubApiResponse(adminOrderDetailResponse({ status: 'PREPARING' }));
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );

    await api.adminOrders.update('7', { status: 'preparing' });
    await api.adminOrders.update('7', { status: 'delivered' });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toEqual({ status: 'PREPARING' });
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toEqual({ status: 'DELIVERED' });
  });

  it('passes the server order-transition error codes through ApiError.serverCode', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>(
        async () =>
          new Response(
            JSON.stringify({
              success: false,
              code: 'ORDER_CANCEL_CLAIM_PENDING',
              message: '처리 중',
            }),
            { status: 409 },
          ),
      ),
    );
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );

    await expect(
      api.adminOrders.update('7', { status: 'shipping', courier: '한진택배', trackingNumber: '1' }),
    ).rejects.toMatchObject({
      code: 'HTTP',
      status: 409,
      serverCode: 'ORDER_CANCEL_CLAIM_PENDING',
    });
  });

  it('connects Admin banners, recommended keywords, and MFA reset to the documented routes', async () => {
    const fetchMock = stubApiResponse([
      {
        id: 17,
        imageUrl: '/uploads/banner.webp',
        linkUrl: null,
        sortOrder: 1,
        visible: true,
      },
    ]);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );

    await expect(api.adminBanners.list()).resolves.toMatchObject([{ id: '17', visible: true }]);
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            id: 18,
            imageUrl: '/uploads/banner.webp',
            linkUrl: null,
            sortOrder: 0,
            visible: true,
          },
        }),
        { status: 201 },
      ),
    );
    await api.adminBanners.create({ imageUrl: '/uploads/banner.webp' });
    expect(fetchMock.mock.calls[1]?.[1]?.method).toBe('POST');
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toEqual({
      imageUrl: '/uploads/banner.webp',
    });
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            id: 17,
            imageUrl: '/uploads/banner.webp',
            linkUrl: '',
            sortOrder: 2,
            visible: false,
          },
        }),
        { status: 200 },
      ),
    );
    await api.adminBanners.update('17', { linkUrl: '' });
    expect(String(fetchMock.mock.calls[2]?.[0])).toContain('/api/v1/admin/banners/17');
    expect(fetchMock.mock.calls[2]?.[1]?.method).toBe('PATCH');
    await api.adminBanners.delete('17');
    expect(fetchMock.mock.calls[3]?.[1]?.method).toBe('DELETE');

    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, data: { keywords: ['안전모'] } }), {
        status: 200,
      }),
    );
    await expect(api.search.getAdminRecommendedKeywords()).resolves.toEqual(['안전모']);
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, data: { keywords: ['보안경'] } }), {
        status: 200,
      }),
    );
    await expect(api.search.saveAdminRecommendedKeywords(['보안경'])).resolves.toEqual(['보안경']);
    expect(fetchMock.mock.calls[5]?.[1]?.method).toBe('PUT');
    expect(JSON.parse(String(fetchMock.mock.calls[5]?.[1]?.body))).toEqual({
      keywords: ['보안경'],
    });

    expect(fetchMock.mock.calls).toHaveLength(6);
  });

  it.each([
    '/uploads/banner.webp',
    'http://images.example.test/banner.webp',
    'https://images.example.test/banner.webp',
    '//cdn.example.test/banner.webp',
  ])('accepts Swagger image URL form %s on both request and response', async (imageUrl) => {
    const fetchMock = stubApiResponse({
      id: 20,
      imageUrl,
      linkUrl: null,
      sortOrder: 0,
      visible: true,
    });
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );

    await expect(api.adminBanners.create({ imageUrl })).resolves.toMatchObject({ imageUrl });
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toMatchObject({ imageUrl });
  });

  it.each([
    'https://user:password@images.example.test/banner.webp',
    '//user:password@images.example.test/banner.webp',
    '/uploads/banner with space.webp',
    'javascript:alert(1)',
  ])(
    'rejects unsafe Admin banner image URL %s on both sides of the API boundary',
    async (imageUrl) => {
      const fetchMock = stubApiResponse({
        id: 20,
        imageUrl,
        linkUrl: null,
        sortOrder: 0,
        visible: true,
      });
      const api = createRealApi(
        buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
      );

      await expect(api.adminBanners.create({ imageUrl })).rejects.toMatchObject({
        code: 'VALIDATION',
      });
      expect(fetchMock).not.toHaveBeenCalled();

      fetchMock.mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            data: {
              id: 20,
              imageUrl,
              linkUrl: null,
              sortOrder: 0,
              visible: true,
            },
          }),
          { status: 201 },
        ),
      );
      await expect(
        api.adminBanners.create({ imageUrl: '/uploads/banner.webp' }),
      ).rejects.toMatchObject({
        code: 'INVALID_RESPONSE',
      });
    },
  );

  it('validates recommended keyword count and length and accepts empty and maximum-size lists', async () => {
    const fetchMock = stubApiResponse({ keywords: [] });
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );

    await expect(api.search.saveAdminRecommendedKeywords([])).resolves.toEqual([]);
    await expect(
      api.search.saveAdminRecommendedKeywords(Array.from({ length: 10 }, () => '가'.repeat(30))),
    ).resolves.toEqual([]);
    await expect(
      api.search.saveAdminRecommendedKeywords(Array.from({ length: 11 }, () => '검색어')),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
    await expect(api.search.saveAdminRecommendedKeywords(['가'.repeat(31)])).rejects.toMatchObject({
      code: 'VALIDATION',
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it.each([401, 403])(
    'preserves Admin authorization errors (%i) for Admin keyword reads',
    async (status) => {
      const fetchMock = vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              success: false,
              code: status === 401 ? 'UNAUTHORIZED' : 'FORBIDDEN',
              message: '관리자 권한이 없습니다.',
            }),
            { status },
          ),
      );
      vi.stubGlobal('fetch', fetchMock);
      const api = createRealApi(
        buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
      );

      await expect(api.search.getAdminRecommendedKeywords()).rejects.toMatchObject({
        code: 'HTTP',
        status,
        serverCode: status === 401 ? 'UNAUTHORIZED' : 'FORBIDDEN',
      });
    },
  );

  it('sends buyer review and question deletes and edits with the documented bodies', async () => {
    const fetchMock = stubApiResponse(null);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
      { getAuthorizationHeader: async () => 'Bearer member-access' },
    );

    await api.products.updateReview('12', '34', { rating: 4 });
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('/api/v1/products/12/reviews/34');
    expect(fetchMock.mock.calls[0]?.[1]?.method).toBe('PATCH');
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toEqual({ rating: 4 });

    await api.products.updateReview('12', '34', { content: '  다시 씁니다  ' });
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toEqual({
      content: '다시 씁니다',
    });

    await expect(api.products.updateReview('12', '34', { rating: 6 })).rejects.toMatchObject({
      code: 'VALIDATION',
    });
    await expect(api.products.updateReview('12', '34', { content: '   ' })).rejects.toMatchObject({
      code: 'VALIDATION',
    });
    await expect(
      api.products.updateReview('12', '34', { content: 'a'.repeat(2001) }),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
    // 바꿀 항목이 없으면 PATCH를 보내지 않고 거절합니다.
    await expect(api.products.updateReview('12', '34', {})).rejects.toMatchObject({
      code: 'VALIDATION',
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);

    await api.products.deleteReview('12', '34');
    expect(String(fetchMock.mock.calls[2]?.[0])).toContain('/api/v1/products/12/reviews/34');
    expect(fetchMock.mock.calls[2]?.[1]?.method).toBe('DELETE');

    await api.products.deleteQuestion('12', '56');
    expect(String(fetchMock.mock.calls[3]?.[0])).toContain('/api/v1/products/12/questions/56');
    expect(fetchMock.mock.calls[3]?.[1]?.method).toBe('DELETE');
  });

  it('marks only the caller own private question and keeps other private questions redacted', async () => {
    const question = (overrides: Record<string, unknown>) => ({
      id: 56,
      authorName: '홍*동',
      title: '원래 제목',
      content: '원래 내용',
      isPrivate: true,
      status: 'WAITING',
      createdAt: '2026-01-01T00:00:00Z',
      answer: null,
      answeredAt: null,
      ...overrides,
    });
    stubApiResponse({
      content: [question({ isMine: true }), question({ id: 57, isMine: false })],
      page: 0,
      size: 20,
      totalElements: 2,
    });
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );

    const page = await api.products.listQuestions('12');
    const items = Array.isArray(page) ? page : page.items;
    expect(items[0]).toMatchObject({
      id: '56',
      title: '원래 제목',
      body: '원래 내용',
      isMine: true,
    });
    expect(items[1]).toMatchObject({
      id: '57',
      title: '비밀 문의입니다.',
      body: '',
      isMine: false,
    });
  });

  it('sends Admin content reads and saves only for the company code', async () => {
    const fetchMock = stubApiResponse([
      { code: 'company', title: '회사 소개', body: '본문', updatedAt: '2026-12-01T00:00:00Z' },
      { code: 'terms', title: '약관', body: '약관 본문' },
    ]);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );

    await expect(api.adminContents.list()).resolves.toEqual([
      { code: 'company', title: '회사 소개', body: '본문', updatedAt: '2026-12-01T00:00:00Z' },
    ]);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('/api/v1/admin/contents');

    await expect(api.adminContents.get('terms')).rejects.toMatchObject({ code: 'VALIDATION' });
    await expect(
      api.adminContents.save('company', { title: '제목', body: '<p>본문</p>' }),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: { code: 'company', title: '제목', body: '평문 본문' },
        }),
        { status: 200 },
      ),
    );
    await api.adminContents.save('company', { title: '제목', body: '평문 본문' });
    expect(String(fetchMock.mock.calls[1]?.[0])).toContain('/api/v1/admin/contents/company');
    expect(fetchMock.mock.calls[1]?.[1]?.method).toBe('PUT');
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toEqual({
      title: '제목',
      body: '평문 본문',
    });
  });

  it('maps public company content whose updatedAt is null as a content without a modified time', async () => {
    stubApiResponse({ code: 'company', title: '회사 소개', body: '본문', updatedAt: null });
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );

    const content = await api.contents.get('company');
    expect(content).toEqual({ code: 'company', title: '회사 소개', body: '본문' });
    expect(content).not.toHaveProperty('updatedAt');
  });

  it('parses Admin member list items field by field and nulls only the broken fields', async () => {
    stubApiResponse({
      content: [
        {
          id: 4,
          email: 'kim@example.test',
          name: '김회원',
          role: 'USER',
          status: 'ACTIVE',
          createdAt: '2026-01-01T00:00:00Z',
        },
        { id: 5, email: 123, name: null, role: 'OWNER', status: 'ACTIVE', createdAt: 'not-a-date' },
      ],
      page: 0,
      size: 20,
      totalElements: 2,
      totalPages: 1,
    });
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );

    const members = await api.adminMembers.list({ page: 0, size: 20 });
    expect(members.content[0]).toEqual({
      id: '4',
      email: 'kim@example.test',
      name: '김회원',
      role: 'USER',
      status: 'ACTIVE',
      createdAt: '2026-01-01T00:00:00Z',
    });
    expect(members.content[1]).toEqual({
      id: '5',
      email: null,
      name: null,
      role: null,
      status: 'ACTIVE',
      createdAt: null,
    });
  });

  it('fails the Admin member list item when its id is missing', async () => {
    stubApiResponse({
      content: [{ email: 'no-id@example.test', name: '이름없음', role: 'USER', status: 'ACTIVE' }],
      page: 0,
      size: 20,
      totalElements: 1,
      totalPages: 1,
    });
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );

    await expect(api.adminMembers.list({ page: 0, size: 20 })).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
  });

  it('rejects Admin order updates that carry keys outside the memo contract before any request', async () => {
    const fetchMock = stubApiResponse(null);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );

    await expect(
      api.adminOrders.update('9', { carrierName: 'CJ' } as unknown as AdminOrderUpdate),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('uploads Admin images as multipart with Bearer auth and preserves the returned URL', async () => {
    const uploadedUrl = 'https://cdn.example.test/banner.png';
    const fetchMock = stubApiResponse({ url: uploadedUrl });
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );
    const file = new File(['png'], 'banner.png', { type: 'image/png' });

    await expect(api.adminUploads.uploadImage(file)).resolves.toBe(uploadedUrl);
    const [requestUrl, requestInit] = fetchMock.mock.calls[0] ?? [];
    expect(new URL(String(requestUrl)).pathname).toBe('/api/v1/uploads');
    expect(requestInit?.method).toBe('POST');
    expect(new Headers(requestInit?.headers).get('authorization')).toBe('Bearer test-admin-token');
    expect(new Headers(requestInit?.headers).has('content-type')).toBe(false);
    expect(requestInit?.body).toBeInstanceOf(FormData);
    expect((requestInit?.body as FormData).get('file')).toMatchObject({
      name: 'banner.png',
      type: 'image/png',
    });
  });

  it('accepts Swagger image types and the 5MB upload boundary', async () => {
    const fetchMock = stubApiResponse({ url: '/uploads/banner.webp' });
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );
    const acceptedFiles = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'].map(
      (mimeType, index) => new File(['img'], `banner-${index}`, { type: mimeType }),
    );
    for (const imageFile of acceptedFiles) await api.adminUploads.uploadImage(imageFile);
    const fiveMegabyteFile = new File([new Uint8Array(5 * 1024 * 1024)], 'large.webp', {
      type: 'image/webp',
    });
    await api.adminUploads.uploadImage(fiveMegabyteFile);
    expect(fetchMock).toHaveBeenCalledTimes(5);

    await expect(
      api.adminUploads.uploadImage(
        new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'too-large.webp', {
          type: 'image/webp',
        }),
      ),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
    await expect(
      api.adminUploads.uploadImage(new File(['svg'], 'icon.svg', { type: 'image/svg+xml' })),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
    expect(fetchMock).toHaveBeenCalledTimes(5);
  });

  it.each([401, 403])('preserves Admin upload authorization failures (%i)', async (status) => {
    const serverCode = status === 401 ? 'UNAUTHORIZED' : 'FORBIDDEN';
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify({ success: false, code: serverCode, message: '권한 오류' }), {
          status,
        }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );

    await expect(
      api.adminUploads.uploadImage(new File(['png'], 'banner.png', { type: 'image/png' })),
    ).rejects.toMatchObject({ code: 'HTTP', status, serverCode });
  });

  it('rejects oversized Admin memo and reasons before sending requests', async () => {
    const fetchMock = stubApiResponse({});
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );

    await expect(
      api.adminOrders.update('7', { adminMemo: 'm'.repeat(2001) }),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
    await expect(api.adminOrders.cancel('7', { reason: '' })).rejects.toMatchObject({
      code: 'VALIDATION',
    });
    await expect(
      api.adminMembers.updateStatus('7', 'SUSPENDED', 'r'.repeat(201)),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('real ShopApi orders.create', () => {
  const baseUrl = 'https://api.example.test';
  const shippingAddress: Address = {
    id: 'address-1',
    label: '집',
    recipientName: '홍길동',
    phone: '010-1234-5678',
    postalCode: '12345',
    address1: '서울시 강남구',
    address2: '101동',
    isDefault: true,
  };

  function createInput(overrides: Partial<CreateOrderInput> = {}): CreateOrderInput {
    return {
      idempotencyKey: 'order-key-1',
      lines: [{ productId: '12', quantity: 2, optionId: 'size:m', skuId: '1201' }],
      shippingAddress,
      deliveryRequest: '문 앞에 놓아 주세요',
      paymentMethod: 'bankTransfer',
      couponId: null,
      pointsToUse: 0,
      ...overrides,
    };
  }

  function jsonResponse(body: unknown, status = 200) {
    return new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    });
  }

  function envelope(data: unknown) {
    return { success: true, code: 'SUCCESS', message: 'OK', data };
  }

  const createdOrder = {
    orderNo: 'EUM-ORDER-1',
    orderName: '안전모 외 1건',
    amount: 15000,
    expiresAt: '2026-12-02T10:00:00+09:00',
  };

  function orderDetail(overrides: Record<string, unknown> = {}) {
    return {
      orderNo: 'EUM-ORDER-1',
      status: 'PENDING',
      orderName: '안전모 외 1건',
      totalAmount: 15000,
      createdAt: '2026-12-01T10:00:00+09:00',
      cancellable: false,
      refundAccountRequired: false,
      itemAmount: 12000,
      discountAmount: 0,
      couponDiscountAmount: 0,
      businessDiscountAmount: 0,
      firstPurchaseDiscountAmount: 0,
      pointsUsed: 0,
      shippingFee: 3000,
      shippingAddress: null,
      courier: null,
      trackingNumber: null,
      items: [],
      ...overrides,
    };
  }

  /** POST 응답은 주문 생성 결과, GET 응답은 상세 응답을 돌려주는 fetch 대역 */
  function stubOrderFetch(
    detailResponse: () => Response = () => jsonResponse(envelope(orderDetail())),
  ) {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
      if (String(input).endsWith('/api/v1/orders/EUM-ORDER-1')) return detailResponse();
      return jsonResponse(envelope(createdOrder), 201);
    });
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }

  function createApi(options: Parameters<typeof createRealApi>[1] = {}) {
    return createRealApi(buildMockConfig({ mode: 'real', baseUrl }), {
      getAuthorizationHeader: async () => 'Bearer member-access',
      ...options,
    });
  }

  function postCalls(fetchMock: ReturnType<typeof stubOrderFetch>) {
    return fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST');
  }

  it('sends only items and delivery to POST /api/v1/orders', async () => {
    const fetchMock = stubOrderFetch();
    const api = createApi();

    await expect(api.orders.create(createInput())).resolves.toMatchObject({
      orderNumber: 'EUM-ORDER-1',
    });

    const [postUrl, postInit] = fetchMock.mock.calls[0] ?? [];
    expect(String(postUrl)).toBe(`${baseUrl}/api/v1/orders`);
    expect(postInit?.method).toBe('POST');
    expect(JSON.parse(String(postInit?.body))).toEqual({
      items: [{ skuId: 1201, quantity: 2 }],
      delivery: {
        recipient: '홍길동',
        recipientPhone: '010-1234-5678',
        zipCode: '12345',
        address: '서울시 강남구',
        addressDetail: '101동',
        deliveryRequest: '문 앞에 놓아 주세요',
      },
    });
  });

  it('omits empty addressDetail and deliveryRequest keys from the delivery body', async () => {
    const fetchMock = stubOrderFetch();
    const api = createApi();

    await api.orders.create(
      createInput({
        shippingAddress: { ...shippingAddress, address2: '   ' },
        deliveryRequest: '',
      }),
    );

    const body: unknown = JSON.parse(String(postCalls(fetchMock)[0]?.[1]?.body));
    expect(body).toMatchObject({ delivery: { recipient: '홍길동' } });
    expect(body).toEqual({
      items: [{ skuId: 1201, quantity: 2 }],
      delivery: {
        recipient: '홍길동',
        recipientPhone: '010-1234-5678',
        zipCode: '12345',
        address: '서울시 강남구',
      },
    });
  });

  it('sends the delivery request text as typed without changing it', async () => {
    const fetchMock = stubOrderFetch();
    const api = createApi();

    await api.orders.create(createInput({ deliveryRequest: '경비실에 맡겨 주세요' }));

    expect(JSON.parse(String(postCalls(fetchMock)[0]?.[1]?.body))).toMatchObject({
      delivery: { deliveryRequest: '경비실에 맡겨 주세요' },
    });
  });

  it('sends the Idempotency-Key, Authorization header, and omit credentials on the POST', async () => {
    const fetchMock = stubOrderFetch();
    const api = createApi();

    await api.orders.create(createInput());

    const [, postInit] = postCalls(fetchMock)[0] ?? [];
    const headers = new Headers(postInit?.headers);
    expect(headers.get('idempotency-key')).toBe('order-key-1');
    expect(headers.get('authorization')).toBe('Bearer member-access');
    expect(postInit?.credentials).toBe('omit');
  });

  it('reuses the same Idempotency-Key when the authorization retry runs again after 401', async () => {
    let postAttempt = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
      if (String(input).endsWith('/api/v1/orders/EUM-ORDER-1'))
        return jsonResponse(envelope(orderDetail()));
      postAttempt += 1;
      if (postAttempt === 1)
        return jsonResponse(
          {
            success: false,
            code: 'TOKEN_EXPIRED',
            message: '만료',
            data: null,
          },
          401,
        );
      return jsonResponse(envelope(createdOrder), 201);
    });
    vi.stubGlobal('fetch', fetchMock);
    const withAuthorization = async <T>(request: (authorization: string) => Promise<T>) => {
      try {
        return await request('Bearer expired-token');
      } catch (error) {
        if (error instanceof ApiError && error.serverCode === 'TOKEN_EXPIRED')
          return request('Bearer fresh-token');
        throw error;
      }
    };
    const api = createApi({ withAuthorization });

    await expect(api.orders.create(createInput())).resolves.toMatchObject({
      orderNumber: 'EUM-ORDER-1',
    });

    const attempts = postCalls(fetchMock);
    expect(attempts).toHaveLength(2);
    expect(attempts.map(([, init]) => new Headers(init?.headers).get('idempotency-key'))).toEqual([
      'order-key-1',
      'order-key-1',
    ]);
    expect(new Headers(attempts[1]?.[1]?.headers).get('authorization')).toBe('Bearer fresh-token');
  });

  it.each([
    ['undefined', undefined],
    ['빈 문자열', ''],
    ['공백만', '   '],
  ])(
    'fails with VALIDATION and makes no request when the idempotency key is %s',
    async (_label, key) => {
      const fetchMock = stubOrderFetch();
      const api = createApi();

      await expect(api.orders.create(createInput({ idempotencyKey: key }))).rejects.toMatchObject({
        code: 'VALIDATION',
      });
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['빈 주문 줄', { lines: [] }],
    [
      '51개 줄',
      {
        lines: Array.from({ length: 51 }, (_, index) => ({
          productId: '12',
          quantity: 1,
          optionId: null,
          skuId: String(1000 + index),
        })),
      },
    ],
    [
      '같은 skuId 중복',
      {
        lines: [
          { productId: '12', quantity: 1, optionId: null, skuId: '1201' },
          { productId: '13', quantity: 1, optionId: null, skuId: '1201' },
        ],
      },
    ],
    [
      '수량 0',
      {
        lines: [{ productId: '12', quantity: 0, optionId: null, skuId: '1201' }],
      },
    ],
    [
      '수량 1000000001',
      {
        lines: [
          {
            productId: '12',
            quantity: 1000000001,
            optionId: null,
            skuId: '1201',
          },
        ],
      },
    ],
    [
      'skuId 누락',
      {
        lines: [{ productId: '12', quantity: 1, optionId: null, skuId: undefined }],
      },
    ],
    [
      'skuId가 양의 정수가 아님',
      { lines: [{ productId: '12', quantity: 1, optionId: null, skuId: '0' }] },
    ],
    [
      'skuId가 숫자가 아닌 문자열',
      {
        lines: [{ productId: '12', quantity: 1, optionId: null, skuId: 'size:m' }],
      },
    ],
  ])(
    'fails with VALIDATION and makes no request for line problem: %s',
    async (_label, overrides) => {
      const fetchMock = stubOrderFetch();
      const api = createApi();

      await expect(api.orders.create(createInput(overrides))).rejects.toMatchObject({
        code: 'VALIDATION',
      });
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['쿠폰 적용', { couponId: 'coupon-1' }],
    ['적립금 사용', { pointsToUse: 500 }],
  ])(
    'fails with VALIDATION and makes no request when %s is requested',
    async (_label, overrides) => {
      const fetchMock = stubOrderFetch();
      const api = createApi();

      await expect(api.orders.create(createInput(overrides))).rejects.toMatchObject({
        code: 'VALIDATION',
      });
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['잘못된 연락처', { phone: '02-12' }, 'delivery.recipientPhone'],
    ['잘못된 우편번호', { postalCode: '1234' }, 'delivery.zipCode'],
    ['받는 분 이름 51자', { recipientName: '가'.repeat(51) }, 'delivery.recipient'],
    ['주소 201자', { address1: '가'.repeat(201) }, 'delivery.address'],
    ['상세 주소 201자', { address2: '나'.repeat(201) }, 'delivery.addressDetail'],
  ])(
    'fails with VALIDATION and makes no request for %s',
    async (_label, addressOverrides, field) => {
      const fetchMock = stubOrderFetch();
      const api = createApi();

      await expect(
        api.orders.create(
          createInput({
            shippingAddress: { ...shippingAddress, ...addressOverrides },
          }),
        ),
      ).rejects.toMatchObject({
        code: 'VALIDATION',
        fieldErrors: [{ field }],
      });
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['201 data 누락', { success: true, code: 'SUCCESS', message: 'OK' }],
    ['amount 음수', envelope({ ...createdOrder, amount: -1 })],
    ['amount 소수', envelope({ ...createdOrder, amount: 1.5 })],
    ['expiresAt 잘못됨', envelope({ ...createdOrder, expiresAt: 'not-a-date' })],
    ['orderNo 빈 문자열', envelope({ ...createdOrder, orderNo: '' })],
  ])('rejects a 201 response with %s as INVALID_RESPONSE', async (_label, responseBody) => {
    const fetchMock = vi.fn(async () => jsonResponse(responseBody, 201));
    vi.stubGlobal('fetch', fetchMock);
    const api = createApi();

    await expect(api.orders.create(createInput())).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('rejects a non-JSON 201 response as INVALID_RESPONSE', async () => {
    const fetchMock = vi.fn(async () => new Response('<html>created</html>', { status: 201 }));
    vi.stubGlobal('fetch', fetchMock);
    const api = createApi();

    await expect(api.orders.create(createInput())).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('keeps the server field errors of a 400 response', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse(
        {
          success: false,
          code: 'INVALID_INPUT',
          message: '입력값이 올바르지 않습니다.',
          data: null,
          errors: [
            {
              field: 'delivery.zipCode',
              reason: '우편번호 형식이 올바르지 않습니다.',
            },
          ],
        },
        400,
      ),
    );
    vi.stubGlobal('fetch', fetchMock);
    const api = createApi();

    await expect(api.orders.create(createInput())).rejects.toMatchObject({
      code: 'HTTP',
      status: 400,
      fieldErrors: [
        {
          field: 'delivery.zipCode',
          reason: '우편번호 형식이 올바르지 않습니다.',
        },
      ],
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    [
      '429',
      () =>
        jsonResponse(
          {
            success: false,
            code: 'TOO_MANY_REQUESTS',
            message: '요청이 많습니다.',
            data: null,
          },
          429,
        ),
    ],
    [
      '500',
      () =>
        jsonResponse(
          {
            success: false,
            code: 'INTERNAL',
            message: '서버 오류',
            data: null,
          },
          500,
        ),
    ],
    [
      '네트워크 실패',
      () => {
        throw new TypeError('fetch failed');
      },
    ],
  ])('does not retry the POST automatically after %s', async (_label, respond) => {
    const fetchMock = vi.fn(async () => respond());
    vi.stubGlobal('fetch', fetchMock);
    const api = createApi();

    await expect(api.orders.create(createInput())).rejects.toBeInstanceOf(ApiError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('passes the caller AbortSignal to the POST request', async () => {
    const fetchMock = stubOrderFetch();
    const api = createApi();
    const controller = new AbortController();

    await api.orders.create(createInput(), { signal: controller.signal });

    expect(postCalls(fetchMock)[0]?.[1]?.signal).toBe(controller.signal);
  });

  it('loads the order detail after 201 with auth and maps the amount breakdown into the receipt', async () => {
    const fetchMock = stubOrderFetch();
    const api = createApi();

    await expect(api.orders.create(createInput())).resolves.toEqual({
      orderNumber: 'EUM-ORDER-1',
      paymentTotal: 15000,
      expiresAt: '2026-12-02T10:00:00+09:00',
      pointsUsed: 0,
      productTotal: 12000,
      discountTotal: 0,
      shippingFee: 3000,
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [detailUrl, detailInit] = fetchMock.mock.calls[1] ?? [];
    expect(String(detailUrl)).toBe(`${baseUrl}/api/v1/orders/EUM-ORDER-1`);
    expect(detailInit?.method).toBe('GET');
    expect(new Headers(detailInit?.headers).get('authorization')).toBe('Bearer member-access');
    expect(detailInit?.credentials).toBe('omit');
  });

  it.each([
    [
      '상세 조회 500',
      () =>
        jsonResponse(
          {
            success: false,
            code: 'INTERNAL',
            message: '서버 오류',
            data: null,
          },
          500,
        ),
    ],
    ['상세 금액 불일치', () => jsonResponse(envelope(orderDetail({ totalAmount: 15001 })))],
  ])(
    'still reports the order as created when %s, without breakdown fields',
    async (_label, detailResponse) => {
      const fetchMock = stubOrderFetch(detailResponse);
      const api = createApi();

      const receipt = await api.orders.create(createInput());

      expect(receipt).toEqual({
        orderNumber: 'EUM-ORDER-1',
        paymentTotal: 15000,
        expiresAt: '2026-12-02T10:00:00+09:00',
        pointsUsed: 0,
      });
      expect(receipt).not.toHaveProperty('productTotal');
      expect(receipt).not.toHaveProperty('discountTotal');
      expect(receipt).not.toHaveProperty('shippingFee');
      expect(postCalls(fetchMock)).toHaveLength(1);
    },
  );

  it.each([
    ['점 하나', '.'],
    ['점 두 개', '..'],
    ['빈 문자열', ''],
  ])(
    'treats a 201 with an unsafe orderNo (%s) as accepted-but-unverified and never loads the detail',
    async (_label, orderNo) => {
      const fetchMock = vi.fn(async () =>
        jsonResponse(envelope({ ...createdOrder, orderNo }), 201),
      );
      vi.stubGlobal('fetch', fetchMock);
      const api = createApi();

      await expect(api.orders.create(createInput())).rejects.toMatchObject({
        code: 'INVALID_RESPONSE',
        serverCode: 'ORDER_ACCEPTED_UNVERIFIED',
      });
      expect(fetchMock).toHaveBeenCalledTimes(1);
    },
  );

  it.each([
    ['40자', 'A'.repeat(40)],
    ['밑줄과 하이픈', 'EUM_ORDER-2026_01'],
    // 길이·문자 집합은 서버 계약이 확인되지 않아 검사하지 않습니다. 경로에는 encodeURIComponent로 넣습니다.
    ['41자', 'A'.repeat(41)],
    ['공백 포함', 'EUM ORDER'],
    ['슬래시 포함', 'EUM/1'],
  ])('accepts a 201 orderNo of an allowed shape (%s)', async (_label, orderNo) => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) =>
      init?.method === 'POST'
        ? jsonResponse(envelope({ ...createdOrder, orderNo }), 201)
        : jsonResponse(envelope(orderDetail({ orderNo })), 200),
    );
    vi.stubGlobal('fetch', fetchMock);
    const api = createApi();

    await expect(api.orders.create(createInput())).resolves.toMatchObject({
      orderNumber: orderNo,
    });
  });

  it('marks a 201 whose body cannot be mapped as accepted-but-unverified', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse(envelope({ ...createdOrder, expiresAt: 'not-a-date' }), 201),
    );
    vi.stubGlobal('fetch', fetchMock);
    const api = createApi();

    await expect(api.orders.create(createInput())).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
      serverCode: 'ORDER_ACCEPTED_UNVERIFIED',
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('does not mark a POST network failure as accepted-but-unverified', async () => {
    const fetchMock = vi.fn(async () => {
      throw new TypeError('fetch failed');
    });
    vi.stubGlobal('fetch', fetchMock);
    const api = createApi();

    await expect(api.orders.create(createInput())).rejects.toMatchObject({
      code: 'NETWORK',
      serverCode: undefined,
    });
  });
});

describe('real ShopApi buyer order paths', () => {
  // 상세·취소 경로는 "."과 ".."만 거부하고, 나머지 값은 encodeURIComponent로 경로에 넣습니다(길이·문자 집합 검사 없음).
  it('상세 조회와 취소는 주문번호를 encodeURIComponent한 기존 경로로 요청한다', async () => {
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, _options?: RequestInit) =>
        new Response(JSON.stringify({ success: true, data: {} }), {
          status: 200,
        }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
      {
        getAuthorizationHeader: async () => 'Bearer member-access',
      },
    );

    await api.orders.getBuyerDetail?.('EUM-123').catch(() => undefined);
    await api.orders.cancelBuyerOrder?.('EUM/123').catch(() => undefined);

    const requestedUrls = fetchMock.mock.calls.map(([input]) => String(input));
    expect(requestedUrls).toEqual([
      'https://api.example.test/api/v1/orders/EUM-123',
      'https://api.example.test/api/v1/orders/EUM%2F123/cancel',
    ]);
  });

  it('주문번호가 "." 또는 ".."이면 상세와 취소 모두 fetch 전에 VALIDATION으로 막는다', async () => {
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, _options?: RequestInit) =>
        new Response(JSON.stringify({ success: true, data: {} }), {
          status: 200,
        }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
      {
        getAuthorizationHeader: async () => 'Bearer member-access',
      },
    );

    const errors = await Promise.all(
      ['.', '..'].flatMap((orderNo) => [
        api.orders.getBuyerDetail?.(orderNo).catch((error: unknown) => error),
        api.orders.cancelBuyerOrder?.(orderNo).catch((error: unknown) => error),
      ]),
    );

    expect(errors).toHaveLength(4);
    for (const error of errors) expect(error).toMatchObject({ code: 'VALIDATION' });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('real ShopApi Swagger 신규 어댑터', () => {
  const baseUrl = 'https://api.example.test';

  function respondWith(body: unknown, status = 200) {
    return vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => {
      return new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json' },
      });
    });
  }

  function buyerOrderDetail(overrides: Record<string, unknown> = {}) {
    return {
      orderNo: 'EUM-ORDER-1',
      status: 'PAID',
      orderName: '안전모 외 1건',
      totalAmount: 15000,
      createdAt: '2026-12-01T10:00:00+09:00',
      cancellable: false,
      refundAccountRequired: false,
      itemAmount: 12000,
      discountAmount: 0,
      couponDiscountAmount: 0,
      businessDiscountAmount: 0,
      firstPurchaseDiscountAmount: 0,
      pointsUsed: 0,
      shippingFee: 3000,
      shippingAddress: null,
      courier: null,
      trackingNumber: null,
      items: [],
      ...overrides,
    };
  }

  function adminCancelledOrderDetail() {
    return {
      id: 7,
      orderNo: 'O-7',
      memberId: 4,
      status: 'CANCELED',
      orderName: '안전모',
      totalAmount: 12000,
      createdAt: '2026-01-01T00:00:00Z',
      paidAt: null,
      itemAmount: 12000,
      discountAmount: 0,
      shippingFee: 0,
      shippingAddress: null,
      courier: null,
      trackingNumber: null,
      items: [],
      payment: null,
      cancelReason: '입금 후 취소',
      cancelledByMemberId: null,
      cancelledAt: '2026-01-02T00:00:00Z',
      adminMemo: null,
      statusHistory: [],
      cancellable: true,
      refundAccountRequired: false,
    };
  }

  function adminMemberDetail(overrides: Record<string, unknown> = {}) {
    return {
      id: 4,
      email: 'admin@example.test',
      name: '관리자',
      role: 'ADMIN',
      status: 'ACTIVE',
      createdAt: '2026-01-01T00:00:00Z',
      ...overrides,
    };
  }

  function createApi(options: Parameters<typeof createRealApi>[1] = {}) {
    return createRealApi(buildMockConfig({ mode: 'real', baseUrl }), options);
  }

  afterEach(() => vi.unstubAllGlobals());

  describe('대표 브랜드 (GET /api/v1/brands/featured)', () => {
    it('data가 null이면 null을 돌려주고 토큰 없이 요청합니다', async () => {
      const fetchMock = respondWith({ success: true, code: 'SUCCESS', message: 'OK', data: null });
      vi.stubGlobal('fetch', fetchMock);
      const api = createApi();

      await expect(api.brands.featured()).resolves.toBeNull();

      const [url, init] = fetchMock.mock.calls[0] ?? [];
      expect(String(url)).toBe(`${baseUrl}/api/v1/brands/featured`);
      expect(init?.method).toBe('GET');
      expect(new Headers(init?.headers).has('authorization')).toBe(false);
    });

    it('토큰이 있어도 공개 조회이므로 Authorization 없이 브랜드 상세로 매핑합니다', async () => {
      const fetchMock = respondWith({
        success: true,
        code: 'SUCCESS',
        message: 'OK',
        data: {
          id: 12,
          name: '이음 안전',
          englishName: null,
          logoUrl: null,
          tagline: '현장 안전',
          productCount: 3,
          coverImageUrl: null,
          mainField: '안전모',
          originCountry: '대한민국',
          certification: null,
          story: null,
          accentColor: '#1D4ED8',
        },
      });
      vi.stubGlobal('fetch', fetchMock);
      const api = createApi({ getAuthorizationHeader: async () => 'Bearer member-access' });

      const brand = await api.brands.featured();

      expect(brand).toMatchObject({ id: '12', name: '이음 안전', productCount: 3 });
      expect(new Headers(fetchMock.mock.calls[0]?.[1]?.headers).has('authorization')).toBe(false);
    });

    it('data 키가 없는 성공 envelope은 INVALID_RESPONSE로 거절합니다', async () => {
      vi.stubGlobal('fetch', respondWith({ success: true, code: 'SUCCESS', message: 'OK' }));
      await expect(createApi().brands.featured()).rejects.toMatchObject({
        code: 'INVALID_RESPONSE',
      });
    });
  });

  describe('법률 문서 버전', () => {
    it('공개 버전 목록은 선택 토큰 경로로 GET 하고 isCurrent로 매핑합니다', async () => {
      const fetchMock = respondWith({
        success: true,
        code: 'SUCCESS',
        message: 'OK',
        data: [
          { version: '2.0', title: '이용약관', effectiveAt: '2026-12-01', current: true },
          { version: '3.0', title: '이용약관', effectiveAt: '2027-01-01', current: false },
        ],
      });
      vi.stubGlobal('fetch', fetchMock);
      const api = createApi();

      const versions = await api.legalDocuments.listVersions('terms');

      expect(versions).toEqual([
        { version: '2.0', title: '이용약관', effectiveAt: '2026-12-01', isCurrent: true },
        { version: '3.0', title: '이용약관', effectiveAt: '2027-01-01', isCurrent: false },
      ]);
      const [url, init] = fetchMock.mock.calls[0] ?? [];
      expect(String(url)).toBe(`${baseUrl}/api/v1/legal-documents/terms/versions`);
      expect(init?.method).toBe('GET');
    });

    it('공개 버전 목록은 토큰이 있어도 Authorization 없이 요청합니다', async () => {
      const fetchMock = respondWith({ success: true, data: [] });
      vi.stubGlobal('fetch', fetchMock);
      await createApi({
        getAuthorizationHeader: async () => 'Bearer member-access',
      }).legalDocuments.listVersions('privacy');
      expect(new Headers(fetchMock.mock.calls[0]?.[1]?.headers).has('authorization')).toBe(false);
    });

    it('공개 버전 목록의 data가 배열이 아니면 INVALID_RESPONSE입니다', async () => {
      vi.stubGlobal('fetch', respondWith({ success: true, data: { version: '2.0' } }));
      await expect(createApi().legalDocuments.listVersions('terms')).rejects.toMatchObject({
        code: 'INVALID_RESPONSE',
      });
    });

    it('공개 버전 목록의 실패 envelope은 HTTP 상태 기반 오류로 던집니다', async () => {
      vi.stubGlobal(
        'fetch',
        respondWith({ success: false, code: 'NOT_FOUND', message: '문서 없음' }, 404),
      );
      await expect(createApi().legalDocuments.listVersions('terms')).rejects.toMatchObject({
        code: 'NOT_FOUND',
        status: 404,
      });
    });

    it('관리자 버전 목록은 관리자 토큰으로 요청하고 문서 종류를 검증합니다', async () => {
      const adminVersion = {
        id: 31,
        type: 'privacy',
        version: '2.0',
        title: '개인정보 처리방침',
        effectiveAt: '2026-12-01',
        body: '본문',
        published: true,
        locked: true,
        updatedAt: '2026-11-20T09:00:00+09:00',
      };
      const fetchMock = respondWith({ success: true, data: [adminVersion] });
      vi.stubGlobal('fetch', fetchMock);
      const api = createApi();

      const versions = await api.legalDocuments.adminListVersions('privacy');

      expect(versions).toEqual([
        {
          id: '31',
          documentId: 'privacy',
          version: '2.0',
          title: '개인정보 처리방침',
          effectiveAt: '2026-12-01',
          body: '본문',
          isPublished: true,
          locked: true,
          updatedAt: '2026-11-20T09:00:00+09:00',
        },
      ]);
      const [url, init] = fetchMock.mock.calls[0] ?? [];
      expect(String(url)).toBe(`${baseUrl}/api/v1/admin/legal-documents/privacy/versions`);
      expect(new Headers(init?.headers).get('authorization')).toBe('Bearer test-admin-token');
    });

    it('관리자 버전 응답의 문서 종류가 요청과 다르면 INVALID_RESPONSE입니다', async () => {
      vi.stubGlobal(
        'fetch',
        respondWith({
          success: true,
          data: [
            {
              id: 1,
              type: 'terms',
              version: '1.0',
              title: '약관',
              effectiveAt: '2026-12-01',
              body: '',
              published: false,
              locked: false,
              updatedAt: '2026-11-20T09:00:00+09:00',
            },
          ],
        }),
      );
      await expect(createApi().legalDocuments.adminListVersions('privacy')).rejects.toMatchObject({
        code: 'INVALID_RESPONSE',
      });
    });
  });

  describe('관리자 감사 로그 (GET /api/v1/admin/audit-logs)', () => {
    const auditPage = {
      content: [
        {
          id: 901,
          actorMemberId: null,
          createdAt: '2026-12-02T10:00:00+09:00',
          ipAddress: '203.0.113.5',
          action: 'LOGIN',
          targetType: 'auth',
          targetId: null,
          summary: '관리자 로그인 실패',
          details: '',
          responseStatus: 401,
        },
      ],
      page: 1,
      size: 10,
      totalElements: 11,
      totalPages: 2,
    };

    it('기본 쿼리(page 0, size 20)로 요청하고 페이지를 매핑합니다', async () => {
      const fetchMock = respondWith({ success: true, data: { ...auditPage, page: 0, size: 20 } });
      vi.stubGlobal('fetch', fetchMock);

      const page = await createApi().adminAuditLogs.listPage();

      expect(page.content[0]).toMatchObject({
        id: '901',
        actorMemberId: null,
        responseStatus: 401,
      });
      const [url, init] = fetchMock.mock.calls[0] ?? [];
      expect(new URL(String(url)).searchParams.get('page')).toBe('0');
      expect(new URL(String(url)).searchParams.get('size')).toBe('20');
      expect(init?.method).toBe('GET');
      expect(new Headers(init?.headers).get('authorization')).toBe('Bearer test-admin-token');
    });

    it('필터와 정렬 조건을 쿼리로 보냅니다', async () => {
      const fetchMock = respondWith({ success: true, data: auditPage });
      vi.stubGlobal('fetch', fetchMock);

      await createApi().adminAuditLogs.listPage({
        actorMemberId: '7',
        targetType: ' orders ',
        kind: 'CHANGE',
        fromDate: '2026-10-01',
        toDate: '2026-10-31T23:59:59',
        page: 1,
        size: 10,
        sort: ['createdAt,desc', 'id,asc'],
      });

      const url = new URL(String(fetchMock.mock.calls[0]?.[0]));
      expect(url.pathname).toBe('/api/v1/admin/audit-logs');
      expect(url.searchParams.get('actorMemberId')).toBe('7');
      expect(url.searchParams.get('targetType')).toBe('orders');
      expect(url.searchParams.get('kind')).toBe('CHANGE');
      expect(url.searchParams.get('fromDate')).toBe('2026-10-01');
      expect(url.searchParams.get('toDate')).toBe('2026-10-31T23:59:59');
      expect(url.searchParams.getAll('sort')).toEqual(['createdAt,desc', 'id,asc']);
    });

    it('잘못된 페이지 번호나 크기는 요청 없이 VALIDATION으로 거절합니다', async () => {
      const fetchMock = respondWith({ success: true, data: auditPage });
      vi.stubGlobal('fetch', fetchMock);
      const api = createApi();

      await expect(api.adminAuditLogs.listPage({ page: -1 })).rejects.toMatchObject({
        code: 'VALIDATION',
      });
      await expect(api.adminAuditLogs.listPage({ size: 0 })).rejects.toMatchObject({
        code: 'VALIDATION',
      });
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('content가 없는 페이지 응답은 INVALID_RESPONSE입니다', async () => {
      vi.stubGlobal(
        'fetch',
        respondWith({
          success: true,
          data: { page: 0, size: 20, totalElements: 0, totalPages: 0 },
        }),
      );
      await expect(createApi().adminAuditLogs.listPage()).rejects.toMatchObject({
        code: 'INVALID_RESPONSE',
      });
    });
  });

  describe('결제 승인 (POST /api/v1/payments/confirm)', () => {
    const confirmInput = { paymentKey: 'pay-key-1', orderId: 'EUM-ORDER-1', amount: 15000 };

    it('200이면 주문 상세를 확정 주문으로 매핑하고 본문을 서버 필드만 보냅니다', async () => {
      const fetchMock = respondWith({ success: true, data: buyerOrderDetail() });
      vi.stubGlobal('fetch', fetchMock);
      const api = createApi({ getAuthorizationHeader: async () => 'Bearer member-access' });

      const result = await api.payments.confirm(confirmInput);

      expect(result).toMatchObject({ state: 'confirmed', order: { orderNumber: 'EUM-ORDER-1' } });
      const [url, init] = fetchMock.mock.calls[0] ?? [];
      expect(String(url)).toBe(`${baseUrl}/api/v1/payments/confirm`);
      expect(init?.method).toBe('POST');
      expect(init?.credentials).toBe('omit');
      expect(JSON.parse(String(init?.body))).toEqual(confirmInput);
      expect(new Headers(init?.headers).get('authorization')).toBe('Bearer member-access');
    });

    it('202(PAYMENT_PENDING_CONFIRMATION)는 pending으로 돌려주고 같은 요청을 다시 보내지 않습니다', async () => {
      const fetchMock = respondWith(
        { success: true, code: 'PAYMENT_PENDING_CONFIRMATION', message: '확인 중', data: null },
        202,
      );
      vi.stubGlobal('fetch', fetchMock);

      const result = await createApi({
        getAuthorizationHeader: async () => 'Bearer member-access',
      }).payments.confirm(confirmInput);

      expect(result).toEqual({ state: 'pending', orderNo: 'EUM-ORDER-1' });
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('202가 오류 envelope으로 와도 pending으로 처리합니다', async () => {
      const fetchMock = respondWith(
        { success: false, code: 'PAYMENT_PENDING_CONFIRMATION', message: '확인 중' },
        202,
      );
      vi.stubGlobal('fetch', fetchMock);

      await expect(
        createApi({ getAuthorizationHeader: async () => 'Bearer member-access' }).payments.confirm(
          confirmInput,
        ),
      ).resolves.toEqual({ state: 'pending', orderNo: 'EUM-ORDER-1' });
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('500 오류는 자동 재시도 없이 한 번만 보내고 던집니다', async () => {
      const fetchMock = respondWith(
        { success: false, code: 'INTERNAL', message: '서버 오류' },
        500,
      );
      vi.stubGlobal('fetch', fetchMock);

      await expect(
        createApi({ getAuthorizationHeader: async () => 'Bearer member-access' }).payments.confirm(
          confirmInput,
        ),
      ).rejects.toMatchObject({ status: 500 });
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('빈 결제 키·주문번호·잘못된 금액은 요청 없이 VALIDATION으로 거절합니다', async () => {
      const fetchMock = respondWith({ success: true, data: buyerOrderDetail() });
      vi.stubGlobal('fetch', fetchMock);
      const api = createApi({ getAuthorizationHeader: async () => 'Bearer member-access' });

      await expect(
        api.payments.confirm({ ...confirmInput, paymentKey: ' ' }),
      ).rejects.toMatchObject({
        code: 'VALIDATION',
      });
      await expect(api.payments.confirm({ ...confirmInput, orderId: '' })).rejects.toMatchObject({
        code: 'VALIDATION',
      });
      await expect(api.payments.confirm({ ...confirmInput, amount: -1 })).rejects.toMatchObject({
        code: 'VALIDATION',
      });
      await expect(api.payments.confirm({ ...confirmInput, amount: 1.5 })).rejects.toMatchObject({
        code: 'VALIDATION',
      });
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  describe('관리자 주문 취소 (POST /api/v1/admin/orders/{orderId}/cancel)', () => {
    it('사유를 trim해 보내고 관리자 토큰을 붙입니다', async () => {
      const fetchMock = respondWith({
        success: true,
        data: {
          id: 7,
          orderNo: 'EUM-7',
          memberId: 3,
          status: 'CANCELED',
          orderName: '안전모',
          totalAmount: 1000,
          createdAt: '2026-12-01T10:00:00+09:00',
          shippingAddress: null,
          payment: null,
          items: [],
          statusHistory: [],
          adminMemo: '',
          refundAccountRequired: false,
        },
      });
      vi.stubGlobal('fetch', fetchMock);

      await createApi().adminOrders.cancel('7', { reason: '  고객 요청  ' });

      const [url, init] = fetchMock.mock.calls[0] ?? [];
      expect(String(url)).toBe(`${baseUrl}/api/v1/admin/orders/7/cancel`);
      expect(init?.method).toBe('POST');
      expect(JSON.parse(String(init?.body))).toEqual({ reason: '고객 요청' });
      expect(new Headers(init?.headers).get('authorization')).toBe('Bearer test-admin-token');
    });

    it('가상계좌 환불 계좌를 보내고 유효한 주문 상세 응답을 매핑합니다', async () => {
      const fetchMock = respondWith({ success: true, data: adminCancelledOrderDetail() });
      vi.stubGlobal('fetch', fetchMock);
      const refundAccount = { bankCode: '20', accountNumber: '1234-5678', holderName: '홍길동' };

      const order = await createApi().adminOrders.cancel('7', {
        reason: '입금 후 취소',
        refundAccount,
      });

      expect(order).toMatchObject({ id: '7', orderNo: 'O-7', status: 'CANCELED' });
      expect(String(fetchMock.mock.calls[0]?.[0])).toBe(`${baseUrl}/api/v1/admin/orders/7/cancel`);
      expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toEqual({
        reason: '입금 후 취소',
        refundAccount,
      });
    });

    it('preserves optional cancellation flags and keeps missing or invalid values unknown', async () => {
      const fetchMock = respondWith({
        success: true,
        data: { ...adminCancelledOrderDetail(), cancellable: true, refundAccountRequired: false },
      });
      vi.stubGlobal('fetch', fetchMock);
      const api = createApi();
      const confirmed = await api.adminOrders.getById('7');
      expect(confirmed).toMatchObject({ cancellable: true, refundAccountRequired: false });

      const absentDetail = Object.fromEntries(
        Object.entries(adminCancelledOrderDetail()).filter(
          ([key]) => key !== 'cancellable' && key !== 'refundAccountRequired',
        ),
      );
      fetchMock.mockResolvedValueOnce(
        new Response(JSON.stringify({ success: true, data: absentDetail }), {
          status: 200,
        }),
      );
      const absent = await api.adminOrders.getById('7');
      expect(absent.cancellable).toBeNull();
      expect(absent.refundAccountRequired).toBeNull();

      fetchMock.mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            data: { ...adminCancelledOrderDetail(), cancellable: 'true', refundAccountRequired: 1 },
          }),
          { status: 200 },
        ),
      );
      const invalid = await api.adminOrders.getById('7');
      expect(invalid.cancellable).toBeNull();
      expect(invalid.refundAccountRequired).toBeNull();
    });

    it('빈 사유와 200자 초과 사유는 요청 없이 거절합니다', async () => {
      const fetchMock = respondWith({ success: true, data: null });
      vi.stubGlobal('fetch', fetchMock);
      const api = createApi();

      await expect(api.adminOrders.cancel('7', { reason: '   ' })).rejects.toMatchObject({
        code: 'VALIDATION',
      });
      await expect(api.adminOrders.cancel('7', { reason: 'r'.repeat(201) })).rejects.toMatchObject({
        code: 'VALIDATION',
      });
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  describe('호출자 헤더 보존 (requestAuthenticated·관리자 Proxy)', () => {
    it('관리자 Proxy 요청은 관리자 Authorization과 client가 붙인 헤더를 함께 보냅니다', async () => {
      const fetchMock = respondWith({ success: true, data: adminCancelledOrderDetail() });
      vi.stubGlobal('fetch', fetchMock);

      await createApi().adminOrders.cancel('7', { reason: '헤더 확인' });

      const headers = new Headers(fetchMock.mock.calls[0]?.[1]?.headers);
      expect(headers.get('authorization')).toBe('Bearer test-admin-token');
      expect(headers.get('content-type')).toBe('application/json');
      expect(headers.get('accept')).toBe('application/json');
      expect(fetchMock.mock.calls[0]?.[1]?.credentials).toBe('omit');
    });

    it('관리자 Proxy는 withAdminAuthorization이 준 토큰만 붙이고 다른 헤더를 지우지 않습니다', async () => {
      const fetchMock = respondWith({ success: true, data: adminCancelledOrderDetail() });
      vi.stubGlobal('fetch', fetchMock);
      const withAdminAuthorization = vi.fn(
        async (request: (authorization: string) => Promise<unknown>) =>
          request('Bearer injected-admin'),
      );

      await createApi({ withAdminAuthorization } as Parameters<
        typeof createRealApi
      >[1]).adminOrders.cancel('7', { reason: '주입 토큰' });

      expect(withAdminAuthorization).toHaveBeenCalledTimes(1);
      expect(new Headers(fetchMock.mock.calls[0]?.[1]?.headers).get('authorization')).toBe(
        'Bearer injected-admin',
      );
    });

    it('구매자 requestAuthenticated 요청은 회원 Authorization과 JSON 헤더를 함께 보냅니다', async () => {
      const fetchMock = respondWith({
        success: true,
        data: { orderNo: 'EUM-1', status: 'CANCEL_REQUESTED' },
      });
      vi.stubGlobal('fetch', fetchMock);
      const api = createApi({ getAuthorizationHeader: async () => 'Bearer member-access' });

      await api.orders.cancelBuyerOrder?.('EUM-1').catch(() => undefined);

      const init = fetchMock.mock.calls[0]?.[1];
      const headers = new Headers(init?.headers);
      expect(headers.get('authorization')).toBe('Bearer member-access');
      expect(headers.get('accept')).toBe('application/json');
      expect(init?.credentials).toBe('omit');
    });
  });

  describe('쿠폰 저장 가드', () => {
    const couponInput = {
      name: '운영 쿠폰',
      code: 'EUM-RUN-10',
      benefitType: 'rate' as const,
      benefitValue: 10,
      maxDiscountAmount: null,
      minimumOrderAmount: 10000,
      issueMethod: 'code' as const,
      issueLimit: null,
      validityMode: 'period' as const,
      validityDays: null,
      startsAt: '2026-10-18',
      endsAt: '2026-12-31',
      status: 'active' as const,
      notice: '',
    };

    it('제거된 필드(target·productScope·allowStacking)가 없으면 저장 요청을 보냅니다', async () => {
      const fetchMock = respondWith({
        success: true,
        data: {
          id: 9,
          name: '운영 쿠폰',
          code: 'EUM-RUN-10',
          benefitType: 'RATE',
          benefitValue: 10,
          maxDiscountAmount: null,
          minimumOrderAmount: 10000,
          issueMethod: 'CODE',
          issueLimit: null,
          validityMode: 'PERIOD',
          validityDays: null,
          startsAt: '2026-10-18',
          endsAt: '2026-12-31',
          issuedCount: 0,
          usedCount: 0,
          status: 'SCHEDULED',
          notice: null,
        },
      });
      vi.stubGlobal('fetch', fetchMock);

      const coupon = await createApi().coupons.saveAdmin(couponInput);

      expect(coupon).toMatchObject({ id: '9', code: 'EUM-RUN-10' });
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).not.toHaveProperty('target');
    });

    it('제거된 필드가 들어오면 fetch 전에 VALIDATION으로 거절합니다', async () => {
      const fetchMock = respondWith({ success: true, data: null });
      vi.stubGlobal('fetch', fetchMock);
      const api = createApi();

      await expect(
        api.coupons.saveAdmin({
          ...couponInput,
          target: 'business',
        } as unknown as typeof couponInput),
      ).rejects.toMatchObject({ code: 'VALIDATION' });
      await expect(
        api.coupons.saveAdmin({
          ...couponInput,
          productScope: 'category',
        } as unknown as typeof couponInput),
      ).rejects.toMatchObject({ code: 'VALIDATION' });
      await expect(
        api.coupons.saveAdmin({
          ...couponInput,
          allowStacking: true,
        } as unknown as typeof couponInput),
      ).rejects.toMatchObject({ code: 'VALIDATION' });
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  describe('법률 문서 종류 허용 목록', () => {
    it('허용되지 않은 문서 종류는 fetch 전에 VALIDATION으로 거절합니다', async () => {
      const fetchMock = respondWith({ success: true, data: [] });
      vi.stubGlobal('fetch', fetchMock);
      const api = createApi();

      await expect(
        api.legalDocuments.listVersions('../admin' as unknown as 'terms'),
      ).rejects.toMatchObject({ code: 'VALIDATION' });
      await expect(
        api.legalDocuments.adminListVersions('unknown' as unknown as 'terms'),
      ).rejects.toMatchObject({ code: 'VALIDATION' });
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  describe('환불 계좌 검증과 역할 허용 목록', () => {
    it('관리자 취소의 환불 계좌는 trim하고 허용 필드만 보냅니다', async () => {
      const fetchMock = respondWith({ success: true, data: null });
      vi.stubGlobal('fetch', fetchMock);
      const refundAccount = {
        bankCode: ' 20 ',
        accountNumber: ' 1234-5678 ',
        holderName: ' 홍길동 ',
        ssn: '900101-1234567',
      } as unknown as { bankCode: string; accountNumber: string; holderName: string };

      await createApi()
        .adminOrders.cancel('7', { reason: '사유', refundAccount })
        .catch(() => undefined);

      expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toEqual({
        reason: '사유',
        refundAccount: { bankCode: '20', accountNumber: '1234-5678', holderName: '홍길동' },
      });
    });

    it('관리자 취소의 잘못된 환불 계좌는 fetch 전에 VALIDATION으로 거절합니다', async () => {
      const fetchMock = respondWith({ success: true, data: null });
      vi.stubGlobal('fetch', fetchMock);
      const api = createApi();
      const base = { bankCode: '20', accountNumber: '1234-5678', holderName: '홍길동' };

      await expect(
        api.adminOrders.cancel('7', {
          reason: '사유',
          refundAccount: { ...base, accountNumber: 'abc' },
        }),
      ).rejects.toMatchObject({ code: 'VALIDATION' });
      await expect(
        api.adminOrders.cancel('7', { reason: '사유', refundAccount: { ...base, bankCode: ' ' } }),
      ).rejects.toMatchObject({ code: 'VALIDATION' });
      await expect(
        api.adminOrders.cancel('7', {
          reason: '사유',
          refundAccount: { ...base, holderName: 'h'.repeat(51) },
        }),
      ).rejects.toMatchObject({ code: 'VALIDATION' });
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('역할은 USER·ADMIN만 허용하고 그 밖의 값은 fetch 전에 거절합니다', async () => {
      const fetchMock = respondWith({ success: true, data: adminMemberDetail() });
      vi.stubGlobal('fetch', fetchMock);
      const api = createApi();

      await expect(
        api.adminMembers.updateRole('4', 'SUPER_ADMIN' as unknown as 'ADMIN'),
      ).rejects.toMatchObject({ code: 'VALIDATION' });
      await expect(
        api.adminMembers.updateRole('4', 'admin' as unknown as 'ADMIN'),
      ).rejects.toMatchObject({
        code: 'VALIDATION',
      });
      expect(fetchMock).not.toHaveBeenCalled();
      await expect(api.adminMembers.updateRole('4', 'USER')).resolves.toMatchObject({ id: '4' });
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });
  });

  describe('관리자 회원 역할·OTP 초기화', () => {
    it('역할 변경은 PATCH /role에 role 문자열을 그대로 보내고 회원 상세를 매핑합니다', async () => {
      const fetchMock = respondWith({ success: true, data: adminMemberDetail({ role: 'ADMIN' }) });
      vi.stubGlobal('fetch', fetchMock);

      const member = await createApi().adminMembers.updateRole('4', 'ADMIN');

      expect(member).toMatchObject({ id: '4', role: 'ADMIN' });
      const [url, init] = fetchMock.mock.calls[0] ?? [];
      expect(String(url)).toBe(`${baseUrl}/api/v1/admin/users/4/role`);
      expect(init?.method).toBe('PATCH');
      expect(JSON.parse(String(init?.body))).toEqual({ role: 'ADMIN' });
      expect(new Headers(init?.headers).get('authorization')).toBe('Bearer test-admin-token');
    });

    it('역할 변경 실패 envelope은 서버 상태 기반 오류로 던집니다', async () => {
      vi.stubGlobal(
        'fetch',
        respondWith({ success: false, code: 'FORBIDDEN', message: '권한 없음' }, 403),
      );
      await expect(createApi().adminMembers.updateRole('4', 'ADMIN')).rejects.toMatchObject({
        status: 403,
      });
    });

    it('OTP 초기화는 DELETE /mfa를 보내고 data null 성공 envelope을 void로 받습니다', async () => {
      const fetchMock = respondWith({ success: true, code: 'SUCCESS', message: 'OK', data: null });
      vi.stubGlobal('fetch', fetchMock);

      await expect(createApi().adminMembers.resetMfa('4')).resolves.toBeUndefined();

      const [url, init] = fetchMock.mock.calls[0] ?? [];
      expect(String(url)).toBe(`${baseUrl}/api/v1/admin/users/4/mfa`);
      expect(init?.method).toBe('DELETE');
      expect(init?.body).toBeUndefined();
      expect(new Headers(init?.headers).get('authorization')).toBe('Bearer test-admin-token');
    });

    it('OTP 초기화 실패(403)는 오류로 던집니다', async () => {
      vi.stubGlobal(
        'fetch',
        respondWith({ success: false, code: 'FORBIDDEN', message: '권한 없음' }, 403),
      );
      await expect(createApi().adminMembers.resetMfa('4')).rejects.toMatchObject({ status: 403 });
    });

    it('잘못된 회원 ID는 요청 없이 VALIDATION으로 거절합니다', async () => {
      const fetchMock = respondWith({ success: true, data: null });
      vi.stubGlobal('fetch', fetchMock);
      await expect(createApi().adminMembers.resetMfa('1/2')).rejects.toMatchObject({
        code: 'VALIDATION',
      });
      await expect(createApi().adminMembers.updateRole('-1', 'USER')).rejects.toMatchObject({
        code: 'VALIDATION',
      });
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });
});

describe('real ShopApi 리뷰 신고·업로드·멱등 결과 연결 (Swagger)', () => {
  const baseUrl = 'https://api.example.test';

  function respondWith(body: unknown, status = 200) {
    return vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => {
      return new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json' },
      });
    });
  }

  function createApi(options: Parameters<typeof createRealApi>[1] = {}) {
    return createRealApi(buildMockConfig({ mode: 'real', baseUrl }), options);
  }

  /** 옵셔널로 선언된 연결 메서드를 꺼냅니다. 연결이 없으면 테스트를 실패시킵니다. */
  function must<T>(value: T | undefined, name: string): T {
    if (value === undefined) throw new Error(`${name}가 연결되지 않았습니다.`);
    return value;
  }

  function adminReport(overrides: Record<string, unknown> = {}) {
    return {
      id: 5,
      reviewId: 9,
      productId: 3,
      productName: '안전모',
      reviewAuthorId: 4,
      reviewContent: '좋아요',
      reviewVisible: true,
      reviewDeleted: false,
      reporterId: 7,
      reporterName: '신고자',
      reason: 'SPAM',
      detail: null,
      status: 'RECEIVED',
      adminMemo: null,
      createdAt: '2026-12-01T00:00:00Z',
      handledAt: null,
      handledBy: null,
      ...overrides,
    };
  }

  afterEach(() => vi.unstubAllGlobals());

  describe('관리자 리뷰 신고 목록 (GET /api/v1/admin/review-reports)', () => {
    it('상태·페이지·정렬 조건을 쿼리로 보내고 관리자 토큰을 붙여 페이지를 매핑합니다', async () => {
      const fetchMock = respondWith({
        success: true,
        data: { content: [adminReport()], page: 1, size: 10, totalElements: 1, totalPages: 1 },
      });
      vi.stubGlobal('fetch', fetchMock);

      const result = await must(
        createApi().reviewReports?.adminListPage,
        'reviewReports.adminListPage',
      )({ status: 'RECEIVED', page: 2, pageSize: 10, sort: 'createdAt,DESC' });

      const [rawUrl, init] = fetchMock.mock.calls[0] ?? [];
      const url = new URL(String(rawUrl));
      expect(url.pathname).toBe('/api/v1/admin/review-reports');
      expect(url.searchParams.get('page')).toBe('1');
      expect(url.searchParams.get('size')).toBe('10');
      expect(url.searchParams.get('status')).toBe('RECEIVED');
      expect(url.searchParams.get('sort')).toBe('createdAt,DESC');
      expect(new Headers(init?.headers).get('authorization')).toBe('Bearer test-admin-token');
      expect(result).toMatchObject({
        page: 2,
        pageSize: 10,
        totalCount: 1,
        items: [
          {
            id: '5',
            reviewId: '9',
            productId: '3',
            reviewAuthorId: '4',
            reporterId: '7',
            reason: 'SPAM',
            status: 'RECEIVED',
            reviewVisible: true,
            handledBy: null,
          },
        ],
      });
    });

    it('알 수 없는 신고 사유는 INVALID_RESPONSE로 거절합니다', async () => {
      vi.stubGlobal(
        'fetch',
        respondWith({
          success: true,
          data: {
            content: [adminReport({ reason: 'UNKNOWN' })],
            page: 0,
            size: 20,
            totalElements: 1,
            totalPages: 1,
          },
        }),
      );

      await expect(
        must(createApi().reviewReports?.adminListPage, 'reviewReports.adminListPage')({}),
      ).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
    });
  });

  describe('관리자 리뷰 신고 처리 (PATCH /api/v1/admin/review-reports/{reportId})', () => {
    it('보낸 항목만 본문에 싣고 응답을 매핑합니다', async () => {
      const fetchMock = respondWith({
        success: true,
        data: adminReport({
          status: 'RESOLVED',
          adminMemo: '확인 완료',
          handledAt: '2026-12-02T00:00:00Z',
          handledBy: 1,
        }),
      });
      vi.stubGlobal('fetch', fetchMock);

      const updated = await must(
        createApi().reviewReports?.adminUpdate,
        'reviewReports.adminUpdate',
      )('5', { status: 'RESOLVED' });

      const [url, init] = fetchMock.mock.calls[0] ?? [];
      expect(String(url)).toBe(`${baseUrl}/api/v1/admin/review-reports/5`);
      expect(init?.method).toBe('PATCH');
      expect(JSON.parse(String(init?.body))).toEqual({ status: 'RESOLVED' });
      expect(new Headers(init?.headers).get('authorization')).toBe('Bearer test-admin-token');
      expect(updated).toMatchObject({ id: '5', status: 'RESOLVED', handledBy: '1' });
    });

    it('빈 객체는 요청 없이 VALIDATION으로 거절합니다', async () => {
      const fetchMock = respondWith({ success: true, data: adminReport() });
      vi.stubGlobal('fetch', fetchMock);

      await expect(
        must(createApi().reviewReports?.adminUpdate, 'reviewReports.adminUpdate')('5', {}),
      ).rejects.toMatchObject({ code: 'VALIDATION' });
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  describe('리뷰 신고 등록 (POST /api/v1/products/{productId}/reviews/{reviewId}/reports)', () => {
    it('사유만 보내면 detail 키를 싣지 않고 201 응답을 매핑합니다', async () => {
      const fetchMock = respondWith(
        {
          success: true,
          data: {
            id: 11,
            reviewId: 9,
            reason: 'ABUSE',
            detail: null,
            status: 'RECEIVED',
            createdAt: '2026-12-02T00:00:00Z',
          },
        },
        201,
      );
      vi.stubGlobal('fetch', fetchMock);
      const api = createApi({ getAuthorizationHeader: async () => 'Bearer member-access' });

      const report = await must(api.products.reportReview, 'products.reportReview')('3', '9', {
        reason: 'ABUSE',
      });

      const [url, init] = fetchMock.mock.calls[0] ?? [];
      expect(String(url)).toBe(`${baseUrl}/api/v1/products/3/reviews/9/reports`);
      expect(init?.method).toBe('POST');
      expect(JSON.parse(String(init?.body))).toEqual({ reason: 'ABUSE' });
      expect(new Headers(init?.headers).get('authorization')).toBe('Bearer member-access');
      expect(report).toEqual({
        id: '11',
        reviewId: '9',
        reason: 'ABUSE',
        detail: null,
        status: 'RECEIVED',
        createdAt: '2026-12-02T00:00:00Z',
      });
    });

    it.each([
      [409, 'REVIEW_REPORT_DUPLICATED'],
      [400, 'REVIEW_REPORT_OWN_REVIEW'],
    ])('HTTP %s 오류는 서버 코드 %s를 그대로 전달합니다', async (status, serverCode) => {
      vi.stubGlobal(
        'fetch',
        respondWith({ success: false, code: serverCode, message: '신고할 수 없습니다.' }, status),
      );
      const api = createApi({ getAuthorizationHeader: async () => 'Bearer member-access' });

      await expect(
        must(api.products.reportReview, 'products.reportReview')('3', '9', {
          reason: 'SPAM',
          detail: '광고성 리뷰',
        }),
      ).rejects.toMatchObject({ status, serverCode });
    });
  });

  describe('presigned 업로드 (POST /api/v1/uploads/presigned-url, /complete)', () => {
    it('발급 요청을 보내고 헤더를 그대로 매핑합니다', async () => {
      const fetchMock = respondWith({
        success: true,
        data: {
          presignedUrl: 'https://storage.example.test/upload?sig=1',
          fileKey: 'tmp/a.png',
          headers: { 'Content-Type': 'image/png' },
          expiresAt: '2026-12-01T01:00:00Z',
        },
      });
      vi.stubGlobal('fetch', fetchMock);

      const issued = await must(
        createApi().adminUploads.getPresignedUrl,
        'adminUploads.getPresignedUrl',
      )({ contentType: 'image/png', contentLength: 1024 });

      const [url, init] = fetchMock.mock.calls[0] ?? [];
      expect(String(url)).toBe(`${baseUrl}/api/v1/uploads/presigned-url`);
      expect(init?.method).toBe('POST');
      expect(JSON.parse(String(init?.body))).toEqual({
        contentType: 'image/png',
        contentLength: 1024,
      });
      expect(issued).toEqual({
        presignedUrl: 'https://storage.example.test/upload?sig=1',
        fileKey: 'tmp/a.png',
        headers: { 'Content-Type': 'image/png' },
        expiresAt: '2026-12-01T01:00:00Z',
      });
    });

    it('헤더 이름 __proto__는 프로토타입을 바꾸지 않고 일반 속성으로 둡니다', async () => {
      // 객체 리터럴의 __proto__는 프로토타입을 설정하므로, 키가 실제로 들어간 원문 JSON을 씁니다.
      const rawBody =
        '{"success":true,"data":{"presignedUrl":"https://storage.example.test/upload","fileKey":"tmp/a.png","headers":{"__proto__":"polluted"},"expiresAt":"2026-12-01T01:00:00Z"}}';
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => new Response(rawBody, { status: 200 })),
      );

      const issued = await must(
        createApi().adminUploads.getPresignedUrl,
        'adminUploads.getPresignedUrl',
      )({ contentType: 'image/png', contentLength: 1 });

      expect(Object.getPrototypeOf(issued.headers)).toBe(Object.prototype);
      expect(Object.keys(issued.headers)).toEqual(['__proto__']);
    });

    it('빈 파일 형식은 요청 없이 VALIDATION으로 거절하고 501은 오류로 전달합니다', async () => {
      const fetchMock = respondWith({ success: true, data: null });
      vi.stubGlobal('fetch', fetchMock);
      const api = createApi();
      await expect(
        must(
          api.adminUploads.getPresignedUrl,
          'adminUploads.getPresignedUrl',
        )({
          contentType: ' ',
          contentLength: 1,
        }),
      ).rejects.toMatchObject({ code: 'VALIDATION' });
      expect(fetchMock).not.toHaveBeenCalled();

      // API 클라이언트는 생성 시점의 fetch를 붙잡으므로, 501 응답을 만든 뒤 새 인스턴스를 만듭니다.
      vi.stubGlobal(
        'fetch',
        respondWith({ success: false, code: 'NOT_CONFIGURED', message: '미설정' }, 501),
      );
      await expect(
        must(
          createApi().adminUploads.getPresignedUrl,
          'adminUploads.getPresignedUrl',
        )({
          contentType: 'image/png',
          contentLength: 1,
        }),
      ).rejects.toMatchObject({ status: 501 });
    });

    it('업로드 완료는 fileKey를 보내고 url 문자열을 돌려줍니다', async () => {
      const fetchMock = respondWith({
        success: true,
        data: { url: 'https://cdn.example.test/a.png' },
      });
      vi.stubGlobal('fetch', fetchMock);

      const url = await must(
        createApi().adminUploads.completePresignedUpload,
        'adminUploads.completePresignedUpload',
      )('tmp/a.png');

      const [requestUrl, init] = fetchMock.mock.calls[0] ?? [];
      expect(String(requestUrl)).toBe(`${baseUrl}/api/v1/uploads/complete`);
      expect(init?.method).toBe('POST');
      expect(JSON.parse(String(init?.body))).toEqual({ fileKey: 'tmp/a.png' });
      expect(url).toBe('https://cdn.example.test/a.png');
    });
  });

  describe('회원 이미지 업로드 (POST /api/v1/me/uploads)', () => {
    it('file 필드를 multipart로 보내고 회원 토큰을 붙여 fileKey와 url을 돌려줍니다', async () => {
      const fetchMock = respondWith({
        success: true,
        data: { fileKey: 'tmp/pic.png', url: 'https://cdn.example.test/pic.png' },
      });
      vi.stubGlobal('fetch', fetchMock);
      const api = createApi({ getAuthorizationHeader: async () => 'Bearer member-access' });

      const uploaded = await must(
        api.members.uploadImage,
        'members.uploadImage',
      )(new File(['img'], 'pic.png', { type: 'image/png' }));

      const [url, init] = fetchMock.mock.calls[0] ?? [];
      expect(String(url)).toBe(`${baseUrl}/api/v1/me/uploads`);
      expect(init?.method).toBe('POST');
      const body = init?.body;
      if (!(body instanceof FormData)) throw new Error('multipart 본문이 아닙니다.');
      const file = body.get('file');
      expect(file).toBeInstanceOf(File);
      expect(file instanceof File ? file.name : null).toBe('pic.png');
      expect(new Headers(init?.headers).get('authorization')).toBe('Bearer member-access');
      expect(uploaded).toEqual({ fileKey: 'tmp/pic.png', url: 'https://cdn.example.test/pic.png' });
    });

    it.each(['', '   '])('거짓인 fileKey를 업로드 응답 오류로 거부합니다', async (fileKey) => {
      const fetchMock = respondWith({
        success: true,
        data: { fileKey, url: 'https://cdn.example.test/pic.png' },
      });
      vi.stubGlobal('fetch', fetchMock);
      const api = createApi({ getAuthorizationHeader: async () => 'Bearer member-access' });

      await expect(
        must(
          api.members.uploadImage,
          'members.uploadImage',
        )(new File(['img'], 'pic.png', { type: 'image/png' })),
      ).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
    });
  });

  describe('관리자 적립금 멱등 결과 (GET /api/v1/admin/points/idempotency-keys/{key})', () => {
    it('키를 인코딩해 조회하고 관리자 토큰을 붙여 결과를 매핑합니다', async () => {
      const fetchMock = respondWith({
        success: true,
        data: {
          idempotencyKey: 'a/b',
          result: {
            id: 21,
            memberId: 4,
            amount: 1000,
            description: null,
            occurredAt: '2026-12-01T00:00:00Z',
            expiresAt: null,
            reason: '보상',
            orderId: null,
          },
          processedAt: '2026-12-01T00:00:01Z',
          expiresAt: '2026-12-02T00:00:00Z',
        },
      });
      vi.stubGlobal('fetch', fetchMock);

      const response = await must(
        createApi().points.adminIdempotencyResult,
        'points.adminIdempotencyResult',
      )('a/b');

      const [url, init] = fetchMock.mock.calls[0] ?? [];
      expect(String(url)).toBe(`${baseUrl}/api/v1/admin/points/idempotency-keys/a%2Fb`);
      expect(init?.method).toBe('GET');
      expect(new Headers(init?.headers).get('authorization')).toBe('Bearer test-admin-token');
      expect(response).toMatchObject({
        idempotencyKey: 'a/b',
        processedAt: '2026-12-01T00:00:01Z',
        expiresAt: '2026-12-02T00:00:00Z',
        result: { id: '21', memberId: '4', amount: 1000, reason: '보상', orderId: null },
      });
    });

    it('응답 키가 요청 키와 다르면 INVALID_RESPONSE로 거절합니다', async () => {
      vi.stubGlobal(
        'fetch',
        respondWith({
          success: true,
          data: {
            idempotencyKey: 'other',
            result: {
              id: 21,
              memberId: 4,
              amount: 1000,
              description: null,
              occurredAt: '2026-12-01T00:00:00Z',
              expiresAt: null,
              reason: '보상',
              orderId: null,
            },
            processedAt: '2026-12-01T00:00:01Z',
            expiresAt: '2026-12-02T00:00:00Z',
          },
        }),
      );

      await expect(
        must(createApi().points.adminIdempotencyResult, 'points.adminIdempotencyResult')('key-1'),
      ).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
    });

    it('빈 키는 요청 없이 VALIDATION으로 거절합니다', async () => {
      const fetchMock = respondWith({ success: true, data: null });
      vi.stubGlobal('fetch', fetchMock);

      await expect(
        must(createApi().points.adminIdempotencyResult, 'points.adminIdempotencyResult')('  '),
      ).rejects.toMatchObject({ code: 'VALIDATION' });
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });
});

describe('real ShopApi products.createReview', () => {
  const baseUrl = 'https://api.example.test';

  function createApi() {
    return createRealApi(buildMockConfig({ mode: 'real', baseUrl }), {
      getAuthorizationHeader: async () => 'Bearer member-access',
    });
  }

  function stubCreateReviewFetch() {
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) =>
        new Response(
          JSON.stringify({ success: true, code: 'SUCCESS', message: 'OK', data: null }),
          { status: 201, headers: { 'content-type': 'application/json' } },
        ),
    );
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }

  function sentBody(fetchMock: ReturnType<typeof stubCreateReviewFetch>) {
    const [, init] = fetchMock.mock.calls[0] ?? [];
    return JSON.parse(String(init?.body));
  }

  it('keeps the three-field body when no imageKeys are given', async () => {
    const fetchMock = stubCreateReviewFetch();

    await createApi().products.createReview('12', {
      orderItemId: 11,
      rating: 5,
      content: '좋아요',
    });

    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(`${baseUrl}/api/v1/products/12/reviews`);
    expect(sentBody(fetchMock)).toEqual({ orderItemId: 11, rating: 5, content: '좋아요' });
  });

  it('sends imageKeys in the body when photos are attached', async () => {
    const fetchMock = stubCreateReviewFetch();

    await createApi().products.createReview('12', {
      orderItemId: 11,
      rating: 4,
      content: '사진과 함께',
      imageKeys: ['key-a', 'key-b'],
    });

    expect(sentBody(fetchMock)).toEqual({
      orderItemId: 11,
      rating: 4,
      content: '사진과 함께',
      imageKeys: ['key-a', 'key-b'],
    });
  });

  it('rejects more than five imageKeys before sending the request', async () => {
    const fetchMock = stubCreateReviewFetch();

    await expect(
      createApi().products.createReview('12', {
        orderItemId: 11,
        rating: 5,
        content: '여섯 장',
        imageKeys: ['1', '2', '3', '4', '5', '6'],
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects an empty imageKey before sending the request', async () => {
    const fetchMock = stubCreateReviewFetch();

    await expect(
      createApi().products.createReview('12', {
        orderItemId: 11,
        rating: 5,
        content: '빈 키',
        imageKeys: ['key-a', '  '],
      }),
    ).rejects.toBeInstanceOf(ApiError);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('real ShopApi adminOrders.cancel', () => {
  const baseUrl = 'https://api.example.test';
  const canceledOrder = {
    id: 7,
    orderNo: 'ORD-7',
    memberId: 4,
    status: 'CANCELED',
    orderName: '작업 장갑',
    totalAmount: 12000,
    createdAt: '2026-01-01T00:00:00Z',
    items: [],
  };

  function createApi() {
    return createRealApi(buildMockConfig({ mode: 'real', baseUrl }));
  }

  it('returns the mapped detail only for a 200 success', async () => {
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) =>
        new Response(
          JSON.stringify({ success: true, code: 'SUCCESS', message: 'OK', data: canceledOrder }),
          {
            status: 200,
            headers: { 'content-type': 'application/json' },
          },
        ),
    );
    vi.stubGlobal('fetch', fetchMock);

    const order = await createApi().adminOrders.cancel('7', { reason: '고객 요청' });

    expect(order).toMatchObject({ id: '7', orderNo: 'ORD-7', status: 'CANCELED' });
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(`${baseUrl}/api/v1/admin/orders/7/cancel`);
  });

  it('maps a 201 success envelope to a completed cancel instead of an error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({ success: true, code: 'SUCCESS', message: 'OK', data: canceledOrder }),
            {
              status: 201,
              headers: { 'content-type': 'application/json' },
            },
          ),
      ),
    );

    await expect(
      createApi().adminOrders.cancel('7', { reason: '고객 요청' }),
    ).resolves.toMatchObject({
      id: '7',
      status: 'CANCELED',
    });
  });

  it('treats a 202 success envelope as pending confirmation, not as a completed cancel', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              success: true,
              code: 'CANCEL_PENDING_CONFIRMATION',
              message: 'OK',
              data: canceledOrder,
            }),
            {
              status: 202,
              headers: { 'content-type': 'application/json' },
            },
          ),
      ),
    );

    await expect(
      createApi().adminOrders.cancel('7', { reason: '고객 요청' }),
    ).rejects.toMatchObject({
      status: 202,
      serverCode: 'CANCEL_PENDING_CONFIRMATION',
    });
  });
});

describe('real ShopApi products.listReviews photoOnly', () => {
  const emptyReviewPage = { content: [], page: 0, size: 5, totalElements: 0, totalPages: 0 };

  it('adds photoOnly=true only when the photo filter is requested', async () => {
    const fetchMock = stubApiResponse(emptyReviewPage);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );

    await api.products.listReviews('12', { page: 1, pageSize: 5, photoOnly: true });

    const url = new URL(String(fetchMock.mock.calls[0]?.[0]));
    expect(url.pathname).toBe('/api/v1/products/12/reviews');
    expect(url.searchParams.get('photoOnly')).toBe('true');
    expect(url.searchParams.get('page')).toBe('0');
    expect(url.searchParams.get('size')).toBe('5');
  });

  it('keeps the original URL when photoOnly is not given', async () => {
    const fetchMock = stubApiResponse(emptyReviewPage);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
    );

    await api.products.listReviews('12', { page: 1, pageSize: 5 });
    await api.products.listReviews('12', { page: 1, pageSize: 5, photoOnly: false });

    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(
      'https://api.example.test/api/v1/products/12/reviews?page=0&size=5',
    );
    expect(String(fetchMock.mock.calls[1]?.[0])).toBe(
      'https://api.example.test/api/v1/products/12/reviews?page=0&size=5',
    );
  });
});

describe('구매자 배송 조회', () => {
  it('구매자 인증으로 조회하고 배송 정보 필드만 반환한다', async () => {
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, _options?: RequestInit) =>
        new Response(
          JSON.stringify({
            success: true,
            data: {
              level: 2,
              complete: false,
              recipient: '제외',
              details: [
                { level: 2, time: null, location: '서울', description: '배송 출발', phone: '제외' },
              ],
            },
          }),
          { status: 200 },
        ),
    );
    vi.stubGlobal('fetch', fetchMock);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
      {
        getAuthorizationHeader: async () => 'Bearer member-access',
      },
    );
    await expect(api.orders.getBuyerTracking?.('EUM-123')).resolves.toEqual({
      level: 2,
      complete: false,
      details: [{ level: 2, time: null, location: '서울', description: '배송 출발' }],
    });
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(
      'https://api.example.test/api/v1/orders/EUM-123/tracking',
    );
    expect(new Headers(fetchMock.mock.calls[0]?.[1]?.headers).get('Authorization')).toBe(
      'Bearer member-access',
    );
  });
  it('잘못된 배송 응답과 주문번호를 거절한다', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            success: true,
            data: { level: 2, complete: false, details: [{ level: -1 }] },
          }),
          { status: 200 },
        ),
    );
    vi.stubGlobal('fetch', fetchMock);
    const api = createRealApi(
      buildMockConfig({ mode: 'real', baseUrl: 'https://api.example.test' }),
      {
        getAuthorizationHeader: async () => 'Bearer member-access',
      },
    );
    await expect(api.orders.getBuyerTracking?.('..')).rejects.toMatchObject({ code: 'VALIDATION' });
    expect(fetchMock).not.toHaveBeenCalled();
    await expect(api.orders.getBuyerTracking?.('EUM-123')).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
  });
});
