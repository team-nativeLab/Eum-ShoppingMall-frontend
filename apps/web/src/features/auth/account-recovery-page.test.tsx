import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { AnchorHTMLAttributes } from 'react';
import userEvent from '@testing-library/user-event';
import { ApiError } from '@eum/api/errors';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getMemberAuth } from '@/lib/member-auth';
import { AccountRecoveryPage } from './account-recovery-page';

const authModeMock = vi.hoisted(() => ({ mode: 'mock' as 'mock' | 'real' }));
const recoveryAuthMock = vi.hoisted(() => ({
  findEmail: vi.fn(),
  requestPasswordReset: vi.fn(),
  confirmPasswordReset: vi.fn(),
}));
const setMemberMock = vi.hoisted(() => vi.fn());

vi.mock('next/link', () => ({
  default: ({
    children,
    href,
    ...props
  }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

vi.mock('./member-session', () => ({
  useMemberSession: () => ({ setMember: setMemberMock }),
}));
vi.mock('@/lib/member-auth', () => ({ getMemberAuth: vi.fn() }));
vi.mock('@/lib/auth-api-config', () => ({
  getWebAuthApiConfig: () => ({
    mode: authModeMock.mode,
    baseUrl: 'https://api.example.test',
    mockLatencyMs: 0,
    mockScenario: 'normal',
    isProduction: false,
    isMockAllowedInProduction: false,
  }),
}));

describe('회원 계정 복구', () => {
  beforeEach(() => {
    authModeMock.mode = 'real';
    vi.clearAllMocks();
    vi.mocked(getMemberAuth).mockResolvedValue(recoveryAuthMock as never);
    window.localStorage.clear();
  });

  it('이메일 찾기는 회원 API를 호출하고 계정 존재 여부나 주소를 공개하지 않습니다', async () => {
    recoveryAuthMock.findEmail.mockResolvedValue(undefined);
    const user = userEvent.setup();
    render(<AccountRecoveryPage mode="email" />);

    await user.type(screen.getByRole('textbox', { name: '이름' }), '홍길동');
    await user.type(screen.getByRole('textbox', { name: '휴대폰 번호' }), '010-1234-5678');
    await user.click(screen.getByRole('button', { name: '이메일 찾기' }));

    expect(await screen.findByText('요청 내용을 확인했습니다.')).toBeInTheDocument();
    expect(
      screen.getByText(/계정 존재 여부나 이메일 주소를 안내하지 않습니다/),
    ).toBeInTheDocument();
    expect(recoveryAuthMock.findEmail).toHaveBeenCalledWith({
      name: '홍길동',
      phone: '010-1234-5678',
    });
    expect(screen.queryByRole('textbox', { name: '휴대폰 번호' })).not.toBeInTheDocument();
    expect(screen.queryByText('홍길동')).not.toBeInTheDocument();
    expect(window.localStorage.length).toBe(0);
  });

  it('이메일 찾기는 필수 입력이 없으면 제출하지 않고 오류와 포커스를 제공합니다', async () => {
    const user = userEvent.setup();
    render(<AccountRecoveryPage mode="email" />);

    await user.click(screen.getByRole('button', { name: '이메일 찾기' }));

    const nameField = screen.getByRole('textbox', { name: '이름' });
    expect(nameField).toHaveAttribute('aria-invalid', 'true');
    expect(
      document.getElementById(nameField.getAttribute('aria-describedby') ?? ''),
    ).toHaveTextContent('이름을 입력해 주세요.');
    await waitFor(() => expect(nameField).toHaveFocus());
    expect(screen.queryByText('요청 내용을 확인했습니다.')).not.toBeInTheDocument();
  });

  it('실회원 이메일 찾기는 이름과 휴대폰으로 요청하고 결과·알림톡 설정을 안전하게 안내합니다', async () => {
    authModeMock.mode = 'real';
    recoveryAuthMock.findEmail.mockResolvedValue(undefined);
    const user = userEvent.setup();
    render(<AccountRecoveryPage mode="email" />);

    await user.type(screen.getByRole('textbox', { name: '이름' }), '홍길동');
    await user.type(screen.getByRole('textbox', { name: '휴대폰 번호' }), '010-1234-5678');
    await user.click(screen.getByRole('button', { name: '이메일 찾기' }));

    expect(await screen.findByText('요청 내용을 확인했습니다.')).toBeInTheDocument();
    expect(
      screen.getByText(/계정 존재 여부나 이메일 주소를 안내하지 않습니다/),
    ).toBeInTheDocument();
    expect(screen.getByText(/알림톡 발송 설정이 완료된 경우/)).toBeInTheDocument();
    expect(recoveryAuthMock.findEmail).toHaveBeenCalledWith({
      name: '홍길동',
      phone: '010-1234-5678',
    });
    expect(screen.queryByRole('textbox', { name: '이름' })).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: '휴대폰 번호' })).not.toBeInTheDocument();
  });

  it('실회원 이메일 찾기는 하이픈 없는 휴대폰 번호도 허용합니다', async () => {
    authModeMock.mode = 'real';
    recoveryAuthMock.findEmail.mockResolvedValue(undefined);
    const user = userEvent.setup();
    render(<AccountRecoveryPage mode="email" />);

    await user.type(screen.getByRole('textbox', { name: '이름' }), '홍길동');
    await user.type(screen.getByRole('textbox', { name: '휴대폰 번호' }), '01012345678');
    await user.click(screen.getByRole('button', { name: '이메일 찾기' }));

    expect(await screen.findByText('요청 내용을 확인했습니다.')).toBeInTheDocument();
    expect(recoveryAuthMock.findEmail).toHaveBeenCalledWith({
      name: '홍길동',
      phone: '01012345678',
    });
  });

  it.each(['010--1234-5678', '010-12-34-5678', '-01012345678', '01012345678-'])(
    '실회원 이메일 찾기는 잘못된 하이픈 형식 %s 를 제출 전에 막습니다',
    async (invalidPhone) => {
      authModeMock.mode = 'real';
      const user = userEvent.setup();
      render(<AccountRecoveryPage mode="email" />);

      await user.type(screen.getByRole('textbox', { name: '이름' }), '홍길동');
      await user.type(screen.getByRole('textbox', { name: '휴대폰 번호' }), invalidPhone);
      await user.click(screen.getByRole('button', { name: '이메일 찾기' }));

      const phoneField = screen.getByRole('textbox', { name: '휴대폰 번호' });
      expect(phoneField).toHaveAttribute('aria-invalid', 'true');
      expect(
        document.getElementById(phoneField.getAttribute('aria-describedby') ?? ''),
      ).toHaveTextContent('휴대폰 번호를 확인해 주세요.');
      await waitFor(() => expect(phoneField).toHaveFocus());
      expect(recoveryAuthMock.findEmail).not.toHaveBeenCalled();
      expect(screen.queryByText('요청 내용을 확인했습니다.')).not.toBeInTheDocument();
    },
  );

  it('비밀번호 재설정은 서버 인증번호 확인 후 세션을 정리하고 완료 상태를 표시합니다', async () => {
    recoveryAuthMock.requestPasswordReset.mockResolvedValue(undefined);
    recoveryAuthMock.confirmPasswordReset.mockResolvedValue(undefined);
    const user = userEvent.setup();
    render(<AccountRecoveryPage mode="password" />);

    await user.type(screen.getByRole('textbox', { name: '이메일' }), 'person@example.com');
    await user.click(screen.getByRole('button', { name: '인증번호 받기' }));
    await user.click(await screen.findByRole('button', { name: '인증번호 입력' }));
    await user.type(screen.getByRole('textbox', { name: '인증번호' }), 'A1b2C3');
    const passwordField = screen.getByLabelText('새 비밀번호');
    const confirmationField = screen.getByLabelText('새 비밀번호 확인');
    await user.type(passwordField, 'password123');
    await user.type(confirmationField, 'password123');
    await user.click(screen.getByRole('button', { name: '비밀번호 재설정' }));

    expect(await screen.findByText('비밀번호를 재설정했습니다.')).toBeInTheDocument();
    expect(recoveryAuthMock.requestPasswordReset).toHaveBeenCalledWith({
      email: 'person@example.com',
    });
    expect(recoveryAuthMock.confirmPasswordReset).toHaveBeenCalledWith({
      email: 'person@example.com',
      code: 'A1b2C3',
      newPassword: 'password123',
    });
    expect(setMemberMock).toHaveBeenCalledWith(null);
    expect(screen.queryByLabelText('새 비밀번호')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('새 비밀번호 확인')).not.toBeInTheDocument();
  });

  it('빠른 중복 제출에도 결과는 같은 일반 응답으로 끝납니다', async () => {
    recoveryAuthMock.findEmail.mockResolvedValue(undefined);
    const user = userEvent.setup();
    render(<AccountRecoveryPage mode="email" />);
    await user.type(screen.getByRole('textbox', { name: '이름' }), '이름');
    await user.type(screen.getByRole('textbox', { name: '휴대폰 번호' }), '010-1234-5678');
    const form = screen.getByRole('button', { name: '이메일 찾기' }).closest('form');
    expect(form).not.toBeNull();
    fireEvent.submit(form!);
    fireEvent.submit(form!);
    expect(await screen.findByText('요청 내용을 확인했습니다.')).toBeInTheDocument();
    expect(screen.queryByLabelText('이름')).not.toBeInTheDocument();
  });

  it('필드 오류를 입력에 연결하고 첫 오류 입력에 포커스를 둡니다', async () => {
    const user = userEvent.setup();
    render(<AccountRecoveryPage mode="email" rawRedirect="/mypage/claims/clm-001" />);

    await user.click(screen.getByRole('button', { name: '이메일 찾기' }));

    const nameField = screen.getByRole('textbox', { name: '이름' });
    expect(nameField).toHaveAttribute('aria-invalid', 'true');
    expect(
      document.getElementById(nameField.getAttribute('aria-describedby') ?? ''),
    ).toHaveTextContent('이름을 입력해 주세요.');
    await waitFor(() => expect(nameField).toHaveFocus());
    expect(screen.queryByRole('textbox', { name: '이메일' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: '로그인으로' })).toHaveAttribute(
      'href',
      '/login?redirect=%2Fmypage%2Fclaims%2Fclm-001',
    );
  });

  it('비밀번호 찾기의 이메일 입력은 이메일 전용 필드로 오류를 연결하고 포커스를 받습니다', async () => {
    const user = userEvent.setup();
    render(<AccountRecoveryPage mode="password" />);

    await user.click(screen.getByRole('button', { name: '인증번호 받기' }));

    const emailField = screen.getByRole('textbox', { name: '이메일' });
    expect(emailField).toHaveAttribute('type', 'email');
    expect(emailField).toHaveAttribute('autocomplete', 'email');
    expect(emailField).toHaveAttribute('aria-invalid', 'true');
    expect(
      document.getElementById(emailField.getAttribute('aria-describedby') ?? ''),
    ).toHaveTextContent('이메일을 입력해 주세요.');
    await waitFor(() => expect(emailField).toHaveFocus());
  });

  it('복구 링크의 외부 redirect는 내부 루트로 정리합니다', () => {
    render(<AccountRecoveryPage mode="password" rawRedirect="https://attacker.example" />);

    expect(screen.getByRole('link', { name: '로그인으로' })).toHaveAttribute(
      'href',
      '/login?redirect=%2F',
    );
    expect(screen.getByRole('link', { name: '이메일 찾기' })).toHaveAttribute(
      'href',
      '/account/find-email?redirect=%2F',
    );
  });

  it('실회원 모드에서는 reset 요청 중 중복 제출을 막고 CAPTCHA_REQUIRED 안내를 표시합니다', async () => {
    authModeMock.mode = 'real';
    recoveryAuthMock.requestPasswordReset.mockImplementation(
      () =>
        new Promise((_, reject) =>
          setTimeout(
            () =>
              reject(
                new ApiError('HTTP', 'blocked', { status: 400, serverCode: 'CAPTCHA_REQUIRED' }),
              ),
            10,
          ),
        ),
    );
    const user = userEvent.setup();
    render(<AccountRecoveryPage mode="password" />);

    await user.type(screen.getByRole('textbox', { name: '이메일' }), 'member@example.test');
    const form = screen.getByRole('button', { name: '인증번호 받기' }).closest('form');
    fireEvent.submit(form!);
    fireEvent.submit(form!);
    expect(await screen.findByRole('button', { name: '요청 중…' })).toBeDisabled();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      '추가 자동화 방지 확인이 필요합니다',
    );
    expect(recoveryAuthMock.requestPasswordReset).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('textbox', { name: '이메일' })).toHaveValue('member@example.test');
  });

  it('실회원 모드 reset 성공은 session을 정리하고 완료 화면으로 이동합니다', async () => {
    authModeMock.mode = 'real';
    recoveryAuthMock.requestPasswordReset.mockResolvedValue(undefined);
    recoveryAuthMock.confirmPasswordReset.mockResolvedValue(undefined);
    const user = userEvent.setup();
    render(<AccountRecoveryPage mode="password" />);

    await user.type(screen.getByRole('textbox', { name: '이메일' }), 'member@example.test');
    await user.click(screen.getByRole('button', { name: '인증번호 받기' }));
    await user.click(await screen.findByRole('button', { name: '인증번호 입력' }));
    await user.type(screen.getByRole('textbox', { name: '인증번호' }), 'A1b2C3');
    await user.type(screen.getByLabelText('새 비밀번호'), 'new-pass-123');
    await user.type(screen.getByLabelText('새 비밀번호 확인'), 'new-pass-123');
    await user.click(screen.getByRole('button', { name: '비밀번호 재설정' }));

    expect(await screen.findByText('비밀번호를 재설정했습니다.')).toBeInTheDocument();
    expect(recoveryAuthMock.confirmPasswordReset).toHaveBeenCalledWith({
      email: 'member@example.test',
      code: 'A1b2C3',
      newPassword: 'new-pass-123',
    });
    expect(setMemberMock).toHaveBeenCalledWith(null);
    expect(screen.queryByLabelText('새 비밀번호')).not.toBeInTheDocument();
  });

  it('잘못된 인증번호 응답은 세션을 유지하고 재시도를 허용합니다', async () => {
    authModeMock.mode = 'real';
    recoveryAuthMock.requestPasswordReset.mockResolvedValue(undefined);
    recoveryAuthMock.confirmPasswordReset.mockRejectedValue(
      new ApiError('HTTP', 'invalid', { status: 400, serverCode: 'INVALID_OR_EXPIRED_CODE' }),
    );
    const user = userEvent.setup();
    render(<AccountRecoveryPage mode="password" />);

    await user.type(screen.getByRole('textbox', { name: '이메일' }), 'member@example.test');
    await user.click(screen.getByRole('button', { name: '인증번호 받기' }));
    await user.click(await screen.findByRole('button', { name: '인증번호 입력' }));
    await user.type(screen.getByRole('textbox', { name: '인증번호' }), 'A1b2C3');
    await user.type(screen.getByLabelText('새 비밀번호'), 'new-pass-123');
    await user.type(screen.getByLabelText('새 비밀번호 확인'), 'new-pass-123');
    await user.click(screen.getByRole('button', { name: '비밀번호 재설정' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('요청을 처리하지 못했습니다.');
    expect(setMemberMock).not.toHaveBeenCalled();
    expect(screen.getByRole('textbox', { name: '인증번호' })).toHaveValue('A1b2C3');
  });
});
