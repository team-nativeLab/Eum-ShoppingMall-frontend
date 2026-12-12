import { ApiError } from '@eum/api/errors';

/** 배송지명 최대 길이(서버 계약) */
export const ADDRESS_LABEL_MAX_LENGTH = 30;
/** 받는 분 최대 길이(서버 계약) */
export const ADDRESS_RECIPIENT_MAX_LENGTH = 50;
/** 주소·상세 주소 최대 길이(서버 계약) */
export const ADDRESS_LINE_MAX_LENGTH = 200;
/**
 * 입력창 글자 수 상한(maxLength). 입력을 막는 UX용이며 서버 검증을 대체하지 않습니다.
 * 연락처는 하이픈 포함 13자, 우편번호는 5자리입니다.
 */
export const ADDRESS_PHONE_MAX_LENGTH = 13;
export const ADDRESS_POSTAL_CODE_LENGTH = 5;

const POSTAL_CODE_PATTERN = /^[0-9]{5}$/;
const RECIPIENT_PHONE_PATTERN = /^\d{2,3}-?\d{3,4}-?\d{4}$/;

/** 배송지 폼에서 검증하는 입력값 */
export interface AddressFormValues {
  label: string;
  recipientName: string;
  phone: string;
  postalCode: string;
  address1: string;
  address2: string;
}

export type AddressFormField = keyof AddressFormValues;
export type AddressFormErrors = Partial<Record<AddressFormField, string>>;

/** 주소록 연락처의 숫자 입력을 최대 11자리까지 하이픈 형식으로 표시합니다. */
export function formatAddressPhoneNumber(value: string): string {
  const digits = value.replace(/\D/g, '').slice(0, 11);
  if (digits.length <= 3) return digits;

  const areaCodeLength = digits.startsWith('02') ? 2 : 3;
  const localNumber = digits.slice(areaCodeLength);
  if (localNumber.length <= 4) {
    return `${digits.slice(0, areaCodeLength)}-${localNumber}`;
  }

  const exchangeLength = localNumber.length - 4;
  return `${digits.slice(0, areaCodeLength)}-${localNumber.slice(0, exchangeLength)}-${localNumber.slice(exchangeLength)}`;
}

/**
 * 배송지 입력을 저장 전에 검사합니다. 앞뒤 공백을 뗀 값으로 판단하며, 오류가 없으면 빈 객체입니다.
 * 필수 항목은 주소(address2 제외)·우편번호·연락처·받는 분·배송지명입니다.
 */
export function validateAddressForm(values: AddressFormValues): AddressFormErrors {
  const errors: AddressFormErrors = {};
  const label = values.label.trim();
  const recipientName = values.recipientName.trim();
  const phone = values.phone.trim();
  const postalCode = values.postalCode.trim();
  const address1 = values.address1.trim();
  const address2 = values.address2.trim();

  if (!label) errors.label = '배송지명을 입력해 주세요.';
  else if (label.length > ADDRESS_LABEL_MAX_LENGTH)
    errors.label = `배송지명은 ${ADDRESS_LABEL_MAX_LENGTH}자 이하로 입력해 주세요.`;

  if (!recipientName) errors.recipientName = '받는 분 이름을 입력해 주세요.';
  else if (recipientName.length > ADDRESS_RECIPIENT_MAX_LENGTH)
    errors.recipientName = `받는 분은 ${ADDRESS_RECIPIENT_MAX_LENGTH}자 이하로 입력해 주세요.`;

  if (!phone) errors.phone = '휴대폰 번호를 입력해 주세요.';
  else if (!RECIPIENT_PHONE_PATTERN.test(phone))
    errors.phone = '휴대폰 번호 형식을 확인해 주세요. 예: 010-1234-5678';

  if (!postalCode) errors.postalCode = '우편번호를 입력해 주세요.';
  else if (!POSTAL_CODE_PATTERN.test(postalCode))
    errors.postalCode = '우편번호는 숫자 5자리로 입력해 주세요.';

  if (!address1) errors.address1 = '주소를 입력해 주세요.';
  else if (address1.length > ADDRESS_LINE_MAX_LENGTH)
    errors.address1 = `주소는 ${ADDRESS_LINE_MAX_LENGTH}자 이하로 입력해 주세요.`;

  if (address2.length > ADDRESS_LINE_MAX_LENGTH)
    errors.address2 = `상세 주소는 ${ADDRESS_LINE_MAX_LENGTH}자 이하로 입력해 주세요.`;

  return errors;
}

/**
 * 배송지 저장 실패를 고정 문구로 바꿉니다. 서버 message 원문은 화면에 쓰지 않습니다.
 * 400(VALIDATION)은 입력 확인 문구, 404는 목록 새로고침 문구, 그 밖은 기본 문구입니다.
 */
export function getAddressSaveErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 400 || error.code === 'VALIDATION') {
      return '입력한 배송지 정보를 다시 확인해 주세요. 우편번호·휴대폰 번호 형식과 글자 수를 확인해 주세요.';
    }
    if (error.status === 404) return '배송지를 찾을 수 없습니다. 목록을 새로고침해 주세요.';
    if (error.status === 401 || error.code === 'INVALID_CREDENTIALS') {
      return '로그인 상태를 확인한 뒤 다시 시도해 주세요.';
    }
  }
  return '배송지 정보를 저장하지 못했습니다. 다시 시도해 주세요.';
}
