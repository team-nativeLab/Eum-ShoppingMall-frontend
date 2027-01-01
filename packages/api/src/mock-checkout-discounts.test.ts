import { describe, expect, it } from 'vitest';
import { createMockApi } from './mock-api';
import { mockMembers } from './mock/members';
import { buildMockConfig } from './test-fixtures';
import type { ServerOrderCreateInput } from './types';

const testConfig = buildMockConfig();
const SKU_ID = 101;
const delivery: ServerOrderCreateInput['delivery'] = {
  recipient: '홍길동',
  recipientPhone: '01012345678',
  zipCode: '12345',
  address: '서울시 강남구',
};

type MockApi = ReturnType<typeof createMockApi>;
type AdminCouponInput = Parameters<MockApi['coupons']['saveAdmin']>[0];

let usableCouponSequence = 0;
const isoDateOffset = (offsetDays: number) =>
  new Date(Date.now() + offsetDays * 86_400_000).toISOString().slice(0, 10);

// 목 시드 쿠폰은 2026-12-31에 만료됩니다. 쿠폰이 필요한 테스트는 시드 날짜에 기대지 않고,
// 실행 날짜 기준 유효 기간의 다운로드 쿠폰을 직접 발급받아 씁니다.
async function acquireUsableCoupon(api: MockApi, overrides: Partial<AdminCouponInput> = {}) {
  usableCouponSequence += 1;
  const admin = await api.coupons.saveAdmin({
    name: `검증용 쿠폰 ${usableCouponSequence}`,
    benefitType: 'amount',
    benefitValue: 1000,
    maxDiscountAmount: 1000,
    minimumOrderAmount: 0,
    issueLimit: 50,
    validityMode: 'period',
    validityDays: null,
    startsAt: isoDateOffset(-1),
    endsAt: isoDateOffset(365),
    status: 'active',
    notice: '',
    code: `CHECKOUT-TEST-${usableCouponSequence}`,
    issueMethod: 'download',
    ...overrides,
  });
  await api.coupons.acquire(admin.id);
  return admin;
}

async function createApiWithSku(memberId = 'mem-001') {
  const member = mockMembers.find((candidate) => candidate.id === memberId)!;
  const api = createMockApi(testConfig, {
    getCurrentMember: async () => ({ ...member, phone: undefined }),
  });
  const product = (await api.products.adminList()).find((item) => item.id === 'prd-1001')!;
  await api.products.saveAdmin({
    ...product,
    options: [],
    skus: [
      {
        id: String(SKU_ID),
        optionLabels: [],
        productCode: 'SKU-101',
        priceDelta: 0,
        stockCount: 50,
        salesStatus: 'active',
        imageId: null,
      },
    ],
  });
  return api;
}

async function enableDiscounts(api: Awaited<ReturnType<typeof createApiWithSku>>) {
  const current = await api.settings.getAdmin();
  await api.settings.saveAdmin({
    ...current,
    firstPurchaseEnabled: true,
    firstPurchaseBenefitType: 'amount',
    firstPurchaseBenefitValue: 1000,
    firstPurchaseMaxDiscount: 0,
    firstPurchaseMinimumOrder: 0,
  });
}

