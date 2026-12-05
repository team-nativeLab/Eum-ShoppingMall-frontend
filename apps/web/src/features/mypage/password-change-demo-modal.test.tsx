import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ApiError } from '@eum/api/errors';
import { getMemberAuth } from '@/lib/member-auth';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PasswordChangeDemoModal } from './password-change-demo-modal';

const changePasswordMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/member-auth', () => ({ getMemberAuth: vi.fn() }));

beforeEach(() => {
  vi.clearAllMocks();
  changePasswordMock.mockResolvedValue(undefined);
  vi.mocked(getMemberAuth).mockResolvedValue({ changePassword: changePasswordMock } as never);
});

function getInputErrorTextId(input: HTMLElement) {
  return input.getAttribute('aria-describedby')?.split(' ') ?? [];
}

describe('비밀번호 변경 모달 오류 연결', () => {
  it('짧은 새 비밀번호 오류를 새 비밀번호 입력에 연결합니다', async () => {
    const user = userEvent.setup();
    render(<PasswordChangeDemoModal isOpen onClose={vi.fn()} />);

    const dialog = screen.getByRole('dialog', { name: '비밀번호 변경' });
    await user.type(within(dialog).getByLabelText('현재 비밀번호'), 'current-pass');
    const newPassword = within(dialog).getByLabelText('새 비밀번호');
    const confirmation = within(dialog).getByLabelText('새 비밀번호 확인');
    await user.type(newPassword, 'short');
    await user.type(confirmation, 'short');
    await user.click(within(dialog).getByRole('button', { name: '비밀번호 변경' }));

    const error = within(dialog).getByText(
      '새 비밀번호는 공백 없이 영문·숫자·기호로 8~64자 입력해 주세요.',
    );
    expect(newPassword).toHaveAttribute('aria-invalid', 'true');
    expect(getInputErrorTextId(newPassword)).toContain(error.id);
    expect(confirmation).not.toHaveAttribute('aria-invalid', 'true');
  });

  it('불일치 오류를 비밀번호 확인 입력에 연결합니다', async () => {
    const user = userEvent.setup();
    render(<PasswordChangeDemoModal isOpen onClose={vi.fn()} />);

    const dialog = screen.getByRole('dialog', { name: '비밀번호 변경' });
    await user.type(within(dialog).getByLabelText('현재 비밀번호'), 'current-pass');
    const newPassword = within(dialog).getByLabelText('새 비밀번호');
    const confirmation = within(dialog).getByLabelText('새 비밀번호 확인');
    await user.type(newPassword, 'password-1');
    await user.type(confirmation, 'password-2');
    await user.click(within(dialog).getByRole('button', { name: '비밀번호 변경' }));

    const error = within(dialog).getByText('새 비밀번호와 확인 내용이 일치하지 않습니다.');
    expect(newPassword).not.toHaveAttribute('aria-invalid', 'true');
    expect(confirmation).toHaveAttribute('aria-invalid', 'true');
    expect(getInputErrorTextId(confirmation)).toContain(error.id);
  });

  it('실회원 변경 중 중복 제출을 막고 성공하면 비밀번호 입력을 지웁니다', async () => {
    let resolveRequest!: () => void;
    changePasswordMock.mockImplementation(
      () => new Promise<void>((resolve) => (resolveRequest = resolve)),
    );
    const user = userEvent.setup();
    render(<PasswordChangeDemoModal isOpen onClose={vi.fn()} />);
    const dialog = screen.getByRole('dialog', { name: '비밀번호 변경' });
    await user.type(within(dialog).getByLabelText('현재 비밀번호'), 'current-pass');
    await user.type(within(dialog).getByLabelText('새 비밀번호'), 'new-pass-123');
    await user.type(within(dialog).getByLabelText('새 비밀번호 확인'), 'new-pass-123');
    const button = within(dialog).getByRole('button', { name: '비밀번호 변경' });
    await user.click(button);
    await user.click(button);

    expect(within(dialog).getByRole('button', { name: '변경 중…' })).toBeDisabled();
    expect(changePasswordMock).toHaveBeenCalledTimes(1);
    expect(changePasswordMock).toHaveBeenCalledWith({
      currentPassword: 'current-pass',
      newPassword: 'new-pass-123',
    });
    resolveRequest();
    expect(await within(dialog).findByRole('status')).toHaveTextContent('비밀번호를 변경했습니다.');
    expect(within(dialog).queryByLabelText('현재 비밀번호')).not.toBeInTheDocument();
  });

  it('CAPTCHA_REQUIRED는 사용자 안내를 표시하고 실패 입력을 보존합니다', async () => {
    changePasswordMock.mockRejectedValue(
      new ApiError('HTTP', 'captcha', { status: 400, serverCode: 'CAPTCHA_REQUIRED' }),
    );
    const user = userEvent.setup();
    render(<PasswordChangeDemoModal isOpen onClose={vi.fn()} />);
    const dialog = screen.getByRole('dialog', { name: '비밀번호 변경' });
    await user.type(within(dialog).getByLabelText('현재 비밀번호'), 'current-pass');
    await user.type(within(dialog).getByLabelText('새 비밀번호'), 'new-pass-123');
    await user.type(within(dialog).getByLabelText('새 비밀번호 확인'), 'new-pass-123');
    await user.click(within(dialog).getByRole('button', { name: '비밀번호 변경' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      '추가 자동화 방지 확인이 필요합니다',
    );
    expect(within(dialog).getByLabelText('현재 비밀번호')).toHaveValue('current-pass');
    expect(within(dialog).getByLabelText('새 비밀번호')).toHaveValue('new-pass-123');
  });
});
