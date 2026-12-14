import { Button } from '@eum/ui/components/Button';
import { NoticeInline } from '@eum/ui/components/NoticeInline';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState, type DragEvent, type SetStateAction } from 'react';
import { Outlet, useLocation } from 'react-router';
import {
  AdminEmpty,
  AdminError,
  AdminLoading,
  AdminPageHeader,
  AdminPanel,
} from '@/components/AdminUI';
import { AdminImageAdjustmentDialog } from '@/components/AdminImageAdjustmentDialog';
import { getShopApi } from '@/lib/shop-api';
import type { AdminHomeContentInput } from '@eum/api/types';

const homeQueryKey = ['admin', 'home-content'];

type PendingHomeImage = {
  file: File;
  selectionId: number;
  target: { kind: 'hero'; index: number } | { kind: 'promotion'; index: number };
};

function normalizePromoBanners(
  banners: AdminHomeContentInput['promoBanners'],
): AdminHomeContentInput['promoBanners'] {
  return Array.from({ length: 3 }, (_, slot) => {
    const banner = banners[slot];
    return {
      id: banner?.id ?? `promo-slot-${slot + 1}`,
      title: banner?.title ?? [],
      description: banner?.description ?? '',
      imageUrl: banner?.imageUrl ?? '',
    };
  });
}

function moveItem<T>(items: T[], index: number, offset: -1 | 1): T[] {
  const destination = index + offset;
  if (destination < 0 || destination >= items.length) return items;
  const reordered = [...items];
  [reordered[index], reordered[destination]] = [reordered[destination]!, reordered[index]!];
  return reordered;
}