describe('mock checkout preview and order discounts', () => {
  it('returns zero discounts when the policies are off', async () => {
    const api = await createApiWithSku('mem-002');
    const preview = await api.checkout.preview!({ items: [{ skuId: SKU_ID, quantity: 1 }] });
    expect(preview).toMatchObject({
      firstPurchaseDiscountAmount: 0,
      couponDiscountAmount: 0,
      discountAmount: 0,
      couponWithPointsAllowed: true,
      productAndOrderCouponAllowed: true,
    });
  });

  it('applies the first purchase discount, and the receipt and stored order match the preview', async () => {
    const api = await createApiWithSku('mem-002');
    await enableDiscounts(api);
    const input = { items: [{ skuId: SKU_ID, quantity: 1 }] };
    const preview = await api.checkout.preview!(input);
    expect(preview.firstPurchaseDiscountAmount).toBe(1000);
    expect(preview.discountAmount).toBe(1000);
    expect(preview).not.toHaveProperty('businessDiscountAmount');

    const receipt = await api.orders.createFromCheckout!(
      { ...input, delivery },
      '11111111-1111-4111-8111-111111111111',
    );
    expect(receipt).toMatchObject({
      productTotal: preview.itemAmount,
      discountTotal: preview.discountAmount,
      shippingFee: preview.shippingFee,
      paymentTotal: preview.totalAmount,
    });
    const detail = await api.orders.getBuyerDetail!(receipt.orderNumber);
    expect(detail).toMatchObject({
      orderNo: receipt.orderNumber,
      totalAmount: preview.totalAmount,
      itemAmount: preview.itemAmount,
      discountAmount: preview.discountAmount,
      firstPurchaseDiscountAmount: 1000,
      couponDiscountAmount: 0,
    });
    // 첫 주문이 접수되면 다음 미리보기에는 첫 구매 할인이 없습니다.
    expect((await api.checkout.preview!(input)).firstPurchaseDiscountAmount).toBe(0);
  });

  it('keeps member coupon IDs stable after another coupon is used, and prices the coupon identically', async () => {
    const api = await createApiWithSku();
    await acquireUsableCoupon(api, { name: '첫 번째 쿠폰' });
    await acquireUsableCoupon(api, { name: '두 번째 쿠폰' });
    const input = { items: [{ skuId: SKU_ID, quantity: 2 }] };
    const before = await api.coupons.listCheckoutAvailable!();
    expect(before).toHaveLength(2);
    const target = before[0]!;
    const other = before.find((coupon) => coupon.id !== target.id)!;
    const preview = await api.checkout.preview!({ ...input, memberCouponId: target.id });
    expect(preview.couponDiscountAmount).toBeGreaterThan(0);
    expect(preview.availableCoupons.some((coupon) => coupon.memberCouponId === target.id)).toBe(
      true,
    );
    const receipt = await api.orders.createFromCheckout!(
      { ...input, memberCouponId: target.id, delivery },
      '22222222-2222-4222-8222-222222222222',
    );
    expect(receipt.discountTotal).toBe(preview.discountAmount);
    expect(receipt.paymentTotal).toBe(preview.totalAmount);
    const after = await api.coupons.listCheckoutAvailable!();
    expect(after).toHaveLength(1);
    expect(after.map((coupon) => coupon.id)).not.toContain(target.id);
    // 다른 쿠폰의 ID와 이름은 사용 이후에도 그대로 유지됩니다.
    expect(after[0]).toMatchObject({ id: other.id, name: other.name });
  });

  it('rejects coupon with points when the policy forbids it, with the documented server code', async () => {
    const api = await createApiWithSku();
    await acquireUsableCoupon(api);
    const current = await api.settings.getAdmin();
    await api.settings.saveAdmin({ ...current, couponWithPointsAllowed: false });
    const [coupon] = await api.coupons.listCheckoutAvailable!();
    expect(coupon).toBeDefined();
    await expect(
      api.checkout.preview!({
        items: [{ skuId: SKU_ID, quantity: 1 }],
        memberCouponId: coupon!.id,
        pointsToUse: 100,
      }),
    ).rejects.toMatchObject({ status: 409, serverCode: 'COUPON_WITH_POINTS_NOT_ALLOWED' });
    expect(
      (await api.checkout.preview!({ items: [{ skuId: SKU_ID, quantity: 1 }] }))
        .couponWithPointsAllowed,
    ).toBe(false);
  });

  it('rejects an order coupon sent as a product coupon with COUPON_TYPE_MISMATCH', async () => {
    const api = await createApiWithSku();
    await acquireUsableCoupon(api);
    const [coupon] = await api.coupons.listCheckoutAvailable!();
    expect(coupon).toBeDefined();
    await expect(
      api.checkout.preview!({
        items: [{ skuId: SKU_ID, quantity: 1, memberCouponId: coupon!.id }],
      }),
    ).rejects.toMatchObject({ status: 400, serverCode: 'COUPON_TYPE_MISMATCH' });
  });

  it('supports a product coupon on an item and fills coupon scope fields', async () => {
    const api = await createApiWithSku();
    const admin = await acquireUsableCoupon(api, {
      couponType: 'PRODUCT',
      targetType: 'PRODUCTS',
      productIds: ['prd-1001'],
    });
    const coupon = (await api.coupons.listCheckoutAvailable!()).find(
      (item) => item.name === admin.name,
    );
    expect(coupon).toMatchObject({ couponType: 'PRODUCT', targetType: 'PRODUCTS' });
    const preview = await api.checkout.preview!({
      items: [{ skuId: SKU_ID, quantity: 2, memberCouponId: coupon!.id }],
    });
    expect(preview.couponDiscountAmount).toBeGreaterThan(0);
    await expect(
      api.checkout.preview!({
        items: [{ skuId: SKU_ID, quantity: 2 }],
        memberCouponId: coupon!.id,
      }),
    ).rejects.toMatchObject({ serverCode: 'COUPON_TYPE_MISMATCH' });
    const offer = (await api.coupons.availableList()).find((item) => item.id === admin.id);
    expect(offer).toMatchObject({ couponType: 'PRODUCT', targetType: 'PRODUCTS' });
  });

  it('rejects a checkout coupon whose catalog period has ended with COUPON_NOT_APPLICABLE (409)', async () => {
    const api = await createApiWithSku();
    const admin = await acquireUsableCoupon(api);
    const [owned] = await api.coupons.listCheckoutAvailable!();
    expect(owned).toBeDefined();
    await api.coupons.saveAdmin({ ...admin, endsAt: '2020-01-01' });
    await expect(
      api.checkout.preview!({
        items: [{ skuId: SKU_ID, quantity: 1 }],
        memberCouponId: owned!.id,
      }),
    ).rejects.toMatchObject({ status: 409, serverCode: 'COUPON_NOT_APPLICABLE' });
  });

  it('prices no coupon discount when no coupon is selected', async () => {
    const api = await createApiWithSku();
    const preview = await api.checkout.preview!({ items: [{ skuId: SKU_ID, quantity: 1 }] });
    expect(preview.couponDiscountAmount).toBe(0);
  });

  it('returns newProducts on the home content', async () => {
    const api = createMockApi(testConfig);
    const home = await api.home.getContent();
    expect(Array.isArray(home.newProducts)).toBe(true);
  });
});

