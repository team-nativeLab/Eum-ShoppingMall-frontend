import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminRecommendedKeywordsPage } from './AdminRecommendedKeywordsPage';

const mocks = vi.hoisted(() => ({
  getShopApi: vi.fn(),
  getKeywords: vi.fn(),
  saveKeywords: vi.fn(),
}));
vi.mock('@/lib/shop-api', () => ({ getShopApi: mocks.getShopApi }));

function createWrapper() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return function QueryWrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  };
}

describe('AdminRecommendedKeywordsPage', () => {
  beforeEach(() => {
    mocks.getKeywords.mockReset().mockResolvedValue(['안전모', '보안경']);
    mocks.saveKeywords.mockReset().mockResolvedValue(['안전모', '장갑']);
    mocks.getShopApi.mockResolvedValue({
      search: {
        getAdminRecommendedKeywords: mocks.getKeywords,
        saveAdminRecommendedKeywords: mocks.saveKeywords,
      },
    });
  });

  it('saves the full ordered list and displays the server-sanitized response', async () => {
    const user = userEvent.setup();
    render(<AdminRecommendedKeywordsPage />, { wrapper: createWrapper() });
    await user.clear(await screen.findByLabelText('추천 검색어 2'));
    await user.type(screen.getByLabelText('추천 검색어 2'), '  장갑  ');
    await user.click(screen.getByRole('button', { name: '저장' }));

    await waitFor(() => expect(mocks.saveKeywords).toHaveBeenCalledWith(['안전모', '  장갑  ']));
    expect(await screen.findByDisplayValue('장갑')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(
      '서버가 정리한 추천 검색어 목록을 반영했습니다.',
    );
  });

  it('enforces the server item count and 30-character limit in the form', async () => {
    const user = userEvent.setup();
    mocks.getKeywords.mockResolvedValue(['a'.repeat(30)]);
    render(<AdminRecommendedKeywordsPage />, { wrapper: createWrapper() });
    const input = await screen.findByLabelText('추천 검색어 1');
    expect(input).toHaveAttribute('maxLength', '30');
    await user.click(screen.getByRole('button', { name: '항목 추가' }));
    expect(screen.getByLabelText('추천 검색어 2')).toBeInTheDocument();
    expect(mocks.saveKeywords).not.toHaveBeenCalled();
  });
});
