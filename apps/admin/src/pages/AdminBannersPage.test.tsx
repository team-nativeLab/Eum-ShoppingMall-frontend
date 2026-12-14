import type { AdminBanner } from '@eum/api/types';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminBannersPage } from './AdminBannersPage';
import { confirmOriginalImageUpload, mockImageDecoding } from '../test-utils/mock-image-decoding';

const mocks = vi.hoisted(() => ({
  getShopApi: vi.fn(),
  list: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  delete: vi.fn(),
  uploadImage: vi.fn(),
}));
vi.mock('@/lib/shop-api', () => ({ getShopApi: mocks.getShopApi }));

const banners: AdminBanner[] = [
  {
    id: '101',
    imageUrl: 'https://cdn.example.test/banner-1.webp',
    linkUrl: '/events/10002',
    sortOrder: 101,
    visible: true,
  },
  {
    id: '102',
    imageUrl: 'https://cdn.example.test/banner-2.webp',
    linkUrl: '/best',
    sortOrder: 102,
    visible: true,
  },
];

function createWrapper() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return function QueryWrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  };
}

describe('AdminBannersPage', () => {
  beforeEach(() => {
    mockImageDecoding();
    mocks.list.mockReset().mockResolvedValue(structuredClone(banners));
    mocks.create.mockReset().mockResolvedValue({ ...banners[0], id: '103' });
    mocks.update.mockReset().mockResolvedValue(banners[0]);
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

  it('always renders exactly three fixed slots without general add or delete actions', async () => {
    render(<AdminBannersPage />, { wrapper: createWrapper() });
    expect(await screen.findByText('슬롯 1')).toBeInTheDocument();
    expect(screen.getByText('슬롯 2')).toBeInTheDocument();
    expect(screen.getByText('슬롯 3')).toBeInTheDocument();
    expect(screen.getAllByRole('row')).toHaveLength(4);
    expect(screen.queryByRole('button', { name: '새로 등록' })).not.toBeInTheDocument();
    expect(screen.queryAllByRole('button', { name: '삭제' })).toHaveLength(0);
    expect(screen.getByText('비어 있음')).toBeInTheDocument();
  });

  it('maps banners by server sort order and keeps existing records beyond three visible', async () => {
    const extraBanners: AdminBanner[] = [
      { ...banners[0]!, id: 'late', imageUrl: '/late.png', sortOrder: 900 },
      { ...banners[1]!, id: 'early', imageUrl: '/early.png', sortOrder: 10 },
      { ...banners[0]!, id: 'middle', imageUrl: '/middle.png', sortOrder: 150 },
      { ...banners[1]!, id: 'overflow', imageUrl: '/overflow.png', sortOrder: 1200 },
    ];
    mocks.list.mockResolvedValueOnce(extraBanners);
    render(<AdminBannersPage />, { wrapper: createWrapper() });

    const rows = await screen.findAllByRole('row');
    expect(rows).toHaveLength(6);
    expect(within(rows[1]!).getByRole('img')).toHaveAttribute('src', '/early.png');
    expect(within(rows[2]!).getByRole('img')).toHaveAttribute('src', '/middle.png');
    expect(within(rows[3]!).getByRole('img')).toHaveAttribute('src', '/late.png');
    expect(screen.getByRole('region', { name: '3개 슬롯 밖의 기존 배너' })).toHaveTextContent(
      '기존 서버 데이터 1건을 보존하기 위해 별도로 표시합니다.',
    );
    expect(screen.getByRole('img', { name: '기존 배너 1200 미리보기' })).toHaveAttribute(
      'src',
      '/overflow.png',
    );
    expect(screen.queryAllByRole('button', { name: '삭제' })).toHaveLength(0);
  });

  it('fills an empty slot with its fixed sort order and keeps the delete API unused', async () => {
    const user = userEvent.setup();
    render(<AdminBannersPage />, { wrapper: createWrapper() });
    await user.click(await screen.findByRole('button', { name: '등록' }));
    const dialog = screen.getByRole('dialog', { name: '배너 슬롯 3 등록' });
    await user.upload(
      within(dialog).getByLabelText('이미지 파일 선택'),
      new File(['image'], 'banner.png', { type: 'image/png' }),
    );
    await confirmOriginalImageUpload();
    await waitFor(() => expect(mocks.uploadImage).toHaveBeenCalledOnce());
    await user.type(within(dialog).getByLabelText('연결 주소 (선택)'), '/category/gloves');
    await user.click(within(dialog).getByRole('button', { name: '저장' }));

    await waitFor(() =>
      expect(mocks.create).toHaveBeenCalledWith({
        imageUrl: 'https://cdn.example.test/uploaded.webp',
        linkUrl: '/category/gloves',
        sortOrder: 103,
        visible: true,
      }),
    );
    expect(mocks.delete).not.toHaveBeenCalled();
  });

  it('updates the existing slot while preserving its fixed sort order', async () => {
    const user = userEvent.setup();
    render(<AdminBannersPage />, { wrapper: createWrapper() });
    const row = (await screen.findByText('슬롯 1')).closest('tr');
    expect(row).not.toBeNull();
    await user.click(within(row as HTMLElement).getByRole('button', { name: '수정' }));
    const dialog = screen.getByRole('dialog', { name: '배너 슬롯 1 수정' });
    expect(within(dialog).getByText('고정 슬롯 1 · 정렬 순서 101')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: '저장' }));
    await waitFor(() =>
      expect(mocks.update).toHaveBeenCalledWith('101', expect.objectContaining({ sortOrder: 101 })),
    );
    expect(mocks.delete).not.toHaveBeenCalled();
  });

  it('uploads slot artwork through the existing upload API and saves only its returned URL', async () => {
    const user = userEvent.setup();
    render(<AdminBannersPage />, { wrapper: createWrapper() });
    await user.click(await screen.findByRole('button', { name: '등록' }));
    const dialog = screen.getByRole('dialog', { name: '배너 슬롯 3 등록' });
    const image = new File(['image'], 'banner.webp', { type: 'image/webp' });
    await user.upload(within(dialog).getByLabelText('이미지 파일 선택'), image);
    await confirmOriginalImageUpload();
    await waitFor(() => expect(mocks.uploadImage).toHaveBeenCalledWith(image));
    expect(
      await within(dialog).findByRole('img', { name: '배너 슬롯 3 미리보기' }),
    ).toHaveAttribute('src', 'https://cdn.example.test/uploaded.webp');
    expect(within(dialog).getByLabelText('이미지 URL')).toHaveTextContent(
      'https://cdn.example.test/uploaded.webp',
    );
  });

  it('uploads a dropped banner through the same image API and validates its type', async () => {
    render(<AdminBannersPage />, { wrapper: createWrapper() });
    await userEvent.setup().click(await screen.findByRole('button', { name: '등록' }));
    const dialog = screen.getByRole('dialog', { name: '배너 슬롯 3 등록' });
    const dropzone = within(dialog).getByRole('group', { name: '배너 이미지 업로드' });
    const image = new File(['image'], 'banner.gif', { type: 'image/gif' });

    fireEvent.dragOver(dropzone, { dataTransfer: { files: [image] } });
    fireEvent.drop(dropzone, { dataTransfer: { files: [image] } });

    await confirmOriginalImageUpload();
    await waitFor(() => expect(mocks.uploadImage).toHaveBeenCalledWith(image));
    expect(
      await within(dialog).findByRole('img', { name: '배너 슬롯 3 미리보기' }),
    ).toHaveAttribute('src', 'https://cdn.example.test/uploaded.webp');
  });

  it('blocks saving during upload and ignores file selection/drop while saving', async () => {
    let finishUpload: ((url: string) => void) | undefined;
    let finishCreate: (() => void) | undefined;
    mocks.uploadImage.mockImplementationOnce(
      () => new Promise<string>((resolve) => (finishUpload = resolve)),
    );
    mocks.create.mockImplementationOnce(
      () => new Promise<AdminBanner>((resolve) => (finishCreate = () => resolve(banners[0]!))),
    );
    const user = userEvent.setup();
    render(<AdminBannersPage />, { wrapper: createWrapper() });
    await user.click(await screen.findByRole('button', { name: '등록' }));
    const dialog = screen.getByRole('dialog', { name: '배너 슬롯 3 등록' });
    const fileInput = within(dialog).getByLabelText('이미지 파일 선택');
    await user.upload(fileInput, new File(['image'], 'new.png', { type: 'image/png' }));
    await confirmOriginalImageUpload();
    await waitFor(() => expect(mocks.uploadImage).toHaveBeenCalledOnce());
    expect(within(dialog).getByRole('button', { name: /저장/ })).toBeDisabled();
    fireEvent.submit(fileInput.closest('form')!);
    expect(mocks.create).not.toHaveBeenCalled();
    finishUpload?.('https://cdn.example.test/new-banner.png');

    await waitFor(() => expect(within(dialog).getByRole('button', { name: /저장/ })).toBeEnabled());
    await user.click(within(dialog).getByRole('button', { name: /저장/ }));
    await waitFor(() => expect(mocks.create).toHaveBeenCalledOnce());
    expect(fileInput).toBeDisabled();
    fireEvent.drop(within(dialog).getByRole('group', { name: '배너 이미지 업로드' }), {
      dataTransfer: { files: [new File(['image'], 'other.png', { type: 'image/png' })] },
    });
    expect(mocks.uploadImage).toHaveBeenCalledOnce();
    finishCreate?.();
  });
});
