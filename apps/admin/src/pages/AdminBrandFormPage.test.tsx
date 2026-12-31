import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@eum/api/errors';
import type { AdminBrand } from '@eum/api/types';
import { AdminBrandFormPage } from './AdminBrandFormPage';
import { confirmOriginalImageUpload, mockImageDecoding } from '../test-utils/mock-image-decoding';

const shopMocks = vi.hoisted(() => ({
  getShopApi: vi.fn(),
  uploadImage: vi.fn(),
  saveAdmin: vi.fn(),
  adminList: vi.fn(),
}));
vi.mock('@/lib/shop-api', () => ({ getShopApi: shopMocks.getShopApi }));

const LOGO_URL = 'https://cdn.example.test/logo.png';
const COVER_URL = 'https://cdn.example.test/cover.png';
const UPLOADED_URL = 'https://cdn.example.test/uploaded.png';

const brandFixture: AdminBrand = {
  id: 'brand-one',
  name: '한결안전',
  englishName: 'HANGYEOL',
  logoUrl: LOGO_URL,
  tagline: '현장의 안전 브랜드',
  productCount: 0,
  coverImageUrl: COVER_URL,
  mainField: '안전용품',
  originCountry: '대한민국',
  certification: 'KC',
  story: null,
  isVisible: true,
  sortOrder: 10,
  accentColor: '#2F6F62',
  logoSettings: { fit: 'contain', width: 240, height: 96 },
  coverSettings: { fit: 'cover', width: 1200, height: 704 },
} as AdminBrand;

const otherBrandFixture: AdminBrand = {
  ...brandFixture,
  id: 'brand-two',
  name: '다른 브랜드',
  logoUrl: null,
  coverImageUrl: null,
} as AdminBrand;

