import { ApiError } from '@eum/api/errors';
import type { AdminPoint } from '@eum/api/types';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminPointsPage } from './AdminPointsPage';

/**
 * window.confirm 대신 여는 확인 모달에서 지정한 버튼을 누릅니다.
 * 조정 폼 모달이 열린 채로 확인 모달이 뜨므로, 두 dialog를 구분하려고 모달 제목으로 찾습니다.
 */
async function confirmInDialog(
  user: ReturnType<typeof userEvent.setup>,
  title: string,
  name: string,
) {
  const dialog = await screen.findByRole('dialog', { name: title });
  await user.click(within(dialog).getByRole('button', { name }));
}

/** 적립금 조정 모달 안의 필드만 찾습니다. 조회 입력과 라벨이 겹치지 않게 범위를 나눕니다. */
function getAdjustmentDialog() {
  return screen.getByRole('dialog', { name: '적립금 조정' });
}
const adjustmentField = (label: string) =>
  within(getAdjustmentDialog()).getByLabelText(label) as HTMLInputElement;

async function openAdjustmentDialog(user: ReturnType<typeof userEvent.setup>) {
  const openButton = await screen.findByRole('button', { name: '적립금 조정' });
  await waitFor(() => expect(openButton).toBeEnabled());
  await user.click(openButton);
  return getAdjustmentDialog();
}

const mocks = vi.hoisted(() => ({
  getShopApi: vi.fn(),
  adminListPage: vi.fn(),
  adjustAdmin: vi.fn(),
  getAdminAuth: vi.fn(),
}));
vi.mock('@/lib/shop-api', () => ({ getShopApi: mocks.getShopApi }));
vi.mock('@/lib/admin-auth', () => ({
  getAdminAuth: mocks.getAdminAuth,
  currentAdminQueryKey: ['admin', 'current-user'],
}));

function createWrapper() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return function QueryWrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  };
}

function makePoint(overrides: Partial<AdminPoint>): AdminPoint {
  return {
    id: '1',
    memberId: '42',
    amount: 3000,
    description: null,
    reason: '',
    occurredAt: '2026-12-01T00:00:00.000Z',
    expiresAt: null,
    orderId: null,
    ...overrides,
  };
}

