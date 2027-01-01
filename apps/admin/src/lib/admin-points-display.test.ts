import { describe, expect, it } from 'vitest';
import {
  formatSignedPointAmount,
  getAdjustmentAmountError,
  getMemberFilterError,
  getPointDirectionLabel,
  validatePointAdjustmentDraft,
} from './admin-points-display';

describe('formatSignedPointAmount', () => {
  it('부호를 금액 앞에 두고 통화 기호는 ₩로 통일한다', () => {
    expect(formatSignedPointAmount(3000)).toBe('+₩3,000');
    expect(formatSignedPointAmount(-2000)).toBe('-₩2,000');
    expect(formatSignedPointAmount(0)).toBe('₩0');
  });
});

describe('getPointDirectionLabel', () => {
  it('음수는 차감, 그 밖은 지급으로 표시한다', () => {
    expect(getPointDirectionLabel(-1)).toBe('차감');
    expect(getPointDirectionLabel(1)).toBe('지급');
  });
});

describe('getAdjustmentAmountError', () => {
  it('빈 값, 음수 직접 입력, 범위 밖 값을 거부하고 정상 양수는 통과시킨다', () => {
    expect(getAdjustmentAmountError('')).toContain('금액을 입력');
    expect(getAdjustmentAmountError('-500')).toContain('음수는 직접 입력하지 않습니다');
    expect(getAdjustmentAmountError('0')).toContain('10억 원까지');
    expect(getAdjustmentAmountError('1000000001')).toContain('10억 원까지');
    expect(getAdjustmentAmountError('1.5')).toContain('10억 원까지');
    expect(getAdjustmentAmountError('1000000000')).toBeNull();
    expect(getAdjustmentAmountError('1')).toBeNull();
  });
});

describe('getMemberFilterError', () => {
  it('빈 값은 전체 내역 안내, 잘못된 형식은 회원 ID 규칙 오류를 돌려준다', () => {
    expect(getMemberFilterError('  ')).toContain('전체 내역');
    expect(getMemberFilterError('abc')).toContain('안전한 정수');
    expect(getMemberFilterError('9007199254740992')).toContain('안전한 정수');
    expect(getMemberFilterError('42')).toBeNull();
  });
});

describe('validatePointAdjustmentDraft', () => {
  it('필드별 오류를 모으고 첫 메시지는 회원 ID, 금액, 사유 순서로 고른다', () => {
    const result = validatePointAdjustmentDraft({
      memberId: '',
      direction: 'add',
      amount: '',
      reason: ' ',
    });
    expect(Object.keys(result.fieldErrors).sort()).toEqual(['amount', 'memberId', 'reason']);
    expect(result.firstMessage).toBe(result.fieldErrors.memberId);
  });

  it('모든 입력이 유효하면 오류 없이 통과한다', () => {
    expect(
      validatePointAdjustmentDraft({
        memberId: '42',
        direction: 'subtract',
        amount: '100',
        reason: '정정',
      }),
    ).toEqual({ fieldErrors: {}, firstMessage: null });
  });
});
