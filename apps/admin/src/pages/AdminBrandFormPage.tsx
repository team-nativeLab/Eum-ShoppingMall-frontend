import { Button, buttonClassName } from '@eum/ui/components/Button';
import { Switch } from '@eum/ui/components/Switch';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  cloneElement,
  useEffect,
  useRef,
  useState,
  type DragEvent,
  type FormEvent,
  type InputHTMLAttributes,
  type MouseEvent,
  type ReactElement,
} from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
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
import { ApiError } from '@eum/api/errors';
import type { AdminBrandInput } from '@eum/api/shop-api';
import type { AdminBrand, BrandImageSettings } from '@eum/api/types';

const brandQueryKey = ['admin', 'brands'];
const DEFAULT_LOGO_SETTINGS: BrandImageSettings = { fit: 'contain', width: 240, height: 96 };
const DEFAULT_COVER_SETTINGS: BrandImageSettings = { fit: 'cover', width: 1200, height: 704 };
const DEFAULT_ACCENT_COLOR = '#2F6F62';
const ACCENT_COLOR_PATTERN = /^#[0-9A-F]{6}$/i;
const REAL_BRAND_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'] as const;
const REAL_BRAND_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
const BRAND_NAME_MAX_LENGTH = 60;
const BRAND_TAGLINE_MAX_LENGTH = 120;
const STORY_TITLE_MAX_LENGTH = 100;
const STORY_BODY_MAX_LENGTH = 3000;
const IMAGE_SIZE_MIN = 24;

type ImageKind = 'logo' | 'cover';

const IMAGE_LABEL: Record<ImageKind, string> = { logo: '로고 이미지', cover: '커버 이미지' };

// 저장 실패 문구는 고정합니다. 서버 원문·네트워크 원문은 사용자에게 그대로 보이지 않게 합니다.
const SAVE_FAILED_MESSAGE =
  '브랜드를 저장하지 못했습니다. 입력한 내용은 그대로 있습니다. 잠시 후 다시 저장해 주세요.';
const IMAGE_SAVE_REJECTED = {
  fieldError: '서버가 이미지 주소를 받아들이지 않았습니다. 파일을 다시 선택해 주세요.',
  message:
    '선택한 이미지를 서버가 받아들이지 않아 저장하지 않았습니다. 입력한 내용은 그대로 있습니다.',
};

/**
 * 업로드 실패 안내. 파일 문제(서버 거부)·응답 문제·설정 문제·네트워크 실패를 나눠,
 * 설정 오류를 업로드 실패로 오해하지 않게 합니다.
 */
const UPLOAD_FAILURE_TEXT = {
  failed: (kind: ImageKind) => ({
    fieldError: `${IMAGE_LABEL[kind]}를 업로드하지 못했습니다. 다시 저장해 주세요.`,
    message: `${IMAGE_LABEL[kind]} 업로드에 실패해 저장하지 않았습니다. 입력한 내용은 그대로 있습니다.`,
  }),
  rejected: (kind: ImageKind) => ({
    fieldError: '서버가 이 파일을 받아들이지 않았습니다. 다른 파일을 선택해 주세요.',
    message: `${IMAGE_LABEL[kind]} 파일을 서버가 받아들이지 않아 저장하지 않았습니다. 입력한 내용은 그대로 있습니다.`,
  }),
  unauthorized: (kind: ImageKind) => ({
    fieldError: '이미지 업로드 권한을 확인해 주세요. 권한을 확인한 뒤 다시 저장해 주세요.',
    message: `${IMAGE_LABEL[kind]} 업로드 인증을 확인하지 못해 저장하지 않았습니다. 입력한 내용은 그대로 있습니다.`,
  }),
  invalidResponse: (kind: ImageKind) => ({
    fieldError: '업로드 응답의 이미지 주소를 확인하지 못했습니다. 다시 저장해 주세요.',
    message: `${IMAGE_LABEL[kind]} 주소를 확인하지 못해 저장하지 않았습니다. 입력한 내용은 그대로 있습니다.`,
  }),
  config: (kind: ImageKind) => ({
    fieldError: '이미지 업로드 설정을 불러오지 못했습니다. 관리자에게 확인해 주세요.',
    message: `${IMAGE_LABEL[kind]} 처리를 시작하지 못해 저장하지 않았습니다. 입력한 내용은 그대로 있습니다.`,
  }),
};

/** 업로드 응답이 저장에 쓸 수 있는 절대 https URL인지 확인합니다. */
function isHttpsAbsoluteUrl(value: string) {
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}

// 업로드 4xx 중 파일 자체를 거절한 상태입니다. 다른 파일을 고르면 해결될 수 있습니다.
const FILE_REJECTED_STATUSES: ReadonlySet<number> = new Set([400, 413, 415, 422]);
// 업로드 권한·인증 실패입니다. 파일을 바꿔도 해결되지 않습니다.
const UNAUTHORIZED_STATUSES: ReadonlySet<number> = new Set([401, 403]);

