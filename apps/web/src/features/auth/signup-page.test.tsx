import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SignupAutoLoginError, SignupOutcomeUnknownError } from '@eum/api/auth';
import { ApiError } from '@eum/api/errors';
import { SignupPageView } from './signup-page';

const authMock = vi.hoisted(() => ({
  isEmailAvailable: vi.fn(),
  signup: vi.fn(),
  sendSignupEmailCode: vi.fn(),
  confirmSignupEmailCode: vi.fn(),
}));
const apiModeMock = vi.hoisted(() => ({ mode: 'mock' as 'mock' | 'real' }));
const routerMock = vi.hoisted(() => ({ replace: vi.fn() }));
const memberSessionMock = vi.hoisted(() => ({ setMember: vi.fn() }));

vi.mock('@/lib/member-auth', () => ({
  getMemberAuth: vi.fn().mockResolvedValue(authMock),
}));
vi.mock('@/lib/auth-api-config', () => ({
  getWebAuthApiConfig: () => ({
    mode: apiModeMock.mode,
    baseUrl: '',
    mockLatencyMs: 0,
    mockScenario: 'normal',
    isProduction: false,
    isMockAllowedInProduction: false,
  }),
}));
vi.mock('./member-session', () => ({ useMemberSession: () => memberSessionMock }));
vi.mock('next/navigation', () => ({ useRouter: () => routerMock }));

type User = ReturnType<typeof userEvent.setup>;

const DUPLICATE_EMAIL_MESSAGE = '이미 사용 중인 이메일입니다. 다른 이메일을 입력해 주세요.';
const REAL_PASSWORD_STEP_ISSUE =
  '비밀번호는 영문과 숫자를 포함해 8~64자로 입력해 주세요(공백·한글 제외).';
const SECURITY_CHECK_MESSAGE =
  '보안 확인이 필요합니다. 현재 화면에서는 진행할 수 없어 고객센터에 문의해 주세요.';
const SEND_DONE_MESSAGE = '인증번호를 보냈습니다. 메일에서 6자리 인증번호를 확인해 주세요.';
const CODE_VERIFIED_MESSAGE = '이메일 인증이 완료되었습니다.';
const SIGNUP_COMPLETED_MESSAGE = '가입은 완료되었습니다. 로그인해 주세요.';
const SIGNUP_OUTCOME_UNKNOWN_MESSAGE =
  '가입 여부를 확인해 주세요. 가입이 끝났다면 로그인해 주세요.';
const VERIFICATION_REQUIRED_MESSAGE =
  '이메일 인증을 먼저 해 주세요. 인증 후 30분이 지났다면 다시 인증해 주세요.';
const NETWORK_FAILURE_MESSAGE = '요청을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.';
// 목 전용 안내 문구(목 이메일 인증번호, 목 가입과 이메일 인증 확인…)만 잡는 패턴입니다.
const MOCK_ONLY_TEXT_PATTERN = /목 (이메일|가입)/;

/** 지금부터 secondsFromNow초 뒤의 ISO 시각입니다. 서버 expiresAt 응답 모양을 흉내 냅니다. */
function futureIso(secondsFromNow: number): string {
  return new Date(Date.now() + secondsFromNow * 1000).toISOString();
}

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

/** 2단계 입력값을 채우고 3단계(약관 동의와 가입) 제목이 보일 때까지 진행합니다. */
async function passPasswordStep(user: User) {
  await user.type(screen.getByPlaceholderText('비밀번호를 입력해 주세요'), 'password123');
  await user.type(screen.getByPlaceholderText('비밀번호를 한 번 더 입력해 주세요'), 'password123');
  await user.type(screen.getByLabelText(/^이름/), '테스트 회원');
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
}

/** 실연결 1단계: 인증번호 발송 → 입력 → 인증 확인까지 마칩니다. 발송 응답은 mock이 준 값을 씁니다. */
async function verifyRealEmailStep(user: User, code = 'aB3dE9') {
  await user.type(screen.getByRole('textbox', { name: '이메일' }), 'member@example.com');
  await user.click(screen.getByRole('button', { name: '인증 번호 받기' }));
  await screen.findByText(SEND_DONE_MESSAGE);
  await user.type(screen.getByRole('textbox', { name: '이메일 인증번호' }), code);
  await user.click(screen.getByRole('button', { name: '인증 확인' }));
  await screen.findByText(CODE_VERIFIED_MESSAGE);
}

/** 실연결 1단계를 통과해 2단계 제목이 보일 때까지 진행합니다. */
async function passRealEmailStep(user: User) {
  await verifyRealEmailStep(user);
  await user.click(screen.getByRole('button', { name: '다음' }));
  await screen.findByRole('heading', { level: 2, name: '비밀번호와 이름 입력' });
}

