import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { acceptedOrderNoticeStorageKey } from '@/features/checkout/accepted-order-notice';
import { orderRetryStorageKey } from '@/features/checkout/order-idempotency-storage';
import { WithdrawalPage } from './withdrawal-page';

const sessionMock = vi.hoisted(() => ({
  member: { id: 'member-a' } as { id: string } | null,
  status: 'ready',
  refreshMember: vi.fn(),
  clearMember: vi.fn(),
}));
const routerMock = vi.hoisted(() => ({ replace: vi.fn() }));

vi.mock('@/features/auth/member-session', () => ({ useMemberSession: () => sessionMock }));
vi.mock('next/navigation', () => ({ useRouter: () => routerMock }));
vi.mock('./mypage-shell', () => ({
  MyPageShell: ({ children }: { children: React.ReactNode }) => <main>{children}</main>,
}));

beforeEach(() => {
  sessionMock.member = { id: 'member-a' };
  sessionMock.status = 'ready';
  sessionMock.clearMember.mockReset().mockResolvedValue(undefined);
  sessionMock.refreshMember.mockReset();
  routerMock.replace.mockReset();
});

describe('회원 탈퇴 화면', () => {
  it('세션이 없으면 신청 폼 대신 로그인 경로를 안내합니다', () => {
    sessionMock.member = null;
    render(<WithdrawalPage />);

    expect(screen.getByText('로그인 후 회원 탈퇴 안내를 확인할 수 있습니다.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '로그인' })).toHaveAttribute(
      'href',
      '/login?redirect=%2Fmypage%2Fwithdrawal',
    );
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
  });

  it('탈퇴 API 미지원 상태에서는 사유만 확인하고 세션을 유지합니다', async () => {
    const user = userEvent.setup();
    render(<WithdrawalPage />);

    await user.click(screen.getByRole('radio', { name: '서비스 이용이 불편함' }));
    await user.click(screen.getByRole('button', { name: '다음' }));
    expect(
      screen.getByText(/계정 탈퇴 기능은 현재 서버에서 제공하지 않습니다/),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '탈퇴 기능 준비 중' })).toBeDisabled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(sessionMock.clearMember).not.toHaveBeenCalled();
    expect(routerMock.replace).not.toHaveBeenCalled();
  });

  it('탈퇴 API 미지원 상태에서 주문 표식과 주문 알림을 유지합니다', async () => {
    const user = userEvent.setup();
    const attemptedAt = '2026-12-01T10:00:00.000Z';
    const unknownRecord = { memberId: 'member-a', state: 'unknown', attemptedAt, inFlight: false };
    window.localStorage.setItem(orderRetryStorageKey('member-a'), JSON.stringify(unknownRecord));
    window.localStorage.setItem(
      acceptedOrderNoticeStorageKey('member-a'),
      JSON.stringify({
        kind: 'accepted',
        memberId: 'member-a',
        orderNo: 'EUM-A-1',
        createdAt: attemptedAt,
      }),
    );
    render(<WithdrawalPage />);

    await user.click(screen.getByRole('radio', { name: '서비스 이용이 불편함' }));
    await user.click(screen.getByRole('button', { name: '다음' }));
    expect(screen.getByRole('button', { name: '탈퇴 기능 준비 중' })).toBeDisabled();
    expect(
      JSON.parse(window.localStorage.getItem(orderRetryStorageKey('member-a')) ?? 'null'),
    ).toEqual(unknownRecord);
    expect(
      JSON.parse(window.localStorage.getItem(acceptedOrderNoticeStorageKey('member-a')) ?? 'null'),
    ).toMatchObject({ kind: 'accepted', orderNo: 'EUM-A-1' });
    expect(sessionMock.clearMember).not.toHaveBeenCalled();
    expect(routerMock.replace).not.toHaveBeenCalled();
  });

  it('회원 조회 실패에서는 다시 시도를 제공합니다', () => {
    sessionMock.status = 'error';
    sessionMock.member = null;
    render(<WithdrawalPage />);

    fireEvent.click(screen.getByRole('button', { name: '다시 시도' }));
    expect(sessionMock.refreshMember).toHaveBeenCalledOnce();
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
  });
});
