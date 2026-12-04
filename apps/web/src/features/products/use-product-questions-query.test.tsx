import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemberSessionProvider, useMemberSession } from '@/features/auth/member-session';
import { getMemberAuth } from '@/lib/member-auth';
import { useProductQuestionsQuery } from './use-product-questions-query';

const queryMocks = vi.hoisted(() => ({ listQuestions: vi.fn() }));

vi.mock('@/lib/member-auth', () => ({ getMemberAuth: vi.fn() }));
vi.mock('@/lib/shop-api', () => ({
  getShopApi: async () => ({ products: { listQuestions: queryMocks.listQuestions } }),
}));

const memberA = { id: 'member-a', email: 'a@example.test', name: '회원 A' };
const memberB = { ...memberA, id: 'member-b', email: 'b@example.test', name: '회원 B' };

function QuestionsProbe() {
  const { member, setMember, refreshMember, status } = useMemberSession();
  const questionsQuery = useProductQuestionsQuery('product-12');
  return (
    <div>
      <p>{member?.id ?? 'anonymous'}</p>
      <button type="button" onClick={() => setMember(memberB)}>
        회원 B로 전환
      </button>
      <button type="button" onClick={() => void refreshMember()}>
        세션 새로고침
      </button>
      <p>{status}</p>
      {questionsQuery.data?.items.map((question) => (
        <p key={question.id}>{question.body}</p>
      ))}
    </div>
  );
}

function renderQuestions(children: ReactNode = <QuestionsProbe />) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <MemberSessionProvider>{children}</MemberSessionProvider>
    </QueryClientProvider>,
  );
  return queryClient;
}

beforeEach(() => {
  queryMocks.listQuestions.mockReset();
  vi.mocked(getMemberAuth).mockResolvedValue({
    getCurrentUser: vi.fn(async () => memberA),
    logout: vi.fn(async () => undefined),
  } as never);
});

describe('useProductQuestionsQuery session isolation', () => {
  it('hides member inquiry content during refresh and after session restoration fails', async () => {
    const getCurrentUser = vi.fn(async () => memberA);
    vi.mocked(getMemberAuth).mockResolvedValue({
      getCurrentUser,
      logout: vi.fn(async () => undefined),
    } as never);
    queryMocks.listQuestions.mockResolvedValue({
      items: [{ id: 'question-a', body: '회원 A 비밀 문의 본문' }],
      page: 0,
      pageSize: 1,
      totalCount: 1,
    });
    renderQuestions();
    await screen.findByText('회원 A 비밀 문의 본문');

    getCurrentUser.mockRejectedValueOnce(new Error('session refresh failed'));
    fireEvent.click(screen.getByRole('button', { name: '세션 새로고침' }));
    await screen.findByText('loading');
    expect(screen.queryByText('회원 A 비밀 문의 본문')).not.toBeInTheDocument();

    await screen.findByText('error');
    expect(screen.queryByText('회원 A 비밀 문의 본문')).not.toBeInTheDocument();
    expect(queryMocks.listQuestions).toHaveBeenCalledOnce();
  });

  it('cancels the old member request and ignores its late response after switching members', async () => {
    const pendingRequests: {
      signal: AbortSignal;
      resolve: (result: unknown) => void;
    }[] = [];
    queryMocks.listQuestions.mockImplementation(
      (_productId: string, options: { signal: AbortSignal }) =>
        new Promise((resolve) => pendingRequests.push({ signal: options.signal, resolve })),
    );

    renderQuestions();
    await screen.findByText(memberA.id);
    await waitFor(() => expect(pendingRequests).toHaveLength(1));

    fireEvent.click(screen.getByRole('button', { name: '회원 B로 전환' }));
    await screen.findByText(memberB.id);
    await waitFor(() => expect(pendingRequests).toHaveLength(2));
    expect(pendingRequests[0]?.signal.aborted).toBe(true);

    pendingRequests[1]?.resolve({
      items: [{ id: 'question-b', body: '회원 B 문의 본문' }],
      page: 0,
      pageSize: 1,
      totalCount: 1,
    });
    await screen.findByText('회원 B 문의 본문');

    pendingRequests[0]?.resolve({
      items: [{ id: 'question-a', body: '회원 A 비밀 문의 본문' }],
      page: 0,
      pageSize: 1,
      totalCount: 1,
    });

    await waitFor(() => {
      expect(screen.queryByText('회원 A 비밀 문의 본문')).not.toBeInTheDocument();
      expect(screen.getByText('회원 B 문의 본문')).toBeInTheDocument();
    });
  });
});