/** 실연결 2단계 입력값을 채우고 3단계까지 진행합니다. 비밀번호는 서버 규칙을 지키는 값을 씁니다. */
async function passRealPasswordStep(user: User) {
  await user.type(screen.getByPlaceholderText('비밀번호를 입력해 주세요'), 'password123');
  await user.type(screen.getByPlaceholderText('비밀번호를 한 번 더 입력해 주세요'), 'password123');
  await user.type(screen.getByLabelText(/^이름/), '테스트 회원');
  await user.click(screen.getByRole('button', { name: '다음' }));
  await screen.findByRole('heading', { level: 2, name: '약관 동의와 가입' });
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
      marketingAgreed: false,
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
    await screen.findByRole('heading', { level: 2, name: '약관 동의와 가입' });
    // 휴대폰 번호 입력과 휴대폰 인증번호 입력은 어느 단계에도 없습니다.
    expect(document.querySelector('input[name="phone"]')).toBeNull();
    expect(document.querySelector('input[name="verificationCode"]')).toBeNull();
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

  it('shows the terms gate caption and keeps signup disabled until both required terms are accepted', async () => {
    const user = userEvent.setup();
    render(<SignupPageView />);

    await goToTermsStep(user);

    const termsGateCaption = '필수 약관 두 가지에 동의하면 가입할 수 있습니다.';
    expect(screen.getByText(termsGateCaption)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '가입하기' })).toBeDisabled();

    await acceptRequiredTerms(user);

    expect(screen.queryByText(termsGateCaption)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '가입하기' })).toBeEnabled();
    expect(authMock.signup).not.toHaveBeenCalled();
  });

  it('submits name, email, password, consents and a personal account after the required consents', async () => {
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
      accountType: 'personal',
      termsAgreed: true,
      privacyAgreed: true,
      marketingAgreed: false,
    });
    // 목 가입 입력에는 휴대폰 번호 키와 인증 토큰 키가 없습니다.
    expect(authMock.signup.mock.calls[0]?.[0]).not.toHaveProperty('phone');
    expect(authMock.signup.mock.calls[0]?.[0]).not.toHaveProperty('emailVerificationToken');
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

  it('gives the email request and confirm buttons one fixed width and height class, also while disabled', async () => {
    const user = userEvent.setup();
    render(<SignupPageView />);

    // 1단계: 인증 번호 받기와 인증 확인은 같은 규격을 씁니다. 인증 확인은 발급 전이라 비활성입니다.
    await user.type(screen.getByRole('textbox', { name: '이메일' }), 'member@example.com');
    await user.click(screen.getByRole('button', { name: '인증 번호 받기' }));
    await screen.findByText('사용 가능한 이메일입니다.', { selector: '[role="status"]' });
    for (const buttonName of ['인증 번호 받기', '인증 확인']) {
      expect(screen.getByRole('button', { name: buttonName })).toHaveClass('w-140', 'h-48');
    }
    expect(screen.getByRole('button', { name: '인증 확인' })).toBeDisabled();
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
    await screen.findByRole('heading', { level: 2, name: '약관 동의와 가입' });
  });

  it('blocks the next step with the email reason after the email is edited on an earlier step, so signup cannot be reached', async () => {
    const user = userEvent.setup();
    render(<SignupPageView />);

    await goToTermsStep(user);
    await acceptRequiredTerms(user);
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

  it('moves from the password and name step to the terms step on Enter in a filled input', async () => {
    const user = userEvent.setup();
    render(<SignupPageView />);

    await passEmailStep(user);
    await user.type(screen.getByPlaceholderText('비밀번호를 입력해 주세요'), 'password123');
    await user.type(
      screen.getByPlaceholderText('비밀번호를 한 번 더 입력해 주세요'),
      'password123',
    );
    // user.type이 이름 입력란에 포커스를 두므로, 이어지는 Enter는 이름 입력란에서 눌립니다.
    await user.type(screen.getByLabelText(/^이름/), '테스트 회원');
    await user.keyboard('{Enter}');

    await screen.findByRole('heading', { level: 2, name: '약관 동의와 가입' });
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

  it('keeps the mock email code input numeric only', async () => {
    const user = userEvent.setup();
    render(<SignupPageView />);

    await user.type(screen.getByRole('textbox', { name: '이메일' }), 'member@example.com');
    await user.click(screen.getByRole('button', { name: '인증 번호 받기' }));
    const issuedMessage = await screen.findByText(/목 이메일 인증번호 \d{6}/);
    const issuedCode = issuedMessage.textContent?.match(/목 이메일 인증번호 (\d{6})/)?.[1] ?? '';

    const codeInput = screen.getByRole('textbox', { name: '이메일 인증번호' });
    expect(codeInput).toHaveAttribute('inputmode', 'numeric');
    await user.type(codeInput, `ab${issuedCode}`);

    // 목 모드는 숫자만 받으므로 영문 입력은 버려지고 발급된 숫자 6자리만 남습니다.
    expect(codeInput).toHaveValue(issuedCode);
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
    expect(memberSessionMock.setMember).toHaveBeenCalledWith({
      id: 'mem-signup-test',
      email: 'member@example.com',
      name: '테스트 회원',
      marketingAgreed: false,
    });
    expect(routerMock.replace).toHaveBeenCalledWith('/');
  });

  describe('real API mode', () => {
    const issuedAt = () => ({ expiresAt: futureIso(180) });

    afterEach(() => {
      vi.useRealTimers();
    });

    /** 재발송 대기(60초)를 지나 새 인증번호를 받고 인증 확인까지 마칩니다. 가짜 시간을 쓰는 테스트에서만 씁니다. */
    async function reverifyAfterCooldown(user: User) {
      act(() => {
        vi.advanceTimersByTime(60_000);
      });
      await user.click(screen.getByRole('button', { name: '인증 번호 받기' }));
      await screen.findByText(SEND_DONE_MESSAGE);
      await user.type(screen.getByRole('textbox', { name: '이메일 인증번호' }), 'aB3dE9');
      await user.click(screen.getByRole('button', { name: '인증 확인' }));
      await screen.findByText(CODE_VERIFIED_MESSAGE);
    }

    beforeEach(() => {
      apiModeMock.mode = 'real';
      authMock.sendSignupEmailCode.mockResolvedValue(issuedAt());
      authMock.confirmSignupEmailCode.mockResolvedValue({
        verificationToken: 'vt-1',
        expiresAt: futureIso(1800),
      });
    });

    it('sends, confirms, signs up with the verification token, and moves to the redirect path', async () => {
      const user = userEvent.setup();
      render(<SignupPageView />);

      // 실연결에는 목 안내 문구와 중복 확인 호출이 없습니다. ('처리 목적'처럼 우연히 '목'을 포함한 문구는 제외합니다.)
      expect(document.body.textContent ?? '').not.toMatch(MOCK_ONLY_TEXT_PATTERN);

      await user.type(screen.getByRole('textbox', { name: '이메일' }), 'member@example.com');
      await user.click(screen.getByRole('button', { name: '인증 번호 받기' }));
      await screen.findByText(SEND_DONE_MESSAGE);
      expect(authMock.sendSignupEmailCode).toHaveBeenCalledWith({
        email: 'member@example.com',
      });
      expect(authMock.isEmailAvailable).not.toHaveBeenCalled();

      const codeInput = screen.getByRole('textbox', { name: '이메일 인증번호' });
      expect(codeInput).toBeEnabled();
      // 실연결 인증번호는 영문 대소문자와 숫자를 받습니다.
      await user.type(codeInput, 'aB3dE9');
      expect(codeInput).toHaveValue('aB3dE9');
      await user.click(screen.getByRole('button', { name: '인증 확인' }));
      await screen.findByText(CODE_VERIFIED_MESSAGE);
      expect(authMock.confirmSignupEmailCode).toHaveBeenCalledWith({
        email: 'member@example.com',
        code: 'aB3dE9',
      });

      await user.click(screen.getByRole('button', { name: '다음' }));
      await screen.findByRole('heading', { level: 2, name: '비밀번호와 이름 입력' });
      await user.type(screen.getByPlaceholderText('비밀번호를 입력해 주세요'), 'password123');
      await user.type(
        screen.getByPlaceholderText('비밀번호를 한 번 더 입력해 주세요'),
        'password123',
      );
      await user.type(screen.getByLabelText(/^이름/), '테스트 회원');
      await user.click(screen.getByRole('button', { name: '다음' }));
      await screen.findByRole('heading', { level: 2, name: '약관 동의와 가입' });
      await acceptRequiredTerms(user);
      await user.click(screen.getByRole('checkbox', { name: '[선택] 마케팅 정보 수신 동의' }));
      await user.click(screen.getByRole('button', { name: '가입하기' }));

      await waitFor(() => expect(authMock.signup).toHaveBeenCalledTimes(1));
      expect(authMock.signup).toHaveBeenCalledWith({
        email: 'member@example.com',
        password: 'password123',
        name: '테스트 회원',
        accountType: 'personal',
        termsAgreed: true,
        privacyAgreed: true,
        marketingAgreed: true,
        emailVerificationToken: 'vt-1',
      });
      await waitFor(() => expect(routerMock.replace).toHaveBeenCalledWith('/'));
      expect(memberSessionMock.setMember).toHaveBeenCalledTimes(1);
    });

    it('keeps the signup-completed message and a login button when only the auto login fails, without signing up again', async () => {
      const user = userEvent.setup();
      authMock.signup.mockRejectedValueOnce(new SignupAutoLoginError());
      render(<SignupPageView />);

      await passRealEmailStep(user);
      await passRealPasswordStep(user);
      await acceptRequiredTerms(user);
      await user.click(screen.getByRole('button', { name: '가입하기' }));

      expect(await screen.findByText(SIGNUP_COMPLETED_MESSAGE)).toBeInTheDocument();
      expect(authMock.signup).toHaveBeenCalledTimes(1);
      expect(screen.queryByPlaceholderText('비밀번호를 입력해 주세요')).not.toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: '로그인하기' }));
      expect(routerMock.replace).toHaveBeenCalledWith('/login?redirect=%2F');
      expect(authMock.signup).toHaveBeenCalledTimes(1);
    });

    it('returns to step 1 with the duplicate result on the email field when signup reports EMAIL_ALREADY_EXISTS', async () => {
      const user = userEvent.setup();
      authMock.signup.mockRejectedValueOnce(
        new ApiError('HTTP', '이미 가입된 이메일입니다.', {
          status: 409,
          serverCode: 'EMAIL_ALREADY_EXISTS',
        }),
      );
      render(<SignupPageView />);

      await passRealEmailStep(user);
      await passRealPasswordStep(user);
      await acceptRequiredTerms(user);
      await user.click(screen.getByRole('button', { name: '가입하기' }));

      expect(
        await screen.findByRole('heading', { level: 2, name: '이메일 확인' }),
      ).toBeInTheDocument();
      expect(
        screen.getByText(DUPLICATE_EMAIL_MESSAGE, { selector: '[role="status"]' }),
      ).toBeInTheDocument();
      expect(screen.getByRole('textbox', { name: '이메일' })).toHaveAttribute(
        'aria-invalid',
        'true',
      );
      expect(screen.getByRole('textbox', { name: '이메일 인증번호' })).toBeDisabled();
      expect(authMock.isEmailAvailable).not.toHaveBeenCalled();
    });

    it('asks for re-verification and keeps the typed profile when signup reports EMAIL_VERIFICATION_REQUIRED', async () => {
      const user = userEvent.setup();
      authMock.signup.mockRejectedValueOnce(
        new ApiError('HTTP', '이메일 인증', {
          status: 400,
          serverCode: 'EMAIL_VERIFICATION_REQUIRED',
        }),
      );
      render(<SignupPageView />);

      await passRealEmailStep(user);
      await passRealPasswordStep(user);
      await acceptRequiredTerms(user);
      await user.click(screen.getByRole('button', { name: '가입하기' }));

      expect(await screen.findByRole('alert')).toHaveTextContent(
        '이메일 인증을 먼저 해 주세요. 인증 후 30분이 지났다면 다시 인증해 주세요.',
      );
      expect(screen.getByRole('heading', { level: 2, name: '이메일 확인' })).toBeInTheDocument();
      expect(screen.getByRole('textbox', { name: '이메일 인증번호' })).toBeDisabled();
      expect(screen.getByRole('textbox', { name: '이메일' })).toHaveValue('member@example.com');
    });

    it('shows the field name when signup rejects an invalid input with fieldErrors', async () => {
      const user = userEvent.setup();
      authMock.signup.mockRejectedValueOnce(
        new ApiError('HTTP', '입력값', {
          status: 400,
          serverCode: 'INVALID_INPUT',
          fieldErrors: [{ field: 'password', reason: 'invalid' }],
        }),
      );
      render(<SignupPageView />);

      await passRealEmailStep(user);
      await passRealPasswordStep(user);
      await acceptRequiredTerms(user);
      await user.click(screen.getByRole('button', { name: '가입하기' }));

      expect(await screen.findByRole('alert')).toHaveTextContent(
        '입력값을 확인해 주세요: 비밀번호',
      );
    });

    it('explains the identity verification requirement instead of showing a phone step', async () => {
      const user = userEvent.setup();
      authMock.signup.mockRejectedValueOnce(
        new ApiError('HTTP', '본인인증', {
          status: 400,
          serverCode: 'IDENTITY_VERIFICATION_REQUIRED',
        }),
      );
      render(<SignupPageView />);

      await passRealEmailStep(user);
      await passRealPasswordStep(user);
      await acceptRequiredTerms(user);
      await user.click(screen.getByRole('button', { name: '가입하기' }));

      expect(await screen.findByRole('alert')).toHaveTextContent(
        '휴대폰 본인인증이 필요한 가입 정책입니다.',
      );
      expect(document.querySelector('input[name="phone"]')).toBeNull();
    });

    it('clears the duplicate result after a successful resend to the same email that followed a 409', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      const user = userEvent.setup();
      authMock.signup.mockRejectedValueOnce(
        new ApiError('HTTP', '이미 가입된 이메일입니다.', {
          status: 409,
          serverCode: 'EMAIL_ALREADY_EXISTS',
        }),
      );
      render(<SignupPageView />);

      await passRealEmailStep(user);
      await passRealPasswordStep(user);
      await acceptRequiredTerms(user);
      await user.click(screen.getByRole('button', { name: '가입하기' }));
      expect(
        await screen.findByText(DUPLICATE_EMAIL_MESSAGE, { selector: '[role="status"]' }),
      ).toBeInTheDocument();

      // 재발송 대기가 끝나면 같은 이메일로 다시 보냅니다. 그러면 지난 중복 결과는 지워집니다.
      act(() => {
        vi.advanceTimersByTime(60_000);
      });
      await user.click(screen.getByRole('button', { name: '인증 번호 받기' }));
      await screen.findByText(SEND_DONE_MESSAGE);

      expect(screen.queryByText(DUPLICATE_EMAIL_MESSAGE)).not.toBeInTheDocument();
      expect(screen.getByRole('textbox', { name: '이메일' })).not.toHaveAttribute('aria-invalid');
      // 중복 결과가 없으니 다음 단계의 막힘 사유는 인증 확인 쪽입니다.
      expect(
        screen.getByText('이메일 인증번호를 받아 입력하고 확인해 주세요.'),
      ).toBeInTheDocument();
      expect(authMock.isEmailAvailable).not.toHaveBeenCalled();
    });

    it('shows the duplicate message, not the network message, when sending reports EMAIL_ALREADY_EXISTS', async () => {
      const user = userEvent.setup();
      authMock.sendSignupEmailCode.mockRejectedValueOnce(
        new ApiError('HTTP', '이미 가입된 이메일입니다.', {
          status: 409,
          serverCode: 'EMAIL_ALREADY_EXISTS',
        }),
      );
      render(<SignupPageView />);

      await user.type(screen.getByRole('textbox', { name: '이메일' }), 'member@example.com');
      await user.click(screen.getByRole('button', { name: '인증 번호 받기' }));

      expect(await screen.findByRole('alert')).toHaveTextContent(DUPLICATE_EMAIL_MESSAGE);
      expect(screen.queryByText(NETWORK_FAILURE_MESSAGE)).not.toBeInTheDocument();
    });

    it('moves focus to the completion heading and announces the completion message as a status', async () => {
      const user = userEvent.setup();
      authMock.signup.mockRejectedValueOnce(new SignupAutoLoginError());
      render(<SignupPageView />);

      await passRealEmailStep(user);
      await passRealPasswordStep(user);
      await acceptRequiredTerms(user);
      await user.click(screen.getByRole('button', { name: '가입하기' }));

      const completionHeading = await screen.findByRole('heading', { level: 2, name: '가입 완료' });
      expect(completionHeading).toHaveFocus();
      expect(screen.getByRole('status')).toHaveTextContent(SIGNUP_COMPLETED_MESSAGE);
    });

    it('ignores a late send response from before the email was changed back to the same address', async () => {
      const user = userEvent.setup();
      let resolvePendingSend: (value: { expiresAt: string }) => void = () => undefined;
      authMock.sendSignupEmailCode.mockReturnValueOnce(
        new Promise<{ expiresAt: string }>((resolve) => {
          resolvePendingSend = resolve;
        }),
      );
      render(<SignupPageView />);

      const emailInput = screen.getByRole('textbox', { name: '이메일' });
      await user.type(emailInput, 'first@example.com');
      await user.click(screen.getByRole('button', { name: '인증 번호 받기' }));
      await user.type(emailInput, 'x');
      await user.keyboard('{Backspace}');
      expect(emailInput).toHaveValue('first@example.com');

      await act(async () => resolvePendingSend({ expiresAt: futureIso(180) }));

      // 이메일이 같은 값으로 돌아왔어도 바뀌기 전에 보낸 응답은 적용하지 않습니다.
      expect(screen.queryByText(SEND_DONE_MESSAGE)).not.toBeInTheDocument();
      expect(screen.getByRole('textbox', { name: '이메일 인증번호' })).toBeDisabled();
    });

    it('ignores a late confirm response from before the email was changed back to the same address', async () => {
      const user = userEvent.setup();
      let resolvePendingConfirm: (value: {
        verificationToken: string;
        expiresAt: string;
      }) => void = () => undefined;
      authMock.confirmSignupEmailCode.mockReturnValueOnce(
        new Promise<{ verificationToken: string; expiresAt: string }>((resolve) => {
          resolvePendingConfirm = resolve;
        }),
      );
      render(<SignupPageView />);

      const emailInput = screen.getByRole('textbox', { name: '이메일' });
      await user.type(emailInput, 'first@example.com');
      await user.click(screen.getByRole('button', { name: '인증 번호 받기' }));
      await screen.findByText(SEND_DONE_MESSAGE);
      await user.type(screen.getByRole('textbox', { name: '이메일 인증번호' }), 'aB3dE9');
      await user.click(screen.getByRole('button', { name: '인증 확인' }));
      await user.type(emailInput, 'x');
      await user.keyboard('{Backspace}');

      await act(async () =>
        resolvePendingConfirm({ verificationToken: 'vt-late', expiresAt: futureIso(1800) }),
      );

      expect(screen.queryByText(CODE_VERIFIED_MESSAGE)).not.toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: '다음' }));
      expect(screen.getByRole('heading', { level: 2, name: '이메일 확인' })).toBeInTheDocument();
      expect(screen.getByText('인증 번호 받기를 눌러 이메일을 확인해 주세요.')).toBeInTheDocument();
      expect(authMock.signup).not.toHaveBeenCalled();
    });

    it('drops the verification token and the verified state when the 30 minute window expires', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      const user = userEvent.setup();
      // 가입 마감 시각을 2초 뒤로 두고, 시간이 지나면 인증 완료 상태가 풀리는지 봅니다.
      authMock.confirmSignupEmailCode.mockResolvedValueOnce({
        verificationToken: 'vt-1',
        expiresAt: futureIso(2),
      });
      render(<SignupPageView />);

      await verifyRealEmailStep(user);
      act(() => {
        vi.advanceTimersByTime(3_000);
      });

      expect(screen.queryByText(CODE_VERIFIED_MESSAGE)).not.toBeInTheDocument();
      // 보낸 인증번호 상태도 함께 비워져 입력란이 잠기고, 다음 단계는 인증번호 받기부터 요구합니다.
      expect(screen.getByRole('textbox', { name: '이메일 인증번호' })).toBeDisabled();
      expect(screen.getByRole('textbox', { name: '이메일 인증번호' })).toHaveValue('');
      expect(screen.getByRole('button', { name: '인증 확인' })).toBeDisabled();
      await user.click(screen.getByRole('button', { name: '다음' }));
      expect(screen.getByRole('heading', { level: 2, name: '이메일 확인' })).toBeInTheDocument();
      expect(screen.getByText('인증 번호 받기를 눌러 이메일을 확인해 주세요.')).toBeInTheDocument();
      expect(authMock.signup).not.toHaveBeenCalled();

      // 재발송 대기(60초)가 끝나면 인증번호를 다시 받아야 입력란이 다시 열립니다.
      act(() => {
        vi.advanceTimersByTime(60_000);
      });
      await user.click(screen.getByRole('button', { name: '인증 번호 받기' }));
      await screen.findByText(SEND_DONE_MESSAGE);
      expect(authMock.sendSignupEmailCode).toHaveBeenCalledTimes(2);
      expect(screen.getByRole('textbox', { name: '이메일 인증번호' })).toBeEnabled();
    });

    it('ignores a late confirm response for the old code after a resend finishes', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      const user = userEvent.setup();
      let resolvePendingConfirm: (value: {
        verificationToken: string;
        expiresAt: string;
      }) => void = () => undefined;
      authMock.confirmSignupEmailCode.mockReturnValueOnce(
        new Promise<{ verificationToken: string; expiresAt: string }>((resolve) => {
          resolvePendingConfirm = resolve;
        }),
      );
      render(<SignupPageView />);

      await user.type(screen.getByRole('textbox', { name: '이메일' }), 'member@example.com');
      await user.click(screen.getByRole('button', { name: '인증 번호 받기' }));
      await screen.findByText(SEND_DONE_MESSAGE);
      await user.type(screen.getByRole('textbox', { name: '이메일 인증번호' }), 'aB3dE9');
      await user.click(screen.getByRole('button', { name: '인증 확인' }));

      // 확인 요청이 아직 끝나지 않은 동안 재발송 대기가 끝나고, 새 인증번호가 나옵니다.
      act(() => {
        vi.advanceTimersByTime(60_000);
      });
      await user.click(screen.getByRole('button', { name: '인증 번호 받기' }));
      await screen.findByText(SEND_DONE_MESSAGE);

      // 옛 인증번호의 확인 응답이 뒤늦게 도착해도 인증 완료로 바뀌지 않고 토큰도 설정되지 않습니다.
      await act(async () =>
        resolvePendingConfirm({ verificationToken: 'vt-old', expiresAt: futureIso(1800) }),
      );

      expect(screen.queryByText(CODE_VERIFIED_MESSAGE)).not.toBeInTheDocument();
      expect(screen.getByRole('textbox', { name: '이메일 인증번호' })).toBeEnabled();
      expect(
        screen.getByText('이메일 인증번호를 받아 입력하고 확인해 주세요.'),
      ).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: '다음' }));
      expect(screen.getByRole('heading', { level: 2, name: '이메일 확인' })).toBeInTheDocument();
      expect(authMock.signup).not.toHaveBeenCalled();
    });

    it('shows the verification-required notice on step 3 when the window expires there, keeps the step, and goes back to step 1 on request', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      const user = userEvent.setup();
      // 가입 마감 시각을 30초 뒤로 두고, 3단계에 있는 동안 마감이 지나게 합니다.
      authMock.confirmSignupEmailCode.mockResolvedValueOnce({
        verificationToken: 'vt-1',
        expiresAt: futureIso(30),
      });
      render(<SignupPageView />);

      await passRealEmailStep(user);
      await passRealPasswordStep(user);
      await acceptRequiredTerms(user);
      act(() => {
        vi.advanceTimersByTime(31_000);
      });

      expect(await screen.findByRole('alert')).toHaveTextContent(VERIFICATION_REQUIRED_MESSAGE);
      expect(
        screen.getByRole('heading', { level: 2, name: '약관 동의와 가입' }),
      ).toBeInTheDocument();
      const submitButton = screen.getByRole('button', { name: '가입하기' });
      expect(submitButton).toBeDisabled();
      // 가입하기 버튼은 화면에 보이는 이유 문구를 가리킵니다.
      const reasonId = submitButton.getAttribute('aria-describedby') ?? '';
      expect(document.getElementById(reasonId)).toHaveTextContent(VERIFICATION_REQUIRED_MESSAGE);

      await user.click(screen.getByRole('button', { name: '이메일 인증으로 이동' }));
      expect(
        await screen.findByRole('heading', { level: 2, name: '이메일 확인' }),
      ).toBeInTheDocument();
      expect(authMock.signup).not.toHaveBeenCalled();
    });

    it('shows the check-status message and keeps the form when the signup outcome is unknown', async () => {
      const user = userEvent.setup();
      authMock.signup.mockRejectedValueOnce(new SignupOutcomeUnknownError());
      render(<SignupPageView />);

      await passRealEmailStep(user);
      await passRealPasswordStep(user);
      await acceptRequiredTerms(user);
      await user.click(screen.getByRole('button', { name: '가입하기' }));

      expect(await screen.findByRole('alert')).toHaveTextContent(SIGNUP_OUTCOME_UNKNOWN_MESSAGE);
      expect(screen.queryByText(SIGNUP_COMPLETED_MESSAGE)).not.toBeInTheDocument();
      expect(
        screen.getByRole('heading', { level: 2, name: '약관 동의와 가입' }),
      ).toBeInTheDocument();
      // 입력값을 지우지 않았으므로 가입하기는 다시 누를 수 있고, 로그인으로 가는 버튼이 있습니다.
      expect(screen.getByRole('button', { name: '가입하기' })).toBeEnabled();
      expect(screen.getByRole('button', { name: '로그인하기' })).toBeInTheDocument();
      expect(routerMock.replace).not.toHaveBeenCalled();

      // 2단계로 돌아가도 비밀번호 입력값은 그대로 남아 있습니다.
      await user.click(screen.getByRole('button', { name: '이전' }));
      await screen.findByRole('heading', { level: 2, name: '비밀번호와 이름 입력' });
      expect(screen.getByPlaceholderText('비밀번호를 입력해 주세요')).toHaveValue('password123');
      expect(screen.getByPlaceholderText('비밀번호를 한 번 더 입력해 주세요')).toHaveValue(
        'password123',
      );
      await user.click(screen.getByRole('button', { name: '다음' }));
      await screen.findByRole('heading', { level: 2, name: '약관 동의와 가입' });
      expect(screen.getByRole('button', { name: '가입하기' })).toBeEnabled();
      // 2단계의 다음 버튼을 눌러도 가입 요청이 나가지 않습니다(처음 한 번만 호출됨).
      expect(authMock.signup).toHaveBeenCalledTimes(1);

      await user.click(screen.getByRole('button', { name: '로그인하기' }));
      expect(routerMock.replace).toHaveBeenCalledWith('/login?redirect=%2F');
    });

    it('clears the password fields after a failed signup and keeps the other inputs', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      const user = userEvent.setup();
      authMock.signup.mockRejectedValueOnce(
        new ApiError('HTTP', '입력값', {
          status: 400,
          serverCode: 'INVALID_INPUT',
          fieldErrors: [{ field: 'name', reason: 'invalid' }],
        }),
      );
      render(<SignupPageView />);

      await passRealEmailStep(user);
      await passRealPasswordStep(user);
      await acceptRequiredTerms(user);
      await user.click(screen.getByRole('button', { name: '가입하기' }));
      await screen.findByRole('alert');
      // 실패 뒤 1단계로 돌아가도 이메일 입력값은 남습니다.
      expect(screen.getByRole('textbox', { name: '이메일' })).toHaveValue('member@example.com');

      await reverifyAfterCooldown(user);
      await user.click(screen.getByRole('button', { name: '다음' }));
      await screen.findByRole('heading', { level: 2, name: '비밀번호와 이름 입력' });
      expect(screen.getByPlaceholderText('비밀번호를 입력해 주세요')).toHaveValue('');
      expect(screen.getByPlaceholderText('비밀번호를 한 번 더 입력해 주세요')).toHaveValue('');
      expect(screen.getByLabelText(/^이름/)).toHaveValue('테스트 회원');
    });

    it('does not read an inherited key such as constructor as a field label', async () => {
      const user = userEvent.setup();
      authMock.signup.mockRejectedValueOnce(
        new ApiError('HTTP', '입력값', {
          status: 400,
          serverCode: 'INVALID_INPUT',
          fieldErrors: [{ field: 'constructor', reason: 'invalid' }],
        }),
      );
      render(<SignupPageView />);

      await passRealEmailStep(user);
      await passRealPasswordStep(user);
      await acceptRequiredTerms(user);
      await user.click(screen.getByRole('button', { name: '가입하기' }));

      // 상속된 키를 항목 이름으로 읽으면 함수 원문이 안내 문구에 섞입니다. 일반 문구만 나와야 합니다.
      expect((await screen.findByRole('alert')).textContent).toBe('입력값을 확인해 주세요.');
    });

    it('shows the security notice and no retry when sending needs a captcha', async () => {
      const user = userEvent.setup();
      authMock.sendSignupEmailCode.mockRejectedValueOnce(
        new ApiError('HTTP', 'captcha', { status: 400, serverCode: 'CAPTCHA_REQUIRED' }),
      );
      render(<SignupPageView />);

      await user.type(screen.getByRole('textbox', { name: '이메일' }), 'member@example.com');
      await user.click(screen.getByRole('button', { name: '인증 번호 받기' }));

      expect(await screen.findByRole('alert')).toHaveTextContent(SECURITY_CHECK_MESSAGE);
      expect(screen.getByRole('textbox', { name: '이메일 인증번호' })).toBeDisabled();
    });

    it('starts a 60 second resend cooldown after a successful send', async () => {
      const user = userEvent.setup();
      render(<SignupPageView />);

      await user.type(screen.getByRole('textbox', { name: '이메일' }), 'member@example.com');
      await user.click(screen.getByRole('button', { name: '인증 번호 받기' }));
      await screen.findByText(SEND_DONE_MESSAGE);

      const cooldownButton = screen.getByRole('button', { name: /초 후 재발송/ });
      expect(cooldownButton).toBeDisabled();
    });

    it('sends only once on a double click while the first send is pending', async () => {
      const user = userEvent.setup();
      let resolvePendingSend: (value: { expiresAt: string }) => void = () => undefined;
      authMock.sendSignupEmailCode.mockReturnValueOnce(
        new Promise<{ expiresAt: string }>((resolve) => {
          resolvePendingSend = resolve;
        }),
      );
      render(<SignupPageView />);

      await user.type(screen.getByRole('textbox', { name: '이메일' }), 'member@example.com');
      await user.dblClick(screen.getByRole('button', { name: '인증 번호 받기' }));
      await act(async () => resolvePendingSend({ expiresAt: futureIso(180) }));

      expect(authMock.sendSignupEmailCode).toHaveBeenCalledTimes(1);
    });

    it('ignores a late send response after the email has been changed', async () => {
      const user = userEvent.setup();
      let resolvePendingSend: (value: { expiresAt: string }) => void = () => undefined;
      authMock.sendSignupEmailCode.mockReturnValueOnce(
        new Promise<{ expiresAt: string }>((resolve) => {
          resolvePendingSend = resolve;
        }),
      );
      render(<SignupPageView />);

      const emailInput = screen.getByRole('textbox', { name: '이메일' });
      await user.type(emailInput, 'first@example.com');
      await user.click(screen.getByRole('button', { name: '인증 번호 받기' }));
      await user.type(emailInput, 'x');
      await act(async () => resolvePendingSend({ expiresAt: futureIso(180) }));

      expect(screen.queryByText(SEND_DONE_MESSAGE)).not.toBeInTheDocument();
      expect(screen.getByRole('textbox', { name: '이메일 인증번호' })).toBeDisabled();
    });

    it('keeps the next step blocked and never submits with the earlier token after the email changes on step 1', async () => {
      const user = userEvent.setup();
      render(<SignupPageView />);

      await verifyRealEmailStep(user);
      await user.click(screen.getByRole('button', { name: '다음' }));
      await screen.findByRole('heading', { level: 2, name: '비밀번호와 이름 입력' });
      await user.click(screen.getByRole('button', { name: '이전' }));
      await screen.findByRole('heading', { level: 2, name: '이메일 확인' });

      await user.type(screen.getByRole('textbox', { name: '이메일' }), 'x');

      expect(screen.getByRole('textbox', { name: '이메일 인증번호' })).toBeDisabled();
      expect(screen.queryByText(CODE_VERIFIED_MESSAGE)).not.toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: '다음' }));
      expect(screen.getByRole('heading', { level: 2, name: '이메일 확인' })).toBeInTheDocument();
      expect(screen.getByText('인증 번호 받기를 눌러 이메일을 확인해 주세요.')).toBeInTheDocument();
      // 1단계 폼을 제출(Enter 경로)해도 다음 단계 게이트에서 막혀 가입 요청이 나가지 않습니다.
      fireEvent.submit(screen.getByRole('button', { name: '다음' }).closest('form')!);
      expect(screen.getByRole('heading', { level: 2, name: '이메일 확인' })).toBeInTheDocument();
      expect(authMock.signup).not.toHaveBeenCalled();
    });

    it('blocks a password with spaces or more than 64 characters before the request', async () => {
      const user = userEvent.setup();
      render(<SignupPageView />);

      await passRealEmailStep(user);
      await user.type(screen.getByPlaceholderText('비밀번호를 입력해 주세요'), 'pass word1');
      await user.type(
        screen.getByPlaceholderText('비밀번호를 한 번 더 입력해 주세요'),
        'pass word1',
      );
      await user.type(screen.getByLabelText(/^이름/), '테스트 회원');
      await user.click(screen.getByRole('button', { name: '다음' }));
      expect(
        screen.getByRole('heading', { level: 2, name: '비밀번호와 이름 입력' }),
      ).toBeInTheDocument();
      expect(screen.getByText(REAL_PASSWORD_STEP_ISSUE)).toBeInTheDocument();

      await user.clear(screen.getByPlaceholderText('비밀번호를 입력해 주세요'));
      await user.clear(screen.getByPlaceholderText('비밀번호를 한 번 더 입력해 주세요'));
      const longPassword = 'a1'.repeat(33);
      await user.type(screen.getByPlaceholderText('비밀번호를 입력해 주세요'), longPassword);
      await user.type(
        screen.getByPlaceholderText('비밀번호를 한 번 더 입력해 주세요'),
        longPassword,
      );
      await user.click(screen.getByRole('button', { name: '다음' }));
      expect(screen.getByText(REAL_PASSWORD_STEP_ISSUE)).toBeInTheDocument();
      expect(authMock.signup).not.toHaveBeenCalled();
    });

    it('asks for the email confirmation first in real mode without calling the duplicate check', async () => {
      const user = userEvent.setup();
      render(<SignupPageView />);

      await user.type(screen.getByRole('textbox', { name: '이메일' }), 'member@example.com');
      await user.click(screen.getByRole('button', { name: '다음' }));
      expect(screen.getByRole('heading', { level: 2, name: '이메일 확인' })).toBeInTheDocument();
      expect(screen.getByText('인증 번호 받기를 눌러 이메일을 확인해 주세요.')).toBeInTheDocument();
      expect(authMock.isEmailAvailable).not.toHaveBeenCalled();
      expect(authMock.signup).not.toHaveBeenCalled();
    });

    it('does not show the mock email code helper while the real code is counting down', async () => {
      const user = userEvent.setup();
      render(<SignupPageView />);

      await user.type(screen.getByRole('textbox', { name: '이메일' }), 'member@example.com');
      await user.click(screen.getByRole('button', { name: '인증 번호 받기' }));
      await screen.findByText(SEND_DONE_MESSAGE);

      expect(screen.getByText(/남은 시간 0[0-3]:\d{2}/)).toBeInTheDocument();
      expect(document.body.textContent ?? '').not.toMatch(MOCK_ONLY_TEXT_PATTERN);
    });
  });
});
