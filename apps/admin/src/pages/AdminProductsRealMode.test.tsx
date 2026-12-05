import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import type {
  AdminProductDetailResponse,
  AdminProductSummaryResponse,
  Category,
} from '@eum/api/types';
import { AdminProductFormPage } from './AdminProductFormPage';
import { AdminProductsPage } from './AdminProductsPage';

const mocks = vi.hoisted(() => ({ getShopApi: vi.fn() }));
vi.mock('@/lib/shop-api', () => ({ getShopApi: mocks.getShopApi }));

const categories: Category[] = [
  {
    id: '3',
    slug: 'safety',
    name: '안전용품',
    parentId: null,
    description: null,
    iconKey: null,
  },
];
const summary: AdminProductSummaryResponse = {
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
const detail: AdminProductDetailResponse = {
  ...summary,
  description: '설명',
  skus: [{ id: '1201', optionName: '기본', price: 12000, stock: 4, active: true }],
  updatedAt: '2026-11-02T00:00:00Z',
  modelName: null,
  summary: null,
  countryOfOrigin: null,
  shippingEstimate: null,
};

function renderRoute(path: string) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const router = createMemoryRouter(
    [
      { path: '/products', element: <AdminProductsPage /> },
      { path: '/products/:productId', element: <AdminProductFormPage /> },
    ],
    { initialEntries: [path] },
  );
  return render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

describe('Admin products API integration', () => {
  it('uses Swagger filters and server pagination and exposes real product write entry points', async () => {
    const adminPage = vi.fn().mockResolvedValue({
      items: [summary],
      page: 1,
      pageSize: 20,
      totalCount: 31,
    });
    mocks.getShopApi.mockResolvedValue({
      products: { adminPage },
      categories: { adminList: vi.fn().mockResolvedValue(categories) },
    });
    const user = userEvent.setup();
    renderRoute('/products');
    await screen.findByText('안전모');
    await user.type(screen.getByLabelText('상품명 검색'), '모자');
    await user.selectOptions(screen.getByLabelText('카테고리'), '3');
    await user.selectOptions(screen.getByLabelText('상품 상태'), 'HIDDEN');
    await user.click(screen.getByRole('button', { name: '검색' }));
    await waitFor(() =>
      expect(adminPage).toHaveBeenLastCalledWith(
        expect.objectContaining({
          keyword: '모자',
          categoryId: '3',
          status: 'HIDDEN',
          page: 0,
        }),
        expect.anything(),
      ),
    );
    expect(screen.queryByText(/재고\s*4/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '삭제' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '상품 등록' })).toHaveAttribute(
      'href',
      '/products/new',
    );
    expect(screen.getByText('총 31개')).toBeInTheDocument();
  });

  it('creates a product with supported server fields and keeps SKU registration deferred', async () => {
    const createAdmin = vi.fn().mockResolvedValue(detail);
    mocks.getShopApi.mockResolvedValue({ products: { createAdmin } });
    const user = userEvent.setup();
    renderRoute('/products/new');
    await screen.findByRole('heading', { level: 1, name: '상품 등록' });
    await user.type(screen.getByLabelText('상품명'), '안전모');
    await user.clear(screen.getByLabelText('기본 가격'));
    await user.type(screen.getByLabelText('기본 가격'), '12000');
    await user.type(screen.getByLabelText('카테고리 ID'), '3');
    await user.type(screen.getByLabelText('이미지 URL'), '/uploads/helmet.png');
    expect(screen.getByText(/SKU 필드 의미가 확정되기 전까지/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '상품 등록' }));
    await waitFor(() =>
      expect(createAdmin).toHaveBeenCalledWith(
        expect.objectContaining({
          name: '안전모',
          basePrice: 12000,
          status: 'HIDDEN',
          categoryId: 3,
          imageUrl: '/uploads/helmet.png',
        }),
      ),
    );
    expect(createAdmin.mock.calls[0]?.[0]).not.toHaveProperty('skus');
  });

  it('updates the product loaded from getAdminById through the Swagger PATCH method', async () => {
    const updateAdmin = vi.fn().mockResolvedValue({ ...detail, name: '수정된 안전모' });
    const getAdminById = vi.fn().mockResolvedValue(detail);
    mocks.getShopApi.mockResolvedValue({ products: { getAdminById, updateAdmin } });
    const user = userEvent.setup();
    renderRoute('/products/12');
    const nameInput = await screen.findByLabelText('상품명');
    await user.clear(nameInput);
    await user.type(nameInput, '수정된 안전모');
    await user.clear(screen.getByLabelText('설명'));
    await user.click(screen.getByRole('button', { name: '상품 정보 저장' }));
    await waitFor(() =>
      expect(updateAdmin).toHaveBeenCalledWith(
        '12',
        expect.objectContaining({
          name: '수정된 안전모',
          basePrice: 12000,
          description: '',
          imageUrl: '',
          brand: '',
          modelName: '',
          summary: '',
          countryOfOrigin: '',
          shippingEstimate: '',
          listPrice: 0,
        }),
      ),
    );
    expect(getAdminById).toHaveBeenCalledWith('12', expect.anything());
  });

  it('requires confirmation before real product deletion and calls deleteAdmin only after confirm', async () => {
    const deleteAdmin = vi.fn().mockResolvedValue(undefined);
    const adminPage = vi
      .fn()
      .mockResolvedValue({ items: [summary], page: 1, pageSize: 20, totalCount: 1 });
    mocks.getShopApi.mockResolvedValue({
      products: { adminPage, deleteAdmin },
      categories: { adminList: vi.fn().mockResolvedValue(categories) },
    });
    const user = userEvent.setup();
    renderRoute('/products');
    await screen.findByText('안전모');
    await user.click(screen.getByRole('button', { name: '삭제' }));
    expect(deleteAdmin).not.toHaveBeenCalled();
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: '취소' }));
    expect(deleteAdmin).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: '삭제' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: '삭제' }));
    await waitFor(() => expect(deleteAdmin).toHaveBeenCalledWith('12'));
  });

  it('queries deleted products only when the DELETED status filter is explicitly selected', async () => {
    const deletedProduct: AdminProductSummaryResponse = { ...summary, status: 'DELETED' };
    const adminPage = vi
      .fn()
      .mockResolvedValueOnce({ items: [], page: 1, pageSize: 20, totalCount: 0 })
      .mockResolvedValue({ items: [deletedProduct], page: 1, pageSize: 20, totalCount: 1 });
    mocks.getShopApi.mockResolvedValue({
      products: { adminPage },
      categories: { adminList: vi.fn().mockResolvedValue(categories) },
    });
    const user = userEvent.setup();
    renderRoute('/products');

    await screen.findByText('검색 결과 0개');
    expect(adminPage).toHaveBeenLastCalledWith(
      expect.objectContaining({ status: undefined }),
      expect.anything(),
    );

    await user.selectOptions(screen.getByLabelText('상품 상태'), 'DELETED');

    await waitFor(() =>
      expect(adminPage).toHaveBeenLastCalledWith(
        expect.objectContaining({ status: 'DELETED' }),
        expect.anything(),
      ),
    );
    expect(await screen.findByRole('cell', { name: '삭제됨' })).toBeInTheDocument();
  });

  it('loads server SKU details while keeping SKU mutation controls disabled', async () => {
    const createAdminSku = vi.fn();
    const updateAdminSku = vi.fn();
    const adjustAdminSkuStock = vi.fn();
    const deactivateAdminSku = vi.fn();
    const getAdminById = vi.fn().mockResolvedValue(detail);
    mocks.getShopApi.mockResolvedValue({
      products: {
        getAdminById,
        createAdminSku,
        updateAdminSku,
        adjustAdminSkuStock,
        deactivateAdminSku,
      },
    });
    renderRoute('/products/12');

    const skuCard = (await screen.findByText('기본')).closest('article');
    if (!skuCard) throw new Error('SKU 행이 없습니다.');
    expect(getAdminById).toHaveBeenCalledWith('12', expect.anything());
    expect(within(skuCard).getByLabelText('옵션명')).toBeDisabled();
    expect(within(skuCard).getByLabelText('최종 판매가')).toBeDisabled();
    expect(within(skuCard).getByLabelText('재고 증감')).toBeDisabled();
    expect(within(skuCard).getByLabelText('조정 사유')).toBeDisabled();
    expect(within(skuCard).getByRole('button', { name: 'SKU 저장' })).toBeDisabled();
    expect(within(skuCard).getByRole('button', { name: '판매 중지' })).toBeDisabled();
    expect(within(skuCard).getByRole('button', { name: '재고 조정' })).toBeDisabled();
    expect(createAdminSku).not.toHaveBeenCalled();
    expect(updateAdminSku).not.toHaveBeenCalled();
    expect(adjustAdminSkuStock).not.toHaveBeenCalled();
    expect(deactivateAdminSku).not.toHaveBeenCalled();
  });
});
