import { describe, expect, it } from 'vitest';
import type { AdminOrderApiStatus } from '@eum/api/types';
import {
  getNextOrderStatusStep,
  isAllowedOrderStatusTransition,
  isCancelableOrderStatus,
} from './order-status-transition';

const ALL_STATUSES: readonly AdminOrderApiStatus[] = [
  'PENDING',
  'PAYMENT_PROCESSING',
  'WAITING_DEPOSIT',
  'PAID',
  'PREPARING',
  'CANCEL_REQUESTED',
  'SHIPPED',
  'DELIVERED',
  'CANCELED',
  'EXPIRED',
];

describe('getNextOrderStatusStep', () => {
  it('서버 전이표의 다음 단계만 돌려준다', () => {
    expect(getNextOrderStatusStep('PAID')).toEqual({
      status: 'preparing',
      label: '상품 준비중으로 변경',
      needsInvoice: false,
    });
    expect(getNextOrderStatusStep('PREPARING')).toEqual({
      status: 'shipping',
      label: '배송중으로 변경',
      needsInvoice: true,
    });
    expect(getNextOrderStatusStep('SHIPPED')).toEqual({
      status: 'delivered',
      label: '배송완료로 변경',
      needsInvoice: false,
    });
  });

  it('전이표에 없는 상태에서는 단계를 만들지 않는다', () => {
    const withoutStep = ALL_STATUSES.filter(
      (status) => status !== 'PAID' && status !== 'PREPARING' && status !== 'SHIPPED',
    );
    for (const status of withoutStep) {
      expect(getNextOrderStatusStep(status), status).toBeUndefined();
    }
  });

  it('값이 없으면 단계를 만들지 않는다', () => {
    expect(getNextOrderStatusStep(undefined)).toBeUndefined();
    expect(getNextOrderStatusStep(null)).toBeUndefined();
  });

  it('상속된 키 이름을 단계로 잘못 잡지 않는다', () => {
    expect(getNextOrderStatusStep('constructor' as AdminOrderApiStatus)).toBeUndefined();
    expect(getNextOrderStatusStep('__proto__' as AdminOrderApiStatus)).toBeUndefined();
  });
});

describe('isAllowedOrderStatusTransition', () => {
  it('PAID→PREPARING, PREPARING→SHIPPED, SHIPPED→DELIVERED만 허용한다', () => {
    expect(isAllowedOrderStatusTransition('PAID', 'preparing')).toBe(true);
    expect(isAllowedOrderStatusTransition('PREPARING', 'shipping')).toBe(true);
    expect(isAllowedOrderStatusTransition('SHIPPED', 'delivered')).toBe(true);
  });

  it('건너뛰기·되돌리기·그 밖의 전이는 거부한다', () => {
    expect(isAllowedOrderStatusTransition('PAID', 'shipping')).toBe(false);
    expect(isAllowedOrderStatusTransition('PAID', 'delivered')).toBe(false);
    expect(isAllowedOrderStatusTransition('PREPARING', 'preparing')).toBe(false);
    expect(isAllowedOrderStatusTransition('PREPARING', 'delivered')).toBe(false);
    expect(isAllowedOrderStatusTransition('SHIPPED', 'preparing')).toBe(false);
    expect(isAllowedOrderStatusTransition('DELIVERED', 'delivered')).toBe(false);
    expect(isAllowedOrderStatusTransition('CANCEL_REQUESTED', 'preparing')).toBe(false);
    expect(isAllowedOrderStatusTransition(undefined, 'preparing')).toBe(false);
  });
});

describe('isCancelableOrderStatus', () => {
  it('입금 대기·결제 완료·상품 준비중만 취소 가능으로 본다', () => {
    expect(isCancelableOrderStatus('WAITING_DEPOSIT')).toBe(true);
    expect(isCancelableOrderStatus('PAID')).toBe(true);
    expect(isCancelableOrderStatus('PREPARING')).toBe(true);
  });

  it('배송 이후·이미 취소된 상태와 값이 없는 경우는 취소 불가로 본다', () => {
    for (const status of [
      'PENDING',
      'PAYMENT_PROCESSING',
      'CANCEL_REQUESTED',
      'SHIPPED',
      'DELIVERED',
      'CANCELED',
      'EXPIRED',
    ]) {
      expect(isCancelableOrderStatus(status), status).toBe(false);
    }
    expect(isCancelableOrderStatus(undefined)).toBe(false);
    expect(isCancelableOrderStatus(null)).toBe(false);
    expect(isCancelableOrderStatus('constructor')).toBe(false);
  });
});