/**
 * 업로드 실패를 안내 문구로 나눕니다. 400·413·415·422는 파일 거부, 401·403은 인증 안내입니다.
 * 408·429·5xx·네트워크와 그 밖의 4xx(예: 404)는 일반 업로드 실패 문구입니다.
 */
function uploadFailureText(kind: ImageKind, error: unknown) {
  const status = error instanceof ApiError ? error.status : undefined;
  if (status !== undefined && FILE_REJECTED_STATUSES.has(status)) {
    return UPLOAD_FAILURE_TEXT.rejected(kind);
  }
  if (status !== undefined && UNAUTHORIZED_STATUSES.has(status)) {
    return UPLOAD_FAILURE_TEXT.unauthorized(kind);
  }
  return UPLOAD_FAILURE_TEXT.failed(kind);
}

/**
 * 저장 실패가 이미지 주소 거부인지 확인합니다. 판정 기준은 ApiError.code === 'VALIDATION' 하나입니다.
 * 이 코드는 이미지 주소 검사(resolveBrandImage)뿐 아니라 같은 저장 호출 안의 정렬 순서 범위 검사
 * (toBrandRequest)와 encodeAdminId 경로 ID 검사에서도 같은 VALIDATION으로 던집니다. 그래서 이 함수만으로는
 * 이미지 주소 거부와 그 밖의 검증 실패를 구분하지 못합니다. HTTP 4xx는 중복 이름·권한 만료·삭제된 브랜드처럼
 * 이미지와 무관할 수 있어 여기서 이미지 오류로 보지 않습니다.
 * TODO: 서버가 이미지 필드를 명시적으로 지목하는 응답(ApiError.fieldErrors의 이미지 필드)은
 * 서버 계약 확인 후 추가합니다. 지금은 필드 이름 계약이 레포에서 확인되지 않아 구현하지 않습니다.
 */
function isImageValueRejection(error: unknown) {
  return error instanceof ApiError && error.code === 'VALIDATION';
}

/**
 * 이미지 선택 상태. 'new'는 로컬 파일과 미리보기 URL만 가지며, 업로드는 저장 시점에 합니다.
 * 'keep'은 기존 URL을 그대로 보내고, 'remove'는 빈 값을 보냅니다.
 */
type ImageChoice =
  { type: 'keep' } | { type: 'remove' } | { type: 'new'; file: File; previewUrl: string };

type ImageUploadResult =
  { ok: true; url: string } | { ok: false; fieldError: string; message: string };

type FieldKey =
  | 'name'
  | 'tagline'
  | 'storyTitle'
  | 'storyBody'
  | 'sortOrder'
  | 'accentColor'
  | 'logoSettings'
  | 'coverSettings'
  | 'logo'
  | 'cover';

type FieldErrors = Partial<Record<FieldKey, string>>;

// 오류가 난 첫 필드로 포커스를 옮기기 위한 DOM id입니다.
const FIELD_DOM_IDS: Record<FieldKey, string> = {
  name: 'brand-name',
  tagline: 'brand-tagline',
  storyTitle: 'brand-story-title',
  storyBody: 'brand-story-body',
  sortOrder: 'brand-sort-order',
  accentColor: 'brand-accent-color',
  logoSettings: 'brand-logo-width',
  coverSettings: 'brand-cover-width',
  logo: 'brand-logo-file',
  cover: 'brand-cover-file',
};
const FIELD_ORDER: FieldKey[] = [
  'name',
  'tagline',
  'storyTitle',
  'storyBody',
  'sortOrder',
  'accentColor',
  'logoSettings',
  'coverSettings',
  'logo',
  'cover',
];

const IMAGE_COPY = {
  logo: {
    title: '브랜드 로고',
    previewAlt: '브랜드 로고 미리보기',
    placeholder: '로고 미리보기',
    fileLabel: '로고 파일 선택',
    groupLabel: '브랜드 로고 업로드',
    fitLabel: '로고 맞춤 방식',
    removeLabel: '로고 이미지 제거',
    dropText: '로고 이미지를 끌어 놓거나 파일을 선택하세요. JPG, PNG, GIF, WebP · 5MB 이하',
    sizeHint: '가로 24~320px, 세로 24~160px 사이 정수. 기본값은 240×96px, 전체 표시입니다.',
    maxWidth: 320,
    maxHeight: 160,
    defaultSettings: DEFAULT_LOGO_SETTINGS,
    sizeErrorMessage: '로고 표시 크기는 가로 24~320px, 세로 24~160px 사이 정수로 입력해 주세요.',
  },
  cover: {
    title: '커버 이미지',
    previewAlt: '브랜드 커버 미리보기',
    placeholder: '커버 미리보기',
    fileLabel: '커버 파일 선택',
    groupLabel: '브랜드 커버 업로드',
    fitLabel: '커버 맞춤 방식',
    removeLabel: '커버 이미지 제거',
    dropText: '커버 이미지를 끌어 놓거나 파일을 선택하세요. JPG, PNG, GIF, WebP · 5MB 이하',
    sizeHint: '가로 24~1600px, 세로 24~960px 사이 정수. 기본값은 1200×704px, 영역 채우기입니다.',
    maxWidth: 1600,
    maxHeight: 960,
    defaultSettings: DEFAULT_COVER_SETTINGS,
    sizeErrorMessage: '커버 표시 크기는 가로 24~1600px, 세로 24~960px 사이 정수로 입력해 주세요.',
  },
};

