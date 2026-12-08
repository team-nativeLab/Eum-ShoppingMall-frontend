import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState, type FormEvent } from 'react';
import { Button } from '@eum/ui/components/Button';
import { ApiError } from '@eum/api/errors';
import type { FixedContent } from '@eum/api/shop-api';
import { AdminError, AdminLoading, AdminNotice, formatAdminDateTime } from '@/components/AdminUI';
import { getAdminMutationErrorMessage } from '@/lib/admin-api-message';
import { getShopApi } from '@/lib/shop-api';

// 이 화면은 회사 소개 콘텐츠만 다룹니다. 이용약관·개인정보 처리방침은 회사·정책 화면의 문서 편집이 담당합니다.
const COMPANY_CONTENT_CODE = 'company';
const TITLE_MAX_LENGTH = 200;
const BODY_MAX_LENGTH = 100_000;
// 서버는 평문만 받습니다. 이 검사는 저장 전에 입력 실수를 알려 주는 보조 검사입니다.
const HTML_TAG_PATTERN = /<\/?[A-Za-z][^>]*>/;
const COMPANY_INTRO_QUERY_KEY = ['admin', 'contents', COMPANY_CONTENT_CODE] as const;

interface CompanyIntroDraft {
  title: string;
  body: string;
}

const EMPTY_COMPANY_INTRO: CompanyIntroDraft = { title: '', body: '' };

/**
 * 아직 등록되지 않은 콘텐츠만 빈 편집기로 보여 줍니다. 웹 회사 소개 페이지와 같은 기준으로
 * HTTP 404와 CONTENT_NOT_FOUND 코드를 함께 확인하며, 404라도 코드가 다르면 오류로 처리합니다.
 */
function isNotRegisteredError(error: unknown): boolean {
  return (
    error instanceof ApiError && error.status === 404 && error.serverCode === 'CONTENT_NOT_FOUND'
  );
}

/** 서버로 보내기 전에 계약(제목 필수, 제목 200자, 본문 100,000자, 평문)을 확인합니다. 통과하면 빈 문자열을 돌려줍니다. */
function getCompanyIntroValidationMessage(draft: CompanyIntroDraft): string {
  if (draft.title.trim() === '') return '제목을 입력해 주세요.';
  if (draft.title.trim().length > TITLE_MAX_LENGTH)
    return `제목은 ${TITLE_MAX_LENGTH}자 이하로 입력해 주세요.`;
  if (draft.body.length > BODY_MAX_LENGTH) return '본문은 100,000자 이하로 입력해 주세요.';
  if (HTML_TAG_PATTERN.test(draft.body))
    return '본문에는 HTML 태그를 넣을 수 없습니다. 평문으로 입력해 주세요.';
  return '';
}