describe('AdminPointsPage', () => {
  let originalLocksDescriptor: PropertyDescriptor | undefined;

  beforeEach(() => {
    originalLocksDescriptor = Object.getOwnPropertyDescriptor(navigator, 'locks');
    Object.defineProperty(navigator, 'locks', {
      configurable: true,
      value: {
        request: async (
          _name: string,
          _options: LockOptions,
          callback: (lock: Lock | null) => Promise<unknown>,
        ) => callback({ name: 'admin-points-adjustment' } as Lock),
      },
    });
    window.localStorage.clear();
    window.sessionStorage.clear();
    mocks.adminListPage.mockResolvedValue({
      content: [],
      page: 0,
      size: 20,
      totalElements: 0,
      totalPages: 0,
    });
    mocks.adjustAdmin.mockReset();
    mocks.getAdminAuth.mockResolvedValue({
      getCurrentUser: vi.fn().mockResolvedValue({ id: 'admin/10', role: 'SUPER_ADMIN' }),
    });
    mocks.getShopApi.mockResolvedValue({
      points: { adminListPage: mocks.adminListPage, adjustAdmin: mocks.adjustAdmin },
    });
  });

  afterEach(() => {
    if (originalLocksDescriptor) Object.defineProperty(navigator, 'locks', originalLocksDescriptor);
    else Reflect.deleteProperty(navigator, 'locks');
    vi.restoreAllMocks();
  });

  describe('재요청 안전 안내', () => {
    it('응답이 불명확하면 재조정하지 않고 원장 확인, 브라우저 범위를 조정 모달에서 안내한다', async () => {
      const user = userEvent.setup();
      render(<AdminPointsPage />, { wrapper: createWrapper() });

      // 상단 배너에는 경고를 두지 않고, 조정 모달을 열었을 때만 보여 줍니다.
      expect(await screen.findByText(/지급은 양수, 차감은 음수로 원장에 저장합니다/)).toBeVisible();
      expect(screen.queryByText(/요청 응답이 끊기거나 결과가 불명확하면/)).toBeNull();

      await openAdjustmentDialog(user);
      expect(
        within(getAdjustmentDialog()).getByText(/요청 응답이 끊기거나 결과가 불명확하면/),
      ).toBeInTheDocument();
      expect(
        within(getAdjustmentDialog()).getByText(
          /다른 기기나 브라우저에서도 같은 회원을 조정하지 마세요/,
        ),
      ).toBeInTheDocument();
    });

    it.each([400, 408, 429, 500])(
      '%s 응답 뒤에는 결과를 확인할 때까지 계정별 잠금을 유지하고 수동 확인으로만 해제한다',
      async (status) => {
        const user = userEvent.setup();
        mocks.adjustAdmin.mockRejectedValueOnce(
          new ApiError('HTTP', 'request outcome unknown', { status }),
        );
        render(<AdminPointsPage />, { wrapper: createWrapper() });

        await openAdjustmentDialog(user);
        await user.type(adjustmentField('회원 ID (필수)'), '42');
        await user.type(adjustmentField('금액 (원, 필수)'), '100');
        await user.type(adjustmentField('관리자 조정 사유 (필수)'), '테스트 조정');
        await user.click(screen.getByRole('button', { name: '조정 적용' }));
        await confirmInDialog(user, '적립금을 조정할까요?', '조정 적용');

        await waitFor(() => expect(mocks.adjustAdmin).toHaveBeenCalledTimes(1));
        expect(
          await screen.findByText(/결과가 확인될 때까지 미확정 잠금을 유지합니다/),
        ).toBeInTheDocument();
        const lockKey = 'admin.points.unresolvedAdjustmentMemberIds.v2.admin%2F10';
        expect(JSON.parse(window.localStorage.getItem(lockKey) ?? '{}')).toMatchObject({
          entries: [{ memberId: '42', createdAt: expect.any(String) }],
        });
        expect(screen.getByRole('button', { name: '미반영 확인 · 잠금 해제' })).toBeInTheDocument();

        await user.click(screen.getByRole('button', { name: '미반영 확인 · 잠금 해제' }));
        await confirmInDialog(user, '미반영을 확인했나요?', '미반영 확인 · 잠금 해제');
        await waitFor(() =>
          expect(JSON.parse(window.localStorage.getItem(lockKey) ?? '{}')).toEqual({ entries: [] }),
        );
        expect(mocks.adjustAdmin).toHaveBeenCalledTimes(1);
      },
    );

    it.each([
      { field: '회원 ID (필수)', value: '9007199254740992', message: '안전한 정수' },
      { field: '금액 (원, 필수)', value: '1000000001', message: '10억 원까지' },
    ])(
      '$field가 API 범위를 벗어나면 전송 전에 요청과 잠금을 만들지 않고 필드 오류를 보여 준다',
      async ({ field, value, message }) => {
        const user = userEvent.setup();
        render(<AdminPointsPage />, { wrapper: createWrapper() });

        await openAdjustmentDialog(user);
        const memberIdInput = adjustmentField('회원 ID (필수)');
        const amountInput = adjustmentField('금액 (원, 필수)');
        fireEvent.change(memberIdInput, {
          target: { value: field.startsWith('회원 ID') ? value : '42' },
        });
        fireEvent.change(amountInput, {
          target: { value: field.startsWith('금액') ? value : '100' },
        });
        await user.type(adjustmentField('관리자 조정 사유 (필수)'), '테스트 조정');
        const form = amountInput.closest('form');
        if (!form) throw new Error('포인트 조정 폼을 찾을 수 없습니다.');
        fireEvent.submit(form);

        expect(await screen.findByRole('status')).toHaveTextContent(message);
        const targetInput = field.startsWith('회원 ID') ? memberIdInput : amountInput;
        expect(targetInput).toHaveAttribute('aria-invalid', 'true');
        expect(targetInput.value).toBe(value);
        expect(mocks.adjustAdmin).not.toHaveBeenCalled();
        expect(
          window.localStorage.getItem('admin.points.unresolvedAdjustmentMemberIds.v2.admin%2F10'),
        ).toBeNull();
      },
    );

    it('상태 코드 없는 adapter 입력 검증 오류는 전송 전 거부로 처리해 예약 잠금을 해제한다', async () => {
      const user = userEvent.setup();
      mocks.adjustAdmin.mockRejectedValueOnce(new ApiError('VALIDATION', 'input validation'));
      render(<AdminPointsPage />, { wrapper: createWrapper() });

      await openAdjustmentDialog(user);
      await user.type(adjustmentField('회원 ID (필수)'), '42');
      await user.type(adjustmentField('금액 (원, 필수)'), '100');
      await user.type(adjustmentField('관리자 조정 사유 (필수)'), '테스트 조정');
      await user.click(screen.getByRole('button', { name: '조정 적용' }));
      await confirmInDialog(user, '적립금을 조정할까요?', '조정 적용');

      expect(await screen.findByRole('status')).toHaveTextContent('전송 전 입력 검증');
      expect(mocks.adjustAdmin).toHaveBeenCalledTimes(1);
      expect(
        window.localStorage.getItem('admin.points.unresolvedAdjustmentMemberIds.v2.admin%2F10'),
      ).toEqual(JSON.stringify({ entries: [] }));
    });

    it('상태 없는 네트워크 오류는 결과 불명으로 잠금을 유지한다', async () => {
      const user = userEvent.setup();
      mocks.adjustAdmin.mockRejectedValueOnce(new ApiError('NETWORK', 'request timed out'));
      render(<AdminPointsPage />, { wrapper: createWrapper() });

      await openAdjustmentDialog(user);
      await user.type(adjustmentField('회원 ID (필수)'), '42');
      await user.type(adjustmentField('금액 (원, 필수)'), '100');
      await user.type(adjustmentField('관리자 조정 사유 (필수)'), '테스트 조정');
      await user.click(screen.getByRole('button', { name: '조정 적용' }));
      await confirmInDialog(user, '적립금을 조정할까요?', '조정 적용');

      expect(
        await screen.findByText(/결과가 확인될 때까지 미확정 잠금을 유지합니다/),
      ).toBeInTheDocument();
      expect(
        JSON.parse(
          window.localStorage.getItem('admin.points.unresolvedAdjustmentMemberIds.v2.admin%2F10') ??
            '{}',
        ),
      ).toMatchObject({ entries: [{ memberId: '42', createdAt: expect.any(String) }] });
    });
  });

  describe('조회 입력', () => {
    it('Enter로 회원 ID 조회를 실행하고 조회 대상과 전체로 돌아가기를 표시한다', async () => {
      const user = userEvent.setup();
      render(<AdminPointsPage />, { wrapper: createWrapper() });

      const filterInput = await screen.findByLabelText('회원 ID로 조회');
      await user.type(filterInput, '42{Enter}');

      await waitFor(() =>
        expect(mocks.adminListPage).toHaveBeenLastCalledWith(
          expect.objectContaining({ memberId: '42', page: 0 }),
          expect.anything(),
        ),
      );
      expect(screen.getByText('회원 ID 42')).toBeInTheDocument();
      const resetButton = screen.getByRole('button', { name: '전체로 돌아가기' });
      await user.click(resetButton);

      await waitFor(() =>
        expect(mocks.adminListPage).toHaveBeenLastCalledWith(
          expect.objectContaining({ memberId: undefined, page: 0 }),
          expect.anything(),
        ),
      );
      expect(screen.getByRole('button', { name: '전체 내역' })).toBeInTheDocument();
      expect(screen.getByLabelText('회원 ID로 조회')).toHaveValue('');
    });

    it('빈 값으로 조회하면 요청하지 않고 입력 오류를 보여 준다', async () => {
      const user = userEvent.setup();
      render(<AdminPointsPage />, { wrapper: createWrapper() });

      await screen.findByLabelText('회원 ID로 조회');
      await user.click(screen.getByRole('button', { name: '조회' }));

      expect(await screen.findByText(/회원 ID를 입력하거나/)).toBeInTheDocument();
      expect(screen.getByLabelText('회원 ID로 조회')).toHaveAttribute('aria-invalid', 'true');
      expect(mocks.adminListPage).toHaveBeenCalledTimes(1);
    });

    it('숫자가 아닌 값이나 0은 조회하지 않고 회원 ID 형식 오류를 보여 준다', async () => {
      const user = userEvent.setup();
      render(<AdminPointsPage />, { wrapper: createWrapper() });

      const filterInput = await screen.findByLabelText('회원 ID로 조회');
      await user.type(filterInput, 'abc{Enter}');

      expect(
        await screen.findByText('회원 ID는 1 이상의 안전한 정수로 입력해 주세요.'),
      ).toBeVisible();
      expect(mocks.adminListPage).toHaveBeenCalledTimes(1);
    });
  });

  describe('금액 표시와 빈 값', () => {
    it('지급은 +₩, 차감은 -₩로 부호를 앞에 두고 텍스트 배지를 함께 보여 준다', async () => {
      mocks.adminListPage.mockResolvedValueOnce({
        content: [
          makePoint({ id: '1', amount: 3000, reason: '이벤트 지급' }),
          makePoint({ id: '2', amount: -2000, reason: '정정 차감', description: '차감 안내' }),
        ],
        page: 0,
        size: 20,
        totalElements: 2,
        totalPages: 1,
      });
      render(<AdminPointsPage />, { wrapper: createWrapper() });

      expect(await screen.findByText('+₩3,000')).toBeInTheDocument();
      expect(screen.getByText('-₩2,000')).toBeInTheDocument();
      expect(screen.getByText('지급')).toBeInTheDocument();
      expect(screen.getByText('차감')).toBeInTheDocument();
      expect(screen.getByText('차감 안내')).toBeInTheDocument();
      // 회원 표시 문구가 없는 행은 '—'로 통일하고, 주문·소멸 예정도 같은 표기를 씁니다.
      expect(screen.getAllByText('—')).toHaveLength(5);
      expect(screen.queryByText('없음')).toBeNull();
      expect(screen.queryByText('미제공')).toBeNull();
    });

    it('내역이 없으면 전체 조회 상태에 맞는 빈 상태 문구를 보여 준다', async () => {
      render(<AdminPointsPage />, { wrapper: createWrapper() });

      expect(await screen.findByText('아직 적립금 내역이 없습니다')).toBeInTheDocument();
      expect(screen.getByText(/적립금을 지급하거나 차감하면 이곳에 기록됩니다/)).toBeVisible();
    });
  });

  describe('적립금 조정 모달', () => {
    it('차감을 고르면 차감 경고를 보여 주고, 음수를 직접 입력하면 필드 오류로 막는다', async () => {
      const user = userEvent.setup();
      render(<AdminPointsPage />, { wrapper: createWrapper() });

      await openAdjustmentDialog(user);
      await user.selectOptions(adjustmentField('조정 방향 (필수)'), 'subtract');
      expect(
        within(getAdjustmentDialog()).getByText(/차감은 회원의 적립금 잔액을 줄입니다/),
      ).toBeVisible();

      await user.type(adjustmentField('금액 (원, 필수)'), '-500');
      await user.type(adjustmentField('회원 ID (필수)'), '42');
      await user.type(adjustmentField('관리자 조정 사유 (필수)'), '정정');
      const form = adjustmentField('금액 (원, 필수)').closest('form');
      if (!form) throw new Error('포인트 조정 폼을 찾을 수 없습니다.');
      fireEvent.submit(form);

      // 요약(status)과 필드 오류에 같은 문구가 나오므로 요약 쪽으로 확인합니다.
      expect(await screen.findByRole('status')).toHaveTextContent(/음수는 직접 입력하지 않습니다/);
      expect(adjustmentField('금액 (원, 필수)')).toHaveAttribute('aria-invalid', 'true');
      expect(mocks.adjustAdmin).not.toHaveBeenCalled();
    });

    it('사유가 비어 있으면 사유 필드에 오류를 표시하고 입력한 값은 그대로 둔다', async () => {
      const user = userEvent.setup();
      render(<AdminPointsPage />, { wrapper: createWrapper() });

      await openAdjustmentDialog(user);
      await user.type(adjustmentField('회원 ID (필수)'), '42');
      await user.type(adjustmentField('금액 (원, 필수)'), '100');
      const form = adjustmentField('금액 (원, 필수)').closest('form');
      if (!form) throw new Error('포인트 조정 폼을 찾을 수 없습니다.');
      fireEvent.submit(form);

      expect(await screen.findByRole('status')).toHaveTextContent(
        '관리자 전용 조정 사유를 입력해 주세요.',
      );
      expect(adjustmentField('관리자 조정 사유 (필수)')).toHaveAttribute('aria-invalid', 'true');
      expect(adjustmentField('회원 ID (필수)').value).toBe('42');
      expect(adjustmentField('금액 (원, 필수)').value).toBe('100');
    });

    it('조정 적용을 누르면 최종 확인 창이 먼저 열리고, 차감은 음수 금액과 차감 문구를 보여 준다', async () => {
      const user = userEvent.setup();
      mocks.adjustAdmin.mockResolvedValueOnce(undefined);
      render(<AdminPointsPage />, { wrapper: createWrapper() });

      await openAdjustmentDialog(user);
      await user.selectOptions(adjustmentField('조정 방향 (필수)'), 'subtract');
      await user.type(adjustmentField('회원 ID (필수)'), '42');
      await user.type(adjustmentField('금액 (원, 필수)'), '2000');
      await user.type(adjustmentField('관리자 조정 사유 (필수)'), '정정');
      await user.click(screen.getByRole('button', { name: '조정 적용' }));

      const confirm = await screen.findByRole('dialog', { name: '적립금을 조정할까요?' });
      expect(within(confirm).getByText(/-₩2,000/)).toBeVisible();
      expect(within(confirm).getByText(/차감은 회원의 적립금 잔액을 줄입니다/)).toBeVisible();
      expect(mocks.adjustAdmin).not.toHaveBeenCalled();

      await user.click(within(confirm).getByRole('button', { name: '조정 적용' }));
      await waitFor(() =>
        expect(mocks.adjustAdmin).toHaveBeenCalledWith(
          expect.objectContaining({ memberId: '42', amount: -2000, reason: '정정' }),
        ),
      );
    });

    it('서버 입력 검증으로 거부되면 모달을 닫지 않고 입력값을 유지한다', async () => {
      const user = userEvent.setup();
      mocks.adjustAdmin.mockRejectedValueOnce(new ApiError('VALIDATION', 'input validation'));
      render(<AdminPointsPage />, { wrapper: createWrapper() });

      await openAdjustmentDialog(user);
      await user.type(adjustmentField('회원 ID (필수)'), '42');
      await user.type(adjustmentField('금액 (원, 필수)'), '100');
      await user.type(adjustmentField('관리자 조정 사유 (필수)'), '테스트 조정');
      await user.click(screen.getByRole('button', { name: '조정 적용' }));
      await confirmInDialog(user, '적립금을 조정할까요?', '조정 적용');

      expect(await screen.findByRole('status')).toHaveTextContent('전송 전 입력 검증');
      expect(getAdjustmentDialog()).toBeVisible();
      expect(adjustmentField('회원 ID (필수)').value).toBe('42');
      expect(adjustmentField('금액 (원, 필수)').value).toBe('100');
      expect(adjustmentField('관리자 조정 사유 (필수)').value).toBe('테스트 조정');
    });
  });
});