describe('mock coupon seeds', () => {
  it('seeds a PRODUCT coupon whose catalog definition scopes it to a product', async () => {
    const { mockAdminCoupons, mockCoupons } = await import('./mock/benefits');
    expect(mockCoupons.some((coupon) => coupon.couponType === 'ORDER')).toBe(true);
    const productCoupon = mockCoupons.find((coupon) => coupon.couponType === 'PRODUCT');
    expect(productCoupon).toMatchObject({ targetType: 'PRODUCTS', productIds: ['prd-1001'] });
    const catalog = mockAdminCoupons.find((coupon) => coupon.id === productCoupon?.adminCouponId);
    expect(catalog).toMatchObject({
      couponType: 'PRODUCT',
      targetType: 'PRODUCTS',
      productIds: ['prd-1001'],
    });
    // 보유 쿠폰 이름이 카탈로그 값으로 덮여도 상품 쿠폰으로 남는지 API 응답으로도 확인합니다.
    const api = await createApiWithSku();
    const admin = await acquireUsableCoupon(api, {
      couponType: 'PRODUCT',
      targetType: 'PRODUCTS',
      productIds: ['prd-1001'],
    });
    await api.coupons.saveAdmin({ ...admin, name: '카탈로그에서 바뀐 이름' });
    const listed = await api.coupons.list();
    expect(listed.find((coupon) => coupon.name === '카탈로그에서 바뀐 이름')).toMatchObject({
      couponType: 'PRODUCT',
      targetType: 'PRODUCTS',
    });
  });
});
