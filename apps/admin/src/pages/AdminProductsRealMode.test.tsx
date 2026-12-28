import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '@eum/api/errors';
import type {
  AdminProductDetailResponse,
  AdminProductSummaryResponse,
  Category,
} from '@eum/api/types';
import { AdminProductFormPage } from './AdminProductFormPage';
import { AdminProductsPage } from './AdminProductsPage';
import { mockImageDecoding } from '../test-utils/mock-image-decoding';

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
  return {
    ...render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    ),
    queryClient,
  };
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

  it('creates a product with supported fields and selected image files', async () => {
    mockImageDecoding();
    const createAdmin = vi.fn().mockResolvedValue(detail);
    mocks.getShopApi.mockResolvedValue({
      categories: {
        adminList: vi.fn().mockResolvedValue([{ id: '3', name: '안전용품', parentId: null }]),
      },
      products: { createAdmin },
      brands: { adminList: vi.fn().mockResolvedValue([]) },
    });
    const user = userEvent.setup();
    renderRoute('/products/new');
    await screen.findByRole('heading', { level: 1, name: '상품 등록' });
    await user.type(screen.getByLabelText('상품명'), '안전모');
    await user.clear(screen.getByLabelText('기본 가격'));
    await user.type(screen.getByLabelText('기본 가격'), '12000');
    await user.type(screen.getByLabelText(/옵션명/), '기본');
    await user.type(screen.getByLabelText(/최종 판매가/), '12000');
    await user.type(screen.getByLabelText(/초기 재고/), '0');
    expect(screen.getByLabelText(/최종 판매가/)).toHaveValue('12,000');
    expect(screen.getByLabelText(/초기 재고/)).toHaveValue('0');
    await waitFor(() => expect(screen.getByLabelText('카테고리')).toBeEnabled());
    await user.selectOptions(screen.getByLabelText('카테고리'), '3');
    const image = new File(['img'], 'helmet.png', { type: 'image/png' });
    await user.upload(screen.getByLabelText('이미지 파일 선택'), image);
    await screen.findByRole('img', { name: /helmet.png/ });
    expect(createAdmin).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: '상품 등록' }));
    await waitFor(() =>
      expect(createAdmin).toHaveBeenCalledWith(
        expect.objectContaining({
          name: '안전모',
          basePrice: 12000,
          status: 'HIDDEN',
          categoryId: 3,
        }),
        { imageFiles: [image] },
      ),
    );
    expect(createAdmin.mock.calls[0]?.[0]).not.toHaveProperty('imageUrl');
    expect(createAdmin.mock.calls[0]?.[0].skus).toEqual([
      { optionName: '기본', price: 12000, stock: 0 },
    ]);
  });

  it('updates the product loaded from getAdminById through the Swagger PATCH method', async () => {
    const updateAdmin = vi.fn().mockResolvedValue({ ...detail, name: '수정된 안전모' });
    const getAdminById = vi.fn().mockResolvedValue(detail);
    mocks.getShopApi.mockResolvedValue({
      categories: {
        adminList: vi.fn().mockResolvedValue([{ id: '3', name: '안전용품', parentId: null }]),
      },
      products: { getAdminById, updateAdmin },
      brands: { adminList: vi.fn().mockResolvedValue([]) },
    });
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
    expect(updateAdmin.mock.calls[0]).toHaveLength(2);
    expect(updateAdmin.mock.calls[0]?.[1]).not.toHaveProperty('imageUrl');
  });

  it('keeps the existing gallery on cancel and sends selected files only after confirmation', async () => {
    mockImageDecoding();
    const updateAdmin = vi.fn().mockResolvedValue(detail);
    const confirm = vi
      .spyOn(window, 'confirm')
      .mockReturnValueOnce(false)
      .mockReturnValueOnce(true);
    mocks.getShopApi.mockResolvedValue({
      categories: { adminList: vi.fn().mockResolvedValue(categories) },
      brands: { adminList: vi.fn().mockResolvedValue([]) },
      products: {
        getAdminById: vi.fn().mockResolvedValue({
          ...detail,
          imageUrl: '/uploads/old.png',
          images: [{ id: 'old', url: '/uploads/old.png', alt: '기존 이미지' }],
        }),
        updateAdmin,
      },
    });
    const user = userEvent.setup();
    renderRoute('/products/12');
    await screen.findByLabelText('상품명');
    await waitFor(() => expect(screen.getByLabelText('카테고리')).toBeEnabled());
    const image = new File(['new'], 'new.png', { type: 'image/png' });
    await user.upload(screen.getByLabelText('이미지 파일 선택'), image);
    expect(screen.getByRole('img', { name: /new.png/ })).toBeInTheDocument();
    expect(updateAdmin).not.toHaveBeenCalled();
    const save = screen.getByRole('button', { name: '상품 정보 저장' });
    await user.click(save);
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('기존 이미지 전체가 교체'));
    expect(updateAdmin).not.toHaveBeenCalled();
    await user.click(save);
    await waitFor(() => expect(updateAdmin).toHaveBeenCalledOnce());
    expect(updateAdmin).toHaveBeenCalledWith(
      '12',
      expect.not.objectContaining({ imageUrl: expect.anything() }),
      { imageFiles: [image] },
    );
    confirm.mockRestore();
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

  it('loads server SKU details and sends price and stock changes to the SKU endpoints', async () => {
    const user = userEvent.setup();
    const createAdminSku = vi.fn();
    const updateAdminSku = vi.fn().mockResolvedValue(detail);
    const adjustAdminSkuStock = vi.fn().mockResolvedValue({
      ...detail,
      skus: [{ ...detail.skus[0], stock: 2 }],
    });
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
    expect(within(skuCard).getByText('현재 재고: 4개')).toBeInTheDocument();
    expect(getAdminById).toHaveBeenCalledWith('12', expect.anything());
    // 판매 중지는 되돌리는 API가 없어 이번 범위에서 계속 비활성입니다.
    expect(within(skuCard).getByRole('button', { name: '판매 중지' })).toBeDisabled();

    const priceInput = within(skuCard).getByLabelText(/최종 판매가/);
    await user.clear(priceInput);
    await user.type(priceInput, '13000');
    expect(priceInput).toHaveValue('13,000');
    expect(within(skuCard).getByText('판매가 변경: 12,000원 → 13,000원')).toBeInTheDocument();
    expect(priceInput).toHaveAccessibleDescription('원 판매가 변경: 12,000원 → 13,000원');
    await user.click(within(skuCard).getByRole('button', { name: '옵션 저장' }));
    await waitFor(() =>
      expect(updateAdminSku).toHaveBeenCalledWith('12', '1201', {
        optionName: '기본',
        price: 13000,
      }),
    );

    await user.selectOptions(within(skuCard).getByLabelText('재고 조정 방향'), 'out');
    await user.type(within(skuCard).getByLabelText('재고 조정 수량'), '2');
    expect(within(skuCard).getByText('변경 후 재고: 4개 → 2개')).toBeInTheDocument();
    expect(within(skuCard).getByLabelText('재고 조정 수량')).toHaveAccessibleDescription(
      '개 변경 후 재고: 4개 → 2개',
    );
    await user.type(within(skuCard).getByLabelText('조정 사유'), '실사 차이');
    await user.click(within(skuCard).getByRole('button', { name: '재고 조정' }));
    await waitFor(() =>
      expect(adjustAdminSkuStock).toHaveBeenCalledWith('12', '1201', {
        delta: -2,
        reason: '실사 차이',
      }),
    );
    expect(await within(skuCard).findByText('현재 재고: 2개')).toBeInTheDocument();
    expect(createAdminSku).not.toHaveBeenCalled();
    expect(deactivateAdminSku).not.toHaveBeenCalled();
  });

  function getSkuCard() {
    return screen.findByText('기본').then((node) => {
      const card = node.closest('article');
      if (!card) throw new Error('SKU 행이 없습니다.');
      return card;
    });
  }

  function getCreateForm() {
    const form = screen.getByRole('heading', { name: '옵션 추가' }).closest('form');
    if (!form) throw new Error('SKU 추가 폼이 없습니다.');
    return form;
  }

  it('shows a fixed message without the raw server text when saving an SKU fails', async () => {
    const user = userEvent.setup();
    mocks.getShopApi.mockResolvedValue({
      products: {
        getAdminById: vi.fn().mockResolvedValue(detail),
        updateAdminSku: vi
          .fn()
          .mockRejectedValue(new ApiError('HTTP', '서버 원문 SKU 저장', { status: 500 })),
      },
    });
    renderRoute('/products/12');
    const skuCard = await getSkuCard();
    await user.click(within(skuCard).getByRole('button', { name: '옵션 저장' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      '요청을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.',
    );
    expect(screen.queryByText('서버 원문 SKU 저장')).not.toBeInTheDocument();
  });

  it('maps a stock adjustment conflict to a fixed message without the raw server text', async () => {
    const user = userEvent.setup();
    mocks.getShopApi.mockResolvedValue({
      products: {
        getAdminById: vi.fn().mockResolvedValue({
          ...detail,
          skus: [
            detail.skus[0],
            { id: '1202', optionName: '중지 옵션', price: 10000, stock: 0, active: false },
          ],
        }),
        adjustAdminSkuStock: vi
          .fn()
          .mockRejectedValue(
            new ApiError('HTTP', '서버 원문 재고', { status: 409, serverCode: 'OUT_OF_STOCK' }),
          ),
      },
    });
    renderRoute('/products/12');
    const skuCard = await getSkuCard();
    expect(within(skuCard).getByText('현재 재고: 4개')).toBeInTheDocument();
    const inactiveCard = (await screen.findByText('중지 옵션')).closest('article');
    if (!inactiveCard) throw new Error('SKU 행이 없습니다.');
    expect(within(inactiveCard).getByText('현재 재고: 0개')).toBeInTheDocument();
    expect(within(inactiveCard).getByText('판매중지')).toBeInTheDocument();
    await user.selectOptions(within(skuCard).getByLabelText('재고 조정 방향'), 'out');
    await user.type(within(skuCard).getByLabelText('재고 조정 수량'), '10');
    await user.click(within(skuCard).getByRole('button', { name: '재고 조정' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      '재고가 0개 아래로 내려갈 수 없습니다. 조정 수량을 확인해 주세요.',
    );
    expect(screen.queryByText('서버 원문 재고')).not.toBeInTheDocument();
    expect(within(skuCard).getByText('현재 재고: 4개')).toBeInTheDocument();
  });

  it('refreshes stock after an out-of-stock error and keeps the adjustment', async () => {
    const user = userEvent.setup();
    const getAdminById = vi
      .fn()
      .mockResolvedValueOnce(detail)
      .mockResolvedValue({
        ...detail,
        skus: [{ ...detail.skus[0], stock: 1 }],
      });
    mocks.getShopApi.mockResolvedValue({
      products: {
        getAdminById,
        adjustAdminSkuStock: vi
          .fn()
          .mockRejectedValue(
            new ApiError('HTTP', '서버 원문 재고', { status: 409, serverCode: 'OUT_OF_STOCK' }),
          ),
      },
    });
    renderRoute('/products/12');
    const skuCard = await getSkuCard();
    await user.selectOptions(within(skuCard).getByLabelText('재고 조정 방향'), 'out');
    await user.type(within(skuCard).getByLabelText('재고 조정 수량'), '2');
    await user.type(within(skuCard).getByLabelText('조정 사유'), '실사');
    await user.click(within(skuCard).getByRole('button', { name: '재고 조정' }));
    expect(await within(skuCard).findByText('현재 재고: 1개')).toBeInTheDocument();
    expect(within(skuCard).getByLabelText('재고 조정 방향')).toHaveValue('out');
    expect(within(skuCard).getByLabelText('재고 조정 수량')).toHaveValue('2');
    expect(within(skuCard).getByLabelText('조정 사유')).toHaveValue('실사');
    expect(within(skuCard).getByText(/변경 후 재고: 1개 → -1개/)).toHaveAttribute(
      'aria-live',
      'polite',
    );
    expect(screen.getByRole('alert')).toHaveTextContent('재고가 0개 아래로 내려갈 수 없습니다.');
  });

  it('keeps the adjustment visible and reports a failed stock refresh', async () => {
    const user = userEvent.setup();
    const getAdminById = vi
      .fn()
      .mockResolvedValueOnce(detail)
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ ...detail, skus: [{ ...detail.skus[0], stock: 1 }] });
    mocks.getShopApi.mockResolvedValue({
      products: {
        getAdminById,
        adjustAdminSkuStock: vi
          .fn()
          .mockRejectedValue(
            new ApiError('HTTP', '서버 원문 재고', { status: 409, serverCode: 'OUT_OF_STOCK' }),
          ),
      },
    });
    renderRoute('/products/12');
    const skuCard = await getSkuCard();
    await user.selectOptions(within(skuCard).getByLabelText('재고 조정 방향'), 'out');
    await user.type(within(skuCard).getByLabelText('재고 조정 수량'), '2');
    await user.click(within(skuCard).getByRole('button', { name: '재고 조정' }));
    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent('최신 재고를 불러오지 못했습니다.'),
    );
    expect(within(skuCard).getByLabelText('재고 조정 수량')).toHaveValue('2');
    expect(within(skuCard).getByLabelText('재고 조정 방향')).toHaveValue('out');
    expect(within(skuCard).getByText('현재 재고: 4개')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '다시 불러오기' }));
    expect(await within(skuCard).findByText('현재 재고: 1개')).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByRole('alert')).not.toHaveTextContent('최신 재고를 불러오지 못했습니다.'),
    );
    expect(screen.getByRole('alert')).toHaveTextContent('재고가 0개 아래로 내려갈 수 없습니다.');
  });

  it('warns on a background refresh failure and retains edits until retry succeeds', async () => {
    const user = userEvent.setup();
    const getAdminById = vi
      .fn()
      .mockResolvedValueOnce(detail)
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({
        ...detail,
        skus: [{ ...detail.skus[0], stock: 3 }],
      });
    mocks.getShopApi.mockResolvedValue({ products: { getAdminById } });
    const { queryClient } = renderRoute('/products/12');
    const skuCard = await getSkuCard();
    const priceInput = within(skuCard).getByLabelText('최종 판매가');
    await user.clear(priceInput);
    await user.type(priceInput, '13000');
    await user.selectOptions(within(skuCard).getByLabelText('재고 조정 방향'), 'out');
    await user.type(within(skuCard).getByLabelText('재고 조정 수량'), '2');
    await act(async () => {
      await queryClient.invalidateQueries({ queryKey: ['admin', 'product-detail', '12'] });
    });
    expect(
      await screen.findByText(/표시된 가격과 재고가 실제와 다를 수 있습니다/),
    ).toBeInTheDocument();
    expect(priceInput).toHaveValue('13,000');
    expect(within(skuCard).getByLabelText('재고 조정 방향')).toHaveValue('out');
    expect(within(skuCard).getByLabelText('재고 조정 수량')).toHaveValue('2');
    await user.click(screen.getByRole('button', { name: '다시 불러오기' }));
    expect(await within(skuCard).findByText('현재 재고: 3개')).toBeInTheDocument();
    expect(
      screen.queryByText(/표시된 가격과 재고가 실제와 다를 수 있습니다/),
    ).not.toBeInTheDocument();
    expect(priceInput).toHaveValue('13,000');
    expect(within(skuCard).getByLabelText('재고 조정 수량')).toHaveValue('2');
  });

  it('shows a fixed message without the raw server text when adding an SKU fails', async () => {
    const user = userEvent.setup();
    mocks.getShopApi.mockResolvedValue({
      products: {
        getAdminById: vi.fn().mockResolvedValue(detail),
        createAdminSku: vi
          .fn()
          .mockRejectedValue(new ApiError('HTTP', '서버 원문 SKU 추가', { status: 500 })),
      },
    });
    renderRoute('/products/12');
    await getSkuCard();
    const createForm = getCreateForm();
    await user.type(within(createForm).getByLabelText(/옵션명/), '추가 옵션');
    await user.type(within(createForm).getByLabelText(/최종 판매가/), '13000');
    await user.type(within(createForm).getByLabelText(/초기 재고/), '5');
    await user.click(within(createForm).getByRole('button', { name: '옵션 추가' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      '요청을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.',
    );
    expect(screen.queryByText('서버 원문 SKU 추가')).not.toBeInTheDocument();
  });

  it('sends a stock adjustment once when the button is pressed twice', async () => {
    const user = userEvent.setup();
    const adjustAdminSkuStock = vi.fn(() => new Promise<AdminProductDetailResponse>(() => {}));
    mocks.getShopApi.mockResolvedValue({
      products: { getAdminById: vi.fn().mockResolvedValue(detail), adjustAdminSkuStock },
    });
    renderRoute('/products/12');
    const skuCard = await getSkuCard();
    await user.selectOptions(within(skuCard).getByLabelText('재고 조정 방향'), 'in');
    await user.type(within(skuCard).getByLabelText('재고 조정 수량'), '2');
    const adjustButton = within(skuCard).getByRole('button', { name: '재고 조정' });
    await user.click(adjustButton);
    await user.click(adjustButton);
    expect(adjustAdminSkuStock).toHaveBeenCalledTimes(1);
  });

  it('requires an explicit stock direction and preserves the entered quantity', async () => {
    const user = userEvent.setup();
    const adjustAdminSkuStock = vi.fn();
    mocks.getShopApi.mockResolvedValue({
      products: { getAdminById: vi.fn().mockResolvedValue(detail), adjustAdminSkuStock },
    });
    renderRoute('/products/12');
    const skuCard = await getSkuCard();
    expect(within(skuCard).getByLabelText('재고 조정 방향')).toHaveValue('');
    const quantity = within(skuCard).getByLabelText('재고 조정 수량');
    await user.type(quantity, '1000');
    expect(quantity).toHaveValue('1,000');
    await user.click(within(skuCard).getByRole('button', { name: '재고 조정' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('입고 또는 차감을 선택해 주세요.');
    expect(adjustAdminSkuStock).not.toHaveBeenCalled();
    expect(quantity).toHaveValue('1,000');
  });

  it('uses the saved server price after updating an option', async () => {
    const user = userEvent.setup();
    const updateAdminSku = vi.fn().mockResolvedValue({
      ...detail,
      skus: [{ ...detail.skus[0], price: 12500 }],
    });
    mocks.getShopApi.mockResolvedValue({
      products: { getAdminById: vi.fn().mockResolvedValue(detail), updateAdminSku },
    });
    renderRoute('/products/12');
    const skuCard = await getSkuCard();
    const priceInput = within(skuCard).getByLabelText('최종 판매가');
    await user.clear(priceInput);
    await user.type(priceInput, '13000');
    await user.click(within(skuCard).getByRole('button', { name: '옵션 저장' }));
    await screen.findByText('옵션 정보를 저장했습니다.');
    expect(priceInput).toHaveValue('12,500');
    expect(within(skuCard).queryByText(/판매가 변경:/)).not.toBeInTheDocument();
  });

  it('supports editing and deleting beside a thousands separator', async () => {
    const user = userEvent.setup();
    mocks.getShopApi.mockResolvedValue({
      products: { getAdminById: vi.fn().mockResolvedValue(detail) },
    });
    renderRoute('/products/12');
    const skuCard = await getSkuCard();
    const priceInput = within(skuCard).getByLabelText('최종 판매가') as HTMLInputElement;
    expect(priceInput).toHaveValue('12,000');
    await user.click(priceInput);
    priceInput.setSelectionRange(3, 3);
    await user.keyboard('{Backspace}');
    expect(priceInput).toHaveValue('1,000');
    expect(priceInput.selectionStart).toBe(1);
    await user.keyboard('5');
    expect(priceInput).toHaveValue('15,000');
  });

  it('rejects prices and adjustment quantities beyond their supported limits', async () => {
    const user = userEvent.setup();
    const updateAdminSku = vi.fn();
    const adjustAdminSkuStock = vi.fn();
    mocks.getShopApi.mockResolvedValue({
      products: {
        getAdminById: vi.fn().mockResolvedValue(detail),
        updateAdminSku,
        adjustAdminSkuStock,
      },
    });
    renderRoute('/products/12');
    const skuCard = await getSkuCard();
    const priceInput = within(skuCard).getByLabelText('최종 판매가');
    await user.clear(priceInput);
    await user.type(priceInput, '1000000000001');
    await user.click(within(skuCard).getByRole('button', { name: '옵션 저장' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('판매가는 0~1조 원');
    expect(updateAdminSku).not.toHaveBeenCalled();
    await user.selectOptions(within(skuCard).getByLabelText('재고 조정 방향'), 'in');
    await user.type(within(skuCard).getByLabelText('재고 조정 수량'), '1000001');
    await user.click(within(skuCard).getByRole('button', { name: '재고 조정' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('1~1,000,000');
    expect(adjustAdminSkuStock).not.toHaveBeenCalled();
  });

  it('sends an SKU addition once when the button is pressed twice', async () => {
    const user = userEvent.setup();
    const createAdminSku = vi.fn(() => new Promise<AdminProductDetailResponse>(() => {}));
    mocks.getShopApi.mockResolvedValue({
      products: { getAdminById: vi.fn().mockResolvedValue(detail), createAdminSku },
    });
    renderRoute('/products/12');
    await getSkuCard();
    const createForm = getCreateForm();
    await user.type(within(createForm).getByLabelText(/옵션명/), '추가 옵션');
    await user.type(within(createForm).getByLabelText(/최종 판매가/), '13000');
    await user.type(within(createForm).getByLabelText(/초기 재고/), '5');
    const addButton = within(createForm).getByRole('button', { name: '옵션 추가' });
    await user.click(addButton);
    await user.click(addButton);
    expect(createAdminSku).toHaveBeenCalledTimes(1);
  });

  it('rejects an empty sale price before converting it to a number', async () => {
    const updateAdminSku = vi.fn();
    mocks.getShopApi.mockResolvedValue({
      products: { getAdminById: vi.fn().mockResolvedValue(detail), updateAdminSku },
    });
    renderRoute('/products/12');
    const skuCard = await getSkuCard();
    const form = within(skuCard).getByRole('button', { name: '옵션 저장' }).closest('form');
    if (!form) throw new Error('SKU 저장 폼이 없습니다.');
    fireEvent.change(within(skuCard).getByLabelText(/최종 판매가/), { target: { value: '' } });
    fireEvent.submit(form);
    expect(await screen.findByRole('alert')).toHaveTextContent('판매가를 입력해 주세요.');
    expect(updateAdminSku).not.toHaveBeenCalled();
  });

  it('rejects an empty or blank option name on SKU update and addition', async () => {
    const user = userEvent.setup();
    const updateAdminSku = vi.fn();
    const createAdminSku = vi.fn();
    mocks.getShopApi.mockResolvedValue({
      products: { getAdminById: vi.fn().mockResolvedValue(detail), updateAdminSku, createAdminSku },
    });
    renderRoute('/products/12');
    const skuCard = await getSkuCard();
    await user.clear(within(skuCard).getByLabelText(/옵션명/));
    await user.type(within(skuCard).getByLabelText(/옵션명/), '   ');
    await user.click(within(skuCard).getByRole('button', { name: '옵션 저장' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('옵션명을 입력해 주세요.');
    expect(updateAdminSku).not.toHaveBeenCalled();

    const createForm = getCreateForm();
    await user.type(within(createForm).getByLabelText(/옵션명/), '  ');
    await user.type(within(createForm).getByLabelText(/최종 판매가/), '13000');
    await user.type(within(createForm).getByLabelText(/초기 재고/), '5');
    await user.click(within(createForm).getByRole('button', { name: '옵션 추가' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('옵션명을 입력해 주세요.');
    expect(createAdminSku).not.toHaveBeenCalled();
  });

  it('rejects an empty initial stock before converting it to a number', async () => {
    const user = userEvent.setup();
    const createAdminSku = vi.fn();
    mocks.getShopApi.mockResolvedValue({
      products: { getAdminById: vi.fn().mockResolvedValue(detail), createAdminSku },
    });
    renderRoute('/products/12');
    await getSkuCard();
    const createForm = getCreateForm();
    await user.type(within(createForm).getByLabelText(/옵션명/), '추가 옵션');
    await user.type(within(createForm).getByLabelText(/최종 판매가/), '13000');
    fireEvent.submit(createForm);
    expect(await screen.findByRole('alert')).toHaveTextContent('초기 재고를 입력해 주세요.');
    expect(createAdminSku).not.toHaveBeenCalled();
  });

  it('rejects a zero stock adjustment without calling the server', async () => {
    const user = userEvent.setup();
    const adjustAdminSkuStock = vi.fn();
    mocks.getShopApi.mockResolvedValue({
      products: { getAdminById: vi.fn().mockResolvedValue(detail), adjustAdminSkuStock },
    });
    renderRoute('/products/12');
    const skuCard = await getSkuCard();
    await user.selectOptions(within(skuCard).getByLabelText('재고 조정 방향'), 'in');
    await user.type(within(skuCard).getByLabelText('재고 조정 수량'), '0');
    await user.click(within(skuCard).getByRole('button', { name: '재고 조정' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      '재고 조정 수량은 0이 아닌 정수로 입력해 주세요.',
    );
    expect(adjustAdminSkuStock).not.toHaveBeenCalled();
  });

  it('shows success feedback after saving an SKU, adjusting stock, and adding an SKU', async () => {
    const user = userEvent.setup();
    mocks.getShopApi.mockResolvedValue({
      products: {
        getAdminById: vi.fn().mockResolvedValue(detail),
        updateAdminSku: vi.fn().mockResolvedValue(detail),
        adjustAdminSkuStock: vi.fn().mockResolvedValue(detail),
        createAdminSku: vi.fn().mockResolvedValue(detail),
      },
    });
    renderRoute('/products/12');
    const skuCard = await getSkuCard();
    await user.click(within(skuCard).getByRole('button', { name: '옵션 저장' }));
    expect(await screen.findByText('옵션 정보를 저장했습니다.')).toHaveAttribute('role', 'status');
    await user.selectOptions(within(skuCard).getByLabelText('재고 조정 방향'), 'in');
    await user.type(within(skuCard).getByLabelText('재고 조정 수량'), '1');
    await user.click(within(skuCard).getByRole('button', { name: '재고 조정' }));
    expect(await screen.findByText('재고를 조정했습니다.')).toHaveAttribute('role', 'status');
    const createForm = getCreateForm();
    await user.type(within(createForm).getByLabelText(/옵션명/), '추가 옵션');
    await user.type(within(createForm).getByLabelText(/최종 판매가/), '13000');
    await user.type(within(createForm).getByLabelText(/초기 재고/), '5');
    await user.click(within(createForm).getByRole('button', { name: '옵션 추가' }));
    expect(await screen.findByText('옵션을 추가했습니다.')).toHaveAttribute('role', 'status');
  });
});
