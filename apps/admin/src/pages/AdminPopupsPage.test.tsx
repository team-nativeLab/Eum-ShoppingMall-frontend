import type { AdminPopup } from '@eum/api/types';
import type { AdminPopupInput } from '@eum/api/shop-api';
import { ApiError } from '@eum/api/errors';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminPopupsPage } from './AdminPopupsPage';
import { confirmOriginalImageUpload, mockImageDecoding } from '../test-utils/mock-image-decoding';

const shopMocks = vi.hoisted(() => ({ getShopApi: vi.fn(), uploadImage: vi.fn() }));
vi.mock('@/lib/shop-api', () => ({ getShopApi: shopMocks.getShopApi }));

const fixturePopup: AdminPopup = {
  id: 'popup-one',
  title: '초기 팝업',
  imageUrl: 'https://example.test/popup.png',
  body: '초기 안내입니다.',
  isVisible: true,
  sortOrder: 0,
};

function createWrapper() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return function QueryWrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  };
}

describe('ShopApi 기반 팝업 관리', () => {
  let popups: AdminPopup[];
  const saveAdmin = vi.fn(async (input: AdminPopupInput) => {
    const savedPopup: AdminPopup = {
      ...input,
      title: input.title ?? '',
      body: input.body ?? '',
      id: input.id ?? 'popup-created',
    };
    const existingIndex = popups.findIndex((popup) => popup.id === savedPopup.id);
    if (existingIndex < 0) popups.unshift(savedPopup);
    else popups[existingIndex] = savedPopup;
    return structuredClone(savedPopup);
  });
  const deleteAdmin = vi.fn(async (popupId: string) => {
    popups = popups.filter((popup) => popup.id !== popupId);
  });

  beforeEach(() => {
    mockImageDecoding();
    popups = [structuredClone(fixturePopup)];
    saveAdmin.mockClear();
    deleteAdmin.mockClear();
    shopMocks.uploadImage.mockReset().mockResolvedValue('https://cdn.example.test/popup-new.png');
    shopMocks.getShopApi.mockResolvedValue({
      adminUploads: { uploadImage: shopMocks.uploadImage },
      popups: {
        adminList: vi.fn(async () => structuredClone(popups)),
        saveAdmin,
        deleteAdmin,
      },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('creates an image-only popup while keeping visibility and sort controls', async () => {
    const user = userEvent.setup();
    render(<AdminPopupsPage />, { wrapper: createWrapper() });
    await user.click(await screen.findByRole('button', { name: '새로 등록' }));
    await user.upload(
      screen.getByLabelText('팝업 이미지 파일'),
      new File(['image'], 'campaign.png', { type: 'image/png' }),
    );
    await confirmOriginalImageUpload();
    await waitFor(() => expect(shopMocks.uploadImage).toHaveBeenCalledOnce());
    expect(screen.queryByLabelText('제목')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('내용')).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: '웹 팝업 미리보기' })).not.toHaveTextContent(
      '팝업 제목',
    );
    expect(screen.getByRole('img', { name: '팝업 이미지 미리보기' })).toHaveAttribute(
      'src',
      'https://cdn.example.test/popup-new.png',
    );
    expect(screen.getByLabelText('정렬 순서').className).toContain('w-full');
    expect(screen.getByRole('region', { name: '웹 팝업 미리보기' }).className).toContain('min-w-0');

    await user.click(screen.getByRole('button', { name: '저장' }));

    await waitFor(() =>
      expect(saveAdmin).toHaveBeenCalledWith(
        expect.objectContaining({
          imageUrl: 'https://cdn.example.test/popup-new.png',
          isVisible: true,
          sortOrder: 0,
        }),
      ),
    );
    expect(await screen.findByRole('row', { name: /popup-created/ })).toBeInTheDocument();
  });

  it('blocks saving during upload and blocks picker/drop upload while saving', async () => {
    let finishUpload: ((url: string) => void) | undefined;
    let finishSave: ((popup: AdminPopup) => void) | undefined;
    shopMocks.uploadImage.mockImplementationOnce(
      () => new Promise<string>((resolve) => (finishUpload = resolve)),
    );
    saveAdmin.mockImplementationOnce(
      (input) =>
        new Promise<AdminPopup>((resolve) => {
          finishSave = () =>
            resolve({
              ...input,
              title: input.title ?? '',
              body: input.body ?? '',
              id: input.id ?? 'popup-created',
            });
        }),
    );
    const user = userEvent.setup();
    render(<AdminPopupsPage />, { wrapper: createWrapper() });
    await user.click(await screen.findByRole('button', { name: '새로 등록' }));
    const fileInput = screen.getByLabelText('팝업 이미지 파일');
    await user.upload(fileInput, new File(['image'], 'popup.png', { type: 'image/png' }));
    await confirmOriginalImageUpload();
    await waitFor(() => expect(shopMocks.uploadImage).toHaveBeenCalledOnce());
    expect(
      within(screen.getByRole('dialog', { name: '이미지 크기 조절' })).getByRole('button', {
        name: '업로드 중…',
      }),
    ).toBeDisabled();
    fireEvent.submit(fileInput.closest('form')!);
    expect(saveAdmin).not.toHaveBeenCalled();
    finishUpload?.('https://cdn.example.test/popup-ready.png');

    const saveButton = await screen.findByRole('button', { name: '저장' });
    await waitFor(() => expect(saveButton).toBeEnabled());
    await user.click(saveButton);
    await waitFor(() => expect(saveAdmin).toHaveBeenCalledOnce());
    expect(fileInput).toBeDisabled();
    fireEvent.drop(screen.getByRole('group', { name: '팝업 이미지 업로드' }), {
      dataTransfer: { files: [new File(['image'], 'other.png', { type: 'image/png' })] },
    });
    expect(shopMocks.uploadImage).toHaveBeenCalledOnce();
    finishSave?.(fixturePopup);
  });

  it('edits and deletes a popup through its row actions', async () => {
    const user = userEvent.setup();
    render(<AdminPopupsPage />, { wrapper: createWrapper() });
    const popupRow = await screen.findByRole('row', { name: /popup-one/ });
    await user.click(within(popupRow).getByRole('button', { name: '수정' }));
    await user.click(screen.getByRole('button', { name: '저장' }));

    await waitFor(() =>
      expect(saveAdmin).toHaveBeenCalledWith(
        expect.objectContaining({
          id: fixturePopup.id,
          title: fixturePopup.title,
          body: fixturePopup.body,
        }),
      ),
    );
    const updatedRow = await screen.findByRole('row', { name: /popup-one/ });
    await user.click(within(updatedRow).getByRole('button', { name: '삭제' }));
    const deleteDialog = screen.getByRole('dialog', { name: '팝업을 삭제할까요?' });
    await user.click(within(deleteDialog).getByRole('button', { name: '삭제' }));

    await waitFor(() => expect(deleteAdmin).toHaveBeenCalledWith(fixturePopup.id));
    expect(await screen.findByText('등록된 팝업이 없습니다')).toBeInTheDocument();
  });

  it('prevents repeated deletion while the request is pending', async () => {
    const user = userEvent.setup();
    let finishDelete = () => {};
    deleteAdmin.mockImplementationOnce(
      () => new Promise<void>((resolve) => (finishDelete = resolve)),
    );
    render(<AdminPopupsPage />, { wrapper: createWrapper() });
    const popupRow = await screen.findByRole('row', { name: /popup-one/ });
    await user.click(within(popupRow).getByRole('button', { name: '삭제' }));
    const deleteDialog = screen.getByRole('dialog', { name: '팝업을 삭제할까요?' });
    const confirmButton = within(deleteDialog).getByRole('button', { name: '삭제' });

    await user.click(confirmButton);
    expect(confirmButton).toBeDisabled();
    expect(deleteAdmin).toHaveBeenCalledTimes(1);
    await user.click(confirmButton);
    expect(deleteAdmin).toHaveBeenCalledTimes(1);

    finishDelete();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('requires a popup image and rejects unsupported image files before upload', async () => {
    const user = userEvent.setup();
    popups = [];
    render(<AdminPopupsPage />, { wrapper: createWrapper() });
    await user.click(await screen.findByRole('button', { name: '새로 등록' }));
    await user.click(screen.getByRole('button', { name: '저장' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('팝업 이미지를 등록해 주세요.');
    expect(saveAdmin).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('팝업 이미지 파일'), {
      target: { files: [new File(['document'], 'manual.svg', { type: 'image/svg+xml' })] },
    });
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'JPG, PNG, GIF, WebP 이미지 파일을 선택해 주세요.',
    );
    expect(shopMocks.uploadImage).not.toHaveBeenCalled();
    expect(saveAdmin).not.toHaveBeenCalled();
  });

  it('previews a selected image file and requires it when saving', async () => {
    const user = userEvent.setup();
    popups = [];
    render(<AdminPopupsPage />, { wrapper: createWrapper() });
    await user.click(await screen.findByRole('button', { name: '새로 등록' }));
    await user.upload(
      screen.getByLabelText('팝업 이미지 파일'),
      new File(['sample'], 'popup.png', { type: 'image/png' }),
    );
    await confirmOriginalImageUpload();
    await waitFor(() => expect(shopMocks.uploadImage).toHaveBeenCalledOnce());
    await waitFor(() =>
      expect(screen.getByLabelText('팝업 이미지 URL')).toHaveTextContent(
        'https://cdn.example.test/popup-new.png',
      ),
    );
    expect(await screen.findByRole('img', { name: '팝업 이미지 미리보기' })).toHaveAttribute(
      'src',
      'https://cdn.example.test/popup-new.png',
    );
    expect(screen.getByRole('button', { name: '파일 선택' })).toHaveAttribute(
      'aria-controls',
      'popup-image-file',
    );

    await user.click(screen.getByRole('button', { name: '사진 제거' }));
    await user.click(screen.getByRole('button', { name: '저장' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('팝업 이미지를 등록해 주세요.');
    expect(saveAdmin).not.toHaveBeenCalled();
  });

  it('saves the uploaded server URL and preserves the existing server image URL', async () => {
    const user = userEvent.setup();
    vi.stubEnv('VITE_API_MODE', 'real');
    popups = [];
    const popupView = render(<AdminPopupsPage />, { wrapper: createWrapper() });
    await user.click(await screen.findByRole('button', { name: '새로 등록' }));
    await user.upload(
      screen.getByLabelText('팝업 이미지 파일'),
      new File(['image'], 'new.png', { type: 'image/png' }),
    );
    await confirmOriginalImageUpload();
    await waitFor(() => expect(shopMocks.uploadImage).toHaveBeenCalledOnce());
    await waitFor(() =>
      expect(screen.getByLabelText('팝업 이미지 URL')).toHaveTextContent(
        'https://cdn.example.test/popup-new.png',
      ),
    );
    await user.click(screen.getByRole('button', { name: '저장' }));
    await waitFor(() =>
      expect(saveAdmin).toHaveBeenCalledWith(
        expect.objectContaining({ imageUrl: 'https://cdn.example.test/popup-new.png' }),
      ),
    );

    popupView.unmount();
    popups = [structuredClone(fixturePopup)];
    render(<AdminPopupsPage />, { wrapper: createWrapper() });
    await user.click(await screen.findByRole('button', { name: '수정' }));
    await user.click(screen.getByRole('button', { name: '저장' }));
    await waitFor(() =>
      expect(saveAdmin).toHaveBeenCalledWith(
        expect.objectContaining({ id: fixturePopup.id, imageUrl: fixturePopup.imageUrl }),
      ),
    );
  });

  it('does not expose a raw server mutation message', async () => {
    const user = userEvent.setup();
    popups = [];
    saveAdmin.mockRejectedValueOnce(new ApiError('HTTP', '내부 서버 세부정보', { status: 500 }));
    render(<AdminPopupsPage />, { wrapper: createWrapper() });
    await user.click(await screen.findByRole('button', { name: '새로 등록' }));
    await user.upload(
      screen.getByLabelText('팝업 이미지 파일'),
      new File(['image'], 'popup.png', { type: 'image/png' }),
    );
    await confirmOriginalImageUpload();
    await waitFor(() => expect(shopMocks.uploadImage).toHaveBeenCalledOnce());
    await waitFor(() =>
      expect(screen.getByLabelText('팝업 이미지 URL')).toHaveTextContent(
        'https://cdn.example.test/popup-new.png',
      ),
    );
    await user.click(screen.getByRole('button', { name: '저장' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '팝업 저장에 실패했습니다. 잠시 후 목록을 새로고침하고 다시 시도해 주세요.',
    );
    expect(screen.queryByText('내부 서버 세부정보')).not.toBeInTheDocument();
  });

  it('uploads a dropped image through the server API and previews its URL', async () => {
    const user = userEvent.setup();
    popups = [];
    render(<AdminPopupsPage />, { wrapper: createWrapper() });
    await user.click(await screen.findByRole('button', { name: '새로 등록' }));
    const dropzone = screen.getByRole('group', { name: '팝업 이미지 업로드' });
    const file = new File(['image'], 'popup.webp', { type: 'image/webp' });

    fireEvent.dragOver(dropzone, { dataTransfer: { files: [file] } });
    fireEvent.drop(dropzone, { dataTransfer: { files: [file] } });

    await confirmOriginalImageUpload();
    await waitFor(() => expect(shopMocks.uploadImage).toHaveBeenCalledWith(file));
    expect(await screen.findByRole('img', { name: '팝업 이미지 미리보기' })).toHaveAttribute(
      'src',
      'https://cdn.example.test/popup-new.png',
    );
  });
});
