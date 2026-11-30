import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SignupPageView } from './signup-page';

const authMock = vi.hoisted(() => ({ isEmailAvailable: vi.fn(), signup: vi.fn() }));
const apiModeMock = vi.hoisted(() => ({ mode: 'mock' as 'mock' | 'real' }));

vi.mock('@/lib/member-auth', () => ({
  getMemberAuth: vi.fn().mockResolvedValue(authMock),
}));
vi.mock('@/lib/api-config', () => ({
  getWebApiConfig: () => ({
    mode: apiModeMock.mode,
    baseUrl: '',
    mockLatencyMs: 0,
    mockScenario: 'normal',
    isProduction: false,
    isMockAllowedInProduction: false,
  }),
}));
vi.mock('./member-session', () => ({ useMemberSession: () => ({ setMember: vi.fn() }) }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn() }) }));

type User = ReturnType<typeof userEvent.setup>;

const DUPLICATE_EMAIL_MESSAGE = '이미 사용 중인 이메일입니다. 다른 이메일을 입력해 주세요.';
const REAL_MODE_NOTICE = '전화 인증 API가 준비되기 전까지 실서비스 회원가입을 이용할 수 없습니다.';

/** 1단계 입력: 인증 번호 받기(중복 확인 포함) → 인증번호 입력 → 인증 확인까지 마칩니다. 다음 버튼은 누르지 않습니다. */
async function verifyEmailStep(user: User, emailValue = 'member@example.com') {
  await user.type(screen.getByRole('textbox', { name: '이메일' }), emailValue);
  await user.click(screen.getByRole('button', { name: '인증 번호 받기' }));
  await screen.findByText('사용 가능한 이메일입니다.', { selector: '[role="status"]' });
  const issuedMessage = await screen.findByText(/목 이메일 인증번호 \d{6}/);
  const issuedCode = issuedMessage.textContent?.match(/목 이메일 인증번호 (\d{6})/)?.[1] ?? '';
  await user.type(screen.getByRole('textbox', { name: '이메일 인증번호' }), issuedCode);
  await user.click(screen.getByRole('button', { name: '인증 확인' }));
}

/** 1단계를 통과해 2단계 제목이 보일 때까지 진행합니다. */
async function passEmailStep(user: User, emailValue = 'member@example.com') {
  await verifyEmailStep(user, emailValue);
  await user.click(screen.getByRole('button', { name: '다음' }));
  await screen.findByRole('heading', { level: 2, name: '비밀번호와 이름 입력' });
}

/** 2단계 입력값을 채우고 3단계 제목이 보일 때까지 진행합니다. */
async function passPasswordStep(user: User) {
  await user.type(screen.getByPlaceholderText('비밀번호를 입력해 주세요'), 'password123');
  await user.type(screen.getByPlaceholderText('비밀번호를 한 번 더 입력해 주세요'), 'password123');
  await user.type(screen.getByLabelText(/^이름/), '테스트 회원');
  await user.click(screen.getByRole('button', { name: '다음' }));
  await screen.findByRole('heading', { level: 2, name: '휴대폰 번호 입력' });
}

/** 3단계 휴대폰 번호를 입력하고 4단계 제목이 보일 때까지 진행합니다. 인증은 기본으로 생략합니다. */
async function passPhoneStep(user: User) {
  await user.type(screen.getByLabelText(/^휴대폰 번호/), '01012345678');
  await user.click(screen.getByRole('button', { name: '다음' }));
  await screen.findByRole('heading', { level: 2, name: '약관 동의와 가입' });
}

async function acceptRequiredTerms(user: User) {
  await user.click(screen.getByRole('checkbox', { name: '[필수] 이용약관 동의' }));
  await user.click(screen.getByRole('checkbox', { name: '[필수] 개인정보 수집·이용 동의' }));
}

async function goToTermsStep(user: User) {
  await passEmailStep(user);
  await passPasswordStep(user);
  await passPhoneStep(user);
}