/** 회사 소개 고정 콘텐츠를 조회하고 수정합니다. 회사·정책 화면 안에 배치됩니다. */
export function AdminCompanyIntroEditor() {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<CompanyIntroDraft | null>(null);
  const [validationMessage, setValidationMessage] = useState('');
  const [message, setMessage] = useState('');
  // 연타를 같은 틱에서도 막기 위해 mutation 상태와 별도로 ref를 씁니다.
  const isSubmittingRef = useRef(false);

  const introQuery = useQuery({
    queryKey: COMPANY_INTRO_QUERY_KEY,
    queryFn: async ({ signal }): Promise<FixedContent | null> => {
      try {
        return await (await getShopApi()).adminContents.get(COMPANY_CONTENT_CODE, { signal });
      } catch (error) {
        if (isNotRegisteredError(error)) return null;
        throw error;
      }
    },
  });

  const saveMutation = useMutation({
    mutationFn: async (input: CompanyIntroDraft) =>
      (await getShopApi()).adminContents.save(COMPANY_CONTENT_CODE, input),
    onSuccess: (savedContent) => {
      queryClient.setQueryData(COMPANY_INTRO_QUERY_KEY, savedContent);
      setDraft(null);
      setMessage('회사 소개를 저장했습니다.');
    },
    onError: (error: unknown) => {
      setMessage(getAdminMutationErrorMessage(error, '회사 소개', '저장'));
    },
    onSettled: () => {
      isSubmittingRef.current = false;
    },
  });

  if (introQuery.isPending) return <AdminLoading label="회사 소개를 불러오고 있습니다." />;
  if (introQuery.isError)
    return (
      <AdminError
        title="회사 소개를 불러오지 못했습니다"
        onRetry={() => void introQuery.refetch()}
      />
    );

  const savedContent = introQuery.data;
  const isNotRegistered = savedContent === null;
  const value: CompanyIntroDraft =
    draft ??
    (savedContent ? { title: savedContent.title, body: savedContent.body } : EMPTY_COMPANY_INTRO);
  const isSaving = saveMutation.isPending;

  const updateDraft = (next: CompanyIntroDraft) => {
    setDraft(next);
    setValidationMessage('');
    setMessage('');
  };

  const handleCompanyIntroSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSubmittingRef.current) return;
    const nextValidationMessage = getCompanyIntroValidationMessage(value);
    setValidationMessage(nextValidationMessage);
    setMessage('');
    if (nextValidationMessage) return;
    isSubmittingRef.current = true;
    saveMutation.mutate({ title: value.title.trim(), body: value.body });
  };

  return (
    <form
      onSubmit={handleCompanyIntroSubmit}
      aria-busy={isSaving}
      aria-label="회사 소개 편집"
      className="rounded-12 border border-line bg-bg p-20 xl:col-span-2"
    >
      <div className="flex flex-wrap items-start justify-between gap-12">
        <div>
          <h2 className="text-h3">회사 소개</h2>
          <p className="mt-4 text-caption text-text-3">고정 콘텐츠 코드: {COMPANY_CONTENT_CODE}</p>
        </div>
        {savedContent ? (
          <p className="text-caption text-text-3">
            마지막 수정:{' '}
            {savedContent.updatedAt ? formatAdminDateTime(savedContent.updatedAt) : '미제공'}
          </p>
        ) : null}
      </div>
      <AdminNotice tone="warning" className="mt-12">
        본문은 평문으로 저장되며 HTML 태그는 저장할 수 없습니다.
      </AdminNotice>
      {isNotRegistered ? (
        <p className="mt-12 text-body-s text-text-2">회사 소개가 아직 등록되지 않았습니다.</p>
      ) : null}
      <label className="mt-16 grid gap-6 text-label-s">
        회사 소개 제목
        <input
          value={value.title}
          disabled={isSaving}
          maxLength={TITLE_MAX_LENGTH}
          onChange={(event) => updateDraft({ ...value, title: event.target.value })}
          className="h-40 rounded-8 border border-line-control bg-bg px-12 text-body-s"
        />
      </label>
      <label className="mt-12 grid gap-6 text-label-s">
        회사 소개 본문
        <textarea
          value={value.body}
          disabled={isSaving}
          maxLength={BODY_MAX_LENGTH}
          onChange={(event) => updateDraft({ ...value, body: event.target.value })}
          className="min-h-240 rounded-8 border border-line-control p-12 text-body-s"
        />
      </label>
      <p className="mt-4 text-caption text-text-3">
        본문 {value.body.length.toLocaleString('ko-KR')} / {BODY_MAX_LENGTH.toLocaleString('ko-KR')}
        자
      </p>
      {validationMessage ? (
        <p role="alert" className="mt-12 text-body-s text-danger">
          {validationMessage}
        </p>
      ) : null}
      {message ? (
        <p role="status" className="mt-12 text-body-s text-info">
          {message}
        </p>
      ) : null}
      <Button type="submit" className="mt-16" disabled={isSaving}>
        {isSaving ? '저장 중…' : '회사 소개 저장'}
      </Button>
    </form>
  );
}
