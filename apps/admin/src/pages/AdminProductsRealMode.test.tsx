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
vi.mock('@/lib/api-config', () => ({
  getAdminApiConfig: () => ({ mode: 'real' }),
}));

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

describe('Admin products real mode', () => {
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
    expect(screen.getByRole('button', { name: '상품 삭제' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '상품 등록' })).toHaveAttribute(
      'href',
      '/products/new',
    );
    expect(screen.getByText('총 31개')).toBeInTheDocument();
  });

  it('creates a real product with Swagger fields and the initial SKU DTO', async () => {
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
    await user.type(screen.getByLabelText('최종 가격'), '12000');
    await user.click(screen.getByRole('button', { name: '상품 등록' }));
    await waitFor(() =>
      expect(createAdmin).toHaveBeenCalledWith(
        expect.objectContaining({
          name: '안전모',
          basePrice: 12000,
          status: 'HIDDEN',
          categoryId: 3,
          imageUrl: '/uploads/helmet.png',
          skus: [{ optionName: '기본', price: 12000, stock: 0 }],
        }),
      ),
    );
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
          status: 'ON_SALE',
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
    await user.click(screen.getByRole('button', { name: '상품 삭제' }));
    expect(deleteAdmin).not.toHaveBeenCalled();
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: '취소' }));
    expect(deleteAdmin).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: '상품 삭제' }));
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

  it('loads existing detail from the detail endpoint and adds SKU through its dedicated API', async () => {
    const createAdminSku = vi.fn().mockResolvedValue({
      ...detail,
      skus: [
        ...detail.skus,
        {
          id: '1202',
          optionName: '대형',
          price: 18000,
          stock: 6,
          active: true,
        },
      ],
    });
    const getAdminById = vi.fn().mockResolvedValue(detail);
    mocks.getShopApi.mockResolvedValue({
      products: { getAdminById, createAdminSku },
    });
    const user = userEvent.setup();
    renderRoute('/products/12');
    await screen.findByText('기본');
    expect(getAdminById).toHaveBeenCalledWith('12', expect.anything());
    const addForm = screen.getByRole('heading', { name: 'SKU 추가' }).closest('form');
    if (!addForm) throw new Error('SKU 추가 폼이 없습니다.');
    await user.type(within(addForm).getByLabelText('옵션명'), '대형');
    await user.type(within(addForm).getByLabelText('최종 판매가'), '18000');
    await user.type(within(addForm).getByLabelText('초기 재고'), '6');
    await user.click(screen.getByRole('button', { name: 'SKU 추가' }));
    await waitFor(() =>
      expect(createAdminSku).toHaveBeenCalledWith('12', {
        optionName: '대형',
        price: 18000,
        stock: 6,
      }),
    );
  });

  it('updates one SKU with its final price and prevents duplicate submissions while pending', async () => {
    let resolveUpdate: ((response: AdminProductDetailResponse) => void) | undefined;
    const updateAdminSku = vi.fn(
      () =>
        new Promise<AdminProductDetailResponse>((resolve) => {
          resolveUpdate = resolve;
        }),
    );
    mocks.getShopApi.mockResolvedValue({
      products: {
        getAdminById: vi.fn().mockResolvedValue(detail),
        updateAdminSku,
      },
    });
    const user = userEvent.setup();
    renderRoute('/products/12');

    const skuCard = (await screen.findByText('기본')).closest('article');
    if (!skuCard) throw new Error('SKU 행이 없습니다.');
    await user.clear(within(skuCard).getByLabelText('옵션명'));
    await user.type(within(skuCard).getByLabelText('옵션명'), '대형');
    await user.clear(within(skuCard).getByLabelText('최종 판매가'));
    await user.type(within(skuCard).getByLabelText('최종 판매가'), '18000');
    await user.click(within(skuCard).getByRole('button', { name: 'SKU 저장' }));
    const pendingButton = await within(skuCard).findByRole('button', {
      name: '저장 중',
    });
    await user.click(pendingButton);

    expect(updateAdminSku).toHaveBeenCalledTimes(1);
    expect(updateAdminSku).toHaveBeenCalledWith('12', '1201', {
      optionName: '대형',
      price: 18000,
    });
    resolveUpdate?.(detail);
    await waitFor(() => expect(pendingButton).not.toBeDisabled());
  });

  it('keeps edited SKU values after an API error and retries with those values', async () => {
    const updateAdminSku = vi
      .fn()
      .mockRejectedValueOnce(new Error('일시적인 오류'))
      .mockResolvedValue(detail);
    mocks.getShopApi.mockResolvedValue({
      products: {
        getAdminById: vi.fn().mockResolvedValue(detail),
        updateAdminSku,
      },
    });
    const user = userEvent.setup();
    renderRoute('/products/12');

    const skuCard = (await screen.findByText('기본')).closest('article');
    if (!skuCard) throw new Error('SKU 행이 없습니다.');
    const optionNameInput = within(skuCard).getByLabelText('옵션명');
    const priceInput = within(skuCard).getByLabelText('최종 판매가');
    await user.clear(optionNameInput);
    await user.type(optionNameInput, '대형');
    await user.clear(priceInput);
    await user.type(priceInput, '18000');
    await user.click(within(skuCard).getByRole('button', { name: 'SKU 저장' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('일시적인 오류');
    expect(optionNameInput).toHaveValue('대형');
    expect(priceInput).toHaveValue(18000);
    await user.click(within(skuCard).getByRole('button', { name: 'SKU 저장' }));
    await waitFor(() => expect(updateAdminSku).toHaveBeenCalledTimes(2));
    expect(updateAdminSku).toHaveBeenLastCalledWith('12', '1201', {
      optionName: '대형',
      price: 18000,
    });
  });

  it('keeps stock adjustment values after an API error and retries with the delta and reason', async () => {
    const adjustAdminSkuStock = vi
      .fn()
      .mockRejectedValueOnce(new Error('재고 조정 실패'))
      .mockResolvedValue(detail);
    mocks.getShopApi.mockResolvedValue({
      products: {
        getAdminById: vi.fn().mockResolvedValue(detail),
        adjustAdminSkuStock,
      },
    });
    const user = userEvent.setup();
    renderRoute('/products/12');

    const skuCard = (await screen.findByText('기본')).closest('article');
    if (!skuCard) throw new Error('SKU 행이 없습니다.');
    const deltaInput = within(skuCard).getByLabelText('재고 증감');
    const reasonInput = within(skuCard).getByLabelText('조정 사유');
    await user.type(deltaInput, '-2');
    await user.type(reasonInput, '파손 반품');
    await user.click(within(skuCard).getByRole('button', { name: '재고 조정' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('재고 조정 실패');
    expect(deltaInput).toHaveValue(-2);
    expect(reasonInput).toHaveValue('파손 반품');
    await user.click(within(skuCard).getByRole('button', { name: '재고 조정' }));
    await waitFor(() => expect(adjustAdminSkuStock).toHaveBeenCalledTimes(2));
    expect(adjustAdminSkuStock).toHaveBeenLastCalledWith('12', '1201', {
      delta: -2,
      reason: '파손 반품',
    });
  });

  it('deactivates an SKU after confirmation and removes its edit controls', async () => {
    const inactiveDetail = {
      ...detail,
      skus: [{ ...detail.skus[0], active: false }],
    };
    const deactivateAdminSku = vi.fn().mockResolvedValue(inactiveDetail);
    mocks.getShopApi.mockResolvedValue({
      products: {
        getAdminById: vi.fn().mockResolvedValue(detail),
        deactivateAdminSku,
      },
    });
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);
    const user = userEvent.setup();
    renderRoute('/products/12');

    const skuCard = (await screen.findByText('기본')).closest('article');
    if (!skuCard) throw new Error('SKU 행이 없습니다.');
    await user.click(within(skuCard).getByRole('button', { name: '판매 중지' }));

    await waitFor(() => expect(deactivateAdminSku).toHaveBeenCalledWith('12', '1201'));
    expect(confirmSpy).toHaveBeenCalledWith('이 SKU 판매를 중지할까요?');
    expect(
      await within(skuCard).findByText('판매 중지된 SKU는 추가 변경을 할 수 없습니다.'),
    ).toBeInTheDocument();
    expect(within(skuCard).queryByRole('button', { name: 'SKU 저장' })).not.toBeInTheDocument();
    expect(within(skuCard).queryByRole('button', { name: '재고 조정' })).not.toBeInTheDocument();
  });

  it('does not expose SKU edit, deactivation, or stock controls for an inactive SKU', async () => {
    const inactiveDetail = {
      ...detail,
      skus: [{ ...detail.skus[0], active: false }],
    };
    const updateAdminSku = vi.fn();
    const deactivateAdminSku = vi.fn();
    const adjustAdminSkuStock = vi.fn();
    mocks.getShopApi.mockResolvedValue({
      products: {
        getAdminById: vi.fn().mockResolvedValue(inactiveDetail),
        updateAdminSku,
        deactivateAdminSku,
        adjustAdminSkuStock,
      },
    });
    renderRoute('/products/12');

    const skuCard = (await screen.findByText('기본')).closest('article');
    if (!skuCard) throw new Error('SKU 행이 없습니다.');
    expect(
      within(skuCard).getByText('판매 중지된 SKU는 추가 변경을 할 수 없습니다.'),
    ).toBeInTheDocument();
    expect(within(skuCard).queryByRole('button', { name: 'SKU 저장' })).not.toBeInTheDocument();
    expect(within(skuCard).queryByRole('button', { name: '판매 중지' })).not.toBeInTheDocument();
    expect(within(skuCard).queryByRole('button', { name: '재고 조정' })).not.toBeInTheDocument();
    expect(updateAdminSku).not.toHaveBeenCalled();
    expect(deactivateAdminSku).not.toHaveBeenCalled();
    expect(adjustAdminSkuStock).not.toHaveBeenCalled();
  });

  it('renders the real-mode Swagger registration form without calling the legacy save method', async () => {
    const products = { saveAdmin: vi.fn() };
    mocks.getShopApi.mockResolvedValue({ products });
    renderRoute('/products/new');
    expect(await screen.findByLabelText('상품명')).toBeInTheDocument();
    expect(products.saveAdmin).not.toHaveBeenCalled();
  });
});
