'use client';

import { ApiError, INQUIRY_EMAIL_PATTERN, InquirySubmitUnconfirmedError } from '@eum/api/errors';
import { queryKeys } from '@eum/api/query-keys';
import { resolveCartOption } from '@eum/api/cart';
import type { InquirySubmitInput } from '@eum/api/shop-api';
import type { ApiProductDetail, Faq, Inquiry, Notice, ProductDetailItem } from '@eum/api/types';
import { Badge } from '@eum/ui/components/Badge';
import { Button } from '@eum/ui/components/Button';
import { Checkbox } from '@eum/ui/components/Checkbox';
import { Chip } from '@eum/ui/components/Chip';
import { Icon } from '@eum/ui/components/Icon';
import { Pagination } from '@eum/ui/components/Pagination';
import { SelectField, TextField } from '@eum/ui/components/TextField';
import { cx } from '@eum/ui/lib/cx';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, ChevronUp, Search } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useMemberSession } from '@/features/auth/member-session';
import { getShopApi } from '@/lib/shop-api';
import { SupportQueryError, SupportShell } from './support-shell';

interface InquiryProductContext {
  productId: string;
  productName: string;
  optionLabel: string | null;
  quantity: number;
}

function isApiProductDetail(product: ProductDetailItem): product is ApiProductDetail {
  return 'kind' in product && product.kind === 'api-detail';
}

const PAGE_SIZE = 10;

// 임시 목록, 서버 확정 시 교체
const INQUIRY_TYPE_OPTIONS = ['배송', '주문·결제', '상품', '교환·반품', '기타'] as const;

// 임시 문구: 개인정보 수집·이용 동의의 법적 본문은 아직 제공되지 않았습니다(사용자 확인 필요). 확정 본문으로 교체합니다.
// 2026-12-07 사용자 지시로 비회원 문의에 이 기존 문구를 그대로 재사용합니다. 비회원은 이메일만 수집하므로 문구와 일치합니다.
const PRIVACY_CONSENT_TEMP_TEXT =
  '문의 답변을 위해 문의 내용과 연락 이메일(비회원)을 수집·이용하는 데 동의합니다.';

function SupportSearchForm({
  value,
  onValueChange,
  onSearch,
  placeholder,
  label,
  className,
}: {
  value: string;
  onValueChange: (value: string) => void;
  onSearch: (keyword: string) => void;
  placeholder: string;
  label: string;
  className?: string;
}) {
  const inputId = useId();

  function handleSubmit(submitEvent: FormEvent<HTMLFormElement>) {
    submitEvent.preventDefault();
    onSearch(value.trim());
  }

  return (
    <form
      role="search"
      onSubmit={handleSubmit}
      className={`flex h-48 w-full items-center gap-8 rounded-8 border border-line-strong bg-bg p-4 ${className ?? ''}`}
    >
      <label htmlFor={inputId} className="sr-only">
        {label}
      </label>
      <input
        id={inputId}
        type="search"
        value={value}
        onChange={(changeEvent) => onValueChange(changeEvent.target.value)}
        placeholder={placeholder}
        className="min-w-0 flex-1 bg-transparent px-12 text-body-m text-text-1 outline-none placeholder:text-text-3 [&::-webkit-search-cancel-button]:hidden"
      />
      <Button
        type="submit"
        size="s"
        className="h-36 rounded-4"
        leadingIcon={<Icon icon={Search} size={16} />}
      >
        검색
      </Button>
    </form>
  );
}

function formatDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? '날짜 미제공'
    : new Intl.DateTimeFormat('ko-KR', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(date);
}

function LoadingState({ label }: { label: string }) {
  return (
    <p role="status" className="py-40 text-center text-body-s text-text-3">
      {label}
    </p>
  );
}

function NoticeTableRow({ notice, number }: { notice: Notice; number: number }) {
  return (
    <tr className={cx(notice.isPinned && 'h-48 bg-surface')}>
      <td
        className={cx(
          'px-12 text-center text-body-s text-text-3',
          notice.isPinned ? 'py-12' : 'py-22',
        )}
      >
        {notice.isPinned ? '고정' : number}
      </td>
      <td className={cx('min-w-0 px-16', notice.isPinned ? 'py-12' : 'py-22')}>
        <Link
          href={`/support/notices/${encodeURIComponent(notice.id)}`}
          className="flex min-h-40 items-center gap-8 rounded-4 text-body-s font-medium focus-ring"
        >
          {notice.isPinned ? (
            <span className="shrink-0 rounded-4 bg-text-1 px-6 py-2 text-caption text-inverse">
              공지
            </span>
          ) : null}
          <span className="truncate">{notice.title}</span>
        </Link>
      </td>
      <td
        className={cx(
          'px-12 text-center text-body-s text-text-3',
          notice.isPinned ? 'py-12' : 'py-22',
        )}
      >
        {formatDate(notice.publishedAt)}
      </td>
      <td
        className={cx(
          'px-12 text-center text-body-s text-text-3',
          notice.isPinned ? 'py-12' : 'py-22',
        )}
      >
        {notice.viewCount ?? '—'}
      </td>
    </tr>
  );
}

function NoticeMobileRow({ notice, number }: { notice: Notice; number: number }) {
  return (
    <div className="border-b border-line py-16">
      <Link
        href={`/support/notices/${encodeURIComponent(notice.id)}`}
        className="flex min-h-48 items-start gap-10 rounded-4 focus-ring"
      >
        <span className="w-36 shrink-0 pt-2 text-caption text-text-3">
          {notice.isPinned ? '고정' : number}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-8 text-body-s font-medium">
            {notice.isPinned ? (
              <span className="shrink-0 rounded-4 bg-text-1 px-6 py-2 text-caption text-inverse">
                공지
              </span>
            ) : null}
            {notice.title}
          </span>
          <span className="mt-8 block text-caption text-text-3">
            {formatDate(notice.publishedAt)}
          </span>
        </span>
      </Link>
    </div>
  );
}

