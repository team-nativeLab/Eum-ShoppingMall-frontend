import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdminProductDetailResponse } from '@eum/api/types';
import { AdminProductFormPage } from './AdminProductFormPage';
import { confirmOriginalImageUpload, mockImageDecoding } from '../test-utils/mock-image-decoding';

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
    mockImageDecoding();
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

  it('uploads a selected image through the admin upload API and previews the returned URL', async () => {
    const uploadImage = vi.fn().mockResolvedValue('/uploads/helmet-new.png');
    shopMocks.getShopApi.mockResolvedValue({
      categories: { adminList: vi.fn().mockResolvedValue([]) },
      brands: { adminList: vi.fn().mockResolvedValue([]) },
      adminUploads: { uploadImage },
    });
    const file = new File(['image'], 'helmet.png', { type: 'image/png' });
    renderProductForm();

    fireEvent.change(await screen.findByLabelText('이미지 파일 선택'), {
      target: { files: [file] },
    });
    await confirmOriginalImageUpload();

    await waitFor(() => expect(uploadImage).toHaveBeenCalledWith(file));
    expect(await screen.findByRole('img', { name: '상품 대표 이미지 미리보기' })).toHaveAttribute(
      'src',
      '/uploads/helmet-new.png',
    );
    expect(screen.getByLabelText('상품 이미지 URL')).toHaveTextContent('/uploads/helmet-new.png');
  });

  it('does not upload an image selection canceled from the adjustment dialog', async () => {
    const uploadImage = vi.fn();
    shopMocks.getShopApi.mockResolvedValue({
      categories: { adminList: vi.fn().mockResolvedValue([]) },
      brands: { adminList: vi.fn().mockResolvedValue([]) },
      adminUploads: { uploadImage },
    });
    const user = userEvent.setup();
    renderProductForm();
    const fileInput = await screen.findByLabelText('이미지 파일 선택');
    await waitFor(() => expect(fileInput).toBeEnabled());
    fireEvent.change(fileInput, {
      target: { files: [new File(['first'], 'first.png', { type: 'image/png' })] },
    });
    const adjustmentDialog = await screen.findByRole('dialog', { name: '이미지 크기 조절' });
    await user.click(within(adjustmentDialog).getByRole('button', { name: '취소' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: '이미지 크기 조절' })).not.toBeInTheDocument(),
    );
    expect(uploadImage).not.toHaveBeenCalled();
  });

  it('blocks saving during upload and blocks new uploads while saving', async () => {
    let finishUpload: ((url: string) => void) | undefined;
    let finishSave: ((value: typeof detail) => void) | undefined;
    const uploadImage = vi.fn(() => new Promise<string>((resolve) => (finishUpload = resolve)));
    const updateAdmin = vi.fn(
      () => new Promise<typeof detail>((resolve) => (finishSave = resolve)),
    );
    shopMocks.getShopApi.mockResolvedValue({
      categories: { adminList: vi.fn().mockResolvedValue([]) },
      brands: { adminList: vi.fn().mockResolvedValue([]) },
      adminUploads: { uploadImage },
      products: { getAdminById: vi.fn().mockResolvedValue(detail), updateAdmin },
    });
    renderProductForm('/products/product-12');
    const fileInput = await screen.findByLabelText('이미지 파일 선택');
    fireEvent.change(fileInput, {
      target: { files: [new File(['image'], 'first.png', { type: 'image/png' })] },
    });
    await confirmOriginalImageUpload();
    await waitFor(() => expect(uploadImage).toHaveBeenCalledOnce());
    expect(screen.getByRole('button', { name: '상품 정보 저장' })).toBeDisabled();
    fireEvent.submit(fileInput.closest('form')!);
    expect(updateAdmin).not.toHaveBeenCalled();
    finishUpload?.('/uploads/first.png');

    await waitFor(() =>
      expect(screen.getByRole('button', { name: '상품 정보 저장' })).toBeEnabled(),
    );
    fireEvent.click(screen.getByRole('button', { name: '상품 정보 저장' }));
    await waitFor(() => expect(updateAdmin).toHaveBeenCalledOnce());
    expect(fileInput).toBeDisabled();
    fireEvent.drop(screen.getByRole('group', { name: '대표 이미지 업로드' }), {
      dataTransfer: { files: [new File(['image'], 'second.png', { type: 'image/png' })] },
    });
    expect(uploadImage).toHaveBeenCalledOnce();
    finishSave?.(detail);
  });

  it('uploads a dropped image through the same API and shows an error if upload fails', async () => {
    const uploadImage = vi.fn().mockRejectedValue(new Error('upload failed'));
    shopMocks.getShopApi.mockResolvedValue({
      categories: { adminList: vi.fn().mockResolvedValue([]) },
      brands: { adminList: vi.fn().mockResolvedValue([]) },
      adminUploads: { uploadImage },
    });
    const file = new File(['image'], 'helmet.webp', { type: 'image/webp' });
    renderProductForm();
    const dropzone = await screen.findByRole('group', { name: '대표 이미지 업로드' });

    fireEvent.dragOver(dropzone, { dataTransfer: { files: [file] } });
    fireEvent.drop(dropzone, { dataTransfer: { files: [file] } });

    await confirmOriginalImageUpload();
    await waitFor(() => expect(uploadImage).toHaveBeenCalledWith(file));
    expect(
      await screen.findAllByText('이미지를 업로드하지 못했습니다. 다시 시도해 주세요.', {
        selector: '[role="alert"]',
      }),
    ).not.toHaveLength(0);
    expect(screen.getByText('대표 이미지 미리보기')).toBeInTheDocument();
  });

  it('rejects dropped files outside the supported types and size limit before upload', async () => {
    const uploadImage = vi.fn();
    shopMocks.getShopApi.mockResolvedValue({
      categories: { adminList: vi.fn().mockResolvedValue([]) },
      brands: { adminList: vi.fn().mockResolvedValue([]) },
      adminUploads: { uploadImage },
    });
    const file = new File(['document'], 'manual.pdf', { type: 'application/pdf' });
    renderProductForm();
    const dropzone = await screen.findByRole('group', { name: '대표 이미지 업로드' });

    fireEvent.drop(dropzone, { dataTransfer: { files: [file] } });

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'JPG, PNG, GIF, WebP 파일을 5MB 이하로 선택해 주세요.',
    );
    expect(uploadImage).not.toHaveBeenCalled();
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
