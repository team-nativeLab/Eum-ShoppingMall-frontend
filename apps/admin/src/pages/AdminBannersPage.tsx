import type { AdminBanner } from '@eum/api/types';
import { Button } from '@eum/ui/components/Button';
import { Modal } from '@eum/ui/components/Modal';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AdminEmpty,
  AdminError,
  AdminLoading,
  AdminNotice,
  AdminPageHeader,
} from '@/components/AdminUI';
import { getShopApi } from '@/lib/shop-api';
import { getAdminMutationErrorMessage } from '@/lib/admin-api-message';

interface BannerDraft {
  id?: string;
  imageUrl: string;
  linkUrl: string;
  sortOrder: string;
  visible: boolean;
}

const EMPTY_BANNERS: AdminBanner[] = [];

function createDraft(banner?: AdminBanner): BannerDraft {
  return banner
    ? {
        id: banner.id,
        imageUrl: banner.imageUrl,
        linkUrl: banner.linkUrl ?? '',
        sortOrder: String(banner.sortOrder),
        visible: banner.visible,
      }
    : { imageUrl: '', linkUrl: '', sortOrder: '0', visible: true };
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
}: {
  draft: BannerDraft;
  busy: boolean;
  uploadMessage: string;
  error: string;
  onChange: (draft: BannerDraft) => void;
  onClose: () => void;
  onSave: (event: FormEvent<HTMLFormElement>) => void;
  onImageFile: (event: ChangeEvent<HTMLInputElement>) => void;
}) {
  return (
    <Modal
      isOpen
      onClose={onClose}
      title={draft.id ? '배너 수정' : '배너 등록'}
      description="고객 화면에 노출할 배너 이미지와 연결 주소를 입력해 주세요."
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
        <label className="grid gap-4 text-label-s" htmlFor="admin-banner-image-url">
          이미지 URL
          <input
            id="admin-banner-image-url"
            value={draft.imageUrl}
            maxLength={500}
            onChange={(event) => onChange({ ...draft, imageUrl: event.target.value })}
            className="h-40 rounded-8 border border-line-control px-10"
            autoComplete="url"
            required
          />
        </label>
        <label className="grid gap-4 text-label-s" htmlFor="admin-banner-image-file">
          이미지 파일 업로드
          <input
            id="admin-banner-image-file"
            type="file"
            accept="image/jpeg,image/png,image/gif,image/webp"
            onChange={onImageFile}
            disabled={busy}
            className="rounded-8 border border-line-control p-8"
          />
          <span className="text-caption text-text-3">JPG, PNG, GIF, WebP · 5MB 이하</span>
        </label>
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
        <label className="grid gap-4 text-label-s" htmlFor="admin-banner-sort-order">
          정렬 순서
          <input
            id="admin-banner-sort-order"
            inputMode="numeric"
            value={draft.sortOrder}
            onChange={(event) => onChange({ ...draft, sortOrder: event.target.value })}
            className="h-40 rounded-8 border border-line-control px-10"
            required
          />
        </label>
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
  const [deleteTarget, setDeleteTarget] = useState<AdminBanner | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [uploadMessage, setUploadMessage] = useState('');
  const query = useQuery({
    queryKey: ['admin', 'banners'],
    queryFn: async ({ signal }) => (await getShopApi()).adminBanners.list({ signal }),
  });
  const banners = query.data ?? EMPTY_BANNERS;

  const uploadImage = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = '';
    if (!file || !draft || isUploading) return;
    if (!['image/jpeg', 'image/png', 'image/gif', 'image/webp'].includes(file.type)) {
      setError('JPG, PNG, GIF, WebP 이미지 파일만 업로드할 수 있습니다.');
      setUploadMessage('');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError('이미지는 5MB 이하로 선택해 주세요.');
      setUploadMessage('');
      return;
    }
    setIsUploading(true);
    setError('');
    setUploadMessage('이미지를 서버에 업로드하고 있습니다.');
    try {
      const imageUrl = await (await getShopApi()).adminUploads.uploadImage(file);
      setDraft((currentDraft) => (currentDraft ? { ...currentDraft, imageUrl } : currentDraft));
      setUploadMessage(`업로드 완료: ${imageUrl}`);
    } catch {
      setError('이미지를 업로드하지 못했습니다. 다시 선택해 주세요.');
      setUploadMessage('');
    } finally {
      setIsUploading(false);
    }
  };

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!draft || isSaving) return;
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
    if (!Number.isInteger(sortOrder) || sortOrder < 0) {
      setError('정렬 순서는 0 이상의 정수로 입력해 주세요.');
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

  const remove = async () => {
    if (!deleteTarget || isDeleting) return;
    setIsDeleting(true);
    setError('');
    try {
      await (await getShopApi()).adminBanners.delete(deleteTarget.id);
      await client.invalidateQueries({ queryKey: ['admin', 'banners'] });
      setDeleteTarget(null);
      setMessage('배너를 삭제했습니다.');
    } catch (deleteError) {
      setError(getAdminMutationErrorMessage(deleteError, '배너', '삭제'));
    } finally {
      setIsDeleting(false);
    }
  };

  if (query.isPending) return <AdminLoading label="배너를 불러오고 있습니다." />;
  if (query.isError) {
    return <AdminError title="배너를 불러오지 못했습니다" onRetry={() => void query.refetch()} />;
  }

  return (
    <section aria-label="배너 관리">
      <AdminPageHeader
        title="배너 관리"
        description={`총 ${banners.length.toLocaleString('ko-KR')}건`}
        action={
          <Button
            onClick={() => {
              setDraft(createDraft());
              setError('');
              setUploadMessage('');
            }}
          >
            새로 등록
          </Button>
        }
      />
      {message ? (
        <p role="status" className="mb-12 text-body-s text-info">
          {message}
        </p>
      ) : null}
      {error && !draft && !deleteTarget ? (
        <p role="alert" className="mb-12 text-body-s text-danger">
          {error}
        </p>
      ) : null}
      <div className="overflow-x-auto rounded-12 border border-line bg-bg">
        {banners.length === 0 ? (
          <AdminEmpty title="등록된 배너가 없습니다" description="새 배너를 등록해 주세요." />
        ) : (
          <table className="w-full border-collapse text-left text-body-s">
            <thead className="bg-surface text-text-2">
              <tr>
                {['미리보기', '연결 주소', '정렬', '노출', '관리'].map((heading) => (
                  <th key={heading} className="px-16 py-12">
                    {heading}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {banners.map((banner) => (
                <tr key={banner.id} className="border-t border-line">
                  <td className="px-16 py-12">
                    <img
                      src={banner.imageUrl}
                      alt="배너 미리보기"
                      className="h-64 w-160 rounded-6 object-cover"
                    />
                  </td>
                  <td className="max-w-320 truncate px-16 py-12">
                    {banner.linkUrl || '연결 없음'}
                  </td>
                  <td className="px-16 py-12">{banner.sortOrder}</td>
                  <td className="px-16 py-12">{banner.visible ? '노출' : '숨김'}</td>
                  <td className="px-16 py-12">
                    <div className="flex gap-8">
                      <Button
                        size="s"
                        variant="secondary"
                        onClick={() => {
                          setDraft(createDraft(banner));
                          setError('');
                          setUploadMessage('');
                        }}
                      >
                        수정
                      </Button>
                      <Button
                        size="s"
                        variant="danger"
                        onClick={() => {
                          setDeleteTarget(banner);
                          setError('');
                        }}
                      >
                        삭제
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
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
          onImageFile={(event) => void uploadImage(event)}
        />
      ) : null}
      <Modal
        isOpen={Boolean(deleteTarget)}
        onClose={() => {
          if (!isDeleting) setDeleteTarget(null);
        }}
        title="배너를 삭제할까요?"
        description="삭제한 배너는 고객 화면에 다시 표시되지 않습니다."
        tone="danger"
        actions={
          <>
            <Button variant="secondary" disabled={isDeleting} onClick={() => setDeleteTarget(null)}>
              취소
            </Button>
            <Button variant="danger" disabled={isDeleting} onClick={() => void remove()}>
              {isDeleting ? '삭제 중…' : '삭제'}
            </Button>
          </>
        }
      >
        {error ? (
          <p role="alert" className="mt-12 text-body-s text-danger">
            {error}
          </p>
        ) : null}
      </Modal>
      <AdminNotice className="mt-16">
        배너 이미지는 업로드 API에서 받은 URL을 등록합니다. 화면은 URL 계약에 따라 http(s):// 또는 /
        경로만 받습니다.
      </AdminNotice>
    </section>
  );
}
