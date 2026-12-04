import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { SocialSignupForm } from './social-signup-form';

describe('SocialSignupForm', () => {
  it('requires direct name input and each consent, without a phone field', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(
      <SocialSignupForm
        provider="kakao"
        email="new@example.test"
        isSubmitting={false}
        onSubmit={onSubmit}
      />,
    );

    expect(screen.getByRole('textbox', { name: '이름' })).toHaveValue('');
    expect(screen.queryByRole('textbox', { name: '휴대전화 (선택)' })).not.toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: '[필수] 이용약관 동의' })).not.toBeChecked();
    expect(
      screen.getByRole('checkbox', { name: '[필수] 개인정보 수집·이용 동의' }),
    ).not.toBeChecked();
    expect(
      screen.getByRole('checkbox', { name: '[선택] 마케팅 정보 수신 동의' }),
    ).not.toBeChecked();
    for (const linkName of [
      '이용약관 보기 (새 탭에서 열림)',
      '개인정보 수집·이용 안내 보기 (새 탭에서 열림)',
    ]) {
      const link = screen.getByRole('link', { name: linkName });
      expect(link).toHaveAttribute('target', '_blank');
      expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    }

    await user.click(screen.getByRole('button', { name: '가입 완료' }));
    expect(screen.getByText('이름을 입력해 주세요.')).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();

    await user.type(screen.getByRole('textbox', { name: '이름' }), '홍길동');
    await user.click(screen.getByRole('checkbox', { name: '[필수] 이용약관 동의' }));
    await user.click(screen.getByRole('button', { name: '가입 완료' }));
    expect(screen.getByRole('alert')).toHaveTextContent('필수 약관과 개인정보 수집·이용에 동의');
    expect(onSubmit).not.toHaveBeenCalled();

    await user.click(screen.getByRole('checkbox', { name: '[필수] 개인정보 수집·이용 동의' }));
    await user.click(screen.getByRole('button', { name: '가입 완료' }));
    expect(onSubmit).toHaveBeenCalledWith('홍길동', false);
  });

  it('submits name and marketing choice only and reflects submitting/error states', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    const firstView = render(
      <SocialSignupForm
        provider="google"
        email="new@example.test"
        isSubmitting
        error="가입에 실패했습니다."
        onSubmit={onSubmit}
      />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('가입에 실패했습니다.');
    expect(screen.getByRole('button', { name: '가입 중…' })).toBeDisabled();
    firstView.unmount();

    const view = render(
      <SocialSignupForm
        provider="google"
        email="new@example.test"
        isSubmitting={false}
        onSubmit={onSubmit}
      />,
    );
    await user.type(screen.getByRole('textbox', { name: '이름' }), '김테스트');
    await user.click(screen.getByRole('checkbox', { name: '[필수] 이용약관 동의' }));
    await user.click(screen.getByRole('checkbox', { name: '[필수] 개인정보 수집·이용 동의' }));
    fireEvent.submit(view.container.querySelector('form')!);
    expect(onSubmit).toHaveBeenCalledWith('김테스트', false);
  });

  it('uses the provider profile name as the editable initial value', () => {
    const onSubmit = vi.fn();
    render(
      <SocialSignupForm
        provider="google"
        email="new@example.test"
        initialName="Google 이름"
        isSubmitting={false}
        onSubmit={onSubmit}
      />,
    );

    expect(screen.getByRole('textbox', { name: '이름' })).toHaveValue('Google 이름');
  });

  it('limits names to 50 characters and reports an overlong value on the name field', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(
      <SocialSignupForm
        provider="google"
        email="new@example.test"
        isSubmitting={false}
        onSubmit={onSubmit}
      />,
    );

    const nameInput = screen.getByRole('textbox', { name: '이름' });
    expect(nameInput).toHaveAttribute('maxLength', '50');
    fireEvent.change(nameInput, { target: { value: '가'.repeat(51) } });
    await user.click(screen.getByRole('checkbox', { name: '[필수] 이용약관 동의' }));
    await user.click(screen.getByRole('checkbox', { name: '[필수] 개인정보 수집·이용 동의' }));
    await user.click(screen.getByRole('button', { name: '가입 완료' }));

    expect(nameInput).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText('이름은 50자 이하로 입력해 주세요.')).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();

    fireEvent.change(nameInput, { target: { value: '가'.repeat(50) } });
    await user.click(screen.getByRole('button', { name: '가입 완료' }));
    expect(onSubmit).toHaveBeenCalledWith('가'.repeat(50), false);
  });
});
