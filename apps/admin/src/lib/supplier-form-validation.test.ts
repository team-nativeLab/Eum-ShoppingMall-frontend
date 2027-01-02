import { describe, expect, it } from 'vitest';
import supplierOrderGroupingSource from '../../../../packages/api/src/supplier-order-grouping.ts?raw';
import {
  MAX_ORDER_DEADLINE_DAYS,
  MIN_ORDER_DEADLINE_DAYS,
  isValidEmail,
  isValidPhone,
  parseOrderDeadlineDays,
  validateSupplierFormValues,
  type SupplierFormValues,
} from './supplier-form-validation';

const validEmailValues: SupplierFormValues = {
  companyName: '한결 자재',
  contactName: '김담당',
  contactPhone: '01012345678',
  contactEmail: 'kim@example.com',
  orderChannel: 'email',
  orderEmail: 'order@example.com',
  orderFax: '',
  orderDeadlineDays: '2',
};

describe('발주처 마감 기한 상수', () => {
  it('packages/api 원본 상수와 값이 같다', () => {
    const min = /export const MIN_ORDER_DEADLINE_DAYS = (\d+);/.exec(
      supplierOrderGroupingSource,
    )?.[1];
    const max = /export const MAX_ORDER_DEADLINE_DAYS = (\d+);/.exec(
      supplierOrderGroupingSource,
    )?.[1];
    expect(Number(min)).toBe(MIN_ORDER_DEADLINE_DAYS);
    expect(Number(max)).toBe(MAX_ORDER_DEADLINE_DAYS);
  });
});

describe('isValidEmail', () => {
  it('일반 이메일 형식을 통과시키고 공백·@ 누락을 거부한다', () => {
    expect(isValidEmail('name@example.com')).toBe(true);
    expect(isValidEmail(' name@example.com ')).toBe(true);
    expect(isValidEmail('name@example')).toBe(false);
    expect(isValidEmail('name example@x.com')).toBe(false);
    expect(isValidEmail('nameexample.com')).toBe(false);
  });
});

describe('isValidPhone', () => {
  it('0으로 시작하는 9~11자리 숫자와 하이픈 표기를 허용한다', () => {
    expect(isValidPhone('0212345678')).toBe(true);
    expect(isValidPhone('01012345678')).toBe(true);
    expect(isValidPhone('010-1234-5678')).toBe(true);
  });

  it('문자·짧은 번호·0이 아닌 시작을 거부한다', () => {
    expect(isValidPhone('abc')).toBe(false);
    expect(isValidPhone('0101234')).toBe(false);
    expect(isValidPhone('1012345678')).toBe(false);
    expect(isValidPhone('010 1234 5678')).toBe(false);
  });
});

describe('parseOrderDeadlineDays', () => {
  it('범위 안의 정수만 숫자로 바꾸고 나머지는 null이다', () => {
    expect(parseOrderDeadlineDays('1')).toBe(1);
    expect(parseOrderDeadlineDays('14')).toBe(14);
    expect(parseOrderDeadlineDays('0')).toBeNull();
    expect(parseOrderDeadlineDays('15')).toBeNull();
    expect(parseOrderDeadlineDays('1.5')).toBeNull();
    expect(parseOrderDeadlineDays('')).toBeNull();
  });
});

describe('validateSupplierFormValues', () => {
  it('정상 값이면 오류가 없다', () => {
    expect(validateSupplierFormValues(validEmailValues)).toEqual({});
  });

  it('필수 항목이 비면 필드별 오류를 만든다', () => {
    const errors = validateSupplierFormValues({
      ...validEmailValues,
      companyName: '  ',
      contactName: '',
      contactPhone: '',
      contactEmail: '',
      orderEmail: '',
    });
    expect(Object.keys(errors).sort()).toEqual(
      ['companyName', 'contactEmail', 'contactName', 'contactPhone', 'orderEmail'].sort(),
    );
  });

  it('수신 방식이 이메일이면 팩스 번호는 검사하지 않고, 팩스이면 이메일은 검사하지 않는다', () => {
    const emailErrors = validateSupplierFormValues({ ...validEmailValues, orderFax: 'bad' });
    expect(emailErrors.orderFax).toBeUndefined();

    const faxErrors = validateSupplierFormValues({
      ...validEmailValues,
      orderChannel: 'fax',
      orderEmail: '',
      orderFax: '',
    });
    expect(faxErrors.orderFax).toBe('주문 수신 팩스 번호를 입력해 주세요.');
    expect(faxErrors.orderEmail).toBeUndefined();
  });

  it('형식이 틀린 이메일·전화번호·마감 기한에 오류를 만든다', () => {
    const errors = validateSupplierFormValues({
      ...validEmailValues,
      contactEmail: 'bad-email',
      contactPhone: '12',
      orderDeadlineDays: '15',
    });
    expect(errors.contactEmail).toContain('이메일 형식');
    expect(errors.contactPhone).toContain('전화번호는');
    expect(errors.orderDeadlineDays).toBe(
      `발주 마감 기한은 ${MIN_ORDER_DEADLINE_DAYS}일에서 ${MAX_ORDER_DEADLINE_DAYS}일 사이의 정수로 입력해 주세요.`,
    );
  });
});
