import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { AnchorHTMLAttributes } from 'react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AccountRecoveryPage } from './account-recovery-page';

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
  useMemberSession: () => ({ setMember: vi.fn() }),
}));

describe('계정 복구 데모 화면', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('이메일 찾기는 입력값을 지우고 계정 존재 여부나 주소를 공개하지 않습니다', async () => {
    const user = userEvent.setup();
    render(<AccountRecoveryPage mode="email" />);

    // 이메일 찾기는 이름만 받습니다. 휴대폰 입력란은 없습니다.
    expect(screen.queryByRole('textbox', { name: '휴대폰 번호' })).not.toBeInTheDocument();
    await user.type(screen.getByRole('textbox', { name: '이름' }), '홍길동');
    await user.click(screen.getByRole('button', { name: '이메일 찾기' }));

    expect(await screen.findByText('요청 내용을 확인했습니다.')).toBeInTheDocument();
    expect(
      screen.getByText(/계정 존재 여부나 이메일 주소를 안내하지 않습니다/),
    ).toBeInTheDocument();
    expect(screen.queryByText('홍길동')).not.toBeInTheDocument();
    expect(window.localStorage.length).toBe(0);
  });

  it('비밀번호 재설정 화면은 완료 후 입력값을 비우고 실제 변경이 없음을 표시합니다', async () => {
    const user = userEvent.setup();
    render(<AccountRecoveryPage mode="password" />);

    await user.type(screen.getByRole('textbox', { name: '이름' }), '홍길동');
    await user.type(screen.getByRole('textbox', { name: '이메일' }), 'person@example.com');
    await user.click(screen.getByRole('button', { name: '비밀번호 찾기' }));
    await user.click(screen.getByRole('button', { name: '데모 재설정 화면 보기' }));
    const passwordField = screen.getByLabelText('새 비밀번호');
    const confirmationField = screen.getByLabelText('새 비밀번호 확인');
    await user.type(passwordField, 'password123');
    await user.type(confirmationField, 'password123');
    await user.click(screen.getByRole('button', { name: '데모 완료' }));

    expect(await screen.findByText('데모 흐름이 완료되었습니다.')).toBeInTheDocument();
    expect(
      screen.getByText('실제 비밀번호는 변경되지 않았습니다. 기존 계정 정보를 계속 사용해 주세요.'),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText('새 비밀번호')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('새 비밀번호 확인')).not.toBeInTheDocument();
    expect(window.localStorage.length).toBe(0);
  });

  it('빠른 중복 제출에도 결과는 같은 일반 응답으로 끝납니다', async () => {
    const user = userEvent.setup();
    render(<AccountRecoveryPage mode="email" />);
    await user.type(screen.getByRole('textbox', { name: '이름' }), '이름');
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

    await user.type(screen.getByRole('textbox', { name: '이름' }), '홍길동');
    await user.click(screen.getByRole('button', { name: '비밀번호 찾기' }));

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
});
