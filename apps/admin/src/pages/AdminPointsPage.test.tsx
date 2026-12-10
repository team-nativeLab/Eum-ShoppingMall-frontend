import { ApiError } from '@eum/api/errors';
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

describe('AdminPointsPage 재요청 안전 안내', () => {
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

  it('응답이 불명확하면 재조정하지 않고 원장 확인, 브라우저 범위를 안내한다', async () => {
    render(<AdminPointsPage />, { wrapper: createWrapper() });

    expect(await screen.findByText(/요청 응답이 끊기거나 결과가 불명확하면/)).toBeInTheDocument();
    expect(
      screen.getByText(/다른 기기나 브라우저에서도 같은 회원을 조정하지 마세요/),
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

      const openButton = await screen.findByRole('button', { name: '적립금 조정' });
      await waitFor(() => expect(openButton).toBeEnabled());
      await user.click(openButton);
      await user.type(screen.getByLabelText('회원 ID'), '42');
      await user.type(screen.getByLabelText(/금액/), '100');
      await user.type(screen.getByLabelText('관리자 조정 사유'), '테스트 조정');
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
    { field: '회원 ID', value: '9007199254740992' },
    { field: '금액', value: '1000000001' },
  ])(
    '$field가 API 범위를 벗어나면 전송 전에 요청과 잠금을 만들지 않는다',
    async ({ field, value }) => {
      const user = userEvent.setup();
      render(<AdminPointsPage />, { wrapper: createWrapper() });

      await user.click(await screen.findByRole('button', { name: '적립금 조정' }));
      const memberIdInput = screen.getByLabelText('회원 ID');
      const amountInput = screen.getByLabelText(/금액/);
      fireEvent.change(memberIdInput, { target: { value: field === '회원 ID' ? value : '42' } });
      fireEvent.change(amountInput, {
        target: { value: field === '금액' ? value : '100' },
      });
      await user.type(screen.getByLabelText('관리자 조정 사유'), '테스트 조정');
      const form = amountInput.closest('form');
      if (!form) throw new Error('포인트 조정 폼을 찾을 수 없습니다.');
      fireEvent.submit(form);

      expect(await screen.findByRole('status')).toHaveTextContent(
        field === '회원 ID' ? '안전한 정수' : '10억 원까지',
      );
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

    await user.click(await screen.findByRole('button', { name: '적립금 조정' }));
    await user.type(screen.getByLabelText('회원 ID'), '42');
    await user.type(screen.getByLabelText(/금액/), '100');
    await user.type(screen.getByLabelText('관리자 조정 사유'), '테스트 조정');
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

    await user.click(await screen.findByRole('button', { name: '적립금 조정' }));
    await user.type(screen.getByLabelText('회원 ID'), '42');
    await user.type(screen.getByLabelText(/금액/), '100');
    await user.type(screen.getByLabelText('관리자 조정 사유'), '테스트 조정');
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
