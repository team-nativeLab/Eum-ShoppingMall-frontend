import type { AdminBanner } from '@eum/api/types';
import { Button } from '@eum/ui/components/Button';
import { Modal } from '@eum/ui/components/Modal';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState, type DragEvent, type FormEvent } from 'react';
import { AdminError, AdminLoading, AdminNotice, AdminPageHeader } from '@/components/AdminUI';
import { AdminImageAdjustmentDialog } from '@/components/AdminImageAdjustmentDialog';
import { getShopApi } from '@/lib/shop-api';
import { getAdminMutationErrorMessage } from '@/lib/admin-api-message';

interface BannerDraft {
  id?: string;
  slot: number;
  imageUrl: string;
  linkUrl: string;
  sortOrder: string;
  visible: boolean;
}

const EMPTY_BANNERS: AdminBanner[] = [];

function createDraft(slot: number, banner?: AdminBanner, emptySortOrder = 100 + slot): BannerDraft {
  return banner
    ? {
        id: banner.id,
        slot,
        imageUrl: banner.imageUrl,
        linkUrl: banner.linkUrl ?? '',
        sortOrder: String(banner.sortOrder),
        visible: banner.visible,
      }
    : { slot, imageUrl: '', linkUrl: '', sortOrder: String(emptySortOrder), visible: true };
}

function isAllowedImageUrl(value: string): boolean {
  return value.length <= 500 && /^(https?:\/\/|\/)\S+$/i.test(value);
}

function BannerEditor({
  draft,
  busy,
  uploadMessage,
  error,
  onChange,
  onClose,
  onSave,
  onImageFile,
  onImageError,
}: {
  draft: BannerDraft;
  busy: boolean;
  uploadMessage: string;
  error: string;
  onChange: (draft: BannerDraft) => void;
  onClose: () => void;
  onSave: (event: FormEvent<HTMLFormElement>) => void;
  onImageFile: (file: File) => void;
  onImageError: (message: string) => void;
}) {
  const [isDragActive, setIsDragActive] = useState(false);
  const dropImage = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragActive(false);
    if (busy) return;
    const files = Array.from(event.dataTransfer.files);
    if (files.length === 1) onImageFile(files[0]!);
    else onImageError('이미지 파일을 한 개씩 선택해 주세요.');
  };
  return (
    <Modal
      isOpen
      onClose={onClose}
      title={`배너 슬롯 ${draft.slot} ${draft.id ? '수정' : '등록'}`}
      description="고객 화면에 노출할 배너 이미지를 선택하거나 끌어 놓아 주세요."
      actions={
        <>
          <Button variant="secondary" disabled={busy} onClick={onClose}>
            취소
          </Button>
          <Button type="submit" form="admin-banner-form" disabled={busy}>
            {busy ? '저장 중…' : '저장'}
          </Button>
        </>
      }
    >
      <form id="admin-banner-form" className="mt-16 grid gap-12" onSubmit={onSave}>
        {draft.imageUrl ? (
          <img
            src={draft.imageUrl}
            alt={`배너 슬롯 ${draft.slot} 미리보기`}
            className="aspect-[16/5] w-full rounded-8 bg-surface object-cover"
          />
        ) : null}
        <div
          role="group"
          aria-label="배너 이미지 업로드"
          onDragOver={(event) => {
            event.preventDefault();
            setIsDragActive(true);
          }}
          onDragLeave={(event) => {
            const nextTarget = event.relatedTarget;
            if (!(nextTarget instanceof Node) || !event.currentTarget.contains(nextTarget)) {
              setIsDragActive(false);
            }
          }}
          onDrop={dropImage}
          className={`grid gap-8 rounded-8 border border-dashed p-12 transition-colors ${
            isDragActive ? 'border-info bg-info-tint' : 'border-line-strong'
          }`}
        >
          <p className="text-caption text-text-2">
            이미지를 끌어 놓거나 파일 선택을 사용하세요. JPG, PNG, GIF, WebP · 5MB 이하
          </p>
          <label className="grid gap-4 text-label-s" htmlFor="admin-banner-image-file">
            이미지 파일 선택
            <input
              id="admin-banner-image-file"
              type="file"
              accept="image/jpeg,image/png,image/gif,image/webp"
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = '';
                if (file) onImageFile(file);
              }}
              disabled={busy}
              className="rounded-8 border border-line-control p-8"
            />
          </label>
        </div>
        <div className="grid gap-4 text-label-s">
          <span>이미지 주소 (업로드 결과)</span>
          <output
            aria-label="이미지 URL"
            className="rounded-8 bg-surface px-12 py-10 text-body-s break-all"
          >
            {draft.imageUrl || '이미지를 업로드해 주세요.'}
          </output>
        </div>
        {uploadMessage ? (
          <p role="status" className="text-caption text-info">
            {uploadMessage}
          </p>
        ) : null}
        <label className="grid gap-4 text-label-s" htmlFor="admin-banner-link-url">
          연결 주소 (선택)
          <input
            id="admin-banner-link-url"
            value={draft.linkUrl}
            maxLength={500}
            onChange={(event) => onChange({ ...draft, linkUrl: event.target.value })}
            className="h-40 rounded-8 border border-line-control px-10"
            autoComplete="url"
          />
        </label>
        <p className="text-body-s text-text-2">
          고정 슬롯 {draft.slot} · 정렬 순서 {draft.sortOrder}
        </p>
        <label className="flex items-center gap-8 text-body-s">
          <input
            type="checkbox"
            checked={draft.visible}
            onChange={(event) => onChange({ ...draft, visible: event.target.checked })}
          />
          고객 화면에 노출
        </label>
        {error ? (
          <p role="alert" className="text-body-s text-danger">
            {error}
          </p>
        ) : null}
      </form>
    </Modal>
  );
}

