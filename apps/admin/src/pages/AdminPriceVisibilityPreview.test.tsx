import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import type { AdminProductSummaryResponse, Category } from '@eum/api/types';
import { AdminProductsPage } from './AdminProductsPage';

const mocks = vi.hoisted(() => ({ getShopApi: vi.fn() }));
vi.mock('@/lib/shop-api', () => ({ getShopApi: mocks.getShopApi }));

const categories: Category[] = [
  { id: '3', slug: 'safety', name: '안전용품', parentId: null, description: null, iconKey: null },
];
const product: AdminProductSummaryResponse = {
  id: '12',
  categoryId: '3',
  name: '안전모',
  brand: null,
  imageUrl: null,
  basePrice: 12000,
  listPrice: null,
  priceVisible: true,
  status: 'ON_SALE',
  createdAt: '2026-11-01T00:00:00Z',
  productCode: null,
  supplierId: null,
};

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <AdminProductsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Admin 상품 목록 real API 계약', () => {
  it('서버 상품 페이지의 상태와 금액을 표시하며 실서버 필드 의미를 유지한다', async () => {
    const adminPage = vi.fn().mockResolvedValue({
      items: [product],
      page: 1,
      pageSize: 20,
      totalCount: 1,
    });
    mocks.getShopApi.mockResolvedValue({
      products: { adminPage },
      categories: { adminList: vi.fn().mockResolvedValue(categories) },
    });

    renderPage();

    expect(await screen.findByText('안전모')).toBeInTheDocument();
    expect(screen.getByText('총 1개')).toBeInTheDocument();
    expect(adminPage).toHaveBeenCalledWith(
      expect.objectContaining({ page: 0, pageSize: 20, sort: ['id,DESC'] }),
      expect.anything(),
    );
    expect(
      screen.getByText(/목록의 재고 수량 표시는 목록 응답에 재고 필드가 없어 제공하지 않습니다/),
    ).toBeInTheDocument();
    expect(screen.queryByText(/확인 전까지 보류합니다/)).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /일괄|가격 표시/ })).not.toBeInTheDocument();
  });

  it('상품 상태 필터를 서버 조회에 전달하고 bulk price-visibility 변경을 제공하지 않는다', async () => {
    const adminPage = vi.fn().mockResolvedValue({
      items: [product],
      page: 1,
      pageSize: 20,
      totalCount: 1,
    });
    const updateAdmin = vi.fn();
    mocks.getShopApi.mockResolvedValue({
      products: { adminPage, updateAdmin },
      categories: { adminList: vi.fn().mockResolvedValue(categories) },
    });

    const user = userEvent.setup();
    renderPage();

    await screen.findByText('안전모');
    await user.selectOptions(screen.getByLabelText('상품 상태'), 'HIDDEN');
    await waitFor(() =>
      expect(adminPage).toHaveBeenLastCalledWith(
        expect.objectContaining({ status: 'HIDDEN' }),
        expect.anything(),
      ),
    );
    expect(updateAdmin).not.toHaveBeenCalled();
    expect(
      screen.queryByRole('button', { name: /가격 표시 저장|일괄 저장/ }),
    ).not.toBeInTheDocument();
  });
});