export function AdminHomePage() {
  const location = useLocation();
  const normalizedPath = location.pathname.replace(/\/+$/, '') || '/';
  const activeSection = normalizedPath.split('/').at(-1);
  const queryClient = useQueryClient();
  const contentQuery = useQuery({
    queryKey: homeQueryKey,
    queryFn: async ({ signal }) => (await getShopApi()).home.getAdminContent({ signal }),
  });
  const [draftState, setDraftState] = useState<AdminHomeContentInput | null>(null);
  const draft = draftState ?? contentQuery.data ?? null;
  const setDraft = (action: SetStateAction<AdminHomeContentInput | null>) => {
    if (savingRef.current) return;
    setDraftState((current) => {
      const base = current ?? contentQuery.data ?? null;
      return typeof action === 'function' ? action(base) : action;
    });
  };
  const [message, setMessage] = useState('');
  const [syncError, setSyncError] = useState(false);
  const [retryingSync, setRetryingSync] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploadingHomeImage, setUploadingHomeImage] = useState(false);
  const [imageUploadMessage, setImageUploadMessage] = useState('');
  const [pendingHomeImage, setPendingHomeImage] = useState<PendingHomeImage | null>(null);
  const savingRef = useRef(false);
  const homeImageSelectionIdRef = useRef(0);
  if (contentQuery.isPending) return <AdminLoading label="홈 편성을 불러오는 중입니다." />;
  if (contentQuery.isError && !draftState)
    return (
      <AdminError
        title="홈 편성을 불러오지 못했습니다"
        onRetry={() => void contentQuery.refetch()}
      />
    );
  if (!draft) return <AdminEmpty title="홈 편성 데이터를 사용할 수 없습니다" />;
  const updateHero = (
    index: number,
    update: (
      value: AdminHomeContentInput['heroSlides'][number],
    ) => AdminHomeContentInput['heroSlides'][number],
  ) =>
    setDraft(
      (current) =>
        current && {
          ...current,
          heroSlides: current.heroSlides.map((item, itemIndex) =>
            itemIndex === index ? update(item) : item,
          ),
        },
    );
  const updatePromo = (
    index: number,
    update: (
      value: AdminHomeContentInput['promoBanners'][number],
    ) => AdminHomeContentInput['promoBanners'][number],
  ) =>
    setDraft((current) => {
      if (!current) return current;
      const promoBanners = Array.from(
        { length: 3 },
        (_, slot) =>
          current.promoBanners[slot] ?? {
            id: `promo-slot-${slot + 1}`,
            title: [],
            description: '',
            imageUrl: '',
          },
      );
      promoBanners[index] = update(promoBanners[index]!);
      return { ...current, promoBanners };
    });
  const updateBenefit = (
    index: number,
    update: (
      value: AdminHomeContentInput['serviceBenefits'][number],
    ) => AdminHomeContentInput['serviceBenefits'][number],
  ) =>
    setDraft(
      (current) =>
        current && {
          ...current,
          serviceBenefits: current.serviceBenefits.map((item, itemIndex) =>
            itemIndex === index ? update(item) : item,
          ),
        },
    );
  const save = async () => {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setMessage('');
    try {
      const payload = { ...draft, promoBanners: normalizePromoBanners(draft.promoBanners) };
      const saved = await (await getShopApi()).home.saveAdminContent(structuredClone(payload));
      setDraftState(saved);
      try {
        const refreshed = await contentQuery.refetch({ throwOnError: true });
        if (!refreshed.data) throw new Error('저장 후 서버 값을 다시 읽지 못했습니다.');
        setDraftState(refreshed.data);
        setSyncError(false);
        void queryClient.invalidateQueries({ queryKey: ['home', 'content'] });
        void queryClient.invalidateQueries({ queryKey: ['products'] });
        setMessage(
          '홈 편성을 서버에 저장하고 최신 서버 값으로 동기화했습니다. 추천 상품 ID는 서버 응답값을 보존합니다.',
        );
      } catch {
        setDraftState(saved);
        setSyncError(true);
        setMessage(
          '저장은 완료했지만 최신 서버 값을 다시 읽지 못했습니다. 저장 성공 응답을 표시합니다.',
        );
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '홈 편성을 저장하지 못했습니다.');
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };
  const retrySync = async () => {
    if (savingRef.current) return;
    savingRef.current = true;
    setRetryingSync(true);
    try {
      const refreshed = await contentQuery.refetch({ throwOnError: true });
      if (!refreshed.data) throw new Error('서버 값을 다시 읽지 못했습니다.');
      setDraftState(refreshed.data);
      setSyncError(false);
      setMessage('저장된 홈 편성을 서버의 최신 값으로 동기화했습니다.');
    } catch {
      setMessage('저장은 완료됐습니다. 최신 서버 값을 불러오지 못해 다시 시도해 주세요.');
    } finally {
      savingRef.current = false;
      setRetryingSync(false);
    }
  };
  const addHero = () =>
    setDraft(
      (current) =>
        current && {
          ...current,
          heroSlides: [
            ...current.heroSlides,
            {
              id: `hero-${Date.now()}`,
              eyebrow: '',
              title: [''],
              description: '',
              tagline: [],
              imageUrl: '',
              destination: '/',
              ctaLabel: '',
            },
          ],
        },
    );
  const requestHomeImageAdjustment = (target: PendingHomeImage['target'], file: File) => {
    if (saving || uploadingHomeImage) return;
    if (!['image/jpeg', 'image/png', 'image/gif', 'image/webp'].includes(file.type)) {
      setImageUploadMessage('JPG, PNG, GIF, WebP 이미지 파일만 업로드할 수 있습니다.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setImageUploadMessage('이미지는 5MB 이하로 선택해 주세요.');
      return;
    }
    setImageUploadMessage('');
    setPendingHomeImage({ file, target, selectionId: ++homeImageSelectionIdRef.current });
  };

  const uploadHomeImage = async (file: File): Promise<string | null> => {
    if (!pendingHomeImage || saving || uploadingHomeImage) {
      return '이미지를 업로드할 수 없습니다.';
    }
    if (!['image/jpeg', 'image/png', 'image/gif', 'image/webp'].includes(file.type)) {
      const errorMessage = 'JPG, PNG, GIF, WebP 이미지 파일만 업로드할 수 있습니다.';
      setImageUploadMessage(errorMessage);
      return errorMessage;
    }
    if (file.size > 5 * 1024 * 1024) {
      const errorMessage = '이미지는 5MB 이하로 조절해 주세요.';
      setImageUploadMessage(errorMessage);
      return errorMessage;
    }

    const { target } = pendingHomeImage;
    const imageDescription = file === pendingHomeImage.file ? '원본 이미지를' : '조절한 이미지를';
    setUploadingHomeImage(true);
    setImageUploadMessage(
      target.kind === 'hero'
        ? '히어로 이미지를 업로드하고 있습니다.'
        : '프로모션 이미지를 업로드하고 있습니다.',
    );
    try {
      const imageUrl = await (await getShopApi()).adminUploads.uploadImage(file);
      if (target.kind === 'hero') {
        updateHero(target.index, (slide) => ({ ...slide, imageUrl }));
      } else {
        updatePromo(target.index, (banner) => ({ ...banner, imageUrl }));
      }
      setImageUploadMessage(
        target.kind === 'hero'
          ? `${imageDescription} 업로드하고 히어로에 적용했습니다.`
          : `${imageDescription} 업로드하고 프로모션에 적용했습니다.`,
      );
      setPendingHomeImage(null);
      return null;
    } catch {
      const errorMessage = '이미지를 업로드하지 못했습니다. 다시 시도해 주세요.';
      setImageUploadMessage(errorMessage);
      return errorMessage;
    } finally {
      setUploadingHomeImage(false);
    }
  };
  const addBenefit = () =>
    setDraft(
      (current) =>
        current && {
          ...current,
          serviceBenefits: [
            ...current.serviceBenefits,
            { id: `benefit-${Date.now()}`, title: '', description: '', isVisible: true },
          ],
        },
    );

  return (
    <section aria-label="홈 편성 관리">
      <AdminPageHeader
        title="홈 편성"
        description="히어로 슬라이드와 프로모션 배너, 배송 혜택, 추천 상품을 편집합니다."
        action={
          <Button
            type="button"
            disabled={saving || retryingSync || uploadingHomeImage || Boolean(pendingHomeImage)}
            onClick={() => void save()}
          >
            {saving ? '저장 중…' : '변경 사항 저장'}
          </Button>
        }
      />
      <Outlet />
      {message ? (
        <div className="mb-12 flex items-center gap-8 text-body-s text-text-2">
          <p role="status">{message}</p>
          {syncError ? (
            <Button
              type="button"
              variant="secondary"
              size="s"
              disabled={retryingSync}
              onClick={() => void retrySync()}
            >
              {retryingSync ? '다시 불러오는 중…' : '서버 값 다시 불러오기'}
            </Button>
          ) : null}
        </div>
      ) : null}
      {imageUploadMessage ? (
        <p role="status" className="mb-12 text-body-s text-text-2">
          {imageUploadMessage}
        </p>
      ) : null}
      <fieldset
        disabled={saving || retryingSync || uploadingHomeImage || Boolean(pendingHomeImage)}
        className="grid min-w-0 gap-16 border-0 p-0"
      >
        <legend className="sr-only">홈 편성 편집 항목</legend>
        {activeSection === 'hero' ? (
          <AdminPanel
            id="home-hero"
            title={`히어로 슬라이드 (${draft.heroSlides.length})`}
            action={
              <Button type="button" variant="secondary" size="s" onClick={addHero}>
                슬라이드 추가
              </Button>
            }
          >
            <div className="grid gap-12 p-16">
              {draft.heroSlides.map((slide, index) => (
                <fieldset key={slide.id} className="grid gap-10 rounded-8 border border-line p-12">
                  <legend className="px-4 text-label-m">히어로 {index + 1}</legend>
                  <div className="flex gap-6">
                    <Button
                      type="button"
                      variant="secondary"
                      size="s"
                      disabled={index === 0}
                      onClick={() =>
                        setDraft(
                          (current) =>
                            current && {
                              ...current,
                              heroSlides: moveItem(current.heroSlides, index, -1),
                            },
                        )
                      }
                    >
                      위로
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      size="s"
                      disabled={index === draft.heroSlides.length - 1}
                      onClick={() =>
                        setDraft(
                          (current) =>
                            current && {
                              ...current,
                              heroSlides: moveItem(current.heroSlides, index, 1),
                            },
                        )
                      }
                    >
                      아래로
                    </Button>
                  </div>
                  <label className="grid gap-4 text-label-s">
                    대표 문구 (줄바꿈으로 분리)
                    <textarea
                      value={slide.title.join('\n')}
                      onChange={(event) =>
                        updateHero(index, (value) => ({
                          ...value,
                          title: event.target.value.split('\n'),
                        }))
                      }
                      rows={2}
                      className="rounded-6 border border-line-control p-8"
                    />
                  </label>
                  <label className="grid gap-4 text-label-s">
                    설명
                    <textarea
                      value={slide.description ?? ''}
                      onChange={(event) =>
                        updateHero(index, (value) => ({
                          ...value,
                          description: event.target.value,
                        }))
                      }
                      rows={2}
                      className="rounded-6 border border-line-control p-8"
                    />
                  </label>
                  <div className="grid gap-8">
                    <span className="text-label-s">히어로 이미지</span>
                    {slide.imageUrl ? (
                      <img
                        src={slide.imageUrl}
                        alt={`히어로 ${index + 1} 미리보기`}
                        className="aspect-[16/5] w-full rounded-8 bg-surface object-cover"
                      />
                    ) : null}
                    <div
                      role="group"
                      aria-label={`히어로 ${index + 1} 이미지 업로드`}
                      onDragOver={(event: DragEvent<HTMLDivElement>) => event.preventDefault()}
                      onDrop={(event: DragEvent<HTMLDivElement>) => {
                        event.preventDefault();
                        const files = Array.from(event.dataTransfer.files);
                        if (files.length === 1) {
                          requestHomeImageAdjustment({ kind: 'hero', index }, files[0]!);
                        } else {
                          setImageUploadMessage('이미지 파일을 한 개씩 선택해 주세요.');
                        }
                      }}
                      className="grid gap-8 rounded-8 border border-dashed border-line-strong p-12"
                    >
                      <p className="text-caption text-text-2">
                        이미지를 끌어 놓거나 파일을 선택하세요. JPG, PNG, GIF, WebP · 5MB 이하
                      </p>
                      <label className="grid gap-4 text-label-s">
                        이미지 파일 선택
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/gif,image/webp"
                          disabled={uploadingHomeImage}
                          onChange={(event) => {
                            const file = event.currentTarget.files?.[0];
                            event.currentTarget.value = '';
                            if (file) requestHomeImageAdjustment({ kind: 'hero', index }, file);
                          }}
                          className="rounded-8 border border-line-control p-8"
                        />
                      </label>
                      <output className="rounded-8 bg-surface px-12 py-10 text-body-s break-all">
                        {slide.imageUrl || '이미지를 업로드해 주세요.'}
                      </output>
                    </div>
                  </div>
                  <div className="grid gap-8 sm:grid-cols-3">
                    <label className="grid gap-4 text-label-s">
                      이동 경로
                      <input
                        value={slide.destination}
                        onChange={(event) =>
                          updateHero(index, (value) => ({
                            ...value,
                            destination: event.target.value,
                          }))
                        }
                        className="h-36 rounded-6 border border-line-control px-8"
                      />
                    </label>
                    <label className="grid gap-4 text-label-s">
                      버튼 문구
                      <input
                        value={slide.ctaLabel}
                        onChange={(event) =>
                          updateHero(index, (value) => ({ ...value, ctaLabel: event.target.value }))
                        }
                        className="h-36 rounded-6 border border-line-control px-8"
                      />
                    </label>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="s"
                    onClick={() =>
                      setDraft(
                        (current) =>
                          current && {
                            ...current,
                            heroSlides: current.heroSlides.filter((item) => item.id !== slide.id),
                          },
                      )
                    }
                  >
                    슬라이드 제거
                  </Button>
                </fieldset>
              ))}
            </div>
          </AdminPanel>
        ) : null}
        {activeSection === 'promotions' ? (
          <AdminPanel id="home-promotions" title="프로모션 배너 (3개 고정)">
            <div className="grid gap-12 p-16">
              {Array.from({ length: 3 }, (_, index) => {
                const banner = draft.promoBanners[index] ?? {
                  id: `promo-slot-${index + 1}`,
                  title: [],
                  description: '',
                  imageUrl: '',
                };
                return (
                  <fieldset
                    key={banner.id}
                    className="grid min-w-0 gap-10 rounded-8 border border-line p-12"
                  >
                    <legend className="px-4 text-label-m">프로모션 슬롯 {index + 1}</legend>
                    {banner.imageUrl ? (
                      <img
                        src={banner.imageUrl}
                        alt={`프로모션 슬롯 ${index + 1} 미리보기`}
                        className="aspect-[16/5] w-full rounded-8 bg-surface object-cover"
                      />
                    ) : null}
                    <div
                      role="group"
                      aria-label={`프로모션 슬롯 ${index + 1} 이미지 업로드`}
                      onDragOver={(event: DragEvent<HTMLDivElement>) => event.preventDefault()}
                      onDrop={(event: DragEvent<HTMLDivElement>) => {
                        event.preventDefault();
                        const files = Array.from(event.dataTransfer.files);
                        if (files.length === 1) {
                          requestHomeImageAdjustment({ kind: 'promotion', index }, files[0]!);
                        } else {
                          setImageUploadMessage('이미지 파일을 한 개씩 선택해 주세요.');
                        }
                      }}
                      className="grid gap-8 rounded-8 border border-dashed border-line-strong p-12"
                    >
                      <p className="text-caption text-text-2">
                        이미지를 끌어 놓거나 파일을 선택하세요. JPG, PNG, GIF, WebP · 5MB 이하
                      </p>
                      <label className="grid gap-4 text-label-s">
                        이미지 파일 선택
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/gif,image/webp"
                          disabled={uploadingHomeImage}
                          onChange={(event) => {
                            const file = event.currentTarget.files?.[0];
                            event.currentTarget.value = '';
                            if (file)
                              requestHomeImageAdjustment({ kind: 'promotion', index }, file);
                          }}
                          className="rounded-8 border border-line-control p-8"
                        />
                      </label>
                      <output className="rounded-8 bg-surface px-12 py-10 text-body-s break-all">
                        {banner.imageUrl || '이미지를 업로드해 주세요.'}
                      </output>
                    </div>
                    <label className="grid gap-4 text-label-s">
                      대표 문구 (줄바꿈으로 분리)
                      <textarea
                        value={banner.title.join('\n')}
                        maxLength={400}
                        onChange={(event) =>
                          updatePromo(index, (value) => ({
                            ...value,
                            title: event.target.value.split('\n').slice(0, 4),
                          }))
                        }
                        rows={2}
                        className="min-w-0 rounded-6 border border-line-control p-8"
                      />
                    </label>
                    <label className="grid gap-4 text-label-s">
                      상세 문구
                      <textarea
                        value={banner.description ?? ''}
                        maxLength={300}
                        onChange={(event) =>
                          updatePromo(index, (value) => ({
                            ...value,
                            description: event.target.value,
                          }))
                        }
                        rows={2}
                        className="min-w-0 rounded-6 border border-line-control p-8"
                      />
                    </label>
                  </fieldset>
                );
              })}
            </div>
          </AdminPanel>
        ) : null}
        {activeSection === 'benefits' ? (
          <AdminPanel
            id="home-benefits"
            title={`배송·서비스 혜택 (${draft.serviceBenefits.length})`}
            action={
              <Button type="button" variant="secondary" size="s" onClick={addBenefit}>
                혜택 추가
              </Button>
            }
          >
            <div className="grid gap-10 p-16">
              <NoticeInline tone="warning">
                배송·서비스 혜택 변경 사항은 홈 편성 서버 API에 저장됩니다.
              </NoticeInline>
              {draft.serviceBenefits.map((benefit, index) => (
                <div
                  key={benefit.id}
                  className="grid min-w-0 gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)_104px_72px_84px_64px] lg:items-end"
                >
                  <label className="grid gap-4 text-label-s">
                    혜택 제목
                    <input
                      value={benefit.title}
                      onChange={(event) =>
                        updateBenefit(index, (value) => ({ ...value, title: event.target.value }))
                      }
                      className="h-36 rounded-6 border border-line-control px-8"
                    />
                  </label>
                  <label className="grid gap-4 text-label-s">
                    혜택 설명
                    <input
                      value={benefit.description ?? ''}
                      onChange={(event) =>
                        updateBenefit(index, (value) => ({
                          ...value,
                          description: event.target.value,
                        }))
                      }
                      className="h-36 rounded-6 border border-line-control px-8"
                    />
                  </label>
                  <label className="flex h-36 min-w-0 items-center gap-6 text-label-s">
                    <input
                      type="checkbox"
                      aria-label={`${benefit.title.trim() || `혜택 ${index + 1}`} 노출`}
                      checked={benefit.isVisible !== false}
                      onChange={(event) =>
                        updateBenefit(index, (value) => ({
                          ...value,
                          isVisible: event.target.checked,
                        }))
                      }
                    />
                    <span className="truncate">노출</span>
                  </label>
                  <Button
                    type="button"
                    variant="secondary"
                    size="s"
                    disabled={index === 0}
                    onClick={() =>
                      setDraft(
                        (current) =>
                          current && {
                            ...current,
                            serviceBenefits: moveItem(current.serviceBenefits, index, -1),
                          },
                      )
                    }
                  >
                    위로
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="s"
                    disabled={index === draft.serviceBenefits.length - 1}
                    onClick={() =>
                      setDraft(
                        (current) =>
                          current && {
                            ...current,
                            serviceBenefits: moveItem(current.serviceBenefits, index, 1),
                          },
                      )
                    }
                  >
                    아래로
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="s"
                    onClick={() =>
                      setDraft(
                        (current) =>
                          current && {
                            ...current,
                            serviceBenefits: current.serviceBenefits.filter(
                              (item) => item.id !== benefit.id,
                            ),
                          },
                      )
                    }
                  >
                    삭제
                  </Button>
                </div>
              ))}
            </div>
          </AdminPanel>
        ) : null}
        {activeSection === 'products' ? (
          <AdminPanel
            id="home-products"
            title="홈 추천 상품"
            description="웹 홈의 베스트셀러 영역에서 표시할 상품을 선택합니다."
          >
            <div className="px-16 pt-16">
              <NoticeInline tone="warning">
                추천 상품 목록 API가 연결되지 않아 추천 상품은 선택할 수 없습니다. 서버에서 받은
                추천 상품 ID는 저장 시 그대로 보존됩니다.
              </NoticeInline>
            </div>
          </AdminPanel>
        ) : null}
      </fieldset>
      <AdminImageAdjustmentDialog
        file={pendingHomeImage?.file ?? null}
        selectionId={pendingHomeImage?.selectionId ?? 0}
        busy={uploadingHomeImage}
        onClose={() => {
          if (!uploadingHomeImage) setPendingHomeImage(null);
        }}
        onConfirm={uploadHomeImage}
      />
      <div className="mt-16 flex justify-end">
        <Button
          type="button"
          disabled={saving || retryingSync || uploadingHomeImage || Boolean(pendingHomeImage)}
          onClick={() => void save()}
        >
          {saving ? '저장 중…' : '변경 사항 저장'}
        </Button>
      </div>
    </section>
  );
}
