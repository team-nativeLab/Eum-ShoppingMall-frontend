import type { SupplierOrderChannel } from '@eum/api/types';

/**
 * 발주 마감 기한 허용 범위. packages/api/src/supplier-order-grouping.ts의 같은 이름 상수와 값이 같아야 합니다.
 * @eum/api/supplier-order-grouping 경로는 packages/api package.json exports에 없어 직접 import하지 않습니다.
 * 값이 어긋나지 않는지는 supplier-form-validation.test.ts가 원본 파일을 읽어 확인합니다.
 */
export const MIN_ORDER_DEADLINE_DAYS = 1;
export const MAX_ORDER_DEADLINE_DAYS = 14;

/** 발주처 폼에서 서버 전송 전에 검사하는 필드. 주소·메모는 검사하지 않습니다. */
export type SupplierFieldKey =
  | 'companyName'
  | 'contactName'
  | 'contactPhone'
  | 'contactEmail'
  | 'orderEmail'
  | 'orderFax'
  | 'orderDeadlineDays';

/** 화면 DOM 순서와 같습니다. 첫 오류 필드로 포커스를 옮길 때 이 순서를 씁니다. */
export const SUPPLIER_FIELD_ORDER: readonly SupplierFieldKey[] = [
  'companyName',
  'contactName',
  'contactPhone',
  'contactEmail',
  'orderEmail',
  'orderFax',
  'orderDeadlineDays',
];

export type SupplierFieldErrors = Partial<Record<SupplierFieldKey, string>>;

/** 검사에 필요한 폼 값. 마감 기한은 입력 중 문자열 그대로 받습니다. */
export interface SupplierFormValues {
  companyName: string;
  contactName: string;
  contactPhone: string;
  contactEmail: string;
  orderChannel: SupplierOrderChannel;
  orderEmail: string;
  orderFax: string;
  orderDeadlineDays: string;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_CHARACTER_PATTERN = /^[0-9-]+$/;
const PHONE_DIGITS_PATTERN = /^0\d{8,10}$/;

const PHONE_FORMAT_MESSAGE =
  '전화번호는 0으로 시작하는 숫자 9~11자리로 입력해 주세요. 하이픈(-)은 넣어도 됩니다.';
const EMAIL_FORMAT_MESSAGE = '이메일 형식을 확인해 주세요. 예: name@example.com';

export function isValidEmail(value: string): boolean {
  return EMAIL_PATTERN.test(value.trim());
}

/** 국내 일반·휴대전화 번호 형식(숫자 9~11자리, 하이픈 허용)을 검사합니다. 국가번호 형식은 받지 않습니다. */
export function isValidPhone(value: string): boolean {
  const trimmed = value.trim();
  return (
    PHONE_CHARACTER_PATTERN.test(trimmed) && PHONE_DIGITS_PATTERN.test(trimmed.replaceAll('-', ''))
  );
}

/** 마감 기한 입력을 범위 안의 정수로 바꿉니다. 빈 값·소수·범위 밖은 null입니다. */
export function parseOrderDeadlineDays(text: string): number | null {
  const trimmed = text.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const days = Number(trimmed);
  if (days < MIN_ORDER_DEADLINE_DAYS || days > MAX_ORDER_DEADLINE_DAYS) return null;
  return days;
}

/**
 * 필드별 오류 문구를 만듭니다. 수신 방식에 해당하는 필드(이메일 또는 팩스)만 검사합니다.
 * 필수 여부는 packages/api/src/mock-api.ts의 발주처 저장 검증(회사명·담당자 이름·전화·이메일·수신 정보)과 같습니다.
 */
export function validateSupplierFormValues(values: SupplierFormValues): SupplierFieldErrors {
  const errors: SupplierFieldErrors = {};

  if (!values.companyName.trim()) errors.companyName = '회사명을 입력해 주세요.';
  if (!values.contactName.trim()) errors.contactName = '담당자 이름을 입력해 주세요.';

  if (!values.contactPhone.trim()) {
    errors.contactPhone = '담당자 전화번호를 입력해 주세요.';
  } else if (!isValidPhone(values.contactPhone)) {
    errors.contactPhone = PHONE_FORMAT_MESSAGE;
  }

  if (!values.contactEmail.trim()) {
    errors.contactEmail = '담당자 이메일을 입력해 주세요.';
  } else if (!isValidEmail(values.contactEmail)) {
    errors.contactEmail = EMAIL_FORMAT_MESSAGE;
  }

  if (values.orderChannel === 'email') {
    if (!values.orderEmail.trim()) {
      errors.orderEmail = '주문 수신 이메일을 입력해 주세요.';
    } else if (!isValidEmail(values.orderEmail)) {
      errors.orderEmail = EMAIL_FORMAT_MESSAGE;
    }
  } else if (!values.orderFax.trim()) {
    errors.orderFax = '주문 수신 팩스 번호를 입력해 주세요.';
  } else if (!isValidPhone(values.orderFax)) {
    errors.orderFax = PHONE_FORMAT_MESSAGE;
  }

  if (!values.orderDeadlineDays.trim()) {
    errors.orderDeadlineDays = '발주 마감 기한을 입력해 주세요.';
  } else if (parseOrderDeadlineDays(values.orderDeadlineDays) === null) {
    errors.orderDeadlineDays = `발주 마감 기한은 ${MIN_ORDER_DEADLINE_DAYS}일에서 ${MAX_ORDER_DEADLINE_DAYS}일 사이의 정수로 입력해 주세요.`;
  }

  return errors;
}
