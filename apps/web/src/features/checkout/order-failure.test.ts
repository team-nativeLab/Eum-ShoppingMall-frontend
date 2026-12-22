import { ApiError } from '@eum/api/errors';
import { describe, expect, it } from 'vitest';
import {
  classifyOrderFailure,
  getOrderRejectionMessage,
  shouldRefreshPreviewAfterFailure,
  getCouponPreviewErrorMessage,
} from './order-failure';

const documentedRejections: readonly [string, number][] = [
  ['FIRST_PURCHASE_DISCOUNT_UNAVAILABLE', 409],
  ['COUPON_NOT_APPLICABLE', 409],
  ['COUPON_MINIMUM_ORDER_NOT_MET', 409],
  ['COUPON_TARGET_MISMATCH', 409],
  ['COUPON_MEMBER_TARGET_MISMATCH', 409],
  ['COUPON_NOT_COMBINABLE', 409],
  ['COUPON_WITH_POINTS_NOT_ALLOWED', 409],
  ['POINTS_INSUFFICIENT', 409],
  ['COUPON_TYPE_MISMATCH', 400],
  ['POINTS_EXCEED_ORDER', 400],
  ['COUPON_NOT_FOUND', 404],
];

function serverError(status: number, serverCode?: string) {
  return new ApiError('HTTP', '서버 원문 메시지 쿠폰 SUMMER-1234', { status, serverCode });
}

describe('classifyOrderFailure', () => {
  it.each(documentedRejections)(
    'treats documented %s (%i) as a confirmed rejection that refreshes the preview',
    (serverCode, status) => {
      const error = serverError(status, serverCode);
      expect(classifyOrderFailure(error, true)).toBe('rejected');
      expect(shouldRefreshPreviewAfterFailure(error)).toBe(true);
    },
  );

  it('keeps the same documented code unverified when the status differs from the contract', () => {
    expect(classifyOrderFailure(serverError(500, 'COUPON_NOT_APPLICABLE'), true)).toBe(
      'unverified',
    );
    expect(classifyOrderFailure(serverError(400, 'POINTS_INSUFFICIENT'), true)).toBe('unverified');
    expect(shouldRefreshPreviewAfterFailure(serverError(409, 'COUPON_TYPE_MISMATCH'))).toBe(false);
  });

  it.each([
    serverError(409, 'CONCURRENT_UPDATE'),
    serverError(409),
    serverError(400, 'INVALID_INPUT'),
    serverError(404, 'SOMETHING_ELSE'),
    serverError(409, 'COUPON_NOT_FOUND'),
    serverError(429),
    serverError(500),
    serverError(401),
    new ApiError('NETWORK', '네트워크 오류'),
    new ApiError('INVALID_RESPONSE', '응답 형식 오류', { status: 201 }),
    new Error('알 수 없는 오류'),
  ])('keeps undocumented failures unverified after the request was sent', (error) => {
    expect(classifyOrderFailure(error, true)).toBe('unverified');
    expect(shouldRefreshPreviewAfterFailure(error)).toBe(false);
  });

  it('keeps client-side validation rejections and pre-send failures as before', () => {
    expect(classifyOrderFailure(new ApiError('VALIDATION', '입력 오류'), true)).toBe('rejected');
    expect(
      classifyOrderFailure(new ApiError('VALIDATION', '서버 검증', { status: 422 }), true),
    ).toBe('unverified');
    expect(classifyOrderFailure(new ApiError('INVALID_CREDENTIALS', '로그인 실패'), true)).toBe(
      'notProcessed',
    );
    expect(classifyOrderFailure(serverError(409, 'COUPON_NOT_APPLICABLE'), false)).toBe(
      'notProcessed',
    );
  });

  it('ignores inherited object keys as server codes', () => {
    expect(classifyOrderFailure(serverError(409, 'toString'), true)).toBe('unverified');
    expect(classifyOrderFailure(serverError(409, '__proto__'), true)).toBe('unverified');
  });
});

describe('getOrderRejectionMessage', () => {
  it('returns local Korean copy and never the server message', () => {
    const message = getOrderRejectionMessage(serverError(409, 'COUPON_NOT_APPLICABLE'));
    expect(message).toContain('쿠폰');
    expect(message).not.toContain('SUMMER-1234');
    expect(message).not.toContain('서버 원문');
  });

  it('returns null for failures that are not documented rejections', () => {
    expect(getOrderRejectionMessage(serverError(409, 'CONCURRENT_UPDATE'))).toBeNull();
    expect(getOrderRejectionMessage(new Error('x'))).toBeNull();
  });
});

describe('getCouponPreviewErrorMessage', () => {
  it('returns a local message for documented coupon codes regardless of status, never the server message', () => {
    const error = new ApiError('HTTP', '서버 원문', {
      status: 400,
      serverCode: 'COUPON_NOT_COMBINABLE',
    });
    const message = getCouponPreviewErrorMessage(error);
    expect(message).toContain('함께 사용할 수 없습니다');
    expect(message).not.toContain('서버 원문');
  });

  it('returns null for unknown codes, first-purchase codes and non-API errors', () => {
    expect(
      getCouponPreviewErrorMessage(new ApiError('HTTP', 'x', { status: 409, serverCode: 'OTHER' })),
    ).toBeNull();
    expect(
      getCouponPreviewErrorMessage(
        new ApiError('HTTP', 'x', {
          status: 409,
          serverCode: 'FIRST_PURCHASE_DISCOUNT_UNAVAILABLE',
        }),
      ),
    ).toBeNull();
    expect(getCouponPreviewErrorMessage(new Error('boom'))).toBeNull();
  });
});