/** 공지 목록은 화면당 10행이며, 검색·페이지 이동은 현재 조회 결과에 적용됩니다. */
export function NoticesPage() {
  const [searchText, setSearchText] = useState('');
  const [keyword, setKeyword] = useState('');
  const [page, setPage] = useState(1);
  const noticesQuery = useQuery({
    queryKey: queryKeys.notices.all,
    queryFn: async ({ signal }) => {
      const api = (await getShopApi()).notices;
      if (api.listBuyerPage) return api.listBuyerPage({ signal });
      const items = await api.list({ signal });
      return { items, page: 0, pageSize: items.length, totalCount: items.length };
    },
  });
  const noticeItems = useMemo(
    () => (Array.isArray(noticesQuery.data) ? noticesQuery.data : (noticesQuery.data?.items ?? [])),
    [noticesQuery.data],
  );
  const totalNoticeCount = Array.isArray(noticesQuery.data)
    ? noticeItems.length
    : (noticesQuery.data?.totalCount ?? 0);
  const rows = useMemo(() => {
    const normalized = keyword.toLocaleLowerCase('ko-KR');
    return [...noticeItems]
      .filter(
        (notice) =>
          !normalized ||
          `${notice.title} ${notice.body}`.toLocaleLowerCase('ko-KR').includes(normalized),
      )
      .sort(
        (left, right) =>
          Number(right.isPinned) - Number(left.isPinned) ||
          right.publishedAt.localeCompare(left.publishedAt),
      );
  }, [keyword, noticeItems]);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const currentPage = Math.min(page, pages);
  const visibleRows = rows.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  return (
    <SupportShell activePath="/support/notices">
      <div className="mb-16 flex justify-end">
        <SupportSearchForm
          value={searchText}
          onValueChange={setSearchText}
          onSearch={(value) => {
            setKeyword(value);
            setPage(1);
          }}
          placeholder="검색어를 입력해 주세요"
          label="공지사항 검색"
          className="sm:max-w-320"
        />
      </div>
      {noticesQuery.isLoading ? <LoadingState label="공지사항을 불러오는 중입니다." /> : null}
      {noticesQuery.isError ? (
        <SupportQueryError
          message="공지사항을 불러오지 못했습니다."
          onRetry={() => void noticesQuery.refetch()}
        />
      ) : null}
      {noticesQuery.isSuccess ? (
        rows.length === 0 ? (
          <p className="py-56 text-center text-body-s text-text-3">
            {noticeItems.length === 0 ? '등록된 공지사항이 없습니다.' : '검색 결과가 없습니다.'}
          </p>
        ) : (
          <>
            {totalNoticeCount > noticeItems.length ? (
              <p className="mb-12 text-body-s text-text-2">
                최근 공지 {noticeItems.length}건을 표시합니다. 전체 공지는 {totalNoticeCount}
                건입니다.
              </p>
            ) : null}
            <div className="hidden overflow-x-auto lg:block">
              <table className="w-full table-fixed border-t border-text-1">
                <colgroup>
                  <col className="w-80" />
                  <col />
                  <col className="w-144" />
                  <col className="w-96" />
                </colgroup>
                <thead>
                  <tr className="border-b border-line bg-surface text-caption font-medium text-text-2">
                    <th scope="col" className="px-12 py-12 text-center">
                      번호
                    </th>
                    <th scope="col" className="px-16 py-12 text-left">
                      제목
                    </th>
                    <th scope="col" className="px-12 py-12 text-center">
                      등록일
                    </th>
                    <th scope="col" className="px-12 py-12 text-center">
                      조회
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {visibleRows.map((notice, index) => (
                    <NoticeTableRow
                      key={notice.id}
                      notice={notice}
                      number={rows.length - ((currentPage - 1) * PAGE_SIZE + index)}
                    />
                  ))}
                </tbody>
              </table>
            </div>
            <div className="lg:hidden">
              {visibleRows.map((notice, index) => (
                <NoticeMobileRow
                  key={notice.id}
                  notice={notice}
                  number={rows.length - ((currentPage - 1) * PAGE_SIZE + index)}
                />
              ))}
            </div>
            <Pagination
              currentPage={currentPage}
              totalPages={pages}
              onPageChange={setPage}
              siblingCount={2}
              className="mt-32 hidden justify-center lg:flex"
            />
            <Pagination
              currentPage={currentPage}
              totalPages={pages}
              onPageChange={setPage}
              siblingCount={1}
              className="mt-32 flex justify-center lg:hidden"
            />
          </>
        )
      ) : null}
    </SupportShell>
  );
}

const FAQ_CATEGORIES = ['전체', '주문/결제', '배송', '교환/반품', '회원'] as const;

function FaqItem({ faq, isOpen, onToggle }: { faq: Faq; isOpen: boolean; onToggle: () => void }) {
  return (
    <article className="border-b border-line">
      <h3>
        <button
          type="button"
          aria-expanded={isOpen}
          onClick={onToggle}
          className="flex min-h-72 w-full items-center gap-12 py-16 text-left focus-ring"
        >
          <span className="shrink-0 font-semibold">Q.</span>
          <span className="min-w-0 flex-1 text-body-s font-medium">{faq.question}</span>
          <Icon
            icon={isOpen ? ChevronUp : ChevronDown}
            size={20}
            className="shrink-0 text-text-3"
          />
        </button>
      </h3>
      {isOpen ? (
        <div className="flex gap-12 bg-surface px-16 py-20 text-body-s text-text-2">
          <span className="shrink-0 font-semibold text-text-1">A.</span>
          <p className="min-w-0 flex-1">{faq.answer}</p>
        </div>
      ) : null}
    </article>
  );
}

