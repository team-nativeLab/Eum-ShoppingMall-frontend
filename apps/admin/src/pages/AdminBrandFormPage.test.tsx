import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdminBrand } from '@eum/api/types';
import { AdminBrandFormPage } from './AdminBrandFormPage';

const shopMocks = vi.hoisted(() => ({ getShopApi: vi.fn(), mode: 'mock' }));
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
    shopMocks.mode = 'mock';
    saveAdmin = vi.fn(async () => undefined);
    shopMocks.getShopApi.mockResolvedValue({
      brands: {
        adminList: vi.fn(async () => [structuredClone(brandFixture)]),
        saveAdmin,
      },
    });
  });

  it('real mode에서는 서버 응답 이미지와 업로드 파일만 미리보기하고 안내를 표시한다', async () => {
    shopMocks.mode = 'real';
    const user = userEvent.setup();
    renderBrandForm();

    expect(await screen.findByRole('img', { name: '브랜드 로고 미리보기' })).toHaveAttribute(
      'src',
      brandFixture.logoUrl,
    );
    expect(screen.getByText(/서버 업로드 API로 전송됩니다/)).toBeInTheDocument();
    await user.clear(screen.getByRole('textbox', { name: '로고 이미지 URL' }));
    await user.type(
      screen.getByRole('textbox', { name: '로고 이미지 URL' }),
      'https://attacker.example.test/pixel.png',
    );

    expect(screen.queryByRole('img', { name: '브랜드 로고 미리보기' })).not.toBeInTheDocument();
    expect(screen.getByRole('img', { name: '브랜드 커버 미리보기' })).toHaveAttribute(
      'src',
      brandFixture.coverImageUrl,
    );

    const file = new File(['image'], 'logo.png', { type: 'image/png' });
    fireEvent.change(screen.getByLabelText(/로고 파일 선택/), { target: { files: [file] } });
    expect(await screen.findByRole('img', { name: '브랜드 로고 미리보기' })).toHaveAttribute(
      'src',
      expect.stringMatching(/^data:image\/png;base64,/),
    );
    expect(await screen.findByRole('status')).toHaveTextContent('서버 업로드 API');
  });

  it('real mode는 API 업로드 허용 타입과 5MB 경계를 적용한다', async () => {
    shopMocks.mode = 'real';
    renderBrandForm();
    const logoFileInput = (await screen.findByLabelText(/로고 파일 선택/)) as HTMLInputElement;
    const coverFileInput = screen.getByLabelText(/커버 파일 선택/) as HTMLInputElement;
    const acceptedTypes = 'image/jpeg,image/png,image/gif,image/webp';
    expect(logoFileInput.accept).toBe(acceptedTypes);
    expect(coverFileInput.accept).toBe(acceptedTypes);

    const svgFile = new File(['svg'], 'logo.svg', { type: 'image/svg+xml' });
    fireEvent.change(logoFileInput, { target: { files: [svgFile] } });
    expect(await screen.findByRole('status')).toHaveTextContent('최대 5MB입니다.');
    expect(screen.getByRole('img', { name: '브랜드 로고 미리보기' })).toHaveAttribute(
      'src',
      brandFixture.logoUrl,
    );

    const boundaryFile = new File(['image'], 'logo.gif', { type: 'image/gif' });
    Object.defineProperty(boundaryFile, 'size', { value: 5 * 1024 * 1024 });
    fireEvent.change(logoFileInput, { target: { files: [boundaryFile] } });
    await waitFor(() =>
      expect(screen.getByRole('img', { name: '브랜드 로고 미리보기' })).toHaveAttribute(
        'src',
        expect.stringMatching(/^data:image\/gif;base64,/),
      ),
    );

    const oversizedFile = new File(['image'], 'cover.webp', { type: 'image/webp' });
    Object.defineProperty(oversizedFile, 'size', { value: 5 * 1024 * 1024 + 1 });
    fireEvent.change(coverFileInput, { target: { files: [oversizedFile] } });
    expect(await screen.findByRole('status')).toHaveTextContent('최대 5MB입니다.');
    expect(screen.getByRole('img', { name: '브랜드 커버 미리보기' })).toHaveAttribute(
      'src',
      brandFixture.coverImageUrl,
    );
  });

  it('mock mode에서는 기존 수동 이미지 URL 미리보기를 유지한다', async () => {
    const user = userEvent.setup();
    renderBrandForm();
    await screen.findByRole('img', { name: '브랜드 로고 미리보기' });
    const logoInput = screen.getByRole('textbox', { name: '로고 이미지 URL' });
    await user.clear(logoInput);
    await user.type(logoInput, 'https://example.test/mock-logo.png');

    expect(screen.getByRole('img', { name: '브랜드 로고 미리보기' })).toHaveAttribute(
      'src',
      'https://example.test/mock-logo.png',
    );
    expect(screen.getByText(/목 데이터에 보관됩니다/)).toBeInTheDocument();
  });

  it('real mode 신규 등록에서 빈 로고 URL과 정렬 순서 0을 저장한다', async () => {
    shopMocks.mode = 'real';
    const user = userEvent.setup();
    renderBrandForm('/brands/new');
    await user.type(await screen.findByRole('textbox', { name: /브랜드명/ }), '새 브랜드');
    await user.type(screen.getByRole('textbox', { name: /한 줄 소개/ }), '새 브랜드 소개');
    expect(screen.getByRole('textbox', { name: '로고 이미지 URL' })).toHaveValue('');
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
    await user.clear(screen.getByRole('textbox', { name: '로고 이미지 URL' }));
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
      expect(await screen.findByRole('status')).toHaveTextContent(
        '정렬 순서는 0에서 9999 사이의 정수',
      );
    }
    expect(saveAdmin).not.toHaveBeenCalled();
  });

  it('mock mode에서는 빈 로고 검증과 기존 정렬 입력 범위를 유지한다', async () => {
    const user = userEvent.setup();
    renderBrandForm('/brands/new');
    await user.type(await screen.findByRole('textbox', { name: /브랜드명/ }), '새 브랜드');
    await user.type(screen.getByRole('textbox', { name: /한 줄 소개/ }), '새 브랜드 소개');
    const sortOrderInput = screen.getByRole('spinbutton', { name: '정렬 순서' });
    expect(sortOrderInput).not.toHaveAttribute('min');
    expect(sortOrderInput).not.toHaveAttribute('max');
    expect(sortOrderInput).not.toHaveAttribute('step');

    await user.click(screen.getByRole('button', { name: '저장' }));

    expect(await screen.findByRole('status')).toHaveTextContent('브랜드 로고 URL을 입력하거나');
    expect(saveAdmin).not.toHaveBeenCalled();
  });
});
