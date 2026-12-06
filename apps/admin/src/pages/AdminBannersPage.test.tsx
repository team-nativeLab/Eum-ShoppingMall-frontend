import type { AdminBanner } from '@eum/api/types';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminBannersPage } from './AdminBannersPage';

const mocks = vi.hoisted(() => ({
  getShopApi: vi.fn(),
  list: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  delete: vi.fn(),
  uploadImage: vi.fn(),
}));
vi.mock('@/lib/shop-api', () => ({ getShopApi: mocks.getShopApi }));

const banner: AdminBanner = {
  id: '1',
  imageUrl: 'https://cdn.example.test/banner.webp',
  linkUrl: '/category/safety',
  sortOrder: 1,
  visible: true,
};

function createWrapper() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return function QueryWrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  };
}

describe('AdminBannersPage', () => {
  beforeEach(() => {
    mocks.list.mockReset().mockResolvedValue([structuredClone(banner)]);
    mocks.create.mockReset().mockResolvedValue({ ...banner, id: '2' });
    mocks.update.mockReset().mockResolvedValue(banner);
    mocks.delete.mockReset().mockResolvedValue(undefined);
    mocks.uploadImage.mockReset().mockResolvedValue('https://cdn.example.test/uploaded.webp');
    mocks.getShopApi.mockResolvedValue({
      adminUploads: { uploadImage: mocks.uploadImage },
      adminBanners: {
        list: mocks.list,
        create: mocks.create,
        update: mocks.update,
        delete: mocks.delete,
      },
    });
  });

  it('uploads an allowed file through the admin upload API and saves the returned URL', async () => {
    const user = userEvent.setup();
    render(<AdminBannersPage />, { wrapper: createWrapper() });
    await user.click(await screen.findByRole('button', { name: '새로 등록' }));
    const imageFile = new File(['image'], 'banner.webp', { type: 'image/webp' });
    await user.upload(screen.getByLabelText(/이미지 파일 업로드/), imageFile);

    await waitFor(() => expect(mocks.uploadImage).toHaveBeenCalledWith(imageFile));
    expect(
      await screen.findByDisplayValue('https://cdn.example.test/uploaded.webp'),
    ).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(
      '업로드 완료: https://cdn.example.test/uploaded.webp',
    );
    await user.type(screen.getByLabelText('연결 주소 (선택)'), '/category/gloves');
    await user.click(screen.getByRole('button', { name: '저장' }));
    await waitFor(() =>
      expect(mocks.create).toHaveBeenCalledWith(
        expect.objectContaining({ imageUrl: 'https://cdn.example.test/uploaded.webp' }),
      ),
    );
  });

  it('reports upload failure and permits retry with a newly selected valid file', async () => {
    const user = userEvent.setup();
    mocks.uploadImage.mockRejectedValueOnce(new Error('upload failed'));
    render(<AdminBannersPage />, { wrapper: createWrapper() });
    await user.click(await screen.findByRole('button', { name: '새로 등록' }));
    const fileInput = screen.getByLabelText(/이미지 파일 업로드/);
    await user.upload(fileInput, new File(['image'], 'banner.png', { type: 'image/png' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      '이미지를 업로드하지 못했습니다. 다시 선택해 주세요.',
    );
    await user.upload(fileInput, new File(['image'], 'banner-retry.png', { type: 'image/png' }));
    await waitFor(() => expect(mocks.uploadImage).toHaveBeenCalledTimes(2));
    expect(
      await screen.findByDisplayValue('https://cdn.example.test/uploaded.webp'),
    ).toBeInTheDocument();
  });

  it('keeps the editor open when Escape is pressed during image upload', async () => {
    const user = userEvent.setup();
    let resolveUpload: (imageUrl: string) => void = () => undefined;
    mocks.uploadImage.mockReturnValueOnce(
      new Promise<string>((resolve) => {
        resolveUpload = resolve;
      }),
    );
    render(<AdminBannersPage />, { wrapper: createWrapper() });
    await user.click(await screen.findByRole('button', { name: '새로 등록' }));
    await user.upload(
      screen.getByLabelText(/이미지 파일 업로드/),
      new File(['image'], 'banner.png', { type: 'image/png' }),
    );

    expect(screen.getByRole('status')).toHaveTextContent('이미지를 서버에 업로드하고 있습니다.');
    const editor = screen.getByRole('dialog', { name: '배너 등록' });
    fireEvent(editor, new Event('cancel', { cancelable: true }));

    expect(screen.getByRole('dialog', { name: '배너 등록' })).toBeInTheDocument();
    expect(screen.getByLabelText(/이미지 파일 업로드/)).toBeDisabled();
    resolveUpload('https://cdn.example.test/uploaded.webp');
    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent(
        '업로드 완료: https://cdn.example.test/uploaded.webp',
      ),
    );
  });

  it('rejects unsupported MIME types before calling the upload API', async () => {
    const user = userEvent.setup();
    render(<AdminBannersPage />, { wrapper: createWrapper() });
    await user.click(await screen.findByRole('button', { name: '새로 등록' }));
    const fileInput = screen.getByLabelText(/이미지 파일 업로드/);
    const unsupportedImage = new File(['bad'], 'banner.svg', { type: 'image/svg+xml' });
    Object.defineProperty(fileInput, 'files', {
      configurable: true,
      value: { 0: unsupportedImage, length: 1 },
    });

    fireEvent.change(fileInput);

    expect(screen.getByRole('alert')).toHaveTextContent('JPG, PNG, GIF, WebP');
    expect(mocks.uploadImage).not.toHaveBeenCalled();
  });

  it('rejects files larger than 5MB before calling the upload API', async () => {
    const user = userEvent.setup();
    render(<AdminBannersPage />, { wrapper: createWrapper() });
    await user.click(await screen.findByRole('button', { name: '새로 등록' }));
    const oversizedImage = new File([new ArrayBuffer(5 * 1024 * 1024 + 1)], 'large.png', {
      type: 'image/png',
    });

    await user.upload(screen.getByLabelText(/이미지 파일 업로드/), oversizedImage);

    expect(await screen.findByRole('alert')).toHaveTextContent('5MB 이하');
    expect(mocks.uploadImage).not.toHaveBeenCalled();
  });

  it('creates a banner and only sends a contract-shaped uploaded image URL', async () => {
    const user = userEvent.setup();
    render(<AdminBannersPage />, { wrapper: createWrapper() });
    await user.click(await screen.findByRole('button', { name: '새로 등록' }));
    await user.type(screen.getByLabelText('이미지 URL'), 'https://cdn.example.test/new.webp');
    await user.type(screen.getByLabelText('연결 주소 (선택)'), '/category/gloves');
    await user.clear(screen.getByLabelText('정렬 순서'));
    await user.type(screen.getByLabelText('정렬 순서'), '3');
    await user.click(screen.getByRole('button', { name: '저장' }));

    await waitFor(() =>
      expect(mocks.create).toHaveBeenCalledWith({
        imageUrl: 'https://cdn.example.test/new.webp',
        linkUrl: '/category/gloves',
        sortOrder: 3,
        visible: true,
      }),
    );
  });

  it('rejects unsupported image URL schemes and confirms deletion', async () => {
    const user = userEvent.setup();
    render(<AdminBannersPage />, { wrapper: createWrapper() });
    await user.click(await screen.findByRole('button', { name: '새로 등록' }));
    await user.type(screen.getByLabelText('이미지 URL'), 'javascript:alert(1)');
    await user.click(screen.getByRole('button', { name: '저장' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('업로드 이미지 또는 http(s)://');
    expect(mocks.create).not.toHaveBeenCalled();

    const editor = screen.getByRole('dialog', { name: '배너 등록' });
    await user.click(within(editor).getByRole('button', { name: '취소' }));
    const row = await screen.findByRole('row', { name: /safety/ });
    await user.click(within(row).getByRole('button', { name: '삭제' }));
    const dialog = screen.getByRole('dialog', { name: '배너를 삭제할까요?' });
    await user.click(within(dialog).getByRole('button', { name: '삭제' }));
    await waitFor(() => expect(mocks.delete).toHaveBeenCalledWith('1'));
  });
});