function isValidImageSettings(settings: BrandImageSettings, maxWidth: number, maxHeight: number) {
  return (
    (settings.fit === 'contain' || settings.fit === 'cover') &&
    Number.isInteger(settings.width) &&
    settings.width >= IMAGE_SIZE_MIN &&
    settings.width <= maxWidth &&
    Number.isInteger(settings.height) &&
    settings.height >= IMAGE_SIZE_MIN &&
    settings.height <= maxHeight
  );
}

function imageSizeErrorText(maxBytes: number) {
  return `이미지 형식 또는 크기를 확인해 주세요. 최대 ${Math.floor(maxBytes / 1024 / 1024)}MB입니다.`;
}

function isAllowedImageFile(file: File, maxBytes: number) {
  return (REAL_BRAND_IMAGE_TYPES as readonly string[]).includes(file.type) && file.size <= maxBytes;
}

function fieldDomId(field: FieldKey) {
  return FIELD_DOM_IDS[field];
}

const inputClassName = 'h-40 rounded-8 border border-line-control bg-bg px-12 text-body-s';

/**
 * 라벨·필수 표시·안내·오류를 입력 하나에 묶습니다. 자식 입력에 aria-describedby와 aria-invalid를 넣어
 * 안내문과 오류가 스크린 리더에도 전달되게 합니다.
 */