function renderBrandForm(path = '/brands/brand-one') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/brands" element={<p>브랜드 목록</p>} />
          <Route path="/brands/new" element={<AdminBrandFormPage />} />
          <Route path="/brands/:brandId" element={<AdminBrandFormPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function selectLogoFile(file: File) {
  fireEvent.change(screen.getByLabelText(/로고 파일 선택/), { target: { files: [file] } });
}

function selectCoverFile(file: File) {
  fireEvent.change(screen.getByLabelText(/커버 파일 선택/), { target: { files: [file] } });
}

async function submitForm() {
  await userEvent.setup().click(screen.getByRole('button', { name: '저장' }));
}

describe('AdminBrandFormPage 이미지 흐름', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockImageDecoding();
    shopMocks.uploadImage.mockResolvedValue(UPLOADED_URL);
    shopMocks.saveAdmin.mockResolvedValue(undefined);
    shopMocks.adminList.mockResolvedValue([structuredClone(brandFixture)]);
    shopMocks.getShopApi.mockResolvedValue({
      adminUploads: { uploadImage: shopMocks.uploadImage },
      brands: { adminList: shopMocks.adminList, saveAdmin: shopMocks.saveAdmin },
    });
  });

  it('기존 이미지를 미리 보여 주고 유지 상태를 안내하며 URL 입력란은 없다', async () => {
    renderBrandForm();
    expect(await screen.findByRole('img', { name: '브랜드 로고 미리보기' })).toHaveAttribute(
      'src',
      LOGO_URL,
    );
    expect(screen.getByRole('img', { name: '브랜드 커버 미리보기' })).toHaveAttribute(
      'src',
      COVER_URL,
    );
    expect(
      screen.getAllByText('기존 이미지를 유지합니다. 저장해도 다시 업로드하지 않습니다.'),
    ).toHaveLength(2);
    expect(screen.queryByRole('textbox', { name: /이미지 URL/ })).not.toBeInTheDocument();
  });

  it('파일을 고르면 로컬 미리보기만 하고 업로드하지 않는다', async () => {
    renderBrandForm();
    await screen.findByRole('img', { name: '브랜드 로고 미리보기' });
    selectLogoFile(new File(['image'], 'new-logo.png', { type: 'image/png' }));
    await confirmOriginalImageUpload();

    expect(await screen.findByRole('img', { name: '브랜드 로고 미리보기' })).toHaveAttribute(
      'src',
      'blob:test-image',
    );
    expect(screen.getByText('new-logo.png 선택됨 · 저장할 때 업로드됩니다.')).toBeInTheDocument();
    expect(shopMocks.uploadImage).not.toHaveBeenCalled();
  });

  it('허용되지 않은 형식과 5MB 초과 파일은 업로드 전에 로고 필드에서 거부한다', async () => {
    renderBrandForm();
    await screen.findByRole('img', { name: '브랜드 로고 미리보기' });
    selectLogoFile(new File(['svg'], 'logo.svg', { type: 'image/svg+xml' }));
    expect(
      await screen.findByText('이미지 형식 또는 크기를 확인해 주세요. 최대 5MB입니다.'),
    ).toBeInTheDocument();

    const tooLarge = new File(['image'], 'big.gif', { type: 'image/gif' });
    Object.defineProperty(tooLarge, 'size', { value: 5 * 1024 * 1024 + 1 });
    selectLogoFile(tooLarge);
    expect(
      await screen.findByText('이미지 형식 또는 크기를 확인해 주세요. 최대 5MB입니다.'),
    ).toBeInTheDocument();
    expect(shopMocks.uploadImage).not.toHaveBeenCalled();
  });

  it('텍스트만 수정하면 업로드 없이 기존 이미지 URL을 보낸다', async () => {
    const user = userEvent.setup();
    renderBrandForm();
    const tagline = await screen.findByRole('textbox', { name: /한 줄 소개/ });
    await user.clear(tagline);
    await user.type(tagline, '새로운 소개');
    await user.click(screen.getByRole('button', { name: '저장' }));

    await waitFor(() => expect(shopMocks.saveAdmin).toHaveBeenCalledOnce());
    expect(shopMocks.uploadImage).not.toHaveBeenCalled();
    expect(shopMocks.saveAdmin).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'brand-one',
        tagline: '새로운 소개',
        logoUrl: LOGO_URL,
        coverImageUrl: COVER_URL,
      }),
    );
  });

  it('새 파일을 고르고 저장할 때만 업로드하고 응답 URL로 교체한다', async () => {
    const file = new File(['image'], 'new-logo.png', { type: 'image/png' });
    renderBrandForm();
    await screen.findByRole('img', { name: '브랜드 로고 미리보기' });
    selectLogoFile(file);
    await confirmOriginalImageUpload();
    await screen.findByText('new-logo.png 선택됨 · 저장할 때 업로드됩니다.');
    expect(shopMocks.uploadImage).not.toHaveBeenCalled();

    await submitForm();
    await waitFor(() => expect(shopMocks.saveAdmin).toHaveBeenCalledOnce());
    expect(shopMocks.uploadImage).toHaveBeenCalledOnce();
    expect(shopMocks.uploadImage).toHaveBeenCalledWith(file);
    expect(shopMocks.saveAdmin).toHaveBeenCalledWith(
      expect.objectContaining({ logoUrl: UPLOADED_URL, coverImageUrl: COVER_URL }),
    );
  });

  it('로고 제거는 명시적 조작으로만 빈 값을 보내고 변경 취소로 되돌린다', async () => {
    const user = userEvent.setup();
    renderBrandForm();
    await screen.findByRole('img', { name: '브랜드 로고 미리보기' });
    await user.click(screen.getByRole('button', { name: '로고 이미지 제거' }));
    expect(screen.getByText('저장하면 이미지가 제거됩니다.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '변경 취소' }));
    expect(
      screen.getAllByText('기존 이미지를 유지합니다. 저장해도 다시 업로드하지 않습니다.'),
    ).toHaveLength(2);

    await user.click(screen.getByRole('button', { name: '로고 이미지 제거' }));
    await user.click(screen.getByRole('button', { name: '저장' }));
    await waitFor(() => expect(shopMocks.saveAdmin).toHaveBeenCalledOnce());
    expect(shopMocks.uploadImage).not.toHaveBeenCalled();
    expect(shopMocks.saveAdmin).toHaveBeenCalledWith(
      expect.objectContaining({ logoUrl: '', coverImageUrl: COVER_URL }),
    );
  });

  it('신규 등록은 새 로고 업로드 URL을 저장 요청에 넣고 기존 브랜드 id는 보내지 않는다', async () => {
    const user = userEvent.setup();
    renderBrandForm('/brands/new');
    await user.type(await screen.findByRole('textbox', { name: /브랜드명/ }), '새 브랜드');
    await user.type(screen.getByRole('textbox', { name: /한 줄 소개/ }), '새 브랜드 소개');
    selectLogoFile(new File(['image'], 'new-logo.png', { type: 'image/png' }));
    await confirmOriginalImageUpload();
    await user.click(screen.getByRole('button', { name: '저장' }));

    await waitFor(() => expect(shopMocks.saveAdmin).toHaveBeenCalledOnce());
    expect(shopMocks.uploadImage).toHaveBeenCalledOnce();
    const [savedInput] = shopMocks.saveAdmin.mock.calls[0] ?? [];
    expect(savedInput).toMatchObject({
      name: '새 브랜드',
      logoUrl: UPLOADED_URL,
      coverImageUrl: '',
    });
    expect(savedInput).not.toHaveProperty('id');
  });

  it('저장에 성공하면 브랜드 목록으로 이동한다', async () => {
    const user = userEvent.setup();
    renderBrandForm('/brands/new');
    await user.type(await screen.findByRole('textbox', { name: /브랜드명/ }), '새 브랜드');
    await user.type(screen.getByRole('textbox', { name: /한 줄 소개/ }), '새 브랜드 소개');
    await user.click(screen.getByRole('button', { name: '저장' }));

    expect(await screen.findByText('브랜드 목록')).toBeInTheDocument();
    expect(shopMocks.saveAdmin).toHaveBeenCalledOnce();
  });

  it('업로드 후 변경 취소하고 같은 파일을 다시 고르면 저장할 때 다시 업로드한다', async () => {
    const file = new File(['image'], 'new-logo.png', { type: 'image/png' });
    shopMocks.saveAdmin.mockRejectedValueOnce(new Error('network'));
    const user = userEvent.setup();
    renderBrandForm();
    await screen.findByRole('img', { name: '브랜드 로고 미리보기' });
    selectLogoFile(file);
    await confirmOriginalImageUpload();
    await user.click(screen.getByRole('button', { name: '저장' }));
    await waitFor(() => expect(shopMocks.uploadImage).toHaveBeenCalledOnce());
    expect(
      await screen.findByText(
        '브랜드를 저장하지 못했습니다. 입력한 내용은 그대로 있습니다. 잠시 후 다시 저장해 주세요.',
      ),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '변경 취소' }));
    selectLogoFile(file);
    await confirmOriginalImageUpload();
    await screen.findByText('new-logo.png 선택됨 · 저장할 때 업로드됩니다.');
    await user.click(screen.getByRole('button', { name: '저장' }));

    await waitFor(() => expect(shopMocks.saveAdmin).toHaveBeenCalledTimes(2));
    expect(shopMocks.uploadImage).toHaveBeenCalledTimes(2);
    expect(shopMocks.saveAdmin.mock.calls[1]?.[0]).toMatchObject({ logoUrl: UPLOADED_URL });
  });

  it('업로드가 실패하면 저장하지 않고 입력과 선택한 파일을 유지한다', async () => {
    shopMocks.uploadImage.mockRejectedValueOnce(new Error('network'));
    const user = userEvent.setup();
    renderBrandForm();
    const tagline = await screen.findByRole('textbox', { name: /한 줄 소개/ });
    await user.type(tagline, ' 추가');
    selectLogoFile(new File(['image'], 'new-logo.png', { type: 'image/png' }));
    await confirmOriginalImageUpload();
    await user.click(screen.getByRole('button', { name: '저장' }));

    expect(
      await screen.findByText(
        '로고 이미지 업로드에 실패해 저장하지 않았습니다. 입력한 내용은 그대로 있습니다.',
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText('로고 이미지를 업로드하지 못했습니다. 다시 저장해 주세요.'),
    ).toBeInTheDocument();
    expect(shopMocks.saveAdmin).not.toHaveBeenCalled();
    expect(tagline).toHaveValue('현장의 안전 브랜드 추가');
    expect(screen.getByText('new-logo.png 선택됨 · 저장할 때 업로드됩니다.')).toBeInTheDocument();
    // 저장 중 disabled였던 파일 입력으로 저장 종료 후 포커스가 옮겨져야 한다.
    await waitFor(() => expect(screen.getByLabelText(/로고 파일 선택/)).toHaveFocus());
  });

  it('서버가 업로드 파일을 4xx로 거절하면 다른 파일을 고르라고 안내하고 파일 입력으로 포커스를 옮긴다', async () => {
    shopMocks.uploadImage.mockRejectedValueOnce(new ApiError('HTTP', '거절', { status: 415 }));
    const user = userEvent.setup();
    renderBrandForm();
    await screen.findByRole('img', { name: '브랜드 로고 미리보기' });
    selectLogoFile(new File(['image'], 'new-logo.png', { type: 'image/png' }));
    await confirmOriginalImageUpload();
    await user.click(screen.getByRole('button', { name: '저장' }));

    expect(
      await screen.findByText('서버가 이 파일을 받아들이지 않았습니다. 다른 파일을 선택해 주세요.'),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        '로고 이미지 파일을 서버가 받아들이지 않아 저장하지 않았습니다. 입력한 내용은 그대로 있습니다.',
      ),
    ).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText(/로고 파일 선택/)).toHaveFocus());
    expect(shopMocks.saveAdmin).not.toHaveBeenCalled();
  });

  it('업로드 서버 오류(5xx)는 파일을 바꾸라는 문구 대신 다시 저장하라는 문구를 보여 준다', async () => {
    shopMocks.uploadImage.mockRejectedValueOnce(new ApiError('HTTP', '오류', { status: 500 }));
    const user = userEvent.setup();
    renderBrandForm();
    await screen.findByRole('img', { name: '브랜드 로고 미리보기' });
    selectLogoFile(new File(['image'], 'new-logo.png', { type: 'image/png' }));
    await confirmOriginalImageUpload();
    await user.click(screen.getByRole('button', { name: '저장' }));

    expect(
      await screen.findByText('로고 이미지를 업로드하지 못했습니다. 다시 저장해 주세요.'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/받아들이지 않았습니다/)).not.toBeInTheDocument();
    expect(shopMocks.saveAdmin).not.toHaveBeenCalled();
  });

  it('저장이 실패한 뒤 재시도하면 이미 올린 이미지를 다시 업로드하지 않는다', async () => {
    shopMocks.saveAdmin
      .mockRejectedValueOnce(new Error('서버 오류'))
      .mockResolvedValueOnce(undefined);
    const user = userEvent.setup();
    renderBrandForm();
    const name = await screen.findByRole('textbox', { name: /브랜드명/ });
    selectLogoFile(new File(['image'], 'new-logo.png', { type: 'image/png' }));
    await confirmOriginalImageUpload();

    await user.click(screen.getByRole('button', { name: '저장' }));
    expect(
      await screen.findByText(
        '브랜드를 저장하지 못했습니다. 입력한 내용은 그대로 있습니다. 잠시 후 다시 저장해 주세요.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/서버 오류/)).not.toBeInTheDocument();
    expect(name).toHaveValue('한결안전');
    expect(shopMocks.uploadImage).toHaveBeenCalledOnce();

    await user.click(screen.getByRole('button', { name: '저장' }));
    await waitFor(() => expect(shopMocks.saveAdmin).toHaveBeenCalledTimes(2));
    expect(shopMocks.uploadImage).toHaveBeenCalledOnce();
    expect(shopMocks.saveAdmin.mock.calls[1]?.[0]).toMatchObject({ logoUrl: UPLOADED_URL });
  });

  it('커버 업로드가 실패해도 이미 올라간 로고는 재시도 때 다시 올리지 않는다', async () => {
    shopMocks.uploadImage
      .mockResolvedValueOnce(UPLOADED_URL)
      .mockRejectedValueOnce(new Error('network'))
      .mockResolvedValueOnce('https://cdn.example.test/cover-2.png');
    const user = userEvent.setup();
    renderBrandForm();
    await screen.findByRole('img', { name: '브랜드 로고 미리보기' });
    selectLogoFile(new File(['logo'], 'logo.png', { type: 'image/png' }));
    await confirmOriginalImageUpload();
    selectCoverFile(new File(['cover'], 'cover.png', { type: 'image/png' }));
    await confirmOriginalImageUpload();

    await user.click(screen.getByRole('button', { name: '저장' }));
    expect(
      await screen.findByText(
        '커버 이미지 업로드에 실패해 저장하지 않았습니다. 입력한 내용은 그대로 있습니다.',
      ),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '저장' }));

    await waitFor(() => expect(shopMocks.saveAdmin).toHaveBeenCalledOnce());
    expect(shopMocks.uploadImage).toHaveBeenCalledTimes(3);
    expect(shopMocks.saveAdmin).toHaveBeenCalledWith(
      expect.objectContaining({
        logoUrl: UPLOADED_URL,
        coverImageUrl: 'https://cdn.example.test/cover-2.png',
      }),
    );
  });

  it('저장 중에는 저장 버튼과 이미지 선택을 막는다', async () => {
    let finishSave: (() => void) | undefined;
    shopMocks.saveAdmin.mockImplementationOnce(
      () => new Promise<void>((resolve) => (finishSave = resolve)),
    );
    const user = userEvent.setup();
    renderBrandForm();
    await screen.findByRole('img', { name: '브랜드 로고 미리보기' });
    await user.click(screen.getByRole('button', { name: '저장' }));

    await waitFor(() => expect(screen.getByRole('button', { name: '저장 중…' })).toBeDisabled());
    expect(screen.getByLabelText(/로고 파일 선택/)).toBeDisabled();
    expect(screen.getByRole('link', { name: '목록' })).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('link', { name: '취소' })).toHaveAttribute('aria-disabled', 'true');
    finishSave?.();
  });

  it('저장 중에 목록 링크를 눌러도 화면을 떠나지 않는다', async () => {
    let finishSave: (() => void) | undefined;
    shopMocks.saveAdmin.mockImplementationOnce(
      () => new Promise<void>((resolve) => (finishSave = resolve)),
    );
    const user = userEvent.setup();
    renderBrandForm();
    await screen.findByRole('img', { name: '브랜드 로고 미리보기' });
    await user.click(screen.getByRole('button', { name: '저장' }));
    await waitFor(() => expect(screen.getByRole('button', { name: '저장 중…' })).toBeDisabled());

    await user.click(screen.getByRole('link', { name: '목록' }));
    expect(screen.queryByText('브랜드 목록')).not.toBeInTheDocument();
    expect(screen.getByRole('img', { name: '브랜드 로고 미리보기' })).toBeInTheDocument();
    finishSave?.();
  });

  it('업로드 응답이 상대 URL이거나 http면 저장하지 않고 그 URL을 캐시하지 않아 다음 저장 때 다시 올린다', async () => {
    shopMocks.uploadImage
      .mockResolvedValueOnce('/uploads/relative.png')
      .mockResolvedValueOnce('http://cdn.example.test/plain.png')
      .mockResolvedValueOnce(UPLOADED_URL);
    const user = userEvent.setup();
    renderBrandForm();
    await screen.findByRole('img', { name: '브랜드 로고 미리보기' });
    selectLogoFile(new File(['image'], 'new-logo.png', { type: 'image/png' }));
    await confirmOriginalImageUpload();

    await user.click(screen.getByRole('button', { name: '저장' }));
    expect(
      await screen.findByText(
        '업로드 응답의 이미지 주소를 확인하지 못했습니다. 다시 저장해 주세요.',
      ),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '저장' }));
    await waitFor(() => expect(shopMocks.uploadImage).toHaveBeenCalledTimes(2));
    // 두 번째 저장이 끝나 버튼이 다시 활성화된 뒤에 세 번째 클릭을 한다.
    await waitFor(() => expect(screen.getByRole('button', { name: '저장' })).toBeEnabled());
    expect(shopMocks.saveAdmin).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: '저장' }));
    await waitFor(() => expect(shopMocks.saveAdmin).toHaveBeenCalledOnce());
    expect(shopMocks.uploadImage).toHaveBeenCalledTimes(3);
    expect(shopMocks.saveAdmin).toHaveBeenCalledWith(
      expect.objectContaining({ logoUrl: UPLOADED_URL }),
    );
  });

  it('서버가 이미지 값을 거부(VALIDATION)하면 보관한 업로드 URL을 버리고 재시도 때 다시 업로드한다', async () => {
    shopMocks.uploadImage
      .mockResolvedValueOnce('https://cdn.example.test/first.png')
      .mockResolvedValueOnce('https://cdn.example.test/second.png');
    shopMocks.saveAdmin
      .mockRejectedValueOnce(new ApiError('VALIDATION', '이미지 주소를 저장할 수 없습니다.'))
      .mockResolvedValueOnce(undefined);
    const user = userEvent.setup();
    renderBrandForm();
    await screen.findByRole('img', { name: '브랜드 로고 미리보기' });
    selectLogoFile(new File(['image'], 'new-logo.png', { type: 'image/png' }));
    await confirmOriginalImageUpload();

    await user.click(screen.getByRole('button', { name: '저장' }));
    expect(
      await screen.findByText(
        '선택한 이미지를 서버가 받아들이지 않아 저장하지 않았습니다. 입력한 내용은 그대로 있습니다.',
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText('서버가 이미지 주소를 받아들이지 않았습니다. 파일을 다시 선택해 주세요.'),
    ).toBeInTheDocument();
    const logoInput = screen.getByLabelText(/로고 파일 선택/);
    await waitFor(() => expect(logoInput).toHaveFocus());
    expect(logoInput).toHaveAttribute('aria-invalid', 'true');
    await user.click(screen.getByRole('button', { name: '저장' }));

    await waitFor(() => expect(shopMocks.saveAdmin).toHaveBeenCalledTimes(2));
    expect(shopMocks.uploadImage).toHaveBeenCalledTimes(2);
    expect(shopMocks.saveAdmin.mock.calls[1]?.[0]).toMatchObject({
      logoUrl: 'https://cdn.example.test/second.png',
    });
  });

  it('저장이 409(중복 이름)로 거절되면 이미지 오류가 아니라 일반 실패 문구를 보여 주고 입력을 유지한다', async () => {
    shopMocks.saveAdmin.mockRejectedValueOnce(
      new ApiError('HTTP', '중복', { status: 409, serverCode: 'DUPLICATE_NAME' }),
    );
    const user = userEvent.setup();
    renderBrandForm();
    const name = await screen.findByRole('textbox', { name: /브랜드명/ });
    selectLogoFile(new File(['image'], 'new-logo.png', { type: 'image/png' }));
    await confirmOriginalImageUpload();
    await user.click(screen.getByRole('button', { name: '저장' }));

    expect(
      await screen.findByText(
        '브랜드를 저장하지 못했습니다. 입력한 내용은 그대로 있습니다. 잠시 후 다시 저장해 주세요.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/받아들이지 않았습니다/)).not.toBeInTheDocument();
    const logoInput = screen.getByLabelText(/로고 파일 선택/);
    expect(logoInput).not.toHaveAttribute('aria-invalid', 'true');
    expect(name).toHaveValue('한결안전');
    expect(screen.getByText('new-logo.png 선택됨 · 저장할 때 업로드됩니다.')).toBeInTheDocument();
  });

  it.each([401, 403])(
    '저장이 %i로 거절되면 이미지 오류 없이 일반 실패 문구를 보여 준다',
    async (status) => {
      shopMocks.saveAdmin.mockRejectedValueOnce(new ApiError('HTTP', '권한', { status }));
      const user = userEvent.setup();
      renderBrandForm();
      await screen.findByRole('img', { name: '브랜드 로고 미리보기' });
      selectLogoFile(new File(['image'], 'new-logo.png', { type: 'image/png' }));
      await confirmOriginalImageUpload();
      await user.click(screen.getByRole('button', { name: '저장' }));

      expect(
        await screen.findByText(
          '브랜드를 저장하지 못했습니다. 입력한 내용은 그대로 있습니다. 잠시 후 다시 저장해 주세요.',
        ),
      ).toBeInTheDocument();
      expect(screen.getByLabelText(/로고 파일 선택/)).not.toHaveAttribute('aria-invalid', 'true');
    },
  );

  it('비이미지 4xx 실패 뒤 재시도하면 보관한 업로드 URL을 써서 이미지를 다시 올리지 않는다', async () => {
    shopMocks.saveAdmin
      .mockRejectedValueOnce(new ApiError('HTTP', '중복', { status: 409 }))
      .mockResolvedValueOnce(undefined);
    const user = userEvent.setup();
    renderBrandForm();
    await screen.findByRole('img', { name: '브랜드 로고 미리보기' });
    selectLogoFile(new File(['image'], 'new-logo.png', { type: 'image/png' }));
    await confirmOriginalImageUpload();
    await user.click(screen.getByRole('button', { name: '저장' }));
    await screen.findByText(
      '브랜드를 저장하지 못했습니다. 입력한 내용은 그대로 있습니다. 잠시 후 다시 저장해 주세요.',
    );
    expect(shopMocks.uploadImage).toHaveBeenCalledOnce();

    await user.click(screen.getByRole('button', { name: '저장' }));
    await waitFor(() => expect(shopMocks.saveAdmin).toHaveBeenCalledTimes(2));
    expect(shopMocks.uploadImage).toHaveBeenCalledOnce();
    expect(shopMocks.saveAdmin.mock.calls[1]?.[0]).toMatchObject({ logoUrl: UPLOADED_URL });
  });

  it('새 이미지 없이 기존 이미지만 보낸 저장이 VALIDATION으로 실패하면 일반 저장 실패 문구를 보여 준다', async () => {
    shopMocks.saveAdmin.mockRejectedValueOnce(
      new ApiError('VALIDATION', '이미지 주소를 저장할 수 없습니다.'),
    );
    const user = userEvent.setup();
    renderBrandForm();
    await screen.findByRole('img', { name: '브랜드 로고 미리보기' });
    await user.click(screen.getByRole('button', { name: '저장' }));

    expect(
      await screen.findByText(
        '브랜드를 저장하지 못했습니다. 입력한 내용은 그대로 있습니다. 잠시 후 다시 저장해 주세요.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/받아들이지 않았습니다/)).not.toBeInTheDocument();
    expect(screen.getByLabelText(/로고 파일 선택/)).not.toHaveAttribute('aria-invalid', 'true');
    expect(shopMocks.uploadImage).not.toHaveBeenCalled();
  });

  it.each([
    ['HTTP 500', new ApiError('HTTP', '서버 오류', { status: 500 })],
    ['네트워크', new ApiError('NETWORK', '네트워크 오류')],
  ])(
    '저장 단계 %s 실패는 일반 저장 실패 문구를 보여 주고 올린 이미지를 캐시해 재시도 때 다시 올리지 않는다',
    async (_label, error) => {
      shopMocks.saveAdmin.mockRejectedValueOnce(error).mockResolvedValueOnce(undefined);
      const user = userEvent.setup();
      renderBrandForm();
      await screen.findByRole('img', { name: '브랜드 로고 미리보기' });
      selectLogoFile(new File(['image'], 'new-logo.png', { type: 'image/png' }));
      await confirmOriginalImageUpload();

      await user.click(screen.getByRole('button', { name: '저장' }));
      expect(
        await screen.findByText(
          '브랜드를 저장하지 못했습니다. 입력한 내용은 그대로 있습니다. 잠시 후 다시 저장해 주세요.',
        ),
      ).toBeInTheDocument();
      expect(screen.queryByText(/받아들이지 않았습니다/)).not.toBeInTheDocument();
      expect(screen.getByLabelText(/로고 파일 선택/)).not.toHaveAttribute('aria-invalid', 'true');

      await user.click(screen.getByRole('button', { name: '저장' }));
      await waitFor(() => expect(shopMocks.saveAdmin).toHaveBeenCalledTimes(2));
      expect(shopMocks.uploadImage).toHaveBeenCalledOnce();
      expect(shopMocks.saveAdmin.mock.calls[1]?.[0]).toMatchObject({ logoUrl: UPLOADED_URL });
    },
  );

  it('새 로고와 새 커버를 함께 보낸 저장이 VALIDATION으로 거절되면 거부된 URL을 재사용하지 않도록 두 파일을 다시 올린다', async () => {
    shopMocks.uploadImage
      .mockResolvedValueOnce('https://cdn.example.test/logo-1.png')
      .mockResolvedValueOnce('https://cdn.example.test/cover-1.png')
      .mockResolvedValueOnce('https://cdn.example.test/logo-2.png')
      .mockResolvedValueOnce('https://cdn.example.test/cover-2.png');
    shopMocks.saveAdmin
      .mockRejectedValueOnce(new ApiError('VALIDATION', '이미지 주소를 저장할 수 없습니다.'))
      .mockResolvedValueOnce(undefined);
    const user = userEvent.setup();
    renderBrandForm();
    await screen.findByRole('img', { name: '브랜드 로고 미리보기' });
    selectLogoFile(new File(['logo'], 'logo.png', { type: 'image/png' }));
    await confirmOriginalImageUpload();
    selectCoverFile(new File(['cover'], 'cover.png', { type: 'image/png' }));
    await confirmOriginalImageUpload();

    await user.click(screen.getByRole('button', { name: '저장' }));
    expect(
      await screen.findByText(
        '선택한 이미지를 서버가 받아들이지 않아 저장하지 않았습니다. 입력한 내용은 그대로 있습니다.',
      ),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '저장' }));

    await waitFor(() => expect(shopMocks.saveAdmin).toHaveBeenCalledTimes(2));
    expect(shopMocks.uploadImage).toHaveBeenCalledTimes(4);
    expect(shopMocks.saveAdmin.mock.calls[1]?.[0]).toMatchObject({
      logoUrl: 'https://cdn.example.test/logo-2.png',
      coverImageUrl: 'https://cdn.example.test/cover-2.png',
    });
  });

  it.each([
    [
      401,
      '이미지 업로드 권한을 확인해 주세요. 권한을 확인한 뒤 다시 저장해 주세요.',
      '로고 이미지 업로드 인증을 확인하지 못해 저장하지 않았습니다. 입력한 내용은 그대로 있습니다.',
    ],
    [
      413,
      '서버가 이 파일을 받아들이지 않았습니다. 다른 파일을 선택해 주세요.',
      '로고 이미지 파일을 서버가 받아들이지 않아 저장하지 않았습니다. 입력한 내용은 그대로 있습니다.',
    ],
    [
      429,
      '로고 이미지를 업로드하지 못했습니다. 다시 저장해 주세요.',
      '로고 이미지 업로드에 실패해 저장하지 않았습니다. 입력한 내용은 그대로 있습니다.',
    ],
    [
      404,
      '로고 이미지를 업로드하지 못했습니다. 다시 저장해 주세요.',
      '로고 이미지 업로드에 실패해 저장하지 않았습니다. 입력한 내용은 그대로 있습니다.',
    ],
  ])(
    '업로드가 %i로 실패하면 상태별 안내 문구를 보여 주고 저장하지 않는다',
    async (status, fieldError, message) => {
      shopMocks.uploadImage.mockRejectedValueOnce(new ApiError('HTTP', '실패', { status }));
      const user = userEvent.setup();
      renderBrandForm();
      await screen.findByRole('img', { name: '브랜드 로고 미리보기' });
      selectLogoFile(new File(['image'], 'new-logo.png', { type: 'image/png' }));
      await confirmOriginalImageUpload();
      await user.click(screen.getByRole('button', { name: '저장' }));

      expect(await screen.findByText(fieldError)).toBeInTheDocument();
      expect(screen.getByText(message)).toBeInTheDocument();
      expect(shopMocks.saveAdmin).not.toHaveBeenCalled();
    },
  );

  it('변경 취소 후 같은 파일을 다시 고르면 새 선택으로 보고 한 번 업로드한다', async () => {
    const file = new File(['image'], 'new-logo.png', { type: 'image/png' });
    const user = userEvent.setup();
    renderBrandForm();
    await screen.findByRole('img', { name: '브랜드 로고 미리보기' });
    selectLogoFile(file);
    await confirmOriginalImageUpload();
    await screen.findByText('new-logo.png 선택됨 · 저장할 때 업로드됩니다.');
    await user.click(screen.getByRole('button', { name: '변경 취소' }));
    expect(
      screen.getAllByText('기존 이미지를 유지합니다. 저장해도 다시 업로드하지 않습니다.'),
    ).toHaveLength(2);

    selectLogoFile(file);
    await confirmOriginalImageUpload();
    await screen.findByText('new-logo.png 선택됨 · 저장할 때 업로드됩니다.');
    await user.click(screen.getByRole('button', { name: '저장' }));

    await waitFor(() => expect(shopMocks.saveAdmin).toHaveBeenCalledOnce());
    expect(shopMocks.uploadImage).toHaveBeenCalledOnce();
    expect(shopMocks.uploadImage).toHaveBeenCalledWith(file);
    expect(shopMocks.saveAdmin).toHaveBeenCalledWith(
      expect.objectContaining({ logoUrl: UPLOADED_URL }),
    );
  });

  it('커버만 교체하면 로고는 기존 URL을 유지하고 커버만 업로드한다', async () => {
    const coverFile = new File(['cover'], 'new-cover.png', { type: 'image/png' });
    const user = userEvent.setup();
    renderBrandForm();
    await screen.findByRole('img', { name: '브랜드 커버 미리보기' });
    selectCoverFile(coverFile);
    await confirmOriginalImageUpload();
    await screen.findByText('new-cover.png 선택됨 · 저장할 때 업로드됩니다.');
    await user.click(screen.getByRole('button', { name: '저장' }));

    await waitFor(() => expect(shopMocks.saveAdmin).toHaveBeenCalledOnce());
    expect(shopMocks.uploadImage).toHaveBeenCalledOnce();
    expect(shopMocks.uploadImage).toHaveBeenCalledWith(coverFile);
    expect(shopMocks.saveAdmin).toHaveBeenCalledWith(
      expect.objectContaining({ logoUrl: LOGO_URL, coverImageUrl: UPLOADED_URL }),
    );
  });

  it('선택을 취소하면 로컬 미리보기 URL을 해제한다', async () => {
    const user = userEvent.setup();
    renderBrandForm();
    await screen.findByRole('img', { name: '브랜드 로고 미리보기' });
    selectLogoFile(new File(['image'], 'new-logo.png', { type: 'image/png' }));
    await confirmOriginalImageUpload();
    expect(await screen.findByRole('img', { name: '브랜드 로고 미리보기' })).toHaveAttribute(
      'src',
      'blob:test-image',
    );
    const revokeCallsBeforeCancel = vi.mocked(URL.revokeObjectURL).mock.calls.length;

    await user.click(screen.getByRole('button', { name: '변경 취소' }));
    await waitFor(() =>
      expect(vi.mocked(URL.revokeObjectURL).mock.calls.length).toBeGreaterThan(
        revokeCallsBeforeCancel,
      ),
    );
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:test-image');
  });
});

describe('AdminBrandFormPage 입력 안내와 검증', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockImageDecoding();
    shopMocks.saveAdmin.mockResolvedValue(undefined);
    shopMocks.adminList.mockResolvedValue([
      structuredClone(brandFixture),
      structuredClone(otherBrandFixture),
    ]);
    shopMocks.getShopApi.mockResolvedValue({
      adminUploads: { uploadImage: shopMocks.uploadImage },
      brands: { adminList: shopMocks.adminList, saveAdmin: shopMocks.saveAdmin },
    });
  });

  it('필수 항목을 표시하고 예시를 보여 준다', async () => {
    renderBrandForm('/brands/new');
    expect(await screen.findByRole('textbox', { name: /브랜드명/ })).toHaveAccessibleDescription(
      expect.stringContaining('예: 한결안전'),
    );
    expect(screen.getAllByText('필수')).toHaveLength(2);
    expect(screen.getByRole('spinbutton', { name: '정렬 순서' })).toHaveAccessibleDescription(
      expect.stringContaining('0~9999'),
    );
  });

  it('브랜드명과 한 줄 소개가 비어 있으면 필드 오류를 보여 주고 저장하지 않는다', async () => {
    const user = userEvent.setup();
    renderBrandForm('/brands/new');
    const name = await screen.findByRole('textbox', { name: /브랜드명/ });
    await user.click(screen.getByRole('button', { name: '저장' }));

    expect(await screen.findByText('브랜드명을 입력해 주세요.')).toBeInTheDocument();
    expect(name).toHaveFocus();
    expect(name).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText('한 줄 소개를 입력해 주세요.')).toBeInTheDocument();
    expect(shopMocks.saveAdmin).not.toHaveBeenCalled();
  });

  it('다른 브랜드와 같은 이름이면 중복 오류를 브랜드명 아래에 보여 준다', async () => {
    const user = userEvent.setup();
    renderBrandForm('/brands/brand-one');
    const name = await screen.findByRole('textbox', { name: /브랜드명/ });
    await user.clear(name);
    await user.type(name, '다른 브랜드');
    await user.click(screen.getByRole('button', { name: '저장' }));

    expect(await screen.findByText('이미 등록된 브랜드명입니다.')).toBeInTheDocument();
    expect(shopMocks.saveAdmin).not.toHaveBeenCalled();
  });

  it('정렬 순서 범위를 벗어나면 정렬 순서 필드에 오류를 보여 준다', async () => {
    // 같은 화면에서 반복하면 이전 오류 문구가 남아 다음 값의 결과를 가릴 수 있어, 값마다 새로 그린다.
    for (const value of ['-1', '10000', '1.5']) {
      const view = renderBrandForm('/brands/new');
      await screen.findByRole('textbox', { name: /브랜드명/ });
      const sortOrderInput = screen.getByRole('spinbutton', { name: '정렬 순서' });
      const form = screen.getByRole('button', { name: '저장' }).closest('form');
      if (!form) throw new Error('브랜드 폼을 찾지 못했습니다.');

      fireEvent.change(sortOrderInput, { target: { value } });
      fireEvent.submit(form);
      expect(
        await screen.findByText('정렬 순서는 0에서 9999 사이의 정수로 입력해 주세요.'),
      ).toBeInTheDocument();
      expect(sortOrderInput).toHaveAttribute('aria-invalid', 'true');
      view.unmount();
    }
    expect(shopMocks.saveAdmin).not.toHaveBeenCalled();
  });

  it('신규 등록에서 빈 로고 URL과 정렬 순서 0을 저장한다', async () => {
    const user = userEvent.setup();
    renderBrandForm('/brands/new');
    await user.type(await screen.findByRole('textbox', { name: /브랜드명/ }), '새 브랜드');
    await user.type(screen.getByRole('textbox', { name: /한 줄 소개/ }), '새 브랜드 소개');
    expect(screen.getAllByText('등록된 이미지가 없습니다.')).toHaveLength(2);
    await user.click(screen.getByRole('button', { name: '저장' }));

    await waitFor(() =>
      expect(shopMocks.saveAdmin).toHaveBeenCalledWith(
        expect.objectContaining({ logoUrl: '', coverImageUrl: '', sortOrder: 0 }),
      ),
    );
    expect(shopMocks.uploadImage).not.toHaveBeenCalled();
  });

  it('기존 브랜드 수정에서 정렬 순서 9999를 저장한다', async () => {
    const user = userEvent.setup();
    renderBrandForm();
    await screen.findByRole('img', { name: '브랜드 로고 미리보기' });
    const sortOrderInput = screen.getByRole('spinbutton', { name: '정렬 순서' });
    await user.clear(sortOrderInput);
    await user.type(sortOrderInput, '9999');
    await user.click(screen.getByRole('button', { name: '저장' }));

    await waitFor(() =>
      expect(shopMocks.saveAdmin).toHaveBeenCalledWith(
        expect.objectContaining({ id: brandFixture.id, sortOrder: 9999 }),
      ),
    );
  });

  it('스토리 제목만 입력하면 본문 필드에 오류를 보여 주고 저장하지 않는다', async () => {
    const user = userEvent.setup();
    renderBrandForm('/brands/new');
    await user.type(await screen.findByRole('textbox', { name: /브랜드명/ }), '새 브랜드');
    await user.type(screen.getByRole('textbox', { name: /한 줄 소개/ }), '소개');
    await user.type(screen.getByRole('textbox', { name: '스토리 제목' }), '제목만');
    await user.click(screen.getByRole('button', { name: '저장' }));

    expect(await screen.findByText('스토리 본문을 입력해 주세요.')).toBeInTheDocument();
    expect(shopMocks.saveAdmin).not.toHaveBeenCalled();
  });

  it('스토리 본문만 입력하면 제목 필드에 오류를 보여 주고 저장하지 않는다', async () => {
    const user = userEvent.setup();
    renderBrandForm('/brands/new');
    await user.type(await screen.findByRole('textbox', { name: /브랜드명/ }), '새 브랜드');
    await user.type(screen.getByRole('textbox', { name: /한 줄 소개/ }), '소개');
    await user.type(screen.getByRole('textbox', { name: '스토리 본문' }), '본문만');
    await user.click(screen.getByRole('button', { name: '저장' }));

    expect(await screen.findByText('스토리 제목을 입력해 주세요.')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: '스토리 제목' })).toHaveAttribute(
      'aria-invalid',
      'true',
    );
    expect(shopMocks.saveAdmin).not.toHaveBeenCalled();
  });

  it('이미지 크기 오류는 입력란의 aria-invalid와 설명에 연결된다', async () => {
    renderBrandForm('/brands/new');
    await screen.findByRole('textbox', { name: /브랜드명/ });
    const [logoWidth] = screen.getAllByRole('spinbutton', { name: '너비(px)' });
    const form = screen.getByRole('button', { name: '저장' }).closest('form');
    if (!logoWidth || !form) throw new Error('로고 크기 입력란을 찾지 못했습니다.');

    fireEvent.change(logoWidth, { target: { value: '0' } });
    fireEvent.submit(form);

    expect(
      await screen.findByText(
        '로고 표시 크기는 가로 24~320px, 세로 24~160px 사이 정수로 입력해 주세요.',
      ),
    ).toBeInTheDocument();
    expect(logoWidth).toHaveAttribute('aria-invalid', 'true');
    expect(logoWidth).toHaveAccessibleDescription(
      expect.stringContaining('로고 표시 크기는 가로 24~320px'),
    );
    expect(shopMocks.saveAdmin).not.toHaveBeenCalled();
  });
});
