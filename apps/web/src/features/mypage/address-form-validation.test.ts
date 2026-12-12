import { ApiError } from '@eum/api/errors';
import { describe, expect, it } from 'vitest';
import {
  ADDRESS_LABEL_MAX_LENGTH,
  ADDRESS_LINE_MAX_LENGTH,
  ADDRESS_RECIPIENT_MAX_LENGTH,
  formatAddressPhoneNumber,
  getAddressSaveErrorMessage,
  validateAddressForm,
  type AddressFormValues,
} from './address-form-validation';

const validValues: AddressFormValues = {
  label: '본사',
  recipientName: '홍길동',
  phone: '010-1234-5678',
  postalCode: '06234',
  address1: '서울시 강남구 테헤란로 1',
  address2: '3층',
};

describe('formatAddressPhoneNumber', () => {
  it('adds separators during typing and when a number is pasted', () => {
    expect(formatAddressPhoneNumber('010')).toBe('010');
    expect(formatAddressPhoneNumber('0101234')).toBe('010-1234');
    expect(formatAddressPhoneNumber('01012345678')).toBe('010-1234-5678');
    expect(formatAddressPhoneNumber('010-1234-5678')).toBe('010-1234-5678');
  });

  it('keeps supported Seoul and ten-digit numbers readable and strips other characters', () => {
    expect(formatAddressPhoneNumber('0212345678')).toBe('02-1234-5678');
    expect(formatAddressPhoneNumber('0101234567')).toBe('010-123-4567');
    expect(formatAddressPhoneNumber('010 abc 1234 5678')).toBe('010-1234-5678');
  });

  it('limits formatting to eleven digits', () => {
    expect(formatAddressPhoneNumber('010123456789')).toBe('010-1234-5678');
  });
});

describe('validateAddressForm', () => {
  it('accepts a complete address with a hyphenated or plain phone number', () => {
    expect(validateAddressForm(validValues)).toEqual({});
    expect(validateAddressForm({ ...validValues, phone: '01012345678' })).toEqual({});
    expect(validateAddressForm({ ...validValues, phone: '02-123-4567' })).toEqual({});
  });

  it('requires label, recipient, phone, postal code and address1 after trimming', () => {
    const errors = validateAddressForm({
      ...validValues,
      label: '   ',
      recipientName: '',
      phone: ' ',
      postalCode: '',
      address1: '  ',
      address2: '',
    });

    expect(errors).toEqual({
      label: '배송지명을 입력해 주세요.',
      recipientName: '받는 분 이름을 입력해 주세요.',
      phone: '휴대폰 번호를 입력해 주세요.',
      postalCode: '우편번호를 입력해 주세요.',
      address1: '주소를 입력해 주세요.',
    });
  });

  it('checks the postal code as exactly five digits', () => {
    expect(validateAddressForm({ ...validValues, postalCode: '1234' }).postalCode).toBe(
      '우편번호는 숫자 5자리로 입력해 주세요.',
    );
    expect(validateAddressForm({ ...validValues, postalCode: '123456' }).postalCode).toBe(
      '우편번호는 숫자 5자리로 입력해 주세요.',
    );
    expect(validateAddressForm({ ...validValues, postalCode: '0623a' }).postalCode).toBe(
      '우편번호는 숫자 5자리로 입력해 주세요.',
    );
  });

  it('checks the recipient phone pattern', () => {
    for (const phone of ['1234', '010-12-345', '010-1234-56789', 'abc-defg-hijk']) {
      expect(validateAddressForm({ ...validValues, phone }).phone).toBe(
        '휴대폰 번호 형식을 확인해 주세요. 예: 010-1234-5678',
      );
    }
  });

  it('enforces the length limits on label, recipient, address lines', () => {
    const errors = validateAddressForm({
      ...validValues,
      label: 'a'.repeat(ADDRESS_LABEL_MAX_LENGTH + 1),
      recipientName: 'a'.repeat(ADDRESS_RECIPIENT_MAX_LENGTH + 1),
      address1: 'a'.repeat(ADDRESS_LINE_MAX_LENGTH + 1),
      address2: 'a'.repeat(ADDRESS_LINE_MAX_LENGTH + 1),
    });

    expect(errors.label).toBe('배송지명은 30자 이하로 입력해 주세요.');
    expect(errors.recipientName).toBe('받는 분은 50자 이하로 입력해 주세요.');
    expect(errors.address1).toBe('주소는 200자 이하로 입력해 주세요.');
    expect(errors.address2).toBe('상세 주소는 200자 이하로 입력해 주세요.');
  });

  it('accepts values exactly at the limits', () => {
    expect(
      validateAddressForm({
        ...validValues,
        label: 'a'.repeat(ADDRESS_LABEL_MAX_LENGTH),
        recipientName: 'a'.repeat(ADDRESS_RECIPIENT_MAX_LENGTH),
        address1: 'a'.repeat(ADDRESS_LINE_MAX_LENGTH),
        address2: 'a'.repeat(ADDRESS_LINE_MAX_LENGTH),
      }),
    ).toEqual({});
  });
});

describe('getAddressSaveErrorMessage', () => {
  it('maps a server 400 to an input check message without the server text', () => {
    const message = getAddressSaveErrorMessage(
      new ApiError('HTTP', '서버 원문', { status: 400, serverCode: 'INVALID_ADDRESS' }),
    );

    expect(message).toBe(
      '입력한 배송지 정보를 다시 확인해 주세요. 우편번호·휴대폰 번호 형식과 글자 수를 확인해 주세요.',
    );
    expect(message).not.toContain('서버 원문');
  });

  it('maps 404 and falls back to the generic message for other failures', () => {
    expect(getAddressSaveErrorMessage(new ApiError('HTTP', 'x', { status: 404 }))).toBe(
      '배송지를 찾을 수 없습니다. 목록을 새로고침해 주세요.',
    );
    expect(getAddressSaveErrorMessage(new Error('network'))).toBe(
      '배송지 정보를 저장하지 못했습니다. 다시 시도해 주세요.',
    );
  });
});
