import { Button, buttonClassName } from '@eum/ui/components/Button';
import { Switch } from '@eum/ui/components/Switch';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState, type DragEvent, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import {
  AdminEmpty,
  AdminError,
  AdminLoading,
  AdminNotice,
  AdminPageHeader,
  AdminPanel,
  AdminSelect,
} from '@/components/AdminUI';
import { AdminImageAdjustmentDialog } from '@/components/AdminImageAdjustmentDialog';
import { parseBrandSortOrder } from '@/lib/brand-sort-order';
import { getShopApi } from '@/lib/shop-api';
import type { AdminBrandInput } from '@eum/api/shop-api';
import type { BrandImageSettings } from '@eum/api/types';

const brandQueryKey = ['admin', 'brands'];
const DEFAULT_LOGO_SETTINGS: BrandImageSettings = { fit: 'contain', width: 240, height: 96 };
const DEFAULT_COVER_SETTINGS: BrandImageSettings = { fit: 'cover', width: 1200, height: 704 };
const DEFAULT_ACCENT_COLOR = '#2F6F62';
const ACCENT_COLOR_PATTERN = /^#[0-9A-F]{6}$/i;
const REAL_BRAND_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'] as const;
const REAL_BRAND_IMAGE_MAX_BYTES = 5 * 1024 * 1024;

function isValidImageSettings(settings: BrandImageSettings, maxWidth: number, maxHeight: number) {
  return (
    (settings.fit === 'contain' || settings.fit === 'cover') &&
    Number.isInteger(settings.width) &&
    settings.width >= 24 &&
    settings.width <= maxWidth &&
    Number.isInteger(settings.height) &&
    settings.height >= 24 &&
    settings.height <= maxHeight
  );
}