/** FAQ 목록은 6개 분류와 검색, 첫 질문이 열린 아코디언으로 제공됩니다. */
export function FaqPage() {
  const [category, setCategory] = useState<(typeof FAQ_CATEGORIES)[number]>('전체');
  const [searchText, setSearchText] = useState('');
  const [keyword, setKeyword] = useState('');
  const [openId, setOpenId] = useState<string | null | undefined>(undefined);
  const faqsQuery = useQuery({
    queryKey: queryKeys.faqs.all,
    queryFn: async ({ signal }) => (await getShopApi()).faqs.list({ signal }),
  });
  const filteredFaqs = useMemo(() => {
    const normalized = keyword.toLocaleLowerCase('ko-KR');
    return (faqsQuery.data ?? []).filter(
      (faq) =>
        faq.category !== '견적·대량구매' &&
        (category === '전체' || faq.category === category) &&
        (!normalized ||
          `${faq.question} ${faq.answer}`.toLocaleLowerCase('ko-KR').includes(normalized)),
    );
  }, [category, faqsQuery.data, keyword]);
  const activeOpenId =
    openId === null
      ? null
      : filteredFaqs.some((faq) => faq.id === openId)
        ? openId
        : (filteredFaqs[0]?.id ?? null);

  return (
    <SupportShell activePath="/support/faq">
      <div className="mb-16 flex flex-col gap-12 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 flex-wrap gap-8" aria-label="FAQ 분류">
          {FAQ_CATEGORIES.map((item) => (
            <Chip key={item} isSelected={item === category} onClick={() => setCategory(item)}>
              {item}
            </Chip>
          ))}
        </div>
        <SupportSearchForm
          value={searchText}
          onValueChange={setSearchText}
          onSearch={setKeyword}
          placeholder="궁금한 내용을 검색해 주세요"
          label="자주 묻는 질문 검색"
          className="lg:max-w-320 lg:shrink-0"
        />
      </div>
      {faqsQuery.isLoading ? <LoadingState label="FAQ를 불러오는 중입니다." /> : null}
      {faqsQuery.isError ? (
        <SupportQueryError
          message="FAQ를 불러오지 못했습니다."
          onRetry={() => void faqsQuery.refetch()}
        />
      ) : null}
      {faqsQuery.isSuccess ? (
        (faqsQuery.data?.length ?? 0) === 0 ? (
          <p className="py-56 text-center text-body-s text-text-3">등록된 FAQ가 없습니다.</p>
        ) : (
          <>
            {filteredFaqs.length ? (
              filteredFaqs.map((faq) => (
                <FaqItem
                  key={faq.id}
                  faq={faq}
                  isOpen={activeOpenId === faq.id}
                  onToggle={() => setOpenId(activeOpenId === faq.id ? null : faq.id)}
                />
              ))
            ) : (
              <p className="py-56 text-center text-body-s text-text-3">
                검색 또는 선택한 분류 결과가 없습니다.
              </p>
            )}
          </>
        )
      ) : null}
    </SupportShell>
  );
}

type InquiryFieldName = 'inquiryType' | 'title' | 'body' | 'contactEmail' | 'privacyAgreed';
type InquiryFieldErrors = Partial<Record<InquiryFieldName, string>>;

// 서버 fieldErrors 항목 이름을 폼 필드에 연결합니다. 본문 필드는 서버에서 content로 옵니다.
const SERVER_INQUIRY_FIELDS = new Map<string, InquiryFieldName>([
  ['inquiryType', 'inquiryType'],
  ['title', 'title'],
  ['content', 'body'],
  ['contactEmail', 'contactEmail'],
  ['privacyAgreed', 'privacyAgreed'],
]);

interface RealInquiryValues {
  inquiryType: string;
  /** 앞뒤 공백을 뺀 사용자 제목 */
  title: string;
  /** 앞뒤 공백을 뺀 사용자 본문 */
  body: string;
  /** 상품 문맥을 붙인 최종 제목 길이 */
  combinedTitleLength: number;
  /** 상품 문맥을 붙인 최종 본문 길이 */
  combinedBodyLength: number;
  contactEmail: string;
  isGuest: boolean;
  isPrivacyAgreed: boolean;
}

/** 입력값이 바뀐 필드의 오류 문구를 지웁니다. 다른 필드의 오류는 그대로 둡니다. */
function withoutFieldError(
  errors: InquiryFieldErrors,
  field: InquiryFieldName,
): InquiryFieldErrors {
  if (errors[field] === undefined) return errors;
  const next = { ...errors };
  delete next[field];
  return next;
}

/**
 * real 모드 입력을 서버 전송 전에 확인합니다. 값은 그대로 두고 필드별 문구만 돌려줍니다.
 * 길이는 JS string length(UTF-16) 기준입니다. 서버 기준은 확인되지 않아 errors.ts 주석과 함께 둡니다.
 */
function validateRealInquiry(values: RealInquiryValues): InquiryFieldErrors {
  const errors: InquiryFieldErrors = {};
  if (!values.inquiryType) errors.inquiryType = '문의 유형을 선택해 주세요.';
  if (!values.title) {
    errors.title = '제목을 입력해 주세요.';
  } else if (values.title.length > 200) {
    errors.title = '제목은 200자 이하로 입력해 주세요.';
  } else if (values.combinedTitleLength > 200) {
    errors.title = '상품 문의 표시를 포함한 제목이 200자를 넘습니다. 제목을 줄여 주세요.';
  }
  if (!values.body) {
    errors.body = '문의 내용을 입력해 주세요.';
  } else if (values.body.length > 5000) {
    errors.body = '문의 내용은 5,000자 이내로 입력해 주세요.';
  } else if (values.combinedBodyLength > 5000) {
    errors.body = '상품 정보와 문의 내용을 합쳐 5,000자 이내로 입력해 주세요.';
  }
  if (values.isGuest) {
    const email = values.contactEmail.trim();
    if (!email) {
      errors.contactEmail = '답변 받을 이메일을 입력해 주세요.';
    } else if (email.length > 255) {
      errors.contactEmail = '이메일은 255자 이하로 입력해 주세요.';
    } else if (!INQUIRY_EMAIL_PATTERN.test(email)) {
      errors.contactEmail = '이메일 형식을 확인해 주세요.';
    }
    if (!values.isPrivacyAgreed) errors.privacyAgreed = '개인정보 수집·이용에 동의해 주세요.';
  }
  return errors;
}

