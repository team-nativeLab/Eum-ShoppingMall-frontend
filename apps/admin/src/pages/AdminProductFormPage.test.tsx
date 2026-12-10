import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdminProductDetailResponse } from '@eum/api/types';
import { AdminProductFormPage } from './AdminProductFormPage';

const shopMocks = vi.hoisted(() => ({ getShopApi: vi.fn() }));
vi.mock('@/lib/shop-api', () => ({ getShopApi: shopMocks.getShopApi }));

const detail: AdminProductDetailResponse = {
  id: 'product-12',
  categoryId: '3',
  name: '안전모',
  brand: '한결안전',
  imageUrl: '/uploads/helmet.png',
  basePrice: 12000,
  listPrice: null,
  priceVisible: true,
  status: 'ON_SALE',
  createdAt: '2026-11-01T00:00:00Z',
  productCode: null,
  supplierId: null,
  description: '설명',
  skus: [{ id: 'sku-1201', optionName: '기본', price: 12000, stock: 4, active: true }],
  updatedAt: '2026-11-02T00:00:00Z',
  modelName: null,
  summary: null,
  countryOfOrigin: null,
  shippingEstimate: null,
};

function renderProductForm(path = '/products/new') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(
    [
      { path: '/products/new', element: <AdminProductFormPage /> },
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

describe('Admin real product form API integration', () => {
  beforeEach(() => {
    shopMocks.getShopApi.mockReset();
  });

  it('creates a product with the server create endpoint and does not invent SKU data', async () => {
    const createAdmin = vi.fn().mockResolvedValue(detail);
    shopMocks.getShopApi.mockResolvedValue({
      categories: {
        adminList: vi.fn().mockResolvedValue([{ id: '3', name: '안전용품', parentId: null }]),
      },
      products: { createAdmin },
    });
    const user = userEvent.setup();
    renderProductForm();

    await user.type(await screen.findByLabelText('상품명'), '안전모');
    await user.clear(screen.getByLabelText('기본 가격'));
    await user.type(screen.getByLabelText('기본 가격'), '12000');
    await waitFor(() => expect(screen.getByLabelText('카테고리')).toBeEnabled());
    await user.selectOptions(screen.getByLabelText('카테고리'), '3');
    await user.click(screen.getByRole('button', { name: '상품 등록' }));

    await waitFor(() => expect(createAdmin).toHaveBeenCalledOnce());
    expect(createAdmin).toHaveBeenCalledWith(
      expect.objectContaining({
        name: '안전모',
        basePrice: 12000,
        status: 'HIDDEN',
        categoryId: 3,
      }),
    );
    expect(createAdmin.mock.calls[0]?.[0]).not.toHaveProperty('skus');
  });

  it('loads and updates a product through getAdminById and updateAdmin', async () => {
    const getAdminById = vi.fn().mockResolvedValue(detail);
    const updateAdmin = vi.fn().mockResolvedValue({ ...detail, name: '수정된 안전모' });
    shopMocks.getShopApi.mockResolvedValue({
      categories: {
        adminList: vi.fn().mockResolvedValue([{ id: '3', name: '안전용품', parentId: null }]),
      },
      products: { getAdminById, updateAdmin },
    });
    const user = userEvent.setup();
    renderProductForm('/products/product-12');

    const nameInput = await screen.findByLabelText('상품명');
    expect(nameInput).toHaveValue('안전모');
    await user.clear(nameInput);
    await user.type(nameInput, '수정된 안전모');
    await user.click(screen.getByRole('button', { name: '상품 정보 저장' }));

    await waitFor(() =>
      expect(updateAdmin).toHaveBeenCalledWith(
        'product-12',
        expect.objectContaining({ name: '수정된 안전모', basePrice: 12000 }),
      ),
    );
    expect(getAdminById).toHaveBeenCalledWith('product-12', expect.anything());
  });

  it('sends the selected sales status when editing an existing product', async () => {
    const getAdminById = vi.fn().mockResolvedValue(detail);
    const updateAdmin = vi.fn().mockResolvedValue({ ...detail, status: 'SOLD_OUT' });
    shopMocks.getShopApi.mockResolvedValue({
      categories: {
        adminList: vi.fn().mockResolvedValue([{ id: '3', name: '안전용품', parentId: null }]),
      },
      products: { getAdminById, updateAdmin },
    });
    const user = userEvent.setup();
    renderProductForm('/products/product-12');

    await screen.findByLabelText('상품명');
    await user.selectOptions(screen.getByRole('combobox', { name: /상태/ }), 'SOLD_OUT');
    await user.click(screen.getByRole('button', { name: '상품 정보 저장' }));

    await waitFor(() =>
      expect(updateAdmin).toHaveBeenCalledWith(
        'product-12',
        expect.objectContaining({ status: 'SOLD_OUT' }),
      ),
    );
  });

  it('does not send a status for a deleted product so an update cannot restore it', async () => {
    const deletedDetail: AdminProductDetailResponse = { ...detail, status: 'DELETED' };
    const getAdminById = vi.fn().mockResolvedValue(deletedDetail);
    const updateAdmin = vi.fn().mockResolvedValue(deletedDetail);
    shopMocks.getShopApi.mockResolvedValue({
      categories: {
        adminList: vi.fn().mockResolvedValue([{ id: '3', name: '안전용품', parentId: null }]),
      },
      products: { getAdminById, updateAdmin },
    });
    const user = userEvent.setup();
    renderProductForm('/products/product-12');

    const nameInput = await screen.findByLabelText('상품명');
    expect(screen.getByRole('combobox', { name: /상태/ })).toBeDisabled();
    await user.clear(nameInput);
    await user.type(nameInput, '안전모 2');
    await user.click(screen.getByRole('button', { name: '상품 정보 저장' }));

    await waitFor(() => expect(updateAdmin).toHaveBeenCalledOnce());
    expect(updateAdmin.mock.calls[0]?.[1]).not.toHaveProperty('status');
  });
});