export function AdminBrandFormPage() {
  const logoImageTypes = REAL_BRAND_IMAGE_TYPES;
  const coverImageTypes = REAL_BRAND_IMAGE_TYPES;
  const logoImageMaxBytes = REAL_BRAND_IMAGE_MAX_BYTES;
  const coverImageMaxBytes = REAL_BRAND_IMAGE_MAX_BYTES;
  const { brandId } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [message, setMessage] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const imageSelectionIdRef = useRef(0);
  const [pendingImageUpload, setPendingImageUpload] = useState<{
    brandKey: string;
    file: File;
    kind: 'logo' | 'cover';
    selectionId: number;
  } | null>(null);
  const [draggingImage, setDraggingImage] = useState<'logo' | 'cover' | null>(null);
  const [uploadedPreviews, setUploadedPreviews] = useState<{
    brandKey: string;
    logoUrl: string;
    coverImageUrl: string;
  } | null>(null);
  const [mediaDraft, setMediaDraft] = useState<{
    brandKey: string;
    logoUrl: string;
    coverImageUrl: string;
    logoSettings: BrandImageSettings;
    coverSettings: BrandImageSettings;
    accentColor: string;
    isVisible: boolean;
  } | null>(null);
  const brandsQuery = useQuery({
    queryKey: brandQueryKey,
    queryFn: async ({ signal }) => (await getShopApi()).brands.adminList({ signal }),
  });
  const brand = brandsQuery.data?.find((item) => item.id === brandId);
  const isNew = !brandId || brandId === 'new';
  const brandKey = brand?.id ?? 'new';
  const activePendingImageUpload =
    pendingImageUpload?.brandKey === brandKey ? pendingImageUpload : null;
  const activeMediaDraft =
    mediaDraft?.brandKey === brandKey
      ? mediaDraft
      : {
          brandKey,
          logoUrl: brand?.logoUrl ?? '',
          coverImageUrl: brand?.coverImageUrl ?? '',
          logoSettings: brand?.logoSettings ?? DEFAULT_LOGO_SETTINGS,
          coverSettings: brand?.coverSettings ?? DEFAULT_COVER_SETTINGS,
          accentColor: brand?.accentColor ?? DEFAULT_ACCENT_COLOR,
          isVisible: brand?.isVisible ?? true,
        };
  const { logoUrl, coverImageUrl, logoSettings, coverSettings, accentColor, isVisible } =
    activeMediaDraft;
  const logoPreviewUrl =
    logoUrl === (brand?.logoUrl ?? '') ||
    (uploadedPreviews?.brandKey === brandKey && uploadedPreviews.logoUrl === logoUrl)
      ? logoUrl
      : '';
  const coverPreviewUrl =
    coverImageUrl === (brand?.coverImageUrl ?? '') ||
    (uploadedPreviews?.brandKey === brandKey && uploadedPreviews.coverImageUrl === coverImageUrl)
      ? coverImageUrl
      : '';
  const updateMediaDraft = (changes: Partial<typeof activeMediaDraft>) =>
    setMediaDraft({ ...activeMediaDraft, ...changes });
  const setLogoSettings = (settings: Partial<BrandImageSettings>) =>
    updateMediaDraft({ logoSettings: { ...logoSettings, ...settings } });
  const setCoverSettings = (settings: Partial<BrandImageSettings>) =>
    updateMediaDraft({ coverSettings: { ...coverSettings, ...settings } });
  const setIsVisible = (value: boolean) => updateMediaDraft({ isVisible: value });
  if (brandsQuery.isPending) return <AdminLoading label="브랜드 정보를 불러오는 중입니다." />;
  if (brandsQuery.isError)
    return (
      <AdminError title="브랜드 정보를 불러오지 못했습니다" onRetry={() => brandsQuery.refetch()} />
    );
  if (!isNew && !brand)
    return (
      <AdminEmpty
        title="브랜드를 찾을 수 없습니다"
        description="브랜드 목록에서 다시 선택해 주세요."
      />
    );

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSaving || isUploading) return;
    const form = new FormData(event.currentTarget);
    const value = (name: string) => String(form.get(name) ?? '').trim();
    const name = value('name');
    const tagline = value('tagline');
    const storyTitle = value('storyTitle');
    const storyBody = value('storyBody');
    // 빈 입력은 기본 정렬 순서 0으로 저장합니다(등록 폼의 기존 동작).
    const sortOrderResult = parseBrandSortOrder(value('sortOrder') || '0');
    const sortOrder = sortOrderResult.ok ? sortOrderResult.value : 0;
    const duplicate = brandsQuery.data.some(
      (item) =>
        item.id !== brand?.id &&
        item.name.toLocaleLowerCase('ko-KR') === name.toLocaleLowerCase('ko-KR'),
    );
    if (!name || !tagline || duplicate || Boolean(storyTitle) !== Boolean(storyBody)) {
      setMessage(
        !name
          ? '브랜드명을 입력해 주세요.'
          : !tagline
            ? '한 줄 소개를 입력해 주세요.'
            : duplicate
              ? '이미 등록된 브랜드명입니다.'
              : '스토리 제목과 내용을 함께 입력해 주세요.',
      );
      return;
    }
    if (brand && brand.productCount > 0 && name !== brand.name) {
      setMessage('상품에 연결된 브랜드명은 변경할 수 없습니다. 상품 연결을 먼저 정리해 주세요.');
      return;
    }
    if (!sortOrderResult.ok) {
      setMessage(sortOrderResult.message);
      return;
    }
    if (
      !isValidImageSettings(logoSettings, 320, 160) ||
      !isValidImageSettings(coverSettings, 1600, 960)
    ) {
      setMessage('이미지 표시 크기는 허용 범위 안의 정수로 입력해 주세요.');
      return;
    }
    if (!ACCENT_COLOR_PATTERN.test(accentColor)) {
      setMessage('브랜드 대표 색상은 #RRGGBB 형식으로 입력해 주세요.');
      return;
    }
    const input: AdminBrandInput = {
      ...(brand ?? {
        name,
        englishName: null,
        logoUrl: null,
        tagline: null,
        productCount: 0,
        coverImageUrl: null,
        mainField: null,
        originCountry: null,
        certification: null,
        story: null,
        isVisible: true,
      }),
      ...(brand ? { id: brand.id } : {}),
      name,
      englishName: value('englishName') || null,
      logoUrl,
      logoSettings,
      accentColor,
      tagline: tagline || null,
      coverImageUrl: coverImageUrl || null,
      coverSettings,
      mainField: value('mainField') || null,
      originCountry: value('originCountry') || null,
      certification: value('certification') || null,
      story: storyTitle ? { title: storyTitle, body: storyBody } : null,
      isVisible,
      sortOrder,
    };
    setIsSaving(true);
    setMessage('');
    try {
      await (await getShopApi()).brands.saveAdmin(input);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: brandQueryKey }),
        queryClient.invalidateQueries({ queryKey: ['brands'] }),
      ]);
      setMessage('서버 API에 브랜드 정보를 저장했습니다.');
      navigate('/brands');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '브랜드를 저장하지 못했습니다.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleImageFile = (
    file: File,
    kind: 'logo' | 'cover',
    maxBytes: number,
    allowedTypes: readonly string[],
  ) => {
    if (isSaving || isUploading) return;
    if (!allowedTypes.includes(file.type) || file.size > maxBytes) {
      setMessage(
        `이미지 형식 또는 크기를 확인해 주세요. 최대 ${Math.floor(maxBytes / 1024 / 1024)}MB입니다.`,
      );
      return;
    }
    setMessage('');
    setPendingImageUpload({
      brandKey,
      file,
      kind,
      selectionId: ++imageSelectionIdRef.current,
    });
  };

  const uploadImageFile = async (file: File): Promise<string | null> => {
    const pendingUpload = activePendingImageUpload;
    if (!pendingUpload || isSaving || isUploading) return '이미지를 업로드할 수 없습니다.';
    const maxBytes = pendingUpload.kind === 'logo' ? logoImageMaxBytes : coverImageMaxBytes;
    const allowedTypes: readonly string[] =
      pendingUpload.kind === 'logo' ? logoImageTypes : coverImageTypes;
    if (!allowedTypes.includes(file.type) || file.size > maxBytes) {
      const errorMessage = `이미지 형식 또는 크기를 확인해 주세요. 최대 ${Math.floor(maxBytes / 1024 / 1024)}MB입니다.`;
      setMessage(errorMessage);
      return errorMessage;
    }
    setIsUploading(true);
    try {
      const imageUrl = await (await getShopApi()).adminUploads.uploadImage(file);
      if (pendingUpload.kind === 'logo') {
        updateMediaDraft({ logoUrl: imageUrl });
        setUploadedPreviews((current) => ({
          brandKey,
          logoUrl: imageUrl,
          coverImageUrl: current?.brandKey === brandKey ? current.coverImageUrl : '',
        }));
      } else {
        updateMediaDraft({ coverImageUrl: imageUrl });
        setUploadedPreviews((current) => ({
          brandKey,
          logoUrl: current?.brandKey === brandKey ? current.logoUrl : '',
          coverImageUrl: imageUrl,
        }));
      }
      setMessage(`${file.name} 이미지가 업로드되었습니다.`);
      setPendingImageUpload(null);
      return null;
    } catch {
      const errorMessage = '이미지를 업로드하지 못했습니다. 다시 시도해 주세요.';
      setMessage(errorMessage);
      return errorMessage;
    } finally {
      setIsUploading(false);
    }
  };
  const uploadLogo = (file: File) =>
    handleImageFile(file, 'logo', logoImageMaxBytes, logoImageTypes);
  const uploadCover = (file: File) =>
    handleImageFile(file, 'cover', coverImageMaxBytes, coverImageTypes);

  return (
    <section aria-label={isNew ? '브랜드 등록' : '브랜드 수정'}>
      <AdminPageHeader
        title={isNew ? '브랜드 등록' : '브랜드 수정'}
        description="브랜드 디렉터리와 브랜드 상세에 표시할 정보를 관리합니다."
        action={
          <Link to="/brands" className={buttonClassName({ variant: 'secondary' })}>
            목록
          </Link>
        }
      />
      <AdminNotice className="mb-16">
        새 브랜드 이미지는 파일 선택 후 서버 API로 전송됩니다. 기존 이미지는 유지하거나 비울 수
        있습니다.
      </AdminNotice>
      <form onSubmit={submit}>
        <div className="grid items-start gap-16 xl:grid-cols-[minmax(0,1.55fr)_minmax(300px,0.85fr)]">
          <div className="grid gap-16">
            <AdminPanel
              title="브랜드 기본 정보"
              bodyClassName="grid gap-16 px-20 py-16 xl:grid-cols-2"
            >
              <label className="grid gap-6 text-label-s">
                브랜드명 *
                <input
                  name="name"
                  required
                  maxLength={60}
                  defaultValue={brand?.name ?? ''}
                  className="h-40 rounded-8 border border-line-control bg-bg px-12 text-body-s"
                />
              </label>
              <label className="grid gap-6 text-label-s">
                영문명
                <input
                  name="englishName"
                  maxLength={80}
                  defaultValue={brand?.englishName ?? ''}
                  className="h-40 rounded-8 border border-line-control bg-bg px-12 text-body-s"
                />
              </label>
              <label className="grid gap-6 text-label-s">
                한 줄 소개 *
                <input
                  name="tagline"
                  required
                  maxLength={120}
                  defaultValue={brand?.tagline ?? ''}
                  className="h-40 rounded-8 border border-line-control bg-bg px-12 text-body-s"
                />
              </label>
              <label className="grid gap-6 text-label-s">
                주요 분야
                <input
                  name="mainField"
                  defaultValue={brand?.mainField ?? ''}
                  className="h-40 rounded-8 border border-line-control bg-bg px-12 text-body-s"
                />
              </label>
              <fieldset className="grid content-start gap-8 rounded-8 border border-line p-12">
                <legend className="px-4 text-label-s">브랜드 대표 색상</legend>
                <div className="flex items-end gap-12">
                  <input
                    aria-label="대표 색상 선택"
                    type="color"
                    value={
                      ACCENT_COLOR_PATTERN.test(accentColor) ? accentColor : DEFAULT_ACCENT_COLOR
                    }
                    onChange={(event) => updateMediaDraft({ accentColor: event.target.value })}
                    className="size-40 cursor-pointer rounded-8 border border-line-control bg-bg p-4"
                  />
                  <label className="grid flex-1 gap-4 text-label-s">
                    HEX
                    <input
                      aria-label="대표 색상 HEX"
                      value={accentColor}
                      onChange={(event) => updateMediaDraft({ accentColor: event.target.value })}
                      placeholder="#2F6F62"
                      maxLength={7}
                      className="h-40 rounded-8 border border-line-control bg-bg px-12 text-body-s"
                    />
                  </label>
                </div>
                <div
                  aria-label="대표 색상 미리보기"
                  className="h-32 rounded-8"
                  style={{
                    backgroundColor: ACCENT_COLOR_PATTERN.test(accentColor)
                      ? accentColor
                      : DEFAULT_ACCENT_COLOR,
                  }}
                />
                <p className="text-body-xs text-text-3">
                  웹 브랜드 선택 패널에 표시됩니다. 서버 API에 저장됩니다.
                </p>
              </fieldset>
              <fieldset className="grid content-start gap-8 rounded-8 border border-line p-12">
                <legend className="px-4 text-label-s">브랜드 로고</legend>
                <div className="flex h-120 items-center justify-center overflow-hidden rounded-8 bg-surface p-12">
                  {logoPreviewUrl ? (
                    <img
                      src={logoPreviewUrl}
                      alt="브랜드 로고 미리보기"
                      className="max-h-full max-w-full"
                      style={{
                        width: `${logoSettings.width}px`,
                        height: `${logoSettings.height}px`,
                        objectFit: logoSettings.fit,
                      }}
                    />
                  ) : (
                    <span className="text-caption text-text-3">로고 미리보기</span>
                  )}
                </div>
                <label className="grid gap-4 text-caption text-text-2">
                  로고 이미지 URL (업로드 결과)
                  <output className="min-h-40 rounded-8 border border-line-control bg-surface px-12 py-10 text-body-s break-all">
                    {logoUrl || '파일을 업로드하면 서버 URL이 표시됩니다.'}
                  </output>
                </label>
                {logoUrl ? (
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={isUploading || isSaving}
                    onClick={() => {
                      updateMediaDraft({ logoUrl: '' });
                      setUploadedPreviews((current) =>
                        current?.brandKey === brandKey ? { ...current, logoUrl: '' } : current,
                      );
                    }}
                  >
                    로고 이미지 제거
                  </Button>
                ) : null}
                <div
                  role="group"
                  aria-label="브랜드 로고 업로드"
                  onDragOver={(event) => {
                    event.preventDefault();
                    setDraggingImage('logo');
                  }}
                  onDragLeave={(event) => {
                    const nextTarget = event.relatedTarget;
                    if (
                      !(nextTarget instanceof Node) ||
                      !event.currentTarget.contains(nextTarget)
                    ) {
                      setDraggingImage(null);
                    }
                  }}
                  onDrop={(event: DragEvent<HTMLDivElement>) => {
                    event.preventDefault();
                    setDraggingImage(null);
                    if (isSaving || isUploading) return;
                    const files = Array.from(event.dataTransfer.files);
                    if (files.length === 1) uploadLogo(files[0]!);
                    else setMessage('이미지 파일을 한 개씩 선택해 주세요.');
                  }}
                  className={`grid gap-8 rounded-8 border border-dashed p-12 transition-colors ${
                    draggingImage === 'logo' ? 'border-info bg-info-tint' : 'border-line-strong'
                  }`}
                >
                  <p className="text-caption text-text-2">
                    로고 이미지를 끌어 놓거나 파일을 선택하세요. JPG, PNG, GIF, WebP · 5MB 이하
                  </p>
                  <label htmlFor="brand-logo-file" className="grid gap-4 text-caption text-text-2">
                    로고 파일 선택
                    <input
                      id="brand-logo-file"
                      type="file"
                      accept={logoImageTypes.join(',')}
                      disabled={isUploading || isSaving}
                      onChange={(event) => {
                        const file = event.currentTarget.files?.[0];
                        event.currentTarget.value = '';
                        if (file) uploadLogo(file);
                      }}
                      className="text-body-s"
                    />
                  </label>
                </div>
                <div className="grid grid-cols-[minmax(0,1fr)] gap-8 sm:grid-cols-[minmax(0,1fr)_repeat(2,minmax(72px,0.8fr))]">
                  <label className="grid gap-4 text-caption text-text-2">
                    맞춤 방식
                    <AdminSelect
                      aria-label="로고 맞춤 방식"
                      wrapperClassName="w-full"
                      value={logoSettings.fit}
                      onChange={(event) =>
                        setLogoSettings({
                          fit: event.target.value === 'cover' ? 'cover' : 'contain',
                        })
                      }
                      className="h-40 rounded-8 border border-line-control bg-bg px-8 text-body-s"
                    >
                      <option value="contain">전체 표시</option>
                      <option value="cover">영역 채우기</option>
                    </AdminSelect>
                  </label>
                  <label className="grid gap-4 text-caption text-text-2">
                    너비(px)
                    <input
                      aria-label="로고 표시 너비"
                      type="number"
                      min={24}
                      max={320}
                      value={logoSettings.width}
                      onChange={(event) => setLogoSettings({ width: Number(event.target.value) })}
                      className="h-40 rounded-8 border border-line-control bg-bg px-8 text-body-s"
                    />
                  </label>
                  <label className="grid gap-4 text-caption text-text-2">
                    높이(px)
                    <input
                      aria-label="로고 표시 높이"
                      type="number"
                      min={24}
                      max={160}
                      value={logoSettings.height}
                      onChange={(event) => setLogoSettings({ height: Number(event.target.value) })}
                      className="h-40 rounded-8 border border-line-control bg-bg px-8 text-body-s"
                    />
                  </label>
                </div>
              </fieldset>
              <fieldset className="grid content-start gap-8 rounded-8 border border-line p-12">
                <legend className="px-4 text-label-s">커버 이미지</legend>
                <div className="flex h-120 items-center justify-center overflow-hidden rounded-8 bg-surface p-12">
                  {coverPreviewUrl ? (
                    <img
                      src={coverPreviewUrl}
                      alt="브랜드 커버 미리보기"
                      className="max-h-full max-w-full"
                      style={{
                        width: `${coverSettings.width}px`,
                        height: `${coverSettings.height}px`,
                        objectFit: coverSettings.fit,
                      }}
                    />
                  ) : (
                    <span className="text-caption text-text-3">커버 미리보기</span>
                  )}
                </div>
                <label className="grid gap-4 text-caption text-text-2">
                  커버 이미지 URL (업로드 결과)
                  <output className="min-h-40 rounded-8 border border-line-control bg-surface px-12 py-10 text-body-s break-all">
                    {coverImageUrl || '파일을 업로드하면 서버 URL이 표시됩니다.'}
                  </output>
                </label>
                {coverImageUrl ? (
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={isUploading || isSaving}
                    onClick={() => {
                      updateMediaDraft({ coverImageUrl: '' });
                      setUploadedPreviews((current) =>
                        current?.brandKey === brandKey
                          ? { ...current, coverImageUrl: '' }
                          : current,
                      );
                    }}
                  >
                    커버 이미지 제거
                  </Button>
                ) : null}
                <div
                  role="group"
                  aria-label="브랜드 커버 업로드"
                  onDragOver={(event) => {
                    event.preventDefault();
                    setDraggingImage('cover');
                  }}
                  onDragLeave={(event) => {
                    const nextTarget = event.relatedTarget;
                    if (
                      !(nextTarget instanceof Node) ||
                      !event.currentTarget.contains(nextTarget)
                    ) {
                      setDraggingImage(null);
                    }
                  }}
                  onDrop={(event: DragEvent<HTMLDivElement>) => {
                    event.preventDefault();
                    setDraggingImage(null);
                    if (isSaving || isUploading) return;
                    const files = Array.from(event.dataTransfer.files);
                    if (files.length === 1) uploadCover(files[0]!);
                    else setMessage('이미지 파일을 한 개씩 선택해 주세요.');
                  }}
                  className={`grid gap-8 rounded-8 border border-dashed p-12 transition-colors ${
                    draggingImage === 'cover' ? 'border-info bg-info-tint' : 'border-line-strong'
                  }`}
                >
                  <p className="text-caption text-text-2">
                    커버 이미지를 끌어 놓거나 파일을 선택하세요. JPG, PNG, GIF, WebP · 5MB 이하
                  </p>
                  <label htmlFor="brand-cover-file" className="grid gap-4 text-caption text-text-2">
                    커버 파일 선택
                    <input
                      id="brand-cover-file"
                      type="file"
                      accept={coverImageTypes.join(',')}
                      disabled={isUploading || isSaving}
                      onChange={(event) => {
                        const file = event.currentTarget.files?.[0];
                        event.currentTarget.value = '';
                        if (file) uploadCover(file);
                      }}
                      className="text-body-s"
                    />
                  </label>
                </div>
                <div className="grid grid-cols-[minmax(0,1fr)] gap-8 sm:grid-cols-[minmax(0,1fr)_repeat(2,minmax(72px,0.8fr))]">
                  <label className="grid gap-4 text-caption text-text-2">
                    맞춤 방식
                    <AdminSelect
                      aria-label="커버 맞춤 방식"
                      wrapperClassName="w-full"
                      value={coverSettings.fit}
                      onChange={(event) =>
                        setCoverSettings({
                          fit: event.target.value === 'cover' ? 'cover' : 'contain',
                        })
                      }
                      className="h-40 rounded-8 border border-line-control bg-bg px-8 text-body-s"
                    >
                      <option value="contain">전체 표시</option>
                      <option value="cover">영역 채우기</option>
                    </AdminSelect>
                  </label>
                  <label className="grid gap-4 text-caption text-text-2">
                    너비(px)
                    <input
                      aria-label="커버 표시 너비"
                      type="number"
                      min={24}
                      max={1600}
                      value={coverSettings.width}
                      onChange={(event) => setCoverSettings({ width: Number(event.target.value) })}
                      className="h-40 rounded-8 border border-line-control bg-bg px-8 text-body-s"
                    />
                  </label>
                  <label className="grid gap-4 text-caption text-text-2">
                    높이(px)
                    <input
                      aria-label="커버 표시 높이"
                      type="number"
                      min={24}
                      max={960}
                      value={coverSettings.height}
                      onChange={(event) => setCoverSettings({ height: Number(event.target.value) })}
                      className="h-40 rounded-8 border border-line-control bg-bg px-8 text-body-s"
                    />
                  </label>
                </div>
              </fieldset>
              <label className="grid gap-6 text-label-s">
                원산지
                <input
                  name="originCountry"
                  defaultValue={brand?.originCountry ?? ''}
                  className="h-40 rounded-8 border border-line-control bg-bg px-12 text-body-s"
                />
              </label>
              <label className="grid gap-6 text-label-s">
                주요 인증
                <input
                  name="certification"
                  defaultValue={brand?.certification ?? ''}
                  className="h-40 rounded-8 border border-line-control bg-bg px-12 text-body-s"
                />
              </label>
            </AdminPanel>
            <AdminPanel title="브랜드 스토리" bodyClassName="grid gap-12 px-20 py-16">
              <label className="grid gap-6 text-label-s">
                스토리 제목
                <input
                  name="storyTitle"
                  maxLength={100}
                  defaultValue={brand?.story?.title ?? ''}
                  className="h-40 rounded-8 border border-line-control bg-bg px-12 text-body-s"
                />
              </label>
              <label className="grid gap-6 text-label-s">
                스토리 본문
                <textarea
                  name="storyBody"
                  rows={6}
                  maxLength={3000}
                  defaultValue={brand?.story?.body ?? ''}
                  className="rounded-8 border border-line-control bg-bg p-12 text-body-s"
                />
              </label>
            </AdminPanel>
          </div>
          <div className="grid gap-16">
            <AdminPanel title="게시 설정" bodyClassName="grid gap-16 px-20 py-16">
              <label className="grid gap-6 text-label-s">
                정렬 순서
                <input
                  name="sortOrder"
                  type="number"
                  min={0}
                  max={9999}
                  step={1}
                  defaultValue={brand?.sortOrder ?? 0}
                  className="h-40 rounded-8 border border-line-control bg-bg px-12 text-body-s"
                />
              </label>
              <div className="flex items-center justify-between gap-12 border-t border-line pt-16 text-label-m">
                <span>웹 노출</span>
                <Switch label="웹 노출" isChecked={isVisible} onCheckedChange={setIsVisible} />
              </div>
            </AdminPanel>
            {message ? (
              <p role="status" className="text-body-s text-text-2">
                {message}
              </p>
            ) : null}
            <div className="sticky bottom-0 flex justify-end gap-8 border border-line bg-bg/95 p-12 backdrop-blur">
              <Link to="/brands" className={buttonClassName({ variant: 'secondary' })}>
                취소
              </Link>
              <Button type="submit" disabled={isSaving || isUploading}>
                {isSaving ? '저장 중…' : '저장'}
              </Button>
            </div>
          </div>
        </div>
      </form>
      <AdminImageAdjustmentDialog
        file={activePendingImageUpload?.file ?? null}
        selectionId={activePendingImageUpload?.selectionId ?? 0}
        busy={isUploading}
        onClose={() => {
          if (!isUploading) setPendingImageUpload(null);
        }}
        onConfirm={uploadImageFile}
      />
    </section>
  );
}