// 서버의 field 이름에 고정 문구를 연결합니다. 서버의 reason 원문은 화면에 쓰지 않습니다.
const FIXED_INQUIRY_FIELD_MESSAGES: Record<InquiryFieldName, string> = {
  inquiryType: '문의 유형을 선택해 주세요.',
  title: '제목을 확인해 주세요.',
  body: '문의 내용을 확인해 주세요.',
  contactEmail: '이메일을 확인해 주세요.',
  privacyAgreed: '개인정보 수집·이용에 동의해 주세요.',
};

function toInquiryFieldErrors(fieldErrors: readonly { field: string }[]): InquiryFieldErrors {
  const errors: InquiryFieldErrors = {};
  for (const { field } of fieldErrors) {
    const inquiryField = SERVER_INQUIRY_FIELDS.get(field);
    if (inquiryField && errors[inquiryField] === undefined) {
      errors[inquiryField] = FIXED_INQUIRY_FIELD_MESSAGES[inquiryField];
    }
  }
  return errors;
}

/** 실 모드 접수 실패 문구. 서버 message 원문은 쓰지 않고 고정 문구만 씁니다. */
function toRealSubmitFailureMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === 'VALIDATION') return '입력 내용을 확인해 주세요.';
    if (error.code === 'INVALID_CREDENTIALS') return '로그인 상태를 확인한 뒤 다시 시도해 주세요.';
    if (error.status === 429) return '요청이 많습니다. 잠시 후 다시 시도해 주세요.';
  }
  return '문의 접수에 실패했습니다. 다시 시도해 주세요.';
}

// 접수 여부를 확인하지 못했을 때 보이는 안내입니다. 잠금은 메모리(state·ref)에만 두고 storage는 쓰지 않습니다.
/** 접수 여부 불확실 잠금이 걸린 제출 경로. 비회원 잠금과 회원 잠금은 서로 막지 않습니다. */
type SubmitMode = 'guest' | 'member';

const UNCONFIRMED_LOCK_MESSAGE =
  '접수 여부를 확인하지 못했습니다. 문의 내역을 확인하거나 고객센터에 문의해 주세요.';
// 잠금이 걸린 경로에서 계속 보이는 상태 안내입니다. 즉시 결과 문구와 겹치지 않게 따로 씁니다.
const SUBMIT_LOCK_NOTICE =
  '접수 여부를 확인하는 중에는 이 경로에서 다시 제출할 수 없습니다. 문의 내역을 확인하거나 고객센터에 문의해 주세요.';

/** 경로 하나가 남긴 결과 기록입니다. 검증 오류·실패 문구·접수 완료·초기화 안내를 경로마다 따로 둡니다. */
type PathNotice = {
  error: string;
  fieldErrors: InquiryFieldErrors;
  feedback: string;
  submittedInquiryId: string | null;
};

const EMPTY_PATH_NOTICE: PathNotice = {
  error: '',
  fieldErrors: {},
  feedback: '',
  submittedInquiryId: null,
};

/** real 모드 전송 본문. 회원 본문에는 개인정보 동의 필드를 넣지 않습니다. 비회원은 memberId 키를 만들지 않습니다. */
function buildRealInquirySubmitInput(values: {
  memberId?: string;
  title: string;
  body: string;
  inquiryType: string;
  contactEmail: string;
  isPrivacyAgreed: boolean;
}): InquirySubmitInput {
  const common = { title: values.title, body: values.body, inquiryType: values.inquiryType };
  if (values.memberId !== undefined) {
    return { memberId: values.memberId, ...common };
  }
  return {
    ...common,
    contactEmail: values.contactEmail.trim(),
    privacyAgreed: values.isPrivacyAgreed,
  };
}

