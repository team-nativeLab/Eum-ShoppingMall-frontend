import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdminBrand } from '@eum/api/types';
import { AdminBrandFormPage } from './AdminBrandFormPage';
import { confirmOriginalImageUpload, mockImageDecoding } from '../test-utils/mock-image-decoding';

const shopMocks = vi.hoisted(() => ({ getShopApi: vi.fn(), uploadImage: vi.fn(), mode: 'mock' }));
vi.mock('@/lib/shop-api', () => ({ getShopApi: shopMocks.getShopApi }));
vi.mock('@/lib/api-config', () => ({ getAdminApiConfig: () => ({ mode: shopMocks.mode }) }));

const brandFixture: AdminBrand = {
  id: 'brand-one',
  name: '한결안전',
  englishName: 'HANGYEOL',
  logoUrl: 'https://cdn.example.test/logo.png',
  tagline: '현장의 안전 브랜드',
  productCount: 0,
  coverImageUrl: 'https://cdn.example.test/cover.png',
  mainField: '안전용품',
  originCountry: '대한민국',
  certification: 'KC',
  story: null,
  isVisible: true,
  sortOrder: 10,
};

function renderBrandForm(path = '/brands/brand-one') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/brands/new" element={<AdminBrandFormPage />} />
          <Route path="/brands/:brandId" element={<AdminBrandFormPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('AdminBrandFormPage 이미지 경계', () => {
  let saveAdmin: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    mockImageDecoding();
    shopMocks.mode = 'mock';
    saveAdmin = vi.fn(async () => undefined);
    shopMocks.uploadImage.mockResolvedValue('https://cdn.example.test/uploaded.png');
    shopMocks.getShopApi.mockResolvedValue({
      adminUploads: { uploadImage: shopMocks.uploadImage },
      brands: {
        adminList: vi.fn(async () => [structuredClone(brandFixture)]),
        saveAdmin,
      },
    });
  });

  it('기존 이미지를 URL 입력 없이 미리보기하고 업로드 응답으로 교체한다', async () => {
    shopMocks.mode = 'real';
    renderBrandForm();
    expect(await screen.findByRole('img', { name: '브랜드 로고 미리보기' })).toHaveAttribute(
      'src',
      brandFixture.logoUrl,
    );
    expect(screen.getByLabelText('로고 이미지 URL (업로드 결과)')).toHaveTextContent(
      brandFixture.logoUrl ?? '',
    );
    expect(screen.queryByRole('textbox', { name: '로고 이미지 URL' })).not.toBeInTheDocument();

    const file = new File(['image'], 'logo.png', { type: 'image/png' });
    fireEvent.change(screen.getByLabelText(/로고 파일 선택/), { target: { files: [file] } });
    await confirmOriginalImageUpload();
    expect(await screen.findByRole('img', { name: '브랜드 로고 미리보기' })).toHaveAttribute(
      'src',
      'https://cdn.example.test/uploaded.png',
    );
    expect(shopMocks.uploadImage).toHaveBeenCalledWith(file);
  });

  it('허용된 파일 형식과 5MB 크기를 검증한 뒤 업로드한다', async () => {
    shopMocks.mode = 'real';
    renderBrandForm();
    const logoFileInput = (await screen.findByLabelText(/로고 파일 선택/)) as HTMLInputElement;
    const acceptedTypes = 'image/jpeg,image/png,image/gif,image/webp';
    expect(logoFileInput.accept).toBe(acceptedTypes);

    const svgFile = new File(['svg'], 'logo.svg', { type: 'image/svg+xml' });
    fireEvent.change(logoFileInput, { target: { files: [svgFile] } });
    expect(
      await screen.findByText('이미지 형식 또는 크기를 확인해 주세요. 최대 5MB입니다.'),
    ).toBeInTheDocument();
    expect(shopMocks.uploadImage).not.toHaveBeenCalled();

    const boundaryFile = new File(['image'], 'logo.gif', { type: 'image/gif' });
    Object.defineProperty(boundaryFile, 'size', { value: 5 * 1024 * 1024 });
    fireEvent.change(logoFileInput, { target: { files: [boundaryFile] } });
    await confirmOriginalImageUpload();
    expect(await screen.findByRole('img', { name: '브랜드 로고 미리보기' })).toHaveAttribute(
      'src',
      'https://cdn.example.test/uploaded.png',
    );
    expect(shopMocks.uploadImage).toHaveBeenCalledWith(boundaryFile);
  });

  it('저장된 이미지 URL을 직접 수정할 수 없고 업로드로만 변경한다', async () => {
    renderBrandForm();
    await screen.findByRole('img', { name: '브랜드 로고 미리보기' });
    expect(screen.queryByRole('textbox', { name: '로고 이미지 URL' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('로고 이미지 URL (업로드 결과)')).toHaveTextContent(
      brandFixture.logoUrl ?? '',
    );
  });

  it('업로드 중 저장을 막고 저장 중 파일 선택과 drop 업로드를 막는다', async () => {
    let finishUpload: ((url: string) => void) | undefined;
    let finishSave: (() => void) | undefined;
    shopMocks.uploadImage.mockImplementationOnce(
      () => new Promise<string>((resolve) => (finishUpload = resolve)),
    );
    saveAdmin.mockImplementationOnce(() => new Promise<void>((resolve) => (finishSave = resolve)));
    renderBrandForm();
    const logoInput = (await screen.findByLabelText(/로고 파일 선택/)) as HTMLInputElement;
    fireEvent.change(logoInput, {
      target: { files: [new File(['image'], 'new-logo.png', { type: 'image/png' })] },
    });
    await confirmOriginalImageUpload();
    await waitFor(() => expect(shopMocks.uploadImage).toHaveBeenCalledOnce());
    expect(screen.getByRole('button', { name: '저장' })).toBeDisabled();
    fireEvent.submit(logoInput.closest('form')!);
    expect(saveAdmin).not.toHaveBeenCalled();
    finishUpload?.('https://cdn.example.test/new-logo.png');

    const saveButton = await screen.findByRole('button', { name: '저장' });
    await waitFor(() => expect(saveButton).toBeEnabled());
    await userEvent.setup().click(saveButton);
    await waitFor(() => expect(saveAdmin).toHaveBeenCalledOnce());
    expect(logoInput).toBeDisabled();
    fireEvent.drop(screen.getByRole('group', { name: '브랜드 커버 업로드' }), {
      dataTransfer: { files: [new File(['image'], 'cover.png', { type: 'image/png' })] },
    });
    expect(shopMocks.uploadImage).toHaveBeenCalledOnce();
    finishSave?.();
  });

  it('real mode 신규 등록에서 빈 로고 URL과 정렬 순서 0을 저장한다', async () => {
    shopMocks.mode = 'real';
    const user = userEvent.setup();
    renderBrandForm('/brands/new');
    await user.type(await screen.findByRole('textbox', { name: /브랜드명/ }), '새 브랜드');
    await user.type(screen.getByRole('textbox', { name: /한 줄 소개/ }), '새 브랜드 소개');
    expect(screen.getByLabelText('로고 이미지 URL (업로드 결과)')).toHaveTextContent(
      '파일을 업로드하면 서버 URL이 표시됩니다.',
    );
    expect(screen.getByRole('spinbutton', { name: '정렬 순서' })).toHaveAttribute('min', '0');
    expect(screen.getByRole('spinbutton', { name: '정렬 순서' })).toHaveAttribute('max', '9999');
    expect(screen.getByRole('spinbutton', { name: '정렬 순서' })).toHaveAttribute('step', '1');

    await user.click(screen.getByRole('button', { name: '저장' }));

    await waitFor(() =>
      expect(saveAdmin).toHaveBeenCalledWith(
        expect.objectContaining({ logoUrl: '', sortOrder: 0 }),
      ),
    );
  });

  it('real mode 기존 브랜드 수정에서 로고 삭제와 sortOrder 9999를 저장한다', async () => {
    shopMocks.mode = 'real';
    const user = userEvent.setup();
    renderBrandForm();
    await screen.findByRole('img', { name: '브랜드 로고 미리보기' });
    await user.click(screen.getByRole('button', { name: '로고 이미지 제거' }));
    const sortOrderInput = screen.getByRole('spinbutton', { name: '정렬 순서' });
    await user.clear(sortOrderInput);
    await user.type(sortOrderInput, '9999');

    await user.click(screen.getByRole('button', { name: '저장' }));

    await waitFor(() =>
      expect(saveAdmin).toHaveBeenCalledWith(
        expect.objectContaining({ id: brandFixture.id, logoUrl: '', sortOrder: 9999 }),
      ),
    );
  });

  it('real mode에서 범위 밖 또는 소수가 아닌 정렬 순서만 저장을 거부한다', async () => {
    shopMocks.mode = 'real';
    const user = userEvent.setup();
    renderBrandForm('/brands/new');
    await user.type(await screen.findByRole('textbox', { name: /브랜드명/ }), '새 브랜드');
    await user.type(screen.getByRole('textbox', { name: /한 줄 소개/ }), '새 브랜드 소개');
    const sortOrderInput = screen.getByRole('spinbutton', { name: '정렬 순서' });
    const form = screen.getByRole('button', { name: '저장' }).closest('form');
    if (!form) throw new Error('브랜드 폼을 찾지 못했습니다.');

    for (const value of ['-1', '10000', '1.5']) {
      fireEvent.change(sortOrderInput, { target: { value } });
      fireEvent.submit(form);
      expect(
        await screen.findByText('정렬 순서는 0에서 9999 사이의 정수로 입력해 주세요.'),
      ).toBeInTheDocument();
    }
    expect(saveAdmin).not.toHaveBeenCalled();
  });

  it('실제 등록 계약에서 빈 로고를 저장하고 정렬 순서 범위를 검증한다', async () => {
    const user = userEvent.setup();
    renderBrandForm('/brands/new');
    await user.type(await screen.findByRole('textbox', { name: /브랜드명/ }), '새 브랜드');
    await user.type(screen.getByRole('textbox', { name: /한 줄 소개/ }), '새 브랜드 소개');
    const sortOrderInput = screen.getByRole('spinbutton', { name: '정렬 순서' });
    expect(sortOrderInput).toHaveAttribute('min', '0');
    expect(sortOrderInput).toHaveAttribute('max', '9999');
    expect(sortOrderInput).toHaveAttribute('step', '1');

    await user.click(screen.getByRole('button', { name: '저장' }));

    await waitFor(() =>
      expect(saveAdmin).toHaveBeenCalledWith(expect.objectContaining({ logoUrl: '' })),
    );
  });
});
