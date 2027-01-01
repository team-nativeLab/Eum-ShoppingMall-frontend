import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { AdminShippingPolicy } from '@eum/api/types';
import { AdminSettingsPage, buildShippingAmounts, parseShippingAmount } from './AdminSettingsPage';

const mocks = vi.hoisted(() => ({ getShopApi: vi.fn() }));
vi.mock('@/lib/shop-api', () => ({ getShopApi: mocks.getShopApi }));

const savedPolicy: AdminShippingPolicy = {
  shippingFee: 3000,
  freeShippingThreshold: 50000,
  remoteAreaFeeEnabled: true,
  jejuExtraFee: 5000,
  islandExtraFee: 7000,
  islandZipRanges: '40200-40240',
  returnShippingFee: 6000,
  exchangeShippingFee: 6000,
  combineReturnShipping: true,
  updatedAt: '2026-10-01T00:00:00.000Z',
};

function renderSettings(overrides: Partial<AdminShippingPolicy> = {}) {
  const adminGet = vi.fn().mockResolvedValue({ ...savedPolicy, ...overrides });
  const saveAdmin = vi.fn().mockImplementation(async (input: AdminShippingPolicy) => ({
    ...input,
    updatedAt: '2026-12-31T00:00:00.000Z',
  }));
  mocks.getShopApi.mockResolvedValue({ shippingPolicy: { adminGet, saveAdmin } });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <AdminSettingsPage />
    </QueryClientProvider>,
  );
  return { adminGet, saveAdmin, user: userEvent.setup() };
}

describe('parseShippingAmount · buildShippingAmounts', () => {
  it('0 이상 정수만 통과시키고 빈 값은 nullable 필드에서만 null로 바꾼다', () => {
    expect(parseShippingAmount(' 0 ', '기본 배송비', false)).toEqual({ ok: true, value: 0 });
    expect(parseShippingAmount('', '무료배송 기준 금액', true)).toEqual({ ok: true, value: null });
    expect(parseShippingAmount('', '기본 배송비', false).ok).toBe(false);
    expect(parseShippingAmount('-1', '기본 배송비', false).ok).toBe(false);
    expect(parseShippingAmount('1.5', '기본 배송비', false).ok).toBe(false);
  });

  it('값이 하나라도 빠지면 저장 입력을 만들지 않는다', () => {
    expect(buildShippingAmounts({ shippingFee: 3000 })).toBeNull();
  });
});

describe('AdminSettingsPage 배송 정책 입력', () => {
  it('큰 금액은 천 단위 구분 기호가 붙은 미리보기를 보여 준다', async () => {
    const { user } = renderSettings();
    await screen.findByDisplayValue('3000');
    await user.clear(screen.getByLabelText('무료배송 기준 금액(원)'));
    await user.type(screen.getByLabelText('무료배송 기준 금액(원)'), '100000');

    expect(screen.getByText('미리보기: 100,000원')).toBeInTheDocument();
  });

  it('기본 배송비와 무료배송 기준으로 한 줄 요약을 실시간 표시하고, 계산 불가면 표시하지 않는다', async () => {
    const { user } = renderSettings();
    await screen.findByDisplayValue('3000');
    expect(
      screen.getByText('5만원 이상 구매 시 무료, 미만은 3,000원', { exact: false }),
    ).toBeInTheDocument();

    await user.clear(screen.getByLabelText('기본 배송비(원)'));
    expect(screen.queryByText(/미만은/)).not.toBeInTheDocument();
  });

  it('무료배송 기준을 비우면 없음으로 저장하고 요약에 그 사실을 보여 준다', async () => {
    const { user, saveAdmin } = renderSettings();
    await screen.findByDisplayValue('3000');
    await user.clear(screen.getByLabelText('무료배송 기준 금액(원)'));

    expect(screen.getByText(/3,000원이 부과됩니다/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '배송 정책 저장' }));
    await waitFor(() =>
      expect(saveAdmin).toHaveBeenCalledWith(
        expect.objectContaining({ freeShippingThreshold: null, shippingFee: 3000 }),
      ),
    );
  });

  it('지역 추가 배송비 체크를 해제하면 안내하고 false로 저장한다', async () => {
    const { user, saveAdmin } = renderSettings();
    await screen.findByDisplayValue('3000');
    const checkbox = screen.getByRole('checkbox', { name: '지역 추가 배송비 사용' });
    expect(checkbox).toBeChecked();
    expect(
      screen.getByText('체크를 해제하면 아래 제주·도서산간 추가 배송비가 적용되지 않습니다.'),
    ).toBeInTheDocument();

    await user.click(checkbox);
    await user.click(screen.getByRole('button', { name: '배송 정책 저장' }));
    await waitFor(() =>
      expect(saveAdmin).toHaveBeenCalledWith(
        expect.objectContaining({ remoteAreaFeeEnabled: false }),
      ),
    );
  });

  it('도서·산간 우편번호 입력에 예시를 보여 준다', async () => {
    renderSettings({ islandZipRanges: '' });
    await screen.findByDisplayValue('3000');
    expect(screen.getByLabelText('도서·산간 우편번호 범위')).toHaveAttribute(
      'placeholder',
      '예: 40200-40240',
    );
  });

  it('반품 배송비 설명과 묶음 반품 설명을 보여 준다', async () => {
    renderSettings();
    await screen.findByDisplayValue('3000');
    expect(
      screen.getByText('같은 주문의 상품을 한 번에 반품하면 반품 배송비를 한 번만 부과합니다.'),
    ).toBeInTheDocument();
  });
});