function InquiryForm({
  memberId,
  productIds,
  optionIds,
  quantities,
}: {
  /** 회원이면 값을 주고, 비회원이면 생략합니다(real 모드 비회원 문의). */
  memberId?: string;
  productIds: string[];
  optionIds: string[];
  quantities: string[];
}) {
  const isGuest = memberId === undefined;
  const queryClient = useQueryClient();
  const [title, setTitle] = useState('');
  const [inquiryBody, setInquiryBody] = useState('');
  const [inquiryType, setInquiryType] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [isPrivacyAgreed, setIsPrivacyAgreed] = useState(false);
  // 결과 문구·검증 오류·접수 완료는 경로별 기록으로 둡니다. 화면에는 현재 경로의 기록만 보입니다.
  const [noticeByMode, setNoticeByMode] = useState<Record<SubmitMode, PathNotice>>({
    guest: EMPTY_PATH_NOTICE,
    member: EMPTY_PATH_NOTICE,
  });
  const currentSubmitMode: SubmitMode = isGuest ? 'guest' : 'member';
  const notice = noticeByMode[currentSubmitMode];
  const { fieldErrors, feedback, submittedInquiryId } = notice;
  const visibleSubmitError = notice.error;
  // 전송 중 표시와 같은 경로 재진입 가드는 경로별입니다. 다른 경로의 전송은 막지 않습니다.
  const [inFlightByMode, setInFlightByMode] = useState<Record<SubmitMode, boolean>>({
    guest: false,
    member: false,
  });
  const isSubmitting = inFlightByMode[currentSubmitMode];
  // 연속 클릭과 같은 틱 재진입은 state 갱신 전에 들어올 수 있어 ref로 막습니다.
  const inFlightRef = useRef<Record<SubmitMode, boolean>>({ guest: false, member: false });
  // 접수 여부를 확인하지 못한 결과는 경로(비회원·회원)별로 따로 잠급니다. 메모리에만 두고 페이지를 벗어나면 사라집니다.
  // 한 경로의 잠금은 경로 전환으로 지워지지 않으며, 제출은 현재 경로의 잠금만 보고 막습니다.
  const [isGuestSubmitLocked, setIsGuestSubmitLocked] = useState(false);
  const [isMemberSubmitLocked, setIsMemberSubmitLocked] = useState(false);
  const isSubmitLocked = isGuest ? isGuestSubmitLocked : isMemberSubmitLocked;
  // 경로별 잠금을 동기적으로 읽는 ref입니다(state 갱신 전 호출도 같은 판정을 받습니다).
  const guestSubmitLockRef = useRef(false);
  const memberSubmitLockRef = useRef(false);
  // 클라이언트 검증 실패 직후에만 첫 오류 필드로 포커스를 옮깁니다(입력 중 오류 정리에는 반응하지 않습니다).
  const formRef = useRef<HTMLFormElement>(null);
  const shouldFocusFirstErrorRef = useRef(false);
  useEffect(() => {
    if (!shouldFocusFirstErrorRef.current) return;
    shouldFocusFirstErrorRef.current = false;
    // 렌더 후 DOM에서 aria-invalid를 읽어 화면 순서상 첫 오류 필드를 고릅니다.
    const firstInvalidField = formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
    firstInvalidField?.focus();
    firstInvalidField?.scrollIntoView({ block: 'center' });
  }, [fieldErrors]);
  const productKey = JSON.stringify(
    productIds
      .slice(0, 20)
      .map((productId, index) => [productId, optionIds[index], quantities[index]]),
  );
  const productQuery = useQuery({
    queryKey: ['support-inquiry-products', productKey],
    enabled: productIds.length > 0,
    queryFn: async ({ signal }): Promise<InquiryProductContext[]> => {
      const api = await getShopApi();
      const products = await Promise.all(
        productIds
          .slice(0, 20)
          .map((productId) => api.products.getDetailById(productId, { signal })),
      );
      return products.map((product, index) => {
        const rawOptionId = optionIds[index] || null;
        let optionLabel: string | null = null;
        if (isApiProductDetail(product)) {
          const onlySku = product.skus.length === 1 ? product.skus[0] : undefined;
          const selectedSku = rawOptionId
            ? product.skus.find(
                (candidate) =>
                  candidate.id === rawOptionId || `server-sku:${candidate.id}` === rawOptionId,
              )
            : onlySku;
          if (rawOptionId && !selectedSku) {
            throw new Error(
              '선택한 상품 옵션을 확인할 수 없습니다. 상품 페이지에서 다시 문의해 주세요.',
            );
          }
          if (selectedSku) {
            optionLabel = selectedSku.optionName;
          }
        } else if (rawOptionId) {
          const option = resolveCartOption(product, rawOptionId);
          if (!option.isAvailable)
            throw new Error(
              '선택한 상품 옵션을 확인할 수 없습니다. 상품 페이지에서 다시 문의해 주세요.',
            );
          optionLabel = option.optionLabel;
        }
        const rawQuantity = Number(quantities[index]);
        const quantity = Number.isFinite(rawQuantity)
          ? Math.min(999, Math.max(1, Math.floor(rawQuantity)))
          : 1;
        return {
          productId: product.id,
          productName: product.name,
          optionLabel,
          quantity,
        };
      });
    },
  });
  const productContext = productQuery.data ?? [];
  const productNames = [...new Set(productContext.map(({ productName }) => productName))];
  const canonicalProductText = productContext
    .map(
      ({ productName, optionLabel, quantity }) =>
        `- ${productName}${optionLabel ? ` (${optionLabel})` : ''} · 수량 ${quantity}`,
    )
    .join('\n');

  // 지정한 경로의 기록에만 반영합니다. 응답이 늦게 와도 요청을 보낸 경로의 기록을 씁니다.
  function patchNotice(mode: SubmitMode, patch: Partial<PathNotice>) {
    setNoticeByMode((current) => ({ ...current, [mode]: { ...current[mode], ...patch } }));
  }

  function clearCurrentFieldError(field: InquiryFieldName) {
    setNoticeByMode((current) => ({
      ...current,
      [currentSubmitMode]: {
        ...current[currentSubmitMode],
        fieldErrors: withoutFieldError(current[currentSubmitMode].fieldErrors, field),
      },
    }));
  }

  function setInFlight(mode: SubmitMode, value: boolean) {
    inFlightRef.current[mode] = value;
    setInFlightByMode((current) => ({ ...current, [mode]: value }));
  }

  function resetInquiryForm() {
    setTitle('');
    setInquiryBody('');
    setInquiryType('');
    setContactEmail('');
    setIsPrivacyAgreed(false);
    // 현재 경로의 결과 문구만 지웁니다. 다른 경로의 기록과 잠금 안내는 그대로 둡니다.
    patchNotice(currentSubmitMode, {
      fieldErrors: {},
      feedback: '작성 내용을 초기화했습니다.',
      error: '',
    });
  }

  async function handleSubmit(submitEvent: FormEvent<HTMLFormElement>) {
    submitEvent.preventDefault();
    // 요청을 시작한 경로를 고정합니다. 응답이 늦게 와도 이 경로의 기록과 잠금에만 반영합니다.
    const submitMode = currentSubmitMode;
    // 같은 경로의 전송 중 재진입과 접수 완료 뒤 재제출은 여기서 막습니다. 경로 잠금은 검증 뒤에 확인합니다.
    if (inFlightRef.current[submitMode] || noticeByMode[submitMode].submittedInquiryId) {
      return;
    }
    if (productIds.length > 20) {
      patchNotice(submitMode, { error: '상품 문의는 한 번에 최대 20개까지 포함할 수 있습니다.' });
      return;
    }
    if (productIds.length > 0 && (productQuery.isPending || productQuery.isError)) {
      patchNotice(submitMode, { error: '상품 정보를 확인한 뒤 문의를 등록해 주세요.' });
      return;
    }
    const context = canonicalProductText ? `문의 상품\n${canonicalProductText}\n\n` : '';
    const trimmedTitle = title.trim();
    const trimmedBody = inquiryBody.trim();
    const submittedTitle = productNames.length
      ? `상품 문의: ${productNames.join(', ')}${trimmedTitle ? ` · ${trimmedTitle}` : ''}`
      : trimmedTitle;
    const submittedBody = `${context}${trimmedBody}`;

    const errors = validateRealInquiry({
      inquiryType,
      title: trimmedTitle,
      body: trimmedBody,
      combinedTitleLength: submittedTitle.length,
      combinedBodyLength: submittedBody.length,
      contactEmail,
      isGuest,
      isPrivacyAgreed,
    });
    patchNotice(submitMode, { fieldErrors: errors });
    const errorCount = Object.keys(errors).length;
    if (errorCount > 0) {
      shouldFocusFirstErrorRef.current = true;
      patchNotice(submitMode, { error: `입력 내용을 확인해 주세요. (오류 ${errorCount}건)` });
      return;
    }
    // 이 경로에 접수 여부 불확실 잠금이 걸려 있으면 전송하지 않습니다. 다른 경로의 잠금은 막지 않습니다.
    if (submitMode === 'guest' ? guestSubmitLockRef.current : memberSubmitLockRef.current) return;

    // 동기 ref 가드를 await 전에 세워 같은 틱의 두 번째 호출이 요청을 보내지 못하게 합니다.
    setInFlight(submitMode, true);
    patchNotice(submitMode, { error: '', fieldErrors: {} });
    try {
      const submitted = await (
        await getShopApi()
      ).inquiries.submit(
        buildRealInquirySubmitInput({
          memberId,
          title: submittedTitle,
          body: submittedBody,
          inquiryType,
          contactEmail,
          isPrivacyAgreed,
        }),
      );
      patchNotice(submitMode, {
        submittedInquiryId: submitted.id,
        feedback: isGuest
          ? '문의가 접수되었습니다.'
          : '문의가 접수되었습니다. 마이페이지에서 접수 내역을 확인할 수 있습니다.',
      });
      if (memberId !== undefined) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.inquiries.byMember(memberId) });
      }
    } catch (error) {
      if (error instanceof InquirySubmitUnconfirmedError) {
        // 접수 여부를 알 수 없으므로 이 경로의 재제출을 막습니다. 다른 경로의 잠금은 건드리지 않습니다.
        if (isGuest) {
          guestSubmitLockRef.current = true;
          setIsGuestSubmitLocked(true);
        } else {
          memberSubmitLockRef.current = true;
          setIsMemberSubmitLocked(true);
        }
        patchNotice(submitMode, { error: UNCONFIRMED_LOCK_MESSAGE });
        return;
      }
      // 확실한 실패이므로 재제출을 허용합니다(finally에서 이 경로의 전송 중 표시를 풉니다).
      if (error instanceof ApiError && error.fieldErrors?.length) {
        patchNotice(submitMode, { fieldErrors: toInquiryFieldErrors(error.fieldErrors) });
      }
      // 실패해도 입력값은 그대로 둡니다. 실 모드 문구는 고정 문구만 씁니다.
      patchNotice(submitMode, { error: toRealSubmitFailureMessage(error) });
    } finally {
      setInFlight(submitMode, false);
    }
  }

  if (submittedInquiryId) {
    return (
      <section
        aria-labelledby="inquiry-form-heading"
        className="rounded-12 border border-line p-24"
      >
        <h2 id="inquiry-form-heading" className="text-h4">
          문의 접수 완료
        </h2>
        <p role="status" className="mt-12 text-body-s text-text-2">
          {feedback}
        </p>
        {isGuest ? null : (
          <Link
            href={`/mypage/inquiries/${encodeURIComponent(submittedInquiryId)}`}
            className="mt-16 inline-flex min-h-44 items-center rounded-8 bg-text-1 px-16 text-label-s text-inverse focus-ring"
          >
            접수 내역 보기
          </Link>
        )}
      </section>
    );
  }

  return (
    <section aria-labelledby="inquiry-form-heading">
      <form
        ref={formRef}
        aria-labelledby="inquiry-form-heading"
        className="space-y-20 rounded-12 border border-line p-16 sm:p-24"
        noValidate
        onSubmit={(event) => void handleSubmit(event)}
      >
        <div className="flex items-end justify-between gap-12">
          <h2 id="inquiry-form-heading" tabIndex={-1} className="text-h4 scroll-mt-96">
            문의 작성
          </h2>
          <span className="text-caption text-text-3">
            <span aria-hidden="true" className="mr-4 text-danger">
              *
            </span>
            필수 입력 항목
          </span>
        </div>
        {/* 잠금 안내는 결과 문구와 별도 블록입니다. 잠금이 있는 동안 다른 오류가 나도 사라지지 않습니다. */}
        {isSubmitLocked ? (
          <p role="status" className="rounded-8 bg-surface p-12 text-body-s text-text-2">
            {SUBMIT_LOCK_NOTICE}
          </p>
        ) : null}
        {productIds.length > 0 ? (
          <div className="rounded-8 bg-surface p-16" aria-live="polite">
            <h3 className="text-label-m">문의 상품</h3>
            {productQuery.isPending ? (
              <p role="status" className="mt-8 text-body-s text-text-3">
                상품 정보를 확인하는 중입니다.
              </p>
            ) : null}
            {productQuery.isError ? (
              <div className="mt-8 flex flex-wrap items-center gap-8">
                <p role="alert" className="text-body-s text-danger">
                  상품 정보를 불러오지 못했습니다.
                </p>
                <Button
                  type="button"
                  variant="secondary"
                  size="s"
                  onClick={() => void productQuery.refetch()}
                >
                  상품 정보 다시 시도
                </Button>
              </div>
            ) : null}
            {productContext.length ? (
              <ul className="mt-8 space-y-4 text-body-s text-text-2">
                {productContext.map(({ productId, productName, optionLabel, quantity }, index) => (
                  <li key={`${productId}-${optionIds[index] || 'default'}-${index}`}>
                    {productName}
                    {optionLabel ? ` · ${optionLabel}` : ''} · 수량 {quantity}
                  </li>
                ))}
              </ul>
            ) : null}
            {productIds.length > 20 ? (
              <p className="mt-8 text-caption text-text-3">
                상품 문의는 한 번에 최대 20개까지 포함됩니다.
              </p>
            ) : null}
          </div>
        ) : null}
        <SelectField
          label="문의 유형"
          showRequiredIndicator
          required
          options={INQUIRY_TYPE_OPTIONS.map((option) => ({ value: option, label: option }))}
          placeholder="문의 유형을 선택해 주세요"
          value={inquiryType}
          onChange={(event) => {
            setInquiryType(event.currentTarget.value);
            clearCurrentFieldError('inquiryType');
          }}
          errorMessage={fieldErrors.inquiryType}
        />
        <TextField
          label="제목"
          showRequiredIndicator
          placeholder="문의 제목을 입력해 주세요"
          value={title}
          onChange={(event) => {
            setTitle(event.currentTarget.value);
            clearCurrentFieldError('title');
          }}
          maxLength={200}
          required
          aria-required="true"
          errorMessage={fieldErrors.title}
        />
        <div className="space-y-8">
          <label className="flex flex-col gap-8 text-label-m" htmlFor="inquiry-body">
            <span className="inline-flex items-center gap-4">
              문의 내용{' '}
              <span aria-hidden="true" className="text-danger">
                *
              </span>
            </span>
            <textarea
              id="inquiry-body"
              required
              aria-required="true"
              aria-invalid={fieldErrors.body ? true : undefined}
              value={inquiryBody}
              onChange={(event) => {
                setInquiryBody(event.currentTarget.value);
                clearCurrentFieldError('body');
              }}
              maxLength={5000}
              aria-describedby={
                fieldErrors.body ? 'inquiry-body-count inquiry-body-error' : 'inquiry-body-count'
              }
              className="min-h-160 w-full resize-y rounded-8 border border-line-strong bg-bg p-14 text-body-m outline-none placeholder:text-text-3 focus:border-text-1 focus:ring-[0.5px] focus:ring-text-1 focus:ring-inset"
              placeholder="문의 내용을 입력해 주세요"
            />
          </label>
          <span
            id="inquiry-body-count"
            aria-live="polite"
            className="block text-right text-caption text-text-3"
          >
            {inquiryBody.length.toLocaleString('ko-KR')} / 5,000
          </span>
          {fieldErrors.body ? (
            <p id="inquiry-body-error" className="text-caption text-danger">
              {fieldErrors.body}
            </p>
          ) : null}
        </div>
        {isGuest ? (
          // 비회원 접수는 답변 받을 이메일이 필수입니다(제출 전 검증).
          <div aria-live="polite">
            <TextField
              label="답변 받을 이메일"
              type="email"
              inputMode="email"
              autoComplete="email"
              placeholder="example@email.com"
              showRequiredIndicator
              required
              maxLength={255}
              value={contactEmail}
              onChange={(event) => {
                setContactEmail(event.currentTarget.value);
                clearCurrentFieldError('contactEmail');
              }}
              errorMessage={fieldErrors.contactEmail}
            />
          </div>
        ) : null}
        {/* 회원 real 접수에는 동의 체크를 두지 않습니다. 확정 문구 이후에 선택 동의를 설계합니다. */}
        {isGuest ? (
          <div className="space-y-8">
            <Checkbox
              checked={isPrivacyAgreed}
              onChange={(event) => {
                setIsPrivacyAgreed(event.currentTarget.checked);
                clearCurrentFieldError('privacyAgreed');
              }}
              required={isGuest}
              aria-invalid={fieldErrors.privacyAgreed ? true : undefined}
              aria-describedby={fieldErrors.privacyAgreed ? 'inquiry-privacy-error' : undefined}
              className="min-h-44 py-4"
            >
              {isGuest
                ? '개인정보 수집·이용에 동의합니다 (필수)'
                : '개인정보 수집·이용에 동의합니다 (선택)'}
            </Checkbox>
            <p className="text-caption text-text-3">{PRIVACY_CONSENT_TEMP_TEXT}</p>
            {fieldErrors.privacyAgreed ? (
              <p id="inquiry-privacy-error" className="text-caption text-danger">
                {fieldErrors.privacyAgreed}
              </p>
            ) : null}
          </div>
        ) : null}
        <p className="text-caption text-text-3">
          {isGuest
            ? '비회원 문의는 마이페이지에서 확인할 수 없습니다.'
            : '접수한 문의는 마이페이지 문의 내역에서 확인할 수 있습니다.'}
        </p>
        {/* 결과 문구는 현재 경로의 기록만 보입니다. 다른 경로에서 낸 문구는 경로를 바꾸면 숨깁니다. */}
        {visibleSubmitError ? (
          <p role="alert" className="rounded-8 bg-surface p-12 text-body-s text-danger">
            {visibleSubmitError}
          </p>
        ) : null}
        {feedback ? (
          <p role="status" className="rounded-8 bg-surface p-12 text-body-s text-text-2">
            {feedback}
          </p>
        ) : null}
        <div className="flex flex-col gap-12 border-t border-line pt-16 sm:flex-row sm:items-center sm:justify-end">
          <Button
            type="reset"
            variant="secondary"
            size="m"
            // 접수 여부를 확인하지 못한 잠금 중에도 입력을 비우지 않도록 막습니다.
            disabled={isSubmitting || isSubmitLocked}
            onClick={(event) => {
              // native reset 대신 상태를 직접 비워 controlled 입력과 어긋나지 않게 합니다.
              event.preventDefault();
              resetInquiryForm();
            }}
          >
            초기화
          </Button>
          <Button
            type="submit"
            size="m"
            disabled={
              isSubmitting ||
              isSubmitLocked ||
              productIds.length > 20 ||
              (productIds.length > 0 && (productQuery.isPending || productQuery.isError))
            }
          >
            {isSubmitting ? '접수 중…' : '문의 등록'}
          </Button>
        </div>
      </form>
    </section>
  );
}

