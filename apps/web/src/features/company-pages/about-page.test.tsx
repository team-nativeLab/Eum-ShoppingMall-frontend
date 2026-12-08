import { ApiError } from '@eum/api/errors';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getShopApi } from '@/lib/shop-api';
import { AboutPageContent } from './about-page';

vi.mock('@/lib/shop-api', () => ({ getShopApi: vi.fn() }));

function mockContentsGet(get: ReturnType<typeof vi.fn>) {
  vi.mocked(getShopApi).mockResolvedValue({
    contents: { get },
  } as unknown as Awaited<ReturnType<typeof getShopApi>>);
}

function renderAboutPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <AboutPageContent />
    </QueryClientProvider>,
  );
}

describe('AboutPageContent', () => {
  beforeEach(() => {
    vi.mocked(getShopApi).mockReset();
  });

  it('404 CONTENT_NOT_FOUND이면 오류 대신 회사 소개 준비 중 상태를 보여 줍니다', async () => {
    mockContentsGet(
      vi.fn().mockRejectedValue(
        new ApiError('NOT_FOUND', 'not registered', {
          status: 404,
          serverCode: 'CONTENT_NOT_FOUND',
        }),
      ),
    );

    renderAboutPage();

    expect(await screen.findByText('회사 소개 준비 중입니다.')).toHaveAttribute('role', 'status');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '다시 시도' })).not.toBeInTheDocument();
    expect(screen.queryByText('회사 소개를 불러오지 못했습니다.')).not.toBeInTheDocument();
  });

  it('등록된 본문이 비어 있으면 준비 중 상태를 보여 줍니다', async () => {
    mockContentsGet(
      vi.fn().mockResolvedValue({ code: 'company', title: '회사 소개', body: '   ' }),
    );

    renderAboutPage();

    expect(await screen.findByText('회사 소개 준비 중입니다.')).toHaveAttribute('role', 'status');
  });

  it('준비 중 상태에서는 1:1 문의 페이지로 가는 링크를 함께 보여 줍니다', async () => {
    mockContentsGet(
      vi.fn().mockRejectedValue(
        new ApiError('NOT_FOUND', 'not registered', {
          status: 404,
          serverCode: 'CONTENT_NOT_FOUND',
        }),
      ),
    );

    renderAboutPage();

    expect(await screen.findByText('회사 소개 준비 중입니다.')).toBeInTheDocument();
    expect(screen.getByText(/궁금한 점은/)).toHaveTextContent(
      '궁금한 점은 1:1 문의로 남겨 주세요.',
    );
    expect(screen.getByRole('link', { name: '1:1 문의' })).toHaveAttribute(
      'href',
      '/support/inquiry',
    );
  });

  it('서버 오류(5xx)이면 오류 안내와 재시도 버튼을 보여 주고 재시도로 본문을 불러옵니다', async () => {
    const get = vi
      .fn()
      .mockRejectedValueOnce(new ApiError('HTTP', 'server down', { status: 500 }))
      .mockResolvedValueOnce({
        code: 'company',
        title: '이음산업건설',
        body: '회사 소개 본문입니다.',
      });
    mockContentsGet(get);

    renderAboutPage();

    expect(await screen.findByRole('alert')).toHaveTextContent('회사 소개를 불러오지 못했습니다.');
    expect(screen.queryByText('회사 소개 준비 중입니다.')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '다시 시도' }));
    expect(await screen.findByText('회사 소개 본문입니다.')).toBeInTheDocument();
    expect(get).toHaveBeenCalledTimes(2);
  });

  it('404이지만 CONTENT_NOT_FOUND가 아니면 실제 오류로 보여 줍니다', async () => {
    mockContentsGet(
      vi.fn().mockRejectedValue(new ApiError('NOT_FOUND', 'other 404', { status: 404 })),
    );

    renderAboutPage();

    expect(await screen.findByRole('alert')).toHaveTextContent('회사 소개를 불러오지 못했습니다.');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('제목이 공백뿐이면 기본 제목 회사 소개를 보여 줍니다', async () => {
    mockContentsGet(
      vi.fn().mockResolvedValue({
        code: 'company',
        title: '   ',
        body: '회사 소개 본문입니다.',
      }),
    );

    renderAboutPage();

    expect(await screen.findByText('회사 소개 본문입니다.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '회사 소개' })).toBeInTheDocument();
  });

  it('등록된 본문을 그대로 표시합니다', async () => {
    mockContentsGet(
      vi.fn().mockResolvedValue({
        code: 'company',
        title: '이음산업건설',
        body: '첫 문단\n둘째 문단',
      }),
    );

    renderAboutPage();

    expect(await screen.findByRole('heading', { name: '이음산업건설' })).toBeInTheDocument();
    expect(screen.getByText(/첫 문단/)).toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });
});