function FormField({
  id,
  label,
  required = false,
  hint,
  error,
  children,
}: {
  id: string;
  label: string;
  required?: boolean;
  hint?: string;
  error?: string;
  children: ReactElement<InputHTMLAttributes<HTMLElement>>;
}) {
  const describedBy =
    [hint ? `${id}-hint` : null, error ? `${id}-error` : null].filter(Boolean).join(' ') ||
    undefined;
  return (
    <div className="grid content-start gap-6">
      <div className="flex items-center gap-6">
        <label htmlFor={id} className="text-label-s">
          {label}
        </label>
        <span className={required ? 'text-caption text-danger' : 'text-caption text-text-3'}>
          {required ? '필수' : '선택'}
        </span>
      </div>
      {cloneElement(children, {
        'aria-describedby': describedBy,
        'aria-invalid': error ? true : undefined,
        'aria-required': required ? true : undefined,
      })}
      {hint ? (
        <p id={`${id}-hint`} className="text-caption text-text-3">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-error`} className="text-caption text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function AdminBrandFormPage() {
  const { brandId } = useParams();
  const isNew = !brandId || brandId === 'new';
  const brandsQuery = useQuery({
    queryKey: brandQueryKey,
    queryFn: async ({ signal }) => (await getShopApi()).brands.adminList({ signal }),
  });
  if (brandsQuery.isPending) return <AdminLoading label="브랜드 정보를 불러오는 중입니다." />;
  if (brandsQuery.isError)
    return (
      <AdminError title="브랜드 정보를 불러오지 못했습니다" onRetry={() => brandsQuery.refetch()} />
    );
  const brands = brandsQuery.data;
  const brand = isNew ? undefined : brands.find((item) => item.id === brandId);
  if (!isNew && !brand)
    return (
      <AdminEmpty
        title="브랜드를 찾을 수 없습니다"
        description="브랜드 목록에서 다시 선택해 주세요."
      />
    );
  // 브랜드가 바뀌면 이미지 선택·업로드 보관값이 섞이지 않도록 폼 상태를 새로 만듭니다.
  return <AdminBrandForm key={brand?.id ?? 'new'} brand={brand} brands={brands} />;
}

function AdminBrandForm({
  brand,
  brands,
}: {
  brand: AdminBrand | undefined;
  brands: AdminBrand[];
}) {
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const isNew = !brand;
  // 저장이 끝난 뒤 사용자가 다른 화면으로 옮겼다면 목록으로 강제 이동하지 않도록 현재 경로를 추적합니다.
  const currentPathRef = useRef(location.pathname);
  useEffect(() => {
    currentPathRef.current = location.pathname;
  }, [location.pathname]);
  const [message, setMessage] = useState('');
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [isSaving, setIsSaving] = useState(false);
  const [accentColor, setAccentColor] = useState(brand?.accentColor ?? DEFAULT_ACCENT_COLOR);
  const [isVisible, setIsVisible] = useState(brand?.isVisible ?? true);
  const [logoSettings, setLogoSettings] = useState<BrandImageSettings>(
    brand?.logoSettings ?? DEFAULT_LOGO_SETTINGS,
  );
  const [coverSettings, setCoverSettings] = useState<BrandImageSettings>(
    brand?.coverSettings ?? DEFAULT_COVER_SETTINGS,
  );
  const [logoImageChoice, setLogoImageChoice] = useState<ImageChoice>({ type: 'keep' });
  const [coverImageChoice, setCoverImageChoice] = useState<ImageChoice>({ type: 'keep' });
  const [pendingImageUpload, setPendingImageUpload] = useState<{
    kind: ImageKind;
    file: File;
    selectionId: number;
  } | null>(null);
  const imageSelectionIdRef = useRef(0);
  const [draggingImage, setDraggingImage] = useState<ImageKind | null>(null);
  // 저장 실패 후 재시도 때 이미 성공한 업로드를 다시 보내지 않도록, 파일별 업로드 URL을 보관합니다.
  const uploadedImagesRef = useRef<Partial<Record<ImageKind, { file: File; url: string }>>>({});

  // 선택이 바뀌거나 폼을 떠날 때 이전 미리보기 URL을 해제합니다.
  useEffect(() => {
    if (logoImageChoice.type !== 'new') return;
    const previewUrl = logoImageChoice.previewUrl;
    return () => URL.revokeObjectURL(previewUrl);
  }, [logoImageChoice]);
  useEffect(() => {
    if (coverImageChoice.type !== 'new') return;
    const previewUrl = coverImageChoice.previewUrl;
    return () => URL.revokeObjectURL(previewUrl);
  }, [coverImageChoice]);

  // 저장 중에는 이미지 입력이 disabled라 바로 focus()가 무시됩니다. 저장이 끝나 입력이 살아난 뒤 옮깁니다.
  const pendingFocusRef = useRef<FieldKey | null>(null);
  useEffect(() => {
    if (isSaving || !pendingFocusRef.current) return;
    const field = pendingFocusRef.current;
    pendingFocusRef.current = null;
    document.getElementById(fieldDomId(field))?.focus();
  }, [isSaving]);

  const imageChoices: Record<ImageKind, ImageChoice> = {
    logo: logoImageChoice,
    cover: coverImageChoice,
  };
  const setImageChoice = (kind: ImageKind, imageChoice: ImageChoice) =>
    kind === 'logo' ? setLogoImageChoice(imageChoice) : setCoverImageChoice(imageChoice);
  const existingUrls: Record<ImageKind, string> = {
    logo: brand?.logoUrl ?? '',
    cover: brand?.coverImageUrl ?? '',
  };
  const imageSettings: Record<ImageKind, BrandImageSettings> = {
    logo: logoSettings,
    cover: coverSettings,
  };
  const setImageSettings = (kind: ImageKind, changes: Partial<BrandImageSettings>) => {
    const update = kind === 'logo' ? setLogoSettings : setCoverSettings;
    update((current) => ({ ...current, ...changes }));
  };

  const setImageFieldError = (kind: ImageKind, errorText: string | undefined) =>
    setFieldErrors((current) => ({ ...current, [kind]: errorText }));

  const focusField = (field: FieldKey) => {
    document.getElementById(fieldDomId(field))?.focus();
  };

  /**
   * 새 파일이면 업로드하고, 이미 같은 파일을 올렸다면 보관된 URL을 씁니다.
   * 응답 URL이 https 절대 URL이 아니면 실패로 보고 캐시에 넣지 않습니다.
   */
  const resolveImageUrl = async (kind: ImageKind): Promise<ImageUploadResult> => {
    const imageChoice = imageChoices[kind];
    if (imageChoice.type === 'remove') return { ok: true, url: '' };
    if (imageChoice.type === 'keep') return { ok: true, url: existingUrls[kind] };
    const cached = uploadedImagesRef.current[kind];
    if (cached?.file === imageChoice.file) return { ok: true, url: cached.url };

    let shopApi: Awaited<ReturnType<typeof getShopApi>>;
    try {
      shopApi = await getShopApi();
    } catch {
      return { ok: false, ...UPLOAD_FAILURE_TEXT.config(kind) };
    }
    let url: string;
    try {
      url = await shopApi.adminUploads.uploadImage(imageChoice.file);
    } catch (error) {
      // 업로드 실패 문구는 상태 코드별로 나눕니다(uploadFailureText). 실패한 업로드는 캐시하지 않습니다.
      return { ok: false, ...uploadFailureText(kind, error) };
    }
    if (!isHttpsAbsoluteUrl(url))
      return { ok: false, ...UPLOAD_FAILURE_TEXT.invalidResponse(kind) };
    uploadedImagesRef.current[kind] = { file: imageChoice.file, url };
    return { ok: true, url };
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSaving) return;
    const form = new FormData(event.currentTarget);
    const value = (name: string) => String(form.get(name) ?? '').trim();
    const name = value('name');
    const tagline = value('tagline');
    const storyTitle = value('storyTitle');
    const storyBody = value('storyBody');
    // 빈 입력은 기본 정렬 순서 0으로 저장합니다(등록 폼의 기존 동작).
    const sortOrderResult = parseBrandSortOrder(value('sortOrder') || '0');

    const errors: FieldErrors = {};
    if (!name) errors.name = '브랜드명을 입력해 주세요.';
    else if (
      brands.some(
        (item) =>
          item.id !== brand?.id &&
          item.name.toLocaleLowerCase('ko-KR') === name.toLocaleLowerCase('ko-KR'),
      )
    )
      errors.name = '이미 등록된 브랜드명입니다.';
    else if (brand && brand.productCount > 0 && name !== brand.name)
      errors.name = '상품에 연결된 브랜드명은 변경할 수 없습니다. 상품 연결을 먼저 정리해 주세요.';
    if (!tagline) errors.tagline = '한 줄 소개를 입력해 주세요.';
    if (storyTitle && !storyBody) errors.storyBody = '스토리 본문을 입력해 주세요.';
    if (storyBody && !storyTitle) errors.storyTitle = '스토리 제목을 입력해 주세요.';
    if (!sortOrderResult.ok) errors.sortOrder = sortOrderResult.message;
    if (!isValidImageSettings(logoSettings, IMAGE_COPY.logo.maxWidth, IMAGE_COPY.logo.maxHeight))
      errors.logoSettings = IMAGE_COPY.logo.sizeErrorMessage;
    if (!isValidImageSettings(coverSettings, IMAGE_COPY.cover.maxWidth, IMAGE_COPY.cover.maxHeight))
      errors.coverSettings = IMAGE_COPY.cover.sizeErrorMessage;
    if (!ACCENT_COLOR_PATTERN.test(accentColor))
      errors.accentColor = '브랜드 대표 색상은 #RRGGBB 형식으로 입력해 주세요.';

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setMessage('입력 내용을 확인해 주세요. 표시된 항목을 고친 뒤 다시 저장할 수 있습니다.');
      const firstField = FIELD_ORDER.find((field) => errors[field]);
      if (firstField) focusField(firstField);
      return;
    }
    if (!sortOrderResult.ok) return;

    setFieldErrors({});
    setMessage('');
    setIsSaving(true);
    // 업로드 실패 시 선택한 파일과 입력값을 그대로 두고, 해당 필드로 포커스를 옮깁니다.
    // 다른 필드의 검증 오류는 건드리지 않고 이미지 필드 오류만 추가합니다.
    const logoResult = await resolveImageUrl('logo');
    if (!logoResult.ok) {
      setImageFieldError('logo', logoResult.fieldError);
      setMessage(logoResult.message);
      pendingFocusRef.current = 'logo';
      setIsSaving(false);
      return;
    }
    const coverResult = await resolveImageUrl('cover');
    if (!coverResult.ok) {
      setImageFieldError('cover', coverResult.fieldError);
      setMessage(coverResult.message);
      pendingFocusRef.current = 'cover';
      setIsSaving(false);
      return;
    }
    const logoUrl = logoResult.url;
    const coverImageUrl = coverResult.url;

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
      coverImageUrl,
      coverSettings,
      mainField: value('mainField') || null,
      originCountry: value('originCountry') || null,
      certification: value('certification') || null,
      story: storyTitle && storyBody ? { title: storyTitle, body: storyBody } : null,
      isVisible,
      sortOrder: sortOrderResult.value,
    };
    const formPath = location.pathname;
    const newImageKinds = (['logo', 'cover'] as const).filter(
      (kind) => imageChoices[kind].type === 'new',
    );
    try {
      await (await getShopApi()).brands.saveAdmin(input);
    } catch (error) {
      // 이미지 주소 거부(VALIDATION)가 확인되면 이번 저장에 새로 올린 kind의 캐시만 버려 재시도 때 다시 올리게 합니다.
      // 응답이 어느 이미지인지 알려주지 않으므로, 새 파일이 하나면 그 kind가 거부된 것으로 보고,
      // 둘 다 새 파일이면 거부된 URL을 재사용하지 않도록 둘 다 버립니다(이 경우 다른 kind도 다시 올라감).
      // 새 파일이 없으면 이미지 원인이 없으므로 캐시를 건드리지 않습니다.
      // 그 밖의 실패(HTTP 4xx 포함)는 이미지 원인이 아닐 수 있으므로 이미지 오류를 붙이지 않고 캐시를 유지합니다.
      const imageRejected = isImageValueRejection(error) && newImageKinds.length > 0;
      if (imageRejected) {
        for (const kind of newImageKinds) delete uploadedImagesRef.current[kind];
        for (const kind of newImageKinds) {
          setImageFieldError(kind, IMAGE_SAVE_REJECTED.fieldError);
        }
        setMessage(IMAGE_SAVE_REJECTED.message);
        pendingFocusRef.current = newImageKinds[0] ?? null;
      } else {
        setMessage(SAVE_FAILED_MESSAGE);
      }
      setIsSaving(false);
      return;
    }
    uploadedImagesRef.current = {};
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: brandQueryKey }),
      queryClient.invalidateQueries({ queryKey: ['brands'] }),
    ]);
    // 저장 중 사용자가 다른 화면으로 옮겼다면 그 화면을 유지합니다.
    if (currentPathRef.current !== formPath) return;
    navigate('/brands');
  };

  // 저장 중에는 목록·취소 이동을 막아, 저장 결과가 화면 이동과 엇갈리지 않게 합니다.
  const preventNavigationWhileSaving = (event: MouseEvent<HTMLAnchorElement>) => {
    if (isSaving) event.preventDefault();
  };

  const handleImageFile = (file: File, kind: ImageKind) => {
    if (isSaving) return;
    const maxBytes = REAL_BRAND_IMAGE_MAX_BYTES;
    if (!isAllowedImageFile(file, maxBytes)) {
      setImageFieldError(kind, imageSizeErrorText(maxBytes));
      focusField(kind);
      return;
    }
    setImageFieldError(kind, undefined);
    setMessage('');
    setPendingImageUpload({
      kind,
      file,
      selectionId: ++imageSelectionIdRef.current,
    });
  };

  /** 다이얼로그에서 확정한 파일을 로컬 미리보기로만 보관합니다. 업로드는 저장 때 합니다. */
  const confirmSelectedImage = async (file: File): Promise<string | null> => {
    if (!pendingImageUpload) return '선택한 이미지를 적용할 수 없습니다. 다시 선택해 주세요.';
    const { kind } = pendingImageUpload;
    if (!isAllowedImageFile(file, REAL_BRAND_IMAGE_MAX_BYTES)) {
      return imageSizeErrorText(REAL_BRAND_IMAGE_MAX_BYTES);
    }
    delete uploadedImagesRef.current[kind];
    setImageChoice(kind, { type: 'new', file, previewUrl: URL.createObjectURL(file) });
    setImageFieldError(kind, undefined);
    setPendingImageUpload(null);
    setMessage(`${file.name} 이미지를 선택했습니다. 저장하면 서버에 업로드됩니다.`);
    return null;
  };

  const handleDropFiles = (kind: ImageKind, files: File[]) => {
    if (isSaving) return;
    if (files.length === 1 && files[0]) handleImageFile(files[0], kind);
    else setImageFieldError(kind, '이미지 파일을 한 개씩 선택해 주세요.');
  };

  const renderImageField = (kind: ImageKind) => {
    const copy = IMAGE_COPY[kind];
    const imageChoice = imageChoices[kind];
    const existingUrl = existingUrls[kind];
    const settings = imageSettings[kind];
    const previewSrc =
      imageChoice.type === 'new'
        ? imageChoice.previewUrl
        : imageChoice.type === 'keep'
          ? existingUrl
          : '';
    const statusText =
      imageChoice.type === 'new'
        ? `${imageChoice.file.name} 선택됨 · 저장할 때 업로드됩니다.`
        : imageChoice.type === 'remove'
          ? '저장하면 이미지가 제거됩니다.'
          : existingUrl
            ? '기존 이미지를 유지합니다. 저장해도 다시 업로드하지 않습니다.'
            : '등록된 이미지가 없습니다.';
    const error = fieldErrors[kind];
    const fileInputId = fieldDomId(kind);
    const sizeFieldId = fieldDomId(kind === 'logo' ? 'logoSettings' : 'coverSettings');
    const sizeHintId = `${sizeFieldId}-hint`;
    const sizeErrorText = fieldErrors[kind === 'logo' ? 'logoSettings' : 'coverSettings'];
    const sizeErrorId = `${sizeFieldId}-error`;
    const sizeDescribedBy = [sizeHintId, sizeErrorText ? sizeErrorId : null]
      .filter(Boolean)
      .join(' ');
    const isDisabled = isSaving;
    return (
      <fieldset className="grid content-start gap-8 rounded-8 border border-line p-12">
        <legend className="px-4 text-label-s">
          {copy.title} <span className="text-caption text-text-3">선택</span>
        </legend>
        <div className="flex h-120 items-center justify-center overflow-hidden rounded-8 bg-surface p-12">
          {previewSrc ? (
            <img
              src={previewSrc}
              alt={copy.previewAlt}
              className="max-h-full max-w-full"
              style={{
                width: `${settings.width}px`,
                height: `${settings.height}px`,
                objectFit: settings.fit,
              }}
            />
          ) : (
            <span className="text-caption text-text-3">{copy.placeholder}</span>
          )}
        </div>
        <p className="text-caption text-text-2">{statusText}</p>
        <div className="flex flex-wrap gap-8">
          {imageChoice.type === 'keep' && existingUrl ? (
            <Button
              type="button"
              variant="secondary"
              disabled={isDisabled}
              onClick={() => setImageChoice(kind, { type: 'remove' })}
            >
              {copy.removeLabel}
            </Button>
          ) : null}
          {imageChoice.type !== 'keep' ? (
            <Button
              type="button"
              variant="secondary"
              disabled={isDisabled}
              onClick={() => {
                delete uploadedImagesRef.current[kind];
                setImageChoice(kind, { type: 'keep' });
              }}
            >
              변경 취소
            </Button>
          ) : null}
        </div>
        <div
          role="group"
          aria-label={copy.groupLabel}
          onDragOver={(event) => {
            event.preventDefault();
            setDraggingImage(kind);
          }}
          onDragLeave={(event) => {
            const nextTarget = event.relatedTarget;
            if (!(nextTarget instanceof Node) || !event.currentTarget.contains(nextTarget)) {
              setDraggingImage(null);
            }
          }}
          onDrop={(event: DragEvent<HTMLDivElement>) => {
            event.preventDefault();
            setDraggingImage(null);
            handleDropFiles(kind, Array.from(event.dataTransfer.files));
          }}
          className={`grid gap-8 rounded-8 border border-dashed p-12 transition-colors ${
            draggingImage === kind ? 'border-info bg-info-tint' : 'border-line-strong'
          }`}
        >
          <p className="text-caption text-text-2">{copy.dropText}</p>
          <label htmlFor={fileInputId} className="grid gap-4 text-caption text-text-2">
            {copy.fileLabel}
            <input
              id={fileInputId}
              type="file"
              accept={REAL_BRAND_IMAGE_TYPES.join(',')}
              disabled={isDisabled}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? `${fileInputId}-error` : undefined}
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = '';
                if (file) handleImageFile(file, kind);
              }}
              className="text-body-s"
            />
          </label>
          {error ? (
            <p id={`${fileInputId}-error`} className="text-caption text-danger">
              {error}
            </p>
          ) : null}
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-8 sm:grid-cols-[minmax(0,1fr)_repeat(2,minmax(72px,0.8fr))]">
          <label className="grid gap-4 text-caption text-text-2">
            맞춤 방식
            <AdminSelect
              aria-label={copy.fitLabel}
              wrapperClassName="w-full"
              value={settings.fit}
              disabled={isDisabled}
              onChange={(event) =>
                setImageSettings(kind, {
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
              id={kind === 'logo' ? 'brand-logo-width' : 'brand-cover-width'}
              aria-label="너비(px)"
              type="number"
              min={IMAGE_SIZE_MIN}
              max={copy.maxWidth}
              value={settings.width}
              aria-describedby={sizeDescribedBy}
              aria-invalid={sizeErrorText ? true : undefined}
              onChange={(event) => setImageSettings(kind, { width: Number(event.target.value) })}
              className="h-40 rounded-8 border border-line-control bg-bg px-8 text-body-s"
            />
          </label>
          <label className="grid gap-4 text-caption text-text-2">
            높이(px)
            <input
              aria-label="높이(px)"
              type="number"
              min={IMAGE_SIZE_MIN}
              max={copy.maxHeight}
              value={settings.height}
              aria-describedby={sizeDescribedBy}
              aria-invalid={sizeErrorText ? true : undefined}
              onChange={(event) => setImageSettings(kind, { height: Number(event.target.value) })}
              className="h-40 rounded-8 border border-line-control bg-bg px-8 text-body-s"
            />
          </label>
        </div>
        <p id={sizeHintId} className="text-caption text-text-3">
          {copy.sizeHint}
        </p>
        {sizeErrorText ? (
          <p id={sizeErrorId} className="text-caption text-danger">
            {sizeErrorText}
          </p>
        ) : null}
      </fieldset>
    );
  };

  return (
    <section aria-label={isNew ? '브랜드 등록' : '브랜드 수정'}>
      <AdminPageHeader
        title={isNew ? '브랜드 등록' : '브랜드 수정'}
        description="브랜드 디렉터리와 브랜드 상세에 표시할 정보를 관리합니다."
        action={
          <Link
            to="/brands"
            className={buttonClassName({ variant: 'secondary' })}
            aria-disabled={isSaving || undefined}
            tabIndex={isSaving ? -1 : undefined}
            onClick={preventNavigationWhileSaving}
          >
            목록
          </Link>
        }
      />
      <AdminNotice className="mb-16">
        브랜드명과 한 줄 소개는 필수입니다. 이미지는 파일을 고른 뒤 저장할 때 업로드됩니다. 기존
        이미지는 다시 올리지 않아도 그대로 유지됩니다.
      </AdminNotice>
      <form onSubmit={handleSubmit} noValidate>
        <div className="grid items-start gap-16 xl:grid-cols-[minmax(0,1.55fr)_minmax(300px,0.85fr)]">
          <div className="grid gap-16">
            <AdminPanel
              title="브랜드 기본 정보"
              bodyClassName="grid gap-16 px-20 py-16 xl:grid-cols-2"
            >
              <FormField
                id="brand-name"
                label="브랜드명"
                required
                hint="예: 한결안전 · 최대 60자"
                error={fieldErrors.name}
              >
                <input
                  id="brand-name"
                  name="name"
                  maxLength={BRAND_NAME_MAX_LENGTH}
                  defaultValue={brand?.name ?? ''}
                  className={inputClassName}
                />
              </FormField>
              <FormField id="brand-english-name" label="영문명" hint="예: HANGYEOL · 최대 80자">
                <input
                  id="brand-english-name"
                  name="englishName"
                  maxLength={80}
                  defaultValue={brand?.englishName ?? ''}
                  className={inputClassName}
                />
              </FormField>
              <FormField
                id="brand-tagline"
                label="한 줄 소개"
                required
                hint="예: 현장에서 바로 쓰는 안전 보호구 브랜드 · 최대 120자"
                error={fieldErrors.tagline}
              >
                <input
                  id="brand-tagline"
                  name="tagline"
                  maxLength={BRAND_TAGLINE_MAX_LENGTH}
                  defaultValue={brand?.tagline ?? ''}
                  className={inputClassName}
                />
              </FormField>
              <FormField id="brand-main-field" label="주요 분야" hint="예: 안전용품, 생활용품">
                <input
                  id="brand-main-field"
                  name="mainField"
                  defaultValue={brand?.mainField ?? ''}
                  className={inputClassName}
                />
              </FormField>
              <fieldset className="grid content-start gap-8 rounded-8 border border-line p-12">
                <legend className="px-4 text-label-s">
                  브랜드 대표 색상 <span className="text-caption text-text-3">선택</span>
                </legend>
                <div className="flex items-end gap-12">
                  <input
                    aria-label="대표 색상 선택"
                    type="color"
                    value={
                      ACCENT_COLOR_PATTERN.test(accentColor) ? accentColor : DEFAULT_ACCENT_COLOR
                    }
                    onChange={(event) => setAccentColor(event.target.value)}
                    className="size-40 cursor-pointer rounded-8 border border-line-control bg-bg p-4"
                  />
                  <label className="grid flex-1 gap-4 text-label-s">
                    HEX
                    <input
                      id="brand-accent-color"
                      aria-label="대표 색상 HEX"
                      value={accentColor}
                      onChange={(event) => setAccentColor(event.target.value)}
                      placeholder="#2F6F62"
                      maxLength={7}
                      aria-invalid={fieldErrors.accentColor ? true : undefined}
                      aria-describedby={
                        fieldErrors.accentColor
                          ? 'brand-accent-color-error'
                          : 'brand-accent-color-hint'
                      }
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
                <p id="brand-accent-color-hint" className="text-caption text-text-3">
                  #RRGGBB 형식입니다. 예: #2F6F62. 웹 브랜드 선택 패널에 표시됩니다.
                </p>
                {fieldErrors.accentColor ? (
                  <p id="brand-accent-color-error" className="text-caption text-danger">
                    {fieldErrors.accentColor}
                  </p>
                ) : null}
              </fieldset>
              {renderImageField('logo')}
              {renderImageField('cover')}
              <FormField id="brand-origin-country" label="원산지" hint="예: 대한민국">
                <input
                  id="brand-origin-country"
                  name="originCountry"
                  defaultValue={brand?.originCountry ?? ''}
                  className={inputClassName}
                />
              </FormField>
              <FormField id="brand-certification" label="주요 인증" hint="예: KC">
                <input
                  id="brand-certification"
                  name="certification"
                  defaultValue={brand?.certification ?? ''}
                  className={inputClassName}
                />
              </FormField>
            </AdminPanel>
            <AdminPanel
              title="브랜드 스토리"
              description="스토리는 선택 항목입니다. 제목과 본문은 함께 입력해야 저장됩니다."
              bodyClassName="grid gap-12 px-20 py-16"
            >
              <FormField
                id="brand-story-title"
                label="스토리 제목"
                hint="예: 현장을 아는 사람들이 만든 보호구 · 최대 100자"
                error={fieldErrors.storyTitle}
              >
                <input
                  id="brand-story-title"
                  name="storyTitle"
                  maxLength={STORY_TITLE_MAX_LENGTH}
                  defaultValue={brand?.story?.title ?? ''}
                  className={inputClassName}
                />
              </FormField>
              <FormField
                id="brand-story-body"
                label="스토리 본문"
                hint="제목과 함께 입력합니다. 최대 3000자"
                error={fieldErrors.storyBody}
              >
                <textarea
                  id="brand-story-body"
                  name="storyBody"
                  rows={6}
                  maxLength={STORY_BODY_MAX_LENGTH}
                  defaultValue={brand?.story?.body ?? ''}
                  className="rounded-8 border border-line-control bg-bg p-12 text-body-s"
                />
              </FormField>
            </AdminPanel>
          </div>
          <div className="grid gap-16">
            <AdminPanel title="게시 설정" bodyClassName="grid gap-16 px-20 py-16">
              <FormField
                id="brand-sort-order"
                label="정렬 순서"
                hint="0~9999 사이 정수. 비워 두면 0으로 저장됩니다."
                error={fieldErrors.sortOrder}
              >
                <input
                  id="brand-sort-order"
                  name="sortOrder"
                  type="number"
                  min={0}
                  max={9999}
                  step={1}
                  defaultValue={brand?.sortOrder ?? 0}
                  className={inputClassName}
                />
              </FormField>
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
              <Link
                to="/brands"
                className={buttonClassName({ variant: 'secondary' })}
                aria-disabled={isSaving || undefined}
                tabIndex={isSaving ? -1 : undefined}
                onClick={preventNavigationWhileSaving}
              >
                취소
              </Link>
              <Button type="submit" disabled={isSaving}>
                {isSaving ? '저장 중…' : '저장'}
              </Button>
            </div>
          </div>
        </div>
      </form>
      <AdminImageAdjustmentDialog
        file={pendingImageUpload?.file ?? null}
        selectionId={pendingImageUpload?.selectionId ?? 0}
        busy={isSaving}
        onClose={() => {
          if (!isSaving) setPendingImageUpload(null);
        }}
        onConfirm={confirmSelectedImage}
      />
    </section>
  );
}