describe('SignupPageView', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    apiModeMock.mode = 'mock';
    authMock.isEmailAvailable.mockResolvedValue(true);
    authMock.signup.mockResolvedValue({
      id: 'mem-signup-test',
      email: 'member@example.com',
      name: '테스트 회원',
      phone: '01012345678',
      joinedAt: '2026-11-22T00:00:00+09:00',
      pointBalance: 0,
      accountType: 'personal',
    });
  });

  it('shows only the email step fields first, with required markers, and each step keeps its own required labels', async () => {
    const user = userEvent.setup();
    render(<SignupPageView />);

    const expectRequiredLabel = (name: string, label: string) => {
      const field = document.querySelector<HTMLInputElement>(`input[name="${name}"]`);
      if (!field) throw new Error(`필수 입력 필드를 찾지 못했습니다: ${name}`);
      const fieldLabel = field.parentElement?.querySelector('label');
      const requiredIndicator = fieldLabel?.querySelector('span[aria-hidden="true"]');

      expect(field).toBeRequired();
      expect(field).toHaveAccessibleName(label);
      expect(requiredIndicator).toHaveTextContent('*');
      expect(requiredIndicator).toHaveClass('ml-4', 'text-danger');
    };

    // 1단계: 이메일과 이메일 인증번호만 보입니다.
    expectRequiredLabel('email', '이메일');
    expectRequiredLabel('emailVerificationCode', '이메일 인증번호');
    expect(document.querySelector('input[name="password"]')).toBeNull();
    expect(document.querySelector('input[name="phone"]')).toBeNull();
    expect(screen.getAllByText('*', { selector: 'label span[aria-hidden="true"]' })).toHaveLength(
      2,
    );

    await verifyEmailStep(user);
    await user.click(screen.getByRole('button', { name: '다음' }));
    await screen.findByRole('heading', { level: 2, name: '비밀번호와 이름 입력' });
    expectRequiredLabel('password', '비밀번호');
    expectRequiredLabel('passwordConfirmation', '비밀번호 확인');
    expectRequiredLabel('name', '이름');
    expect(document.querySelector('input[name="email"]')).toBeNull();

    await user.type(screen.getByPlaceholderText('비밀번호를 입력해 주세요'), 'password123');
    await user.type(
      screen.getByPlaceholderText('비밀번호를 한 번 더 입력해 주세요'),
      'password123',
    );
    await user.type(screen.getByLabelText(/^이름/), '테스트 회원');
    await user.click(screen.getByRole('button', { name: '다음' }));
    await screen.findByRole('heading', { level: 2, name: '휴대폰 번호 입력' });
    expectRequiredLabel('phone', '휴대폰 번호');
    const verificationCode = document.querySelector<HTMLInputElement>(
      'input[name="verificationCode"]',
    );
    if (!verificationCode) throw new Error('인증번호 필드를 찾지 못했습니다.');
    const verificationLabel = verificationCode.parentElement?.querySelector('label');
    expect(verificationLabel).toHaveClass('sr-only');
    expect(verificationCode).toHaveAccessibleName('인증번호');
    expect(verificationCode).toHaveAttribute('aria-required', 'true');
    expect(verificationCode).not.toHaveAttribute('required');
  });

  it('blocks signup at the terms step until both required terms are accepted', async () => {
    const user = userEvent.setup();
    render(<SignupPageView />);

    await goToTermsStep(user);

    expect(screen.getByRole('checkbox', { name: '[필수] 이용약관 동의' })).not.toBeChecked();
    expect(
      screen.getByRole('checkbox', { name: '[필수] 개인정보 수집·이용 동의' }),
    ).not.toBeChecked();
    expect(screen.getByRole('button', { name: '가입하기' })).toBeDisabled();
    fireEvent.submit(screen.getByRole('button', { name: '가입하기' }).closest('form')!);

    expect(screen.getByRole('alert')).toHaveTextContent(
      '이용약관과 개인정보 수집·이용에 동의해 주세요.',
    );
    expect(authMock.signup).not.toHaveBeenCalled();
  });

  it('submits only a personal account after the phone verification and required consents', async () => {
    const user = userEvent.setup();
    render(<SignupPageView />);

    await passEmailStep(user);
    await passPasswordStep(user);
    await user.type(screen.getByLabelText(/^휴대폰 번호/), '01012345678');
    await user.click(screen.getByRole('button', { name: '인증번호 받기' }));
    const phoneCodeMessage = await screen.findByText(/목 인증번호 \d{6}/);
    const phoneCode = phoneCodeMessage.textContent?.match(/목 인증번호 (\d{6})/)?.[1];
    expect(phoneCode).toBeTruthy();
    await user.type(screen.getByRole('textbox', { name: '인증번호' }), phoneCode ?? '');
    await user.click(screen.getByRole('button', { name: '확인' }));
    await user.click(screen.getByRole('button', { name: '다음' }));
    await screen.findByRole('heading', { level: 2, name: '약관 동의와 가입' });
    await acceptRequiredTerms(user);
    await user.click(screen.getByRole('button', { name: '가입하기' }));

    await waitFor(() => expect(authMock.signup).toHaveBeenCalled());
    expect(authMock.signup).toHaveBeenCalledWith({
      email: 'member@example.com',
      password: 'password123',
      name: '테스트 회원',
      phone: '01012345678',
      accountType: 'personal',
    });
  });

  it('allows signup without phone verification because the code step is optional', async () => {
    const user = userEvent.setup();
    render(<SignupPageView />);

    await goToTermsStep(user);
    await acceptRequiredTerms(user);
    await user.click(screen.getByRole('button', { name: '가입하기' }));

    await waitFor(() => expect(authMock.signup).toHaveBeenCalledTimes(1));
    expect(authMock.signup).toHaveBeenCalledWith({
      email: 'member@example.com',
      password: 'password123',
      name: '테스트 회원',
      phone: '01012345678',
      accountType: 'personal',
    });
  });

  it('renders the /signup route without account tabs and one page h1 on the first step', () => {
    render(<SignupPageView />);

    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
    const headings = screen.getAllByRole('heading', { level: 1 });
    expect(headings).toHaveLength(1);
    expect(headings[0]).toHaveTextContent('회원가입');
    expect(headings[0]?.closest('section')).toHaveClass('max-w-480');
    expect(screen.getByRole('heading', { level: 2, name: '이메일 확인' })).toBeInTheDocument();
  });

  it('gives the email and phone request and confirm buttons one fixed width and height class, also while disabled', async () => {
    const user = userEvent.setup();
    const { unmount } = render(<SignupPageView />);

    // 1단계: 인증 번호 받기와 인증 확인은 같은 규격을 씁니다. 인증 확인은 발급 전이라 비활성입니다.
    await user.type(screen.getByRole('textbox', { name: '이메일' }), 'member@example.com');
    await user.click(screen.getByRole('button', { name: '인증 번호 받기' }));
    await screen.findByText('사용 가능한 이메일입니다.', { selector: '[role="status"]' });
    for (const buttonName of ['인증 번호 받기', '인증 확인']) {
      expect(screen.getByRole('button', { name: buttonName })).toHaveClass('w-140', 'h-48');
    }
    expect(screen.getByRole('button', { name: '인증 확인' })).toBeDisabled();
    unmount();

    // 3단계: 인증번호 받기와 확인도 같은 규격입니다. 확인은 인증번호 발급 전이라 비활성입니다.
    render(<SignupPageView />);
    await passEmailStep(user);
    await passPasswordStep(user);
    for (const buttonName of ['인증번호 받기', '확인']) {
      expect(screen.getByRole('button', { name: buttonName })).toHaveClass('w-140', 'h-48');
    }
    expect(screen.getByRole('button', { name: '확인' })).toBeDisabled();
  });

  it('links back to /login from the standalone signup route', () => {
    render(<SignupPageView />);

    expect(screen.getByRole('link', { name: '로그인' })).toHaveAttribute(
      'href',
      '/login?redirect=%2F',
    );
  });

  it('shows a duplicate email result on the field and in a live status region, not in the bottom message', async () => {
    const user = userEvent.setup();
    authMock.isEmailAvailable.mockResolvedValueOnce(false);
    render(<SignupPageView />);

    const emailInput = screen.getByRole('textbox', { name: '이메일' });
    await user.type(emailInput, 'member@example.com');
    await user.click(screen.getByRole('button', { name: '인증 번호 받기' }));

    const duplicateMessage = DUPLICATE_EMAIL_MESSAGE;
    await waitFor(() => expect(emailInput).toHaveAttribute('aria-invalid', 'true'));
    expect(
      document.getElementById(emailInput.getAttribute('aria-describedby') ?? ''),
    ).toHaveTextContent(duplicateMessage);
    expect(screen.getByText(duplicateMessage, { selector: '[role="status"]' })).toBeInTheDocument();
    expect(
      screen.queryByText(/이메일/, { selector: 'p[aria-live="polite"]:not([role="status"])' }),
    ).not.toBeInTheDocument();
  });

  it('shows an available email result on the field and in the status region with the unified wording only', async () => {
    const user = userEvent.setup();
    render(<SignupPageView />);

    const emailInput = screen.getByRole('textbox', { name: '이메일' });
    await user.type(emailInput, 'member@example.com');
    await user.click(screen.getByRole('button', { name: '인증 번호 받기' }));

    await waitFor(() =>
      expect(
        screen.getByText('사용 가능한 이메일입니다.', { selector: '[role="status"]' }),
      ).toBeInTheDocument(),
    );
    expect(emailInput).not.toHaveAttribute('aria-invalid');
    expect(
      document.getElementById(emailInput.getAttribute('aria-describedby') ?? ''),
    ).toHaveTextContent('사용 가능한 이메일입니다.');
    expect(screen.queryByText('사용할 수 있는 이메일입니다.')).not.toBeInTheDocument();
  });

  it('clears the email result from the field and the status region when the email changes', async () => {
    const user = userEvent.setup();
    authMock.isEmailAvailable.mockResolvedValueOnce(false);
    render(<SignupPageView />);

    const emailInput = screen.getByRole('textbox', { name: '이메일' });
    await user.type(emailInput, 'member@example.com');
    await user.click(screen.getByRole('button', { name: '인증 번호 받기' }));
    const duplicateMessage = DUPLICATE_EMAIL_MESSAGE;
    await waitFor(() => expect(emailInput).toHaveAttribute('aria-invalid', 'true'));

    await user.type(emailInput, 'x');

    expect(emailInput).not.toHaveAttribute('aria-invalid');
    expect(screen.queryByText(duplicateMessage)).not.toBeInTheDocument();
    expect(screen.queryByText('사용 가능한 이메일입니다.')).not.toBeInTheDocument();

    await user.keyboard('{Backspace}');

    expect(emailInput).toHaveValue('member@example.com');
    expect(emailInput).not.toHaveAttribute('aria-invalid');
    expect(screen.queryByText(duplicateMessage)).not.toBeInTheDocument();
    expect(
      screen.queryByText(duplicateMessage, { selector: '[role="status"]' }),
    ).not.toBeInTheDocument();
  });

  it('shows a failed email check in the bottom error and keeps the email result empty', async () => {
    const user = userEvent.setup();
    authMock.isEmailAvailable.mockRejectedValueOnce(new Error('network down'));
    render(<SignupPageView />);

    await user.type(screen.getByRole('textbox', { name: '이메일' }), 'member@example.com');
    await user.click(screen.getByRole('button', { name: '인증 번호 받기' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '이메일을 확인하지 못했습니다. 다시 시도해 주세요.',
    );
    expect(
      screen.queryByText(/사용 가능한 이메일입니다|이미 사용 중인 이메일입니다/),
    ).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: '이메일' })).not.toHaveAttribute('aria-invalid');
  });

  it('ignores a late email check failure for an email the user has already changed', async () => {
    const user = userEvent.setup();
    let rejectPendingCheck: (reason: Error) => void = () => undefined;
    authMock.isEmailAvailable.mockReturnValueOnce(
      new Promise<boolean>((_resolve, reject) => {
        rejectPendingCheck = reject;
      }),
    );
    render(<SignupPageView />);

    const emailInput = screen.getByRole('textbox', { name: '이메일' });
    await user.type(emailInput, 'first@example.com');
    await user.click(screen.getByRole('button', { name: '인증 번호 받기' }));
    await user.type(emailInput, 'x');
    await act(async () => rejectPendingCheck(new Error('network down')));

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('does not issue an email code from a late available response after the email has changed', async () => {
    const user = userEvent.setup();
    let resolvePendingCheck: (isAvailable: boolean) => void = () => undefined;
    authMock.isEmailAvailable.mockReturnValueOnce(
      new Promise<boolean>((resolve) => {
        resolvePendingCheck = resolve;
      }),
    );
    render(<SignupPageView />);

    const emailInput = screen.getByRole('textbox', { name: '이메일' });
    await user.type(emailInput, 'first@example.com');
    await user.click(screen.getByRole('button', { name: '인증 번호 받기' }));
    await user.type(emailInput, 'x');
    await act(async () => resolvePendingCheck(true));

    // 이미 바뀐 이메일의 '사용 가능' 응답은 버려지므로, 인증번호는 발급되지 않고 입력란은 비활성으로 남습니다.
    expect(screen.queryByText('사용 가능한 이메일입니다.')).not.toBeInTheDocument();
    expect(screen.queryByText(/목 이메일 인증번호 \d{6}/)).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: '이메일 인증번호' })).toBeDisabled();
  });

  it('does not show a previous duplicate result after the email has been edited back', async () => {
    // 키 입력마다 결과가 지워지므로 이 경로로는 옛 결과가 화면에 나오지 않습니다.
    // 가드가 실제로 막는 것은 실패 응답 경로이며, 이는 'ignores a late email check failure' 테스트가 확인합니다.
    const user = userEvent.setup();
    let resolvePendingCheck: (isAvailable: boolean) => void = () => undefined;
    authMock.isEmailAvailable.mockReturnValueOnce(
      new Promise<boolean>((resolve) => {
        resolvePendingCheck = resolve;
      }),
    );
    render(<SignupPageView />);

    const emailInput = screen.getByRole('textbox', { name: '이메일' });
    await user.type(emailInput, 'first@example.com');
    await user.click(screen.getByRole('button', { name: '인증 번호 받기' }));
    await user.type(emailInput, 'x');
    await act(async () => resolvePendingCheck(false));

    expect(emailInput).not.toHaveAttribute('aria-invalid');
    expect(screen.queryByText(/이미 사용 중인 이메일입니다/)).not.toBeInTheDocument();
    expect(
      screen.queryByText(/이미 사용 중인 이메일입니다/, { selector: '[role="status"]' }),
    ).not.toBeInTheDocument();

    await user.keyboard('{Backspace}');

    expect(emailInput).toHaveValue('first@example.com');
    expect(emailInput).not.toHaveAttribute('aria-invalid');
    expect(screen.queryByText(/이미 사용 중인 이메일입니다/)).not.toBeInTheDocument();
    expect(
      screen.queryByText(/이미 사용 중인 이메일입니다/, { selector: '[role="status"]' }),
    ).not.toBeInTheDocument();
  });

  it('keeps the next step blocked with a visible reason until each step condition is met', async () => {
    const user = userEvent.setup();
    render(<SignupPageView />);

    await user.click(screen.getByRole('button', { name: '다음' }));
    expect(screen.getByRole('heading', { level: 2, name: '이메일 확인' })).toBeInTheDocument();
    expect(screen.getByText('이메일을 입력해 주세요.')).toBeInTheDocument();

    await user.type(screen.getByRole('textbox', { name: '이메일' }), 'member@example.com');
    await user.click(screen.getByRole('button', { name: '다음' }));
    expect(screen.getByRole('heading', { level: 2, name: '이메일 확인' })).toBeInTheDocument();
    expect(screen.getByText('인증 번호 받기를 눌러 이메일을 확인해 주세요.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '인증 번호 받기' }));
    await screen.findByText('사용 가능한 이메일입니다.', { selector: '[role="status"]' });
    const issuedMessage = await screen.findByText(/목 이메일 인증번호 \d{6}/);
    // 중복 확인과 인증번호 발급이 끝났어도 인증 확인 전이라 다음 단계는 막힙니다.
    await user.click(screen.getByRole('button', { name: '다음' }));
    expect(screen.getByRole('heading', { level: 2, name: '이메일 확인' })).toBeInTheDocument();
    expect(screen.getByText('이메일 인증번호를 받아 입력하고 확인해 주세요.')).toBeInTheDocument();

    const issuedCode = issuedMessage.textContent?.match(/목 이메일 인증번호 (\d{6})/)?.[1] ?? '';
    const wrongCode = issuedCode === '000000' ? '111111' : '000000';
    await user.type(screen.getByRole('textbox', { name: '이메일 인증번호' }), wrongCode);
    await user.click(screen.getByRole('button', { name: '인증 확인' }));
    expect(screen.getByRole('alert')).toHaveTextContent('이메일 인증번호가 일치하지 않습니다.');
    await user.click(screen.getByRole('button', { name: '다음' }));
    expect(screen.getByRole('heading', { level: 2, name: '이메일 확인' })).toBeInTheDocument();

    await user.clear(screen.getByRole('textbox', { name: '이메일 인증번호' }));
    await user.type(screen.getByRole('textbox', { name: '이메일 인증번호' }), issuedCode);
    await user.click(screen.getByRole('button', { name: '인증 확인' }));
    expect(screen.getByText('이메일 인증이 완료되었습니다.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '다음' }));
    await screen.findByRole('heading', { level: 2, name: '비밀번호와 이름 입력' });

    // 2단계: 형식이 맞지 않는 비밀번호, 다른 확인 값, 빈 이름은 각각 막힙니다.
    await user.type(screen.getByPlaceholderText('비밀번호를 입력해 주세요'), 'abc');
    await user.click(screen.getByRole('button', { name: '다음' }));
    expect(
      screen.getByRole('heading', { level: 2, name: '비밀번호와 이름 입력' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText('비밀번호는 영문과 숫자를 포함해 8자 이상 입력해 주세요.'),
    ).toBeInTheDocument();

    await user.clear(screen.getByPlaceholderText('비밀번호를 입력해 주세요'));
    await user.type(screen.getByPlaceholderText('비밀번호를 입력해 주세요'), 'password123');
    await user.type(
      screen.getByPlaceholderText('비밀번호를 한 번 더 입력해 주세요'),
      'password124',
    );
    await user.click(screen.getByRole('button', { name: '다음' }));
    expect(
      screen.getByText('비밀번호 확인이 비밀번호와 같은지 확인해 주세요.'),
    ).toBeInTheDocument();

    await user.clear(screen.getByPlaceholderText('비밀번호를 한 번 더 입력해 주세요'));
    await user.type(
      screen.getByPlaceholderText('비밀번호를 한 번 더 입력해 주세요'),
      'password123',
    );
    await user.click(screen.getByRole('button', { name: '다음' }));
    expect(screen.getByText('이름을 입력해 주세요.')).toBeInTheDocument();

    await user.type(screen.getByLabelText(/^이름/), '테스트 회원');
    await user.click(screen.getByRole('button', { name: '다음' }));
    await screen.findByRole('heading', { level: 2, name: '휴대폰 번호 입력' });
  });

  it.each(['abc', '123456', '123456789', '123456789012'])(
    'rejects the phone number %s at step 3 because it is not 10 to 11 digits',
    async (invalidPhone) => {
      const user = userEvent.setup();
      render(<SignupPageView />);

      await passEmailStep(user);
      await passPasswordStep(user);
      await user.type(screen.getByLabelText(/^휴대폰 번호/), invalidPhone);
      await user.click(screen.getByRole('button', { name: '다음' }));

      expect(
        screen.getByRole('heading', { level: 2, name: '휴대폰 번호 입력' }),
      ).toBeInTheDocument();
      // 형식 오류는 필드 자체에 알려 aria-invalid가 붙고, 하단 안내는 다른 문장으로 둡니다.
      expect(screen.getByLabelText(/^휴대폰 번호/)).toHaveAttribute('aria-invalid', 'true');
      expect(screen.getByText('휴대폰 번호는 숫자 10~11자리로 입력해 주세요.')).toBeInTheDocument();
      expect(screen.getByText('휴대폰 번호 형식을 확인해 주세요.')).toBeInTheDocument();
    },
  );

  it('shows the phone code timer only after a verification code has been issued', async () => {
    const user = userEvent.setup();
    render(<SignupPageView />);

    await passEmailStep(user);
    await passPasswordStep(user);
    expect(screen.queryByText(/남은 시간/)).not.toBeInTheDocument();

    await user.type(screen.getByLabelText(/^휴대폰 번호/), '01012345678');
    expect(screen.queryByText(/남은 시간/)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '인증번호 받기' }));
    expect(await screen.findByText(/남은 시간 03:00/)).toBeInTheDocument();
  });

  it('sends only the digits of a hyphenated phone number when signing up', async () => {
    const user = userEvent.setup();
    render(<SignupPageView />);

    await passEmailStep(user);
    await passPasswordStep(user);
    await user.type(screen.getByLabelText(/^휴대폰 번호/), '010-1234-5678');
    expect(screen.getByLabelText(/^휴대폰 번호/)).not.toHaveAttribute('aria-invalid', 'true');
    await user.click(screen.getByRole('button', { name: '다음' }));
    await screen.findByRole('heading', { level: 2, name: '약관 동의와 가입' });
    await acceptRequiredTerms(user);
    await user.click(screen.getByRole('button', { name: '가입하기' }));

    await waitFor(() =>
      expect(authMock.signup).toHaveBeenCalledWith({
        email: 'member@example.com',
        password: 'password123',
        name: '테스트 회원',
        phone: '01012345678',
        accountType: 'personal',
      }),
    );
  });

  it('blocks the next step with the email reason after the email is edited on an earlier step, so signup cannot be reached', async () => {
    const user = userEvent.setup();
    render(<SignupPageView />);

    await goToTermsStep(user);
    await acceptRequiredTerms(user);
    await user.click(screen.getByRole('button', { name: '이전' }));
    await user.click(screen.getByRole('button', { name: '이전' }));
    await user.click(screen.getByRole('button', { name: '이전' }));
    await screen.findByRole('heading', { level: 2, name: '이메일 확인' });

    // 이메일을 바꾸면 중복 확인과 인증 결과가 모두 무효가 됩니다.
    await user.type(screen.getByRole('textbox', { name: '이메일' }), 'x');
    expect(screen.queryByText('사용 가능한 이메일입니다.')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '다음' }));
    expect(screen.getByRole('heading', { level: 2, name: '이메일 확인' })).toBeInTheDocument();
    expect(screen.getByText('인증 번호 받기를 눌러 이메일을 확인해 주세요.')).toBeInTheDocument();

    // 1단계 폼에 남은 제출 이벤트도 가입으로 이어지지 않습니다.
    fireEvent.submit(screen.getByRole('button', { name: '다음' }).closest('form')!);
    expect(screen.getByRole('heading', { level: 2, name: '이메일 확인' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '가입하기' })).not.toBeInTheDocument();
    expect(authMock.signup).not.toHaveBeenCalled();
  });

  it('moves focus to the step heading when the step changes, and leaves focus alone on mount', async () => {
    const user = userEvent.setup();
    render(<SignupPageView />);

    expect(document.activeElement).toBe(document.body);
    expect(screen.getByRole('textbox', { name: '이메일' })).not.toHaveFocus();

    await passEmailStep(user);

    expect(screen.getByRole('heading', { level: 2, name: '비밀번호와 이름 입력' })).toHaveFocus();
  });

  it('treats Enter in a step input like the next button and does not submit before the last step', async () => {
    const user = userEvent.setup();
    render(<SignupPageView />);

    await verifyEmailStep(user);
    // 인증이 끝나면 인증번호 입력란은 비활성이므로, 활성 입력란인 이메일에서 Enter를 누릅니다.
    await user.click(screen.getByRole('textbox', { name: '이메일' }));
    await user.keyboard('{Enter}');

    await screen.findByRole('heading', { level: 2, name: '비밀번호와 이름 입력' });
    expect(authMock.signup).not.toHaveBeenCalled();

    // 입력이 막혀 있으면 Enter도 이동하지 않고 같은 사유를 보여 줍니다.
    await user.click(screen.getByPlaceholderText('비밀번호를 입력해 주세요'));
    await user.keyboard('{Enter}');
    expect(
      screen.getByRole('heading', { level: 2, name: '비밀번호와 이름 입력' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText('비밀번호는 영문과 숫자를 포함해 8자 이상 입력해 주세요.'),
    ).toBeInTheDocument();
    expect(authMock.signup).not.toHaveBeenCalled();
  });

  it.each([
    ['isComposing', { key: 'Enter', isComposing: true }],
    ['keyCode 229 from Safari', { key: 'Enter', keyCode: 229 }],
  ])('does not advance a step on a Korean IME composition Enter (%s)', async (_label, keyInit) => {
    const user = userEvent.setup();
    render(<SignupPageView />);

    await verifyEmailStep(user);
    fireEvent.keyDown(screen.getByRole('textbox', { name: '이메일' }), keyInit);

    expect(screen.getByRole('heading', { level: 2, name: '이메일 확인' })).toBeInTheDocument();
    expect(authMock.signup).not.toHaveBeenCalled();
  });

  it('verifies the email code only when it matches the mock code issued for this email', async () => {
    const user = userEvent.setup();
    render(<SignupPageView />);

    await user.type(screen.getByRole('textbox', { name: '이메일' }), 'member@example.com');
    await user.click(screen.getByRole('button', { name: '인증 번호 받기' }));
    await screen.findByText('사용 가능한 이메일입니다.', { selector: '[role="status"]' });
    const issuedMessage = await screen.findByText(/목 이메일 인증번호 \d{6}/);
    const issuedCode = issuedMessage.textContent?.match(/목 이메일 인증번호 (\d{6})/)?.[1] ?? '';

    const codeInput = screen.getByRole('textbox', { name: '이메일 인증번호' });
    const verifyButton = screen.getByRole('button', { name: '인증 확인' });
    expect(verifyButton).toBeDisabled();
    await user.type(codeInput, issuedCode);
    expect(verifyButton).toBeEnabled();
    await user.click(verifyButton);

    expect(codeInput).toBeDisabled();
    expect(screen.getByText('이메일 인증이 완료되었습니다.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '인증 확인' })).toBeDisabled();
    // 인증이 끝나면 발급 안내 문구는 남지 않습니다.
    expect(screen.queryByText(/목 이메일 인증번호를 만들었습니다/)).not.toBeInTheDocument();
  });

  it('verifies the email code on Enter in the code field without moving to the next step', async () => {
    const user = userEvent.setup();
    render(<SignupPageView />);

    await user.type(screen.getByRole('textbox', { name: '이메일' }), 'member@example.com');
    await user.click(screen.getByRole('button', { name: '인증 번호 받기' }));
    await screen.findByText('사용 가능한 이메일입니다.', { selector: '[role="status"]' });
    const issuedMessage = await screen.findByText(/목 이메일 인증번호 \d{6}/);
    const issuedCode = issuedMessage.textContent?.match(/목 이메일 인증번호 (\d{6})/)?.[1] ?? '';
    const wrongCode = issuedCode === '000000' ? '111111' : '000000';
    const codeInput = screen.getByRole('textbox', { name: '이메일 인증번호' });

    // 6자리가 안 찼을 때 Enter는 확인하지 않고, 단계 안내가 그대로 남습니다.
    await user.type(codeInput, '123');
    await user.keyboard('{Enter}');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByText('이메일 인증번호를 받아 입력하고 확인해 주세요.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: '이메일 확인' })).toBeInTheDocument();

    await user.clear(codeInput);
    await user.type(codeInput, wrongCode);
    await user.keyboard('{Enter}');
    expect(screen.getByRole('alert')).toHaveTextContent('이메일 인증번호가 일치하지 않습니다.');
    expect(screen.getByRole('heading', { level: 2, name: '이메일 확인' })).toBeInTheDocument();

    await user.clear(codeInput);
    await user.type(codeInput, issuedCode);
    await user.keyboard('{Enter}');
    expect(await screen.findByText('이메일 인증이 완료되었습니다.')).toBeInTheDocument();
    // 인증 성공과 같은 순간에 발급 안내는 사라지고, 단계는 1단계 그대로 남습니다.
    expect(screen.queryByText(/목 이메일 인증번호를 만들었습니다/)).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: '이메일 확인' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('does not verify the phone code on Enter until six digits are entered, and keeps step 3', async () => {
    const user = userEvent.setup();
    render(<SignupPageView />);

    await passEmailStep(user);
    await passPasswordStep(user);
    await user.type(screen.getByLabelText(/^휴대폰 번호/), '01012345678');
    await user.click(screen.getByRole('button', { name: '인증번호 받기' }));
    const issuedMessage = await screen.findByText(/목 인증번호 \d{6}/);
    const issuedCode = issuedMessage.textContent?.match(/목 인증번호 (\d{6})/)?.[1] ?? '';
    const wrongCode = issuedCode === '000000' ? '111111' : '000000';
    const codeInput = screen.getByRole('textbox', { name: '인증번호' });

    // 6자리가 안 찼을 때 Enter는 다음 단계로 가지 않고 인증도 하지 않습니다.
    await user.type(codeInput, '123');
    await user.keyboard('{Enter}');
    expect(screen.getByRole('heading', { level: 2, name: '휴대폰 번호 입력' })).toBeInTheDocument();
    expect(screen.queryByText('휴대폰 확인이 완료되었습니다.')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    await user.clear(codeInput);
    await user.type(codeInput, wrongCode);
    await user.keyboard('{Enter}');
    expect(screen.getByRole('alert')).toHaveTextContent('인증번호가 일치하지 않습니다.');
    expect(screen.getByRole('heading', { level: 2, name: '휴대폰 번호 입력' })).toBeInTheDocument();

    await user.clear(codeInput);
    await user.type(codeInput, issuedCode);
    await user.keyboard('{Enter}');
    // 완료 문구는 필드 안내와 하단 메시지 두 곳에 나옵니다.
    expect((await screen.findAllByText('휴대폰 확인이 완료되었습니다.')).length).toBeGreaterThan(0);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: '휴대폰 번호 입력' })).toBeInTheDocument();
  });

  it('does not issue an email code when the duplicate check finds the email already in use', async () => {
    const user = userEvent.setup();
    authMock.isEmailAvailable.mockResolvedValueOnce(false);
    render(<SignupPageView />);

    await user.type(screen.getByRole('textbox', { name: '이메일' }), 'member@example.com');
    await user.click(screen.getByRole('button', { name: '인증 번호 받기' }));

    // 인증 번호 받기는 중복 확인을 먼저 실행하므로, 이미 쓰는 이메일이면 인증번호를 보내지 않습니다.
    expect(
      await screen.findByText(DUPLICATE_EMAIL_MESSAGE, { selector: '[role="status"]' }),
    ).toBeInTheDocument();
    expect(authMock.isEmailAvailable).toHaveBeenCalledWith('member@example.com');
    expect(screen.queryByText(/목 이메일 인증번호 \d{6}/)).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: '이메일 인증번호' })).toBeDisabled();
  });

  it('returns the standalone signup page to step 1 with an empty email after a successful signup', async () => {
    const user = userEvent.setup();
    render(<SignupPageView />);

    await goToTermsStep(user);
    await acceptRequiredTerms(user);
    await user.click(screen.getByRole('button', { name: '가입하기' }));

    await waitFor(() => expect(authMock.signup).toHaveBeenCalledTimes(1));
    expect(
      await screen.findByRole('heading', { level: 2, name: '이메일 확인' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: '이메일' })).toHaveValue('');
  });

  it('blocks submission in handleSubmit when the API mode becomes real after the gates pass', async () => {
    const user = userEvent.setup();
    const { rerender } = render(<SignupPageView />);

    // 1~4단계 조건을 mock 모드에서 모두 통과한 뒤 실서비스 모드로 바꿉니다.
    await goToTermsStep(user);
    await acceptRequiredTerms(user);
    apiModeMock.mode = 'real';
    rerender(<SignupPageView />);

    expect(screen.getByText(REAL_MODE_NOTICE, { selector: '[role="status"]' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '가입하기' })).toBeDisabled();
    fireEvent.submit(screen.getByRole('button', { name: '가입하기' }).closest('form')!);

    // 게이트 검사 경로였다면 1단계로 돌아갔을 것입니다. 4단계에 머물고 실서비스 안내가 나와야 handleSubmit 가드가 막은 것입니다.
    expect(screen.getByRole('alert')).toHaveTextContent(
      '실서비스 회원가입은 아직 진행할 수 없습니다.',
    );
    expect(screen.getByRole('heading', { level: 2, name: '약관 동의와 가입' })).toBeInTheDocument();
    expect(authMock.signup).not.toHaveBeenCalled();
  });

  describe('real API mode', () => {
    beforeEach(() => {
      apiModeMock.mode = 'real';
    });

    it('disables every email verification entry point and shows the real-mode notice on the first step', async () => {
      const user = userEvent.setup();
      render(<SignupPageView />);

      expect(
        screen.getByText(REAL_MODE_NOTICE, { selector: '[role="status"]' }),
      ).toBeInTheDocument();
      expect(screen.getByRole('button', { name: '인증 번호 받기' })).toBeDisabled();
      expect(screen.getByRole('button', { name: '인증 확인' })).toBeDisabled();
      expect(screen.getByRole('button', { name: '다음' })).toHaveAttribute('aria-disabled', 'true');

      await user.type(screen.getByRole('textbox', { name: '이메일' }), 'member@example.com');
      await user.click(screen.getByRole('button', { name: '다음' }));
      expect(screen.getByRole('heading', { level: 2, name: '이메일 확인' })).toBeInTheDocument();
      expect(authMock.isEmailAvailable).not.toHaveBeenCalled();
      expect(authMock.signup).not.toHaveBeenCalled();
    });

    it('never calls signup through the form submit or Enter paths', async () => {
      const user = userEvent.setup();
      render(<SignupPageView />);

      await user.type(screen.getByRole('textbox', { name: '이메일' }), 'member@example.com');
      await user.click(screen.getByRole('textbox', { name: '이메일' }));
      await user.keyboard('{Enter}');
      fireEvent.submit(screen.getByRole('button', { name: '다음' }).closest('form')!);

      expect(screen.getByRole('heading', { level: 2, name: '이메일 확인' })).toBeInTheDocument();
      expect(authMock.signup).not.toHaveBeenCalled();
      expect(authMock.isEmailAvailable).not.toHaveBeenCalled();
    });
  });
});
