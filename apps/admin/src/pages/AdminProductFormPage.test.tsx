import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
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
      { path: '/products', element: <p>상품 목록 화면</p> },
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
    let sequence = 0;
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: vi.fn(() => `blob:preview-${++sequence}`),
    });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
    shopMocks.getShopApi.mockReset();
  });

  it('blocks registration and identifies missing initial option fields', async () => {
    const createAdmin = vi.fn();
    shopMocks.getShopApi.mockResolvedValue({
      categories: { adminList: vi.fn().mockResolvedValue([]) },
      brands: { adminList: vi.fn().mockResolvedValue([]) },
      products: { createAdmin },
    });
    const user = userEvent.setup();
    renderProductForm();
    await user.type(await screen.findByLabelText('상품명'), '안전모');
    await user.clear(screen.getByLabelText('기본 가격'));
    await user.type(screen.getByLabelText('기본 가격'), '12000');
    await waitFor(() => expect(screen.getByLabelText('카테고리')).toBeEnabled());
    await user.click(screen.getByRole('button', { name: '상품 등록' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('옵션 1 옵션명');
    expect(screen.getByRole('alert')).toHaveTextContent('옵션 1 최종 판매가');
    expect(screen.getByRole('alert')).toHaveTextContent('옵션 1 초기 재고');
    expect(createAdmin).not.toHaveBeenCalled();
  });

  it('keeps option inputs when creation fails and prevents duplicate submission', async () => {
    let rejectRequest: (reason: Error) => void = () => {};
    const createAdmin = vi.fn(
      () =>
        new Promise((_, reject) => {
          rejectRequest = reject;
        }),
    );
    shopMocks.getShopApi.mockResolvedValue({
      categories: { adminList: vi.fn().mockResolvedValue([]) },
      brands: { adminList: vi.fn().mockResolvedValue([]) },
      products: { createAdmin },
    });
    const user = userEvent.setup();
    renderProductForm();
    await user.type(await screen.findByLabelText('상품명'), '안전모');
    await user.clear(screen.getByLabelText('기본 가격'));
    await user.type(screen.getByLabelText('기본 가격'), '12000');
    await user.type(screen.getByLabelText(/옵션명/), '기본');
    await user.type(screen.getByLabelText(/최종 판매가/), '0');
    await user.type(screen.getByLabelText(/초기 재고/), '0');
    await waitFor(() => expect(screen.getByLabelText('카테고리')).toBeEnabled());
    await user.dblClick(screen.getByRole('button', { name: '상품 등록' }));
    await waitFor(() => expect(createAdmin).toHaveBeenCalledOnce());
    rejectRequest(new Error('network'));
    expect(await screen.findByRole('alert')).toHaveTextContent('상품 목록에서 등록 여부를 확인');
    expect(screen.getByLabelText(/옵션명/)).toHaveValue('기본');
    expect(screen.getByRole('button', { name: '상품 등록' })).toBeDisabled();
    expect(screen.getByRole('link', { name: '상품 목록에서 등록 여부 확인' })).toHaveAttribute(
      'href',
      '/products',
    );
  });

  it('creates a product and its initial SKU in one request', async () => {
    const createAdmin = vi.fn().mockResolvedValue(detail);
    shopMocks.getShopApi.mockResolvedValue({
      categories: {
        adminList: vi.fn().mockResolvedValue([{ id: '3', name: '안전용품', parentId: null }]),
      },
      brands: { adminList: vi.fn().mockResolvedValue([{ id: 'brand-1', name: '한결안전' }]) },
      products: { createAdmin },
    });
    const user = userEvent.setup();
    renderProductForm();

    await user.type(await screen.findByLabelText('상품명'), '안전모');
    await user.clear(screen.getByLabelText('기본 가격'));
    await user.type(screen.getByLabelText('기본 가격'), '12000');
    expect(screen.getByLabelText('기본 가격')).toHaveValue('12,000');
    const priceInput = screen.getByLabelText('기본 가격') as HTMLInputElement;
    priceInput.setSelectionRange(2, 2);
    await user.keyboard('3');
    expect(priceInput).toHaveValue('123,000');
    expect(priceInput.selectionStart).toBe(3);
    await user.keyboard('{Backspace}');
    expect(priceInput).toHaveValue('12,000');
    expect(priceInput.selectionStart).toBe(2);
    priceInput.setSelectionRange(3, 3);
    await user.keyboard('{Backspace}');
    expect(priceInput).toHaveValue('1,000');
    await user.keyboard('2');
    expect(priceInput).toHaveValue('12,000');
    priceInput.setSelectionRange(2, 2);
    await user.keyboard('{Delete}');
    expect(priceInput).toHaveValue('1,200');
    await user.clear(priceInput);
    await user.type(priceInput, '12000');
    fireEvent.change(screen.getByLabelText('기본 가격'), { target: { value: '1000000000001' } });
    expect(screen.getByLabelText('기본 가격')).toHaveValue('12,000');
    fireEvent.change(screen.getByLabelText('기본 가격'), { target: { value: '-1' } });
    expect(screen.getByLabelText('기본 가격')).toHaveValue('12,000');
    await user.click(screen.getByLabelText('정가'));
    await user.paste('25,000');
    expect(screen.getByLabelText('정가')).toHaveValue('25,000');
    await user.clear(screen.getByLabelText('정가'));
    expect(screen.getByLabelText('정가')).toHaveValue('');
    await user.paste('25000');
    expect(screen.getByLabelText('원산지')).toHaveAccessibleDescription(
      '상품의 제조 국가를 입력해 주세요.',
    );
    expect(screen.getByLabelText('배송 예상')).toHaveAttribute(
      'placeholder',
      '예: 결제 후 2~3영업일',
    );
    await user.type(screen.getByLabelText('원산지'), '대한민국');
    await user.type(screen.getByLabelText('배송 예상'), '3일 이내 출고');
    await user.type(screen.getByLabelText(/옵션명/), '기본');
    await user.type(screen.getByLabelText(/최종 판매가/), '12000');
    await user.type(screen.getByLabelText(/초기 재고/), '0');
    await waitFor(() => expect(screen.getByLabelText('카테고리')).toBeEnabled());
    await user.selectOptions(screen.getByLabelText('카테고리'), '3');
    await user.selectOptions(screen.getByLabelText('브랜드'), '한결안전');
    await user.click(screen.getByRole('button', { name: '상품 등록' }));

    await waitFor(() => expect(createAdmin).toHaveBeenCalledOnce());
    expect(createAdmin).toHaveBeenCalledWith(
      expect.objectContaining({
        name: '안전모',
        basePrice: 12000,
        listPrice: 25000,
        countryOfOrigin: '대한민국',
        shippingEstimate: '3일 이내 출고',
        status: 'HIDDEN',
        categoryId: 3,
        brand: '한결안전',
      }),
    );
    expect(createAdmin.mock.calls[0]?.[0].skus).toEqual([
      { optionName: '기본', price: 12000, stock: 0 },
    ]);
    expect(await screen.findByRole('dialog', { name: '상품 등록 완료' })).toBeInTheDocument();
    expect(screen.queryByText('상품 목록 화면')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '확인' }));
    expect(await screen.findByText('상품 목록 화면')).toBeInTheDocument();
  });

  it('keeps the form open when creation fails', async () => {
    const createAdmin = vi.fn().mockRejectedValue(new Error('failed'));
    shopMocks.getShopApi.mockResolvedValue({
      categories: { adminList: vi.fn().mockResolvedValue([]) },
      brands: { adminList: vi.fn().mockResolvedValue([]) },
      products: { createAdmin },
    });
    const user = userEvent.setup();
    renderProductForm();
    await user.type(await screen.findByLabelText('상품명'), '안전모');
    await user.type(screen.getByLabelText('기본 가격'), '12000');
    await user.type(screen.getByLabelText(/옵션명/), '기본');
    await user.type(screen.getByLabelText(/최종 판매가/), '12000');
    await user.type(screen.getByLabelText(/초기 재고/), '1');
    await waitFor(() => expect(screen.getByRole('button', { name: '상품 등록' })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: '상품 등록' }));
    await waitFor(() => expect(createAdmin).toHaveBeenCalledOnce());
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: '상품 등록 완료' })).not.toBeInTheDocument();
    expect(screen.queryByText('상품 목록 화면')).not.toBeInTheDocument();
  });

  it('keeps existing images when no files are selected', async () => {
    const updateAdmin = vi.fn().mockResolvedValue(detail);
    shopMocks.getShopApi.mockResolvedValue({
      categories: { adminList: vi.fn().mockResolvedValue([]) },
      brands: { adminList: vi.fn().mockResolvedValue([]) },
      products: { getAdminById: vi.fn().mockResolvedValue(detail), updateAdmin },
    });
    renderProductForm('/products/product-12');
    await screen.findByLabelText('상품명');
    await waitFor(() => expect(screen.getByLabelText('카테고리')).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: '상품 정보 저장' }));
    await waitFor(() => expect(updateAdmin).toHaveBeenCalledOnce());
    expect(updateAdmin.mock.calls[0]).toHaveLength(2);
    expect(updateAdmin.mock.calls[0]?.[1]).not.toHaveProperty('imageUrl');
  });

  it('confirms replacement, preserves file order and retains selection after failure', async () => {
    const updateAdmin = vi
      .fn()
      .mockRejectedValueOnce(new Error('failed'))
      .mockResolvedValue(detail);
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValue(true);
    shopMocks.getShopApi.mockResolvedValue({
      categories: { adminList: vi.fn().mockResolvedValue([]) },
      brands: { adminList: vi.fn().mockResolvedValue([]) },
      products: { getAdminById: vi.fn().mockResolvedValue(detail), updateAdmin },
    });
    const first = new File(['one'], 'first.png', { type: 'image/png' });
    const second = new File(['two'], 'second.webp', { type: 'image/webp' });
    const view = renderProductForm('/products/product-12');
    fireEvent.change(await screen.findByLabelText('이미지 파일 선택'), {
      target: { files: [first, second] },
    });
    expect(updateAdmin).not.toHaveBeenCalled();
    expect(screen.getByRole('img', { name: /first.png/ })).toBeInTheDocument();
    expect(screen.getByText('대표 이미지')).toBeInTheDocument();
    expect(screen.getByText('상세 이미지 2')).toBeInTheDocument();
    const save = screen.getByRole('button', { name: '상품 정보 저장' });
    fireEvent.click(save);
    expect(confirm).toHaveBeenCalledOnce();
    expect(updateAdmin).not.toHaveBeenCalled();
    fireEvent.click(save);
    await waitFor(() => expect(updateAdmin).toHaveBeenCalledOnce());
    expect(updateAdmin.mock.calls[0]?.[2]).toEqual({ imageFiles: [first, second] });
    await screen.findByRole('alert');
    expect(screen.getByRole('img', { name: /second.webp/ })).toBeInTheDocument();
    fireEvent.click(save);
    await waitFor(() => expect(updateAdmin).toHaveBeenCalledTimes(2));
    expect(updateAdmin.mock.calls[1]?.[2]).toEqual({ imageFiles: [first, second] });
    view.unmount();
    expect(URL.revokeObjectURL).toHaveBeenCalled();
    confirm.mockRestore();
  });

  it('replaces the previous selection when files are dropped again', async () => {
    shopMocks.getShopApi.mockResolvedValue({
      categories: { adminList: vi.fn().mockResolvedValue([]) },
      brands: { adminList: vi.fn().mockResolvedValue([]) },
    });
    renderProductForm();
    const input = await screen.findByLabelText('이미지 파일 선택');
    const first = new File(['one'], 'first.png', { type: 'image/png' });
    const second = new File(['two'], 'second.png', { type: 'image/png' });
    fireEvent.change(input, { target: { files: [first] } });
    fireEvent.drop(screen.getByRole('group', { name: '상품 이미지 선택' }), {
      dataTransfer: { files: [second] },
    });
    expect(screen.queryByRole('img', { name: /first.png/ })).not.toBeInTheDocument();
    expect(screen.getByRole('img', { name: /second.png/ })).toBeInTheDocument();
    expect(screen.getByText('대표 이미지')).toBeInTheDocument();
    expect(screen.getByText(/파일을 다시 선택하거나 끌어 놓으면/)).toBeInTheDocument();
    expect(URL.revokeObjectURL).toHaveBeenCalled();
  });

  it('blocks saving after an invalid image selection until it is resolved', async () => {
    const updateAdmin = vi.fn().mockResolvedValue(detail);
    shopMocks.getShopApi.mockResolvedValue({
      categories: { adminList: vi.fn().mockResolvedValue([]) },
      brands: { adminList: vi.fn().mockResolvedValue([]) },
      products: { getAdminById: vi.fn().mockResolvedValue(detail), updateAdmin },
    });
    renderProductForm('/products/product-12');
    const input = await screen.findByLabelText('이미지 파일 선택');
    fireEvent.change(input, {
      target: { files: [new File(['document'], 'manual.pdf', { type: 'application/pdf' })] },
    });
    fireEvent.click(screen.getByRole('button', { name: '상품 정보 저장' }));
    expect(updateAdmin).not.toHaveBeenCalled();
    expect(screen.getByText('이미지 선택 오류를 해결한 뒤 저장해 주세요.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '잘못된 선택 취소' }));
    fireEvent.click(screen.getByRole('button', { name: '상품 정보 저장' }));
    await waitFor(() => expect(updateAdmin).toHaveBeenCalledOnce());
  });

  it('does not announce registration success when the requested image is absent in the response', async () => {
    const createAdmin = vi.fn().mockResolvedValue({ ...detail, imageUrl: null, images: [] });
    shopMocks.getShopApi.mockResolvedValue({
      categories: { adminList: vi.fn().mockResolvedValue([]) },
      brands: { adminList: vi.fn().mockResolvedValue([]) },
      products: { createAdmin },
    });
    const user = userEvent.setup();
    renderProductForm();
    await user.type(await screen.findByLabelText('상품명'), '안전모');
    await user.clear(screen.getByLabelText('기본 가격'));
    await user.type(screen.getByLabelText('기본 가격'), '12000');
    await user.type(screen.getByLabelText(/옵션명/), '기본');
    await user.type(screen.getByLabelText(/최종 판매가/), '12000');
    await user.type(screen.getByLabelText(/초기 재고/), '1');
    fireEvent.change(screen.getByLabelText('이미지 파일 선택'), {
      target: { files: [new File(['image'], 'helmet.png', { type: 'image/png' })] },
    });
    await user.click(screen.getByRole('button', { name: '상품 등록' }));
    expect(await screen.findByText(/이미지 저장을 확인하지 못했습니다/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '상품 등록' })).toBeDisabled();
    expect(screen.getByRole('link', { name: '상품 목록에서 등록 여부 확인' })).toBeInTheDocument();
    expect(createAdmin).toHaveBeenCalledOnce();
  });

  it('warns when an image replacement returns only the previous image', async () => {
    const updateAdmin = vi.fn().mockResolvedValue(detail);
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    shopMocks.getShopApi.mockResolvedValue({
      categories: { adminList: vi.fn().mockResolvedValue([]) },
      brands: { adminList: vi.fn().mockResolvedValue([]) },
      products: { getAdminById: vi.fn().mockResolvedValue(detail), updateAdmin },
    });
    renderProductForm('/products/product-12');
    fireEvent.change(await screen.findByLabelText('이미지 파일 선택'), {
      target: { files: [new File(['image'], 'helmet.png', { type: 'image/png' })] },
    });
    fireEvent.click(screen.getByRole('button', { name: '상품 정보 저장' }));
    expect(await screen.findByText(/이미지 저장을 확인하지 못했습니다/)).toBeInTheDocument();
    expect(updateAdmin).toHaveBeenCalledOnce();
    expect(screen.queryByText('상품 정보를 수정했습니다.')).not.toBeInTheDocument();
    confirm.mockRestore();
  });

  it('rejects unsupported, oversized and excessive dropped files', async () => {
    shopMocks.getShopApi.mockResolvedValue({
      categories: { adminList: vi.fn().mockResolvedValue([]) },
      brands: { adminList: vi.fn().mockResolvedValue([]) },
    });
    renderProductForm();
    const dropzone = await screen.findByRole('group', { name: '상품 이미지 선택' });
    const invalid = new File(['document'], 'manual.pdf', { type: 'application/pdf' });
    const oversized = new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'large.png', {
      type: 'image/png',
    });
    const valid = new File(['image'], 'image.png', { type: 'image/png' });
    for (const files of [[invalid], [oversized], Array.from({ length: 11 }, () => valid)]) {
      fireEvent.drop(dropzone, { dataTransfer: { files } });
      expect(screen.getByRole('alert')).toHaveTextContent('최대 10장');
    }
  });

  it('loads and updates a product through getAdminById and updateAdmin', async () => {
    const getAdminById = vi.fn().mockResolvedValue(detail);
    const updateAdmin = vi.fn().mockResolvedValue({ ...detail, name: '수정된 안전모' });
    shopMocks.getShopApi.mockResolvedValue({
      categories: {
        adminList: vi.fn().mockResolvedValue([{ id: '3', name: '안전용품', parentId: null }]),
      },
      brands: { adminList: vi.fn().mockResolvedValue([{ id: 'brand-1', name: '한결안전' }]) },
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
    expect(screen.queryByRole('dialog', { name: '상품 등록 완료' })).not.toBeInTheDocument();
  });

  it('sends the selected sales status when editing an existing product', async () => {
    const getAdminById = vi.fn().mockResolvedValue(detail);
    const updateAdmin = vi.fn().mockResolvedValue({ ...detail, status: 'SOLD_OUT' });
    shopMocks.getShopApi.mockResolvedValue({
      categories: {
        adminList: vi.fn().mockResolvedValue([{ id: '3', name: '안전용품', parentId: null }]),
      },
      brands: { adminList: vi.fn().mockResolvedValue([{ id: 'brand-1', name: '한결안전' }]) },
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
      brands: { adminList: vi.fn().mockResolvedValue([{ id: 'brand-1', name: '한결안전' }]) },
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