function MemberInquiryHistory({ memberId }: { memberId: string }) {
  const inquiriesQuery = useQuery({
    queryKey: queryKeys.inquiries.byMember(memberId),
    queryFn: async ({ signal }): Promise<Inquiry[]> => {
      const inquiries = await (await getShopApi()).inquiries.listByMember(memberId, { signal });
      return inquiries
        .filter((inquiry) => inquiry.memberId === memberId)
        .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
    },
  });

  return (
    <section aria-labelledby="member-inquiries-heading" className="mb-24">
      <div className="mb-12 flex flex-wrap items-center justify-between gap-12">
        <h2 id="member-inquiries-heading" className="text-h4">
          내 문의 내역
        </h2>
        <Link
          href="#inquiry-form-heading"
          className="inline-flex min-h-40 items-center justify-center rounded-8 bg-text-1 px-16 text-label-s text-inverse focus-ring"
        >
          문의 작성
        </Link>
      </div>
      {inquiriesQuery.isPending ? <LoadingState label="문의 내역을 불러오는 중입니다." /> : null}
      {inquiriesQuery.isError ? (
        <SupportQueryError
          message="문의 내역을 불러오지 못했습니다."
          onRetry={() => void inquiriesQuery.refetch()}
        />
      ) : null}
      {inquiriesQuery.isSuccess ? (
        inquiriesQuery.data.length === 0 ? (
          <p className="border-y border-line py-24 text-center text-body-s text-text-3">
            등록된 문의가 없습니다.
          </p>
        ) : (
          <ul className="divide-y divide-line border-y border-line">
            {inquiriesQuery.data.map((inquiry) => (
              <li key={inquiry.id} className="py-16">
                <div className="mb-8 flex items-center justify-between gap-8">
                  {inquiry.status === 'answered' ? (
                    <Badge tone="success">답변완료</Badge>
                  ) : (
                    <span className="rounded-capsule border border-line-strong px-10 py-4 text-caption text-text-2">
                      답변대기
                    </span>
                  )}
                  <time className="text-caption text-text-3" dateTime={inquiry.createdAt}>
                    {formatDate(inquiry.createdAt)}
                  </time>
                </div>
                <Link
                  href={`/mypage/inquiries/${encodeURIComponent(inquiry.id)}`}
                  className="block rounded-4 text-body-s break-words focus-ring hover:underline"
                >
                  {inquiry.title}
                </Link>
              </li>
            ))}
          </ul>
        )
      ) : null}
    </section>
  );
}