describe('AdminSettingsPage 변경 상태와 오류', () => {
  it('변경이 없으면 저장을 비활성화하고, 변경하면 상태와 되돌리기를 보여 준다', async () => {
    const { user } = renderSettings();
    await screen.findByDisplayValue('3000');
    const save = screen.getByRole('button', { name: '배송 정책 저장' });
    const revert = screen.getByRole('button', { name: '되돌리기' });
    expect(save).toBeDisabled();
    expect(revert).toBeDisabled();
    expect(screen.queryByText('변경 사항 있음')).not.toBeInTheDocument();

    await user.clear(screen.getByLabelText('기본 배송비(원)'));
    await user.type(screen.getByLabelText('기본 배송비(원)'), '4000');
    expect(screen.getByText('변경 사항 있음')).toBeInTheDocument();
    expect(save).toBeEnabled();

    await user.click(revert);
    expect(screen.getByLabelText('기본 배송비(원)')).toHaveValue('3000');
    expect(screen.queryByText('변경 사항 있음')).not.toBeInTheDocument();
    expect(save).toBeDisabled();
  });

  it('blur 시 필수값 누락을 필드 아래에 표시하고, 값을 고치면 오류가 사라진다', async () => {
    const { user } = renderSettings();
    await screen.findByDisplayValue('3000');
    const input = screen.getByLabelText('기본 배송비(원)');
    await user.clear(input);
    await user.tab();

    expect(screen.getByRole('alert')).toHaveTextContent('기본 배송비(원)을(를) 입력해 주세요.');
    expect(input).toHaveAttribute('aria-invalid', 'true');

    await user.type(input, '2500');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('잘못된 값으로 저장하면 저장하지 않고 첫 오류 필드로 포커스를 옮긴다', async () => {
    const { user, saveAdmin } = renderSettings();
    await screen.findByDisplayValue('3000');
    const input = screen.getByLabelText('제주 추가 배송비(원)');
    await user.clear(input);
    await user.type(input, '-5');
    await user.click(screen.getByRole('button', { name: '배송 정책 저장' }));

    expect(saveAdmin).not.toHaveBeenCalled();
    expect(screen.getByRole('status')).toHaveTextContent('입력 값을 확인해 주세요.');
    expect(input).toHaveFocus();
    expect(screen.getByRole('alert')).toHaveTextContent('0 이상의 숫자로 입력해 주세요.');
  });

  it('저장 실패 시 입력을 유지하고 오류 메시지를 보여 주며, 재시도할 수 있다', async () => {
    const { user, saveAdmin } = renderSettings();
    saveAdmin.mockRejectedValueOnce(new Error('서버 오류가 발생했습니다.'));
    await screen.findByDisplayValue('3000');
    await user.clear(screen.getByLabelText('기본 배송비(원)'));
    await user.type(screen.getByLabelText('기본 배송비(원)'), '4000');
    await user.click(screen.getByRole('button', { name: '배송 정책 저장' }));

    expect(await screen.findByText('서버 오류가 발생했습니다.')).toBeInTheDocument();
    expect(screen.getByLabelText('기본 배송비(원)')).toHaveValue('4000');
    expect(screen.getByText('변경 사항 있음')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '배송 정책 저장' }));
    expect(
      await screen.findByText('배송 정책을 저장했습니다. 새 주문부터 적용됩니다.'),
    ).toBeInTheDocument();
    expect(saveAdmin).toHaveBeenCalledTimes(2);
    expect(screen.queryByText('변경 사항 있음')).not.toBeInTheDocument();
    expect(screen.getByText(/마지막 저장:/)).toBeInTheDocument();
  });
});
