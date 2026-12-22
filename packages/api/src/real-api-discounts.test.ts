import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRealApi } from './real-api';
import { buildMockConfig } from './test-fixtures';

const baseUrl = 'https://api.example.test';

function stub(data: unknown, status = 200) {
  const fetchMock = vi.fn(
    async (_input: RequestInfo | URL, _init?: RequestInit) =>
      new Response(JSON.stringify({ success: true, code: 'SUCCESS', message: 'OK', data }), {
        status,
      }),
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function createApi() {
  return createRealApi(buildMockConfig({ mode: 'real', baseUrl }), {
    getAuthorizationHeader: async () => 'Bearer member-access',
  });
}

const previewCoupon = {
  memberCouponId: 5,
  couponId: 2,
  name: '상품 쿠폰',
  couponType: 'PRODUCT',
  discountType: 'RATE',
  discountValue: 10,
  minOrderAmount: 1000,
  maxDiscountAmount: null,
  expectedDiscountAmount: 240,
  expiresAt: '2027-01-01T00:00:00Z',
  applicable: false,
  unavailableReason: 'SOME_FUTURE_REASON',
  applicableSkuIds: [15],
};

function previewResponse(overrides: Record<string, unknown> = {}) {
  return {
    itemAmount: 2400,
    discountAmount: 600,
    couponDiscountAmount: 240,
    businessDiscountAmount: 240,
    firstPurchaseDiscountAmount: 120,
    shippingFee: 3000,
    remoteAreaFee: 0,
    pointsUsed: 0,
    totalAmount: 4800,
    pointBalance: 100,
    maxUsablePoints: 100,
    items: [],
    availableCoupons: [previewCoupon],
    couponWithPointsAllowed: false,
    productAndOrderCouponAllowed: true,
    ...overrides,
  };
}

afterEach(() => vi.unstubAllGlobals());

describe('real checkout discount fields', () => {
  it('maps the discount amounts, ignores an unknown businessDiscountAmount, and maps available coupons and policy flags', async () => {
    stub(previewResponse());
    const preview = await createApi().checkout.preview!({ items: [{ skuId: 15, quantity: 2 }] });
    expect(preview).toMatchObject({
      discountAmount: 600,
      couponDiscountAmount: 240,
      firstPurchaseDiscountAmount: 120,
      couponWithPointsAllowed: false,
      productAndOrderCouponAllowed: true,
    });
    expect(preview).not.toHaveProperty('businessDiscountAmount');
    expect(preview.availableCoupons[0]).toMatchObject({
      memberCouponId: 5,
      couponType: 'PRODUCT',
      applicable: false,
      unavailableReason: 'SOME_FUTURE_REASON',
      applicableSkuIds: [15],
    });
  });

  it('keeps item discount sums as-is even when they differ from discountAmount', async () => {
    stub(previewResponse({ discountAmount: 1 }));
    await expect(
      createApi().checkout.preview!({ items: [{ skuId: 15, quantity: 2 }] }),
    ).resolves.toMatchObject({ discountAmount: 1, couponDiscountAmount: 240 });
  });

  it.each([
    ['non-boolean flag', { couponWithPointsAllowed: 'yes' }],
    ['negative discount', { couponDiscountAmount: -1 }],
    ['missing coupon list', { availableCoupons: undefined }],
  ])('rejects a malformed preview: %s', async (_name, overrides) => {
    stub(previewResponse(overrides));
    await expect(
      createApi().checkout.preview!({ items: [{ skuId: 15, quantity: 2 }] }),
    ).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });

  it('drops a malformed coupon from the preview list and keeps the rest and the amounts', async () => {
    const goodCoupon = { ...previewCoupon, memberCouponId: 6, name: '정상 쿠폰' };
    stub(
      previewResponse({
        availableCoupons: [{ ...previewCoupon, couponType: 'GIFT' }, goodCoupon, 'not-an-object'],
      }),
    );
    const preview = await createApi().checkout.preview!({ items: [{ skuId: 15, quantity: 2 }] });
    expect(preview.availableCoupons.map((coupon) => coupon.name)).toEqual(['정상 쿠폰']);
    expect(preview).toMatchObject({ totalAmount: 4800, discountAmount: 600 });
  });

  it('sends product coupons per item and the order coupon at the top level', async () => {
    const fetchMock = stub(previewResponse());
    await createApi().checkout.preview!({
      items: [{ skuId: 15, quantity: 2, memberCouponId: 5 }],
      memberCouponId: 9,
    });
    const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(body.items).toEqual([{ skuId: 15, quantity: 2, memberCouponId: 5 }]);
    expect(body.memberCouponId).toBe(9);
  });
});

describe('real product shipping and default SKU fields', () => {
  const summary = {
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
    optionRequired: false,
    defaultSkuId: null,
    certifications: [],
    rating: null,
    reviewCount: 0,
    featured: false,
    todayDeal: false,
  };

  it('keeps a null defaultSkuId as null and maps a numeric one to a string', async () => {
    stub({
      heroSlides: [],
      promoBanners: [],
      serviceBenefits: [],
      featuredProducts: [summary],
      newProducts: [{ ...summary, id: 13, defaultSkuId: 1201 }],
    });
    const home = await createApi().home.getContent();
    expect(home.featuredProducts[0]).toMatchObject({ defaultSkuId: null });
    expect(home.newProducts[0]).toMatchObject({ id: '13', defaultSkuId: '1201' });
  });

  const detail = {
    id: 12,
    categoryId: null,
    name: '안전모',
    brand: null,
    description: '설명',
    imageUrl: null,
    price: 12000,
    listPrice: null,
    priceVisible: true,
    certifications: [],
    status: 'ON_SALE',
    soldOut: false,
    skus: [{ id: 1201, optionName: '기본', price: 12000, soldOut: false }],
    rating: null,
    reviewCount: 0,
    modelName: null,
    summary: null,
    countryOfOrigin: null,
    shippingEstimate: null,
    descriptionFormat: 'PLAIN',
    images: [],
    specifications: [],
    featured: false,
    todayDeal: false,
  };

  it.each([
    ['DEFAULT', null, null],
    ['FREE', null, null],
    ['FIXED', 2500, null],
    ['CONDITIONAL_FREE', 3000, 50000],
  ])('maps shippingFeeType %s', async (shippingFeeType, shippingFee, freeShippingThreshold) => {
    stub({ ...detail, shippingFeeType, shippingFee, freeShippingThreshold });
    await expect(createApi().products.getDetailById('12')).resolves.toMatchObject({
      shippingFeeType,
      shippingFee,
      freeShippingThreshold,
    });
  });

  it('falls back to DEFAULT when absent and rejects an unknown type', async () => {
    stub(detail);
    await expect(createApi().products.getDetailById('12')).resolves.toMatchObject({
      shippingFeeType: 'DEFAULT',
      shippingFee: null,
    });
    stub({ ...detail, shippingFeeType: 'WEIRD' });
    await expect(createApi().products.getDetailById('12')).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
  });
});

describe('real buyer order detail discount fields', () => {
  const order = {
    orderNo: 'EUM-1',
    status: 'PAID',
    orderName: '안전모',
    totalAmount: 4800,
    createdAt: '2026-12-01T10:00:00+09:00',
    cancellable: true,
    refundAccountRequired: false,
    itemAmount: 6000,
    discountAmount: 600,
    couponDiscountAmount: 240,
    businessDiscountAmount: 240,
    firstPurchaseDiscountAmount: 120,
    pointsUsed: 0,
    shippingFee: 3000,
    shippingAddress: null,
    courier: null,
    trackingNumber: null,
    items: [],
  };

  it('maps the amounts, ignores businessDiscountAmount, and rejects a response without them', async () => {
    stub(order);
    await expect(createApi().orders.getBuyerDetail!('EUM-1')).resolves.toMatchObject({
      couponDiscountAmount: 240,
      firstPurchaseDiscountAmount: 120,
    });
    const { firstPurchaseDiscountAmount: _omitted, ...incomplete } = order;
    stub(incomplete);
    await expect(createApi().orders.getBuyerDetail!('EUM-1')).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
  });

  it('passes the three amounts through payments.confirm', async () => {
    stub(order);
    const result = await createApi().payments.confirm({
      paymentKey: 'pay_1',
      orderId: 'EUM-1',
      amount: 4800,
    });
    expect(result).toMatchObject({
      state: 'confirmed',
      order: { discountTotal: 600, couponDiscountAmount: 240, firstPurchaseDiscountAmount: 120 },
    });
  });
});

describe('real coupon lists skip malformed entries', () => {
  const scope = {
    couponType: 'ORDER',
    targetType: 'ALL',
    memberTarget: 'ALL',
    productIds: [],
    categoryIds: [],
  };
  const memberCoupon = {
    id: 3,
    couponId: 8,
    name: '내 쿠폰',
    discountType: 'AMOUNT',
    discountValue: 1000,
    maxDiscountAmount: null,
    minOrderAmount: 0,
    expiresAt: '2026-12-31T23:59:00+09:00',
    status: 'AVAILABLE',
    issuedAt: '2026-12-01T09:00:00+09:00',
    usedAt: null,
    ...scope,
  };
  const offer = {
    id: 8,
    name: '받을 쿠폰',
    discountType: 'AMOUNT',
    discountValue: 1000,
    maxDiscountAmount: null,
    minOrderAmount: 0,
    expiresAt: '2026-12-31T23:59:00+09:00',
    issueMethod: 'DOWNLOAD',
    acquired: false,
    ...scope,
  };

  it('keeps the valid member coupons when one entry is malformed', async () => {
    stub([{ ...memberCoupon, id: 'oops', status: 'WEIRD' }, memberCoupon]);
    const coupons = await createApi().coupons.historyList!();
    expect(coupons.map((coupon) => coupon.name)).toEqual(['내 쿠폰']);
  });

  it('keeps the valid offers when one entry is malformed', async () => {
    stub([{ ...offer, discountType: 'MAGIC' }, offer]);
    const offers = await createApi().coupons.availableList!();
    expect(offers.map((entry) => entry.name)).toEqual(['받을 쿠폰']);
  });

  it('rejects when every entry of a non-empty list is malformed, but accepts an empty list', async () => {
    stub([{ ...offer, discountType: 'MAGIC' }, 'nope']);
    await expect(createApi().coupons.availableList!()).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
    stub([]);
    await expect(createApi().coupons.availableList!()).resolves.toEqual([]);
    stub(previewResponse({ availableCoupons: [{ ...previewCoupon, couponType: 'GIFT' }] }));
    await expect(
      createApi().checkout.preview!({ items: [{ skuId: 15, quantity: 2 }] }),
    ).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });

  it('still rejects a response that is not a list', async () => {
    stub({ not: 'a list' });
    await expect(createApi().coupons.availableList!()).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
  });
});