/** 고객 문의 작성 폼과 회원 문의 내역을 렌더링합니다. real 모드에서는 비회원도 문의를 접수할 수 있습니다. */
export function InquiryPage() {
  const { member, status: memberStatus, refreshMember } = useMemberSession();
  const searchParams = useSearchParams();
  const productIdParams = searchParams.getAll('productId');
  const optionIdParams = searchParams.getAll('optionId');
  const quantityParams = searchParams.getAll('quantity');
  const productSelections = productIdParams.flatMap((productId, index) => {
    const normalizedProductId = productId.trim();
    return normalizedProductId
      ? [
          {
            productId: normalizedProductId,
            optionId: optionIdParams[index] ?? '',
            quantity: quantityParams[index] ?? '',
          },
        ]
      : [];
  });
  const productIds = productSelections.map((selection) => selection.productId);
  const optionIds = productSelections.map((selection) => selection.optionId);
  const quantities = productSelections.map((selection) => selection.quantity);
  return (
    <SupportShell activePath="/support/inquiry">
      {memberStatus === 'loading' ? <LoadingState label="회원 정보를 확인하는 중입니다." /> : null}
      {memberStatus === 'ready' && member ? <MemberInquiryHistory memberId={member.id} /> : null}
      {/* 세션 확인에 실패해도 비회원 문의 폼은 보여 줍니다. 회원 전용 값은 채우지 않고 비회원 경로로 접수합니다. */}
      {memberStatus === 'error' ? (
        <div className="mb-16 flex flex-wrap items-center gap-12 rounded-8 bg-surface p-12">
          <p role="status" className="text-body-s text-text-2">
            로그인 상태를 확인하지 못했습니다.
          </p>
          <Button type="button" variant="secondary" size="s" onClick={() => void refreshMember()}>
            다시 확인
          </Button>
        </div>
      ) : null}
      {/* 비회원도 이메일과 개인정보 동의로 접수할 수 있습니다. 회원이면 memberId로 접수합니다. */}
      {memberStatus === 'ready' || memberStatus === 'error' ? (
        <InquiryForm
          memberId={member?.id}
          productIds={productIds}
          optionIds={optionIds}
          quantities={quantities}
        />
      ) : null}
    </SupportShell>
  );
}