/** 배너 API로 이미지 배너와 노출 순서를 관리합니다. */
export function AdminBannersPage() {
  const client = useQueryClient();
  const [draft, setDraft] = useState<BannerDraft | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadMessage, setUploadMessage] = useState('');
  const [pendingImage, setPendingImage] = useState<{
    file: File;
    selectionId: number;
  } | null>(null);
  const imageSelectionIdRef = useRef(0);
  const query = useQuery({
    queryKey: ['admin', 'banners'],
    queryFn: async ({ signal }) => (await getShopApi()).adminBanners.list({ signal }),
  });
  const banners = query.data ?? EMPTY_BANNERS;
  const sortedBanners = [...banners].sort(
    (first, second) => first.sortOrder - second.sortOrder || first.id.localeCompare(second.id),
  );
  const maxSortOrder = Math.max(100, ...sortedBanners.map((banner) => banner.sortOrder));
  const slots = [1, 2, 3].map((slot, index) => ({
    slot,
    sortOrder: sortedBanners[index]?.sortOrder ?? maxSortOrder + (index + 1 - sortedBanners.length),
    banner: sortedBanners[index] ?? null,
  }));
  const additionalBanners = sortedBanners.slice(3);

  const uploadImage = async (file: File): Promise<string | null> => {
    if (!file || !draft || isSaving || isUploading) return '이미지를 업로드할 수 없습니다.';
    if (!['image/jpeg', 'image/png', 'image/gif', 'image/webp'].includes(file.type)) {
      const errorMessage = 'JPG, PNG, GIF, WebP 이미지 파일만 업로드할 수 있습니다.';
      setError(errorMessage);
      setUploadMessage('');
      return errorMessage;
    }
    if (file.size > 5 * 1024 * 1024) {
      const errorMessage = '이미지는 5MB 이하로 선택해 주세요.';
      setError(errorMessage);
      setUploadMessage('');
      return errorMessage;
    }
    setIsUploading(true);
    setError('');
    setUploadMessage('이미지를 서버에 업로드하고 있습니다.');
    try {
      const imageUrl = await (await getShopApi()).adminUploads.uploadImage(file);
      setDraft((currentDraft) => (currentDraft ? { ...currentDraft, imageUrl } : currentDraft));
      setUploadMessage(`업로드 완료: ${imageUrl}`);
      setPendingImage(null);
      return null;
    } catch {
      const errorMessage = '이미지를 업로드하지 못했습니다. 다시 선택해 주세요.';
      setError(errorMessage);
      setUploadMessage('');
      return errorMessage;
    } finally {
      setIsUploading(false);
    }
  };

  const requestImageAdjustment = (file: File) => {
    if (!draft || isSaving || isUploading) return;
    if (!['image/jpeg', 'image/png', 'image/gif', 'image/webp'].includes(file.type)) {
      setError('JPG, PNG, GIF, WebP 이미지 파일만 업로드할 수 있습니다.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError('이미지는 5MB 이하로 선택해 주세요.');
      return;
    }
    setError('');
    setUploadMessage('');
    setPendingImage({ file, selectionId: ++imageSelectionIdRef.current });
  };

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!draft || isSaving || isUploading) return;
    const imageUrl = draft.imageUrl.trim();
    const linkUrl = draft.linkUrl.trim();
    const sortOrder = Number(draft.sortOrder);
    if (!isAllowedImageUrl(imageUrl)) {
      setError('업로드 이미지 또는 http(s)://, / 경로의 이미지 URL을 입력해 주세요.');
      return;
    }
    if (linkUrl && !isAllowedImageUrl(linkUrl)) {
      setError('연결 주소는 http(s):// 또는 / 경로로 입력해 주세요.');
      return;
    }
    const assignedSlot = slots.find(({ slot }) => slot === draft.slot);
    if (!draft.id && assignedSlot && sortOrder !== assignedSlot.sortOrder) {
      setError('배너 슬롯 순서는 고정되어 있습니다.');
      return;
    }
    setIsSaving(true);
    setError('');
    try {
      const api = await getShopApi();
      if (draft.id) {
        await api.adminBanners.update(draft.id, {
          imageUrl,
          linkUrl,
          sortOrder,
          visible: draft.visible,
        });
      } else {
        await api.adminBanners.create({
          imageUrl,
          ...(linkUrl ? { linkUrl } : {}),
          sortOrder,
          visible: draft.visible,
        });
      }
      await client.invalidateQueries({ queryKey: ['admin', 'banners'] });
      setDraft(null);
      setMessage('배너를 저장했습니다.');
    } catch (saveError) {
      setError(getAdminMutationErrorMessage(saveError, '배너', '저장'));
    } finally {
      setIsSaving(false);
    }
  };

  if (query.isPending) return <AdminLoading label="배너를 불러오고 있습니다." />;
  if (query.isError) {
    return <AdminError title="배너를 불러오지 못했습니다" onRetry={() => void query.refetch()} />;
  }

  return (
    <section aria-label="배너 관리">
      <AdminPageHeader title="배너 관리" description="고정 슬롯 3개" />
      {message ? (
        <p role="status" className="mb-12 text-body-s text-info">
          {message}
        </p>
      ) : null}
      {error && !draft ? (
        <p role="alert" className="mb-12 text-body-s text-danger">
          {error}
        </p>
      ) : null}
      <div className="overflow-x-auto rounded-12 border border-line bg-bg">
        <table className="w-full border-collapse text-left text-body-s">
          <thead className="bg-surface text-text-2">
            <tr>
              {['슬롯', '미리보기', '연결 주소', '정렬', '노출', '관리'].map((heading) => (
                <th key={heading} className="px-16 py-12">
                  {heading}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {slots.map(({ slot, sortOrder, banner }) => (
              <tr key={slot} className="border-t border-line">
                <td className="px-16 py-12">슬롯 {slot}</td>
                <td className="px-16 py-12">
                  {banner ? (
                    <img
                      src={banner.imageUrl}
                      alt={`배너 슬롯 ${slot} 미리보기`}
                      className="h-64 w-160 rounded-6 object-cover"
                    />
                  ) : (
                    <span className="text-text-3">비어 있음</span>
                  )}
                </td>
                <td className="max-w-320 truncate px-16 py-12">{banner?.linkUrl || '연결 없음'}</td>
                <td className="px-16 py-12">{sortOrder}</td>
                <td className="px-16 py-12">{banner ? (banner.visible ? '노출' : '숨김') : '—'}</td>
                <td className="px-16 py-12">
                  <Button
                    size="s"
                    variant="secondary"
                    onClick={() => {
                      setDraft(createDraft(slot, banner ?? undefined, slots[slot - 1]!.sortOrder));
                      setError('');
                      setUploadMessage('');
                    }}
                  >
                    {banner ? '수정' : '등록'}
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {additionalBanners.length ? (
        <section aria-label="3개 슬롯 밖의 기존 배너" className="mt-16 grid gap-8">
          <h2 className="text-heading-xs">3개 슬롯 밖의 기존 배너</h2>
          <p className="text-caption text-text-2">
            기존 서버 데이터 {additionalBanners.length}건을 보존하기 위해 별도로 표시합니다.
          </p>
          <div className="overflow-x-auto rounded-12 border border-line bg-bg">
            <table className="w-full border-collapse text-left text-body-s">
              <thead className="bg-surface text-text-2">
                <tr>
                  {['미리보기', '연결 주소', '정렬', '노출'].map((heading) => (
                    <th key={heading} className="px-16 py-12">
                      {heading}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {additionalBanners.map((banner) => (
                  <tr key={banner.id} className="border-t border-line">
                    <td className="px-16 py-12">
                      <img
                        src={banner.imageUrl}
                        alt={`기존 배너 ${banner.sortOrder} 미리보기`}
                        className="h-64 w-160 rounded-6 object-cover"
                      />
                    </td>
                    <td className="max-w-320 truncate px-16 py-12">
                      {banner.linkUrl || '연결 없음'}
                    </td>
                    <td className="px-16 py-12">{banner.sortOrder}</td>
                    <td className="px-16 py-12">{banner.visible ? '노출' : '숨김'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
      {draft ? (
        <BannerEditor
          draft={draft}
          busy={isSaving || isUploading}
          uploadMessage={uploadMessage}
          error={error}
          onChange={setDraft}
          onClose={() => {
            if (!isSaving && !isUploading) setDraft(null);
          }}
          onSave={(event) => void save(event)}
          onImageFile={requestImageAdjustment}
          onImageError={setError}
        />
      ) : null}
      <AdminImageAdjustmentDialog
        file={pendingImage?.file ?? null}
        selectionId={pendingImage?.selectionId ?? 0}
        busy={isUploading}
        onClose={() => {
          if (!isUploading) setPendingImage(null);
        }}
        onConfirm={uploadImage}
      />
      <AdminNotice className="mt-16">
        배너 이미지는 업로드 API에서 받은 URL을 등록합니다. 화면은 URL 계약에 따라 http(s):// 또는 /
        경로만 받습니다.
      </AdminNotice>
    </section>
  );
}
