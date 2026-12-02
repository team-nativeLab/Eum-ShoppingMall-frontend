import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ApiError } from '@eum/api/errors';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SocialAccountsSection } from './social-accounts-section';

const mocks = vi.hoisted(() => ({ get: vi.fn(), unlink: vi.fn() }));
vi.mock('@/lib/member-auth', () => ({
  getMemberAuth: async () => ({ getSocialAccounts: mocks.get, unlinkSocialAccount: mocks.unlink }),
}));
vi.mock('@/lib/api-config', () => ({ getWebApiConfig: () => ({ mode: 'real' }) }));

function renderSection(memberId = 'member-1') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <SocialAccountsSection memberId={memberId} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mocks.get.mockReset();
  mocks.unlink.mockReset();
});

describe('SocialAccountsSection', () => {
  it('shows loading then empty state, and retries a failed load', async () => {
    mocks.get.mockResolvedValueOnce([]);
    renderSection();
    expect(screen.getByRole('status')).toHaveTextContent('불러오는 중');
    await screen.findByText('연결된 소셜 계정이 없습니다.');
  });

  it('shows an error and retries a failed load', async () => {
    mocks.get.mockRejectedValueOnce(new Error('network')).mockResolvedValueOnce([]);
    renderSection();
    await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('button', { name: '다시 시도' }));
    await screen.findByText('연결된 소셜 계정이 없습니다.');
    await waitFor(() => expect(mocks.get).toHaveBeenCalledTimes(2));
  });

  it('deletes once after confirmation and refreshes the list', async () => {
    mocks.get.mockResolvedValue([
      { provider: 'kakao', email: 'k@example.test', linkedAt: '2026-11-01' },
    ]);
    let finish!: () => void;
    mocks.unlink.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    renderSection();
    await screen.findByText('k@example.test');
    fireEvent.click(screen.getByRole('button', { name: '연결 해제' }));
    const dialog = screen.getByRole('dialog', { name: '소셜 계정 연결 해제' });
    fireEvent.click(within(dialog).getByRole('button', { name: '연결 해제' }));
    await waitFor(() => expect(mocks.unlink).toHaveBeenCalledTimes(1));
    fireEvent.click(within(dialog).getByRole('button', { name: '해제 중…' }));
    expect(mocks.unlink).toHaveBeenCalledTimes(1);
    finish();
    await waitFor(() => expect(mocks.get).toHaveBeenCalledTimes(2));
  });

  it('shows last-login-method guidance on 409 and synchronizes after a 404 without retrying DELETE', async () => {
    mocks.get.mockResolvedValue([
      { provider: 'google', email: 'g@example.test', linkedAt: '2026-11-01' },
    ]);
    mocks.unlink.mockRejectedValueOnce(
      new ApiError('HTTP', 'conflict', { serverCode: 'SOCIAL_UNLINK_NOT_ALLOWED', status: 409 }),
    );
    renderSection();
    await screen.findByText('g@example.test');
    fireEvent.click(screen.getByRole('button', { name: '연결 해제' }));
    const dialog = screen.getByRole('dialog', { name: '소셜 계정 연결 해제' });
    fireEvent.click(within(dialog).getByRole('button', { name: '연결 해제' }));
    expect(await within(dialog).findByText(/로그인 수단은 하나 이상/)).toBeInTheDocument();
    expect(mocks.unlink).toHaveBeenCalledTimes(1);
  });

  it('refetches after 404 without repeating DELETE', async () => {
    mocks.get.mockResolvedValue([
      { provider: 'google', email: 'g@example.test', linkedAt: '2026-11-01' },
    ]);
    mocks.unlink.mockRejectedValueOnce(
      new ApiError('NOT_FOUND', 'missing', {
        serverCode: 'SOCIAL_ACCOUNT_NOT_LINKED',
        status: 404,
      }),
    );
    renderSection();
    await screen.findByText('g@example.test');
    fireEvent.click(screen.getByRole('button', { name: '연결 해제' }));
    const dialog = screen.getByRole('dialog', { name: '소셜 계정 연결 해제' });
    fireEvent.click(within(dialog).getByRole('button', { name: '연결 해제' }));
    await screen.findByText(/최신 정보를 확인했습니다/);
    await waitFor(() => expect(mocks.get).toHaveBeenCalledTimes(2));
    expect(mocks.unlink).toHaveBeenCalledTimes(1);
  });

  it('clears the selected account when the member changes', async () => {
    mocks.get
      .mockResolvedValueOnce([
        { provider: 'kakao', email: 'old@example.test', linkedAt: '2026-11-01' },
      ])
      .mockResolvedValueOnce([
        { provider: 'google', email: 'new@example.test', linkedAt: '2026-11-02' },
      ]);
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const view = render(
      <QueryClientProvider client={queryClient}>
        <SocialAccountsSection key="member-old" memberId="member-old" />
      </QueryClientProvider>,
    );
    await screen.findByText('old@example.test');
    fireEvent.click(screen.getByRole('button', { name: '연결 해제' }));
    expect(screen.getByRole('dialog', { name: '소셜 계정 연결 해제' })).toHaveTextContent(
      'old@example.test',
    );

    view.rerender(
      <QueryClientProvider client={queryClient}>
        <SocialAccountsSection key="member-new" memberId="member-new" />
      </QueryClientProvider>,
    );

    await screen.findByText('new@example.test');
    expect(screen.queryByRole('dialog', { name: '소셜 계정 연결 해제' })).not.toBeInTheDocument();
    expect(screen.queryByText('old@example.test')).not.toBeInTheDocument();
    expect(mocks.unlink).not.toHaveBeenCalled();

    view.rerender(
      <QueryClientProvider client={queryClient}>
        <SocialAccountsSection key="member-old" memberId="member-old" />
      </QueryClientProvider>,
    );

    await screen.findByText('old@example.test');
    expect(screen.queryByRole('dialog', { name: '소셜 계정 연결 해제' })).not.toBeInTheDocument();
    expect(screen.queryByText(/old@example\.test.*연결을 해제할까요/)).not.toBeInTheDocument();
  });
});
