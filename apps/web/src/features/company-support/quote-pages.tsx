'use client';

import { ApiError, INQUIRY_EMAIL_PATTERN } from '@eum/api/errors';
import type { QuoteSubmitInput } from '@eum/api/shop-api';
import type { Quote, QuoteStatus } from '@eum/api/types';
import { Badge } from '@eum/ui/components/Badge';
import { Button } from '@eum/ui/components/Button';
import { Checkbox } from '@eum/ui/components/Checkbox';
import { TextField } from '@eum/ui/components/TextField';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { useMemberSession } from '@/features/auth/member-session';
import { getShopApi } from '@/lib/shop-api';
import { CANCEL_UNAVAILABLE_MESSAGE, isCancelEndpointUnavailable } from '@/lib/cancel-unavailable';
import { SupportQueryError, SupportShell } from './support-shell';

const QUOTE_PHONE_PATTERN = /^\d{2,3}-?\d{3,4}-?\d{4}$/;
const QUOTE_LOGIN_HREF = '/login?redirect=' + encodeURIComponent('/support/quote');
const QUOTE_STATUS_LABEL: Record<QuoteStatus, string> = {
  received: '접수',
  inProgress: '처리 중',
  completed: '완료',
};

// 임시 문구: 개인정보 수집·이용의 법적 본문은 아직 확정되지 않았습니다(사용자 확인 필요). 확정 본문으로 교체합니다.
// 수집 항목은 서버 계약(QuoteCreateRequest)과 맞춥니다.
const QUOTE_PRIVACY_TEMP_TEXT =
  '견적 답변을 위해 회사명, 담당자 이름, 연락처, 이메일(선택), 문의 내용을 수집·이용합니다.';

type QuoteFieldName =
  'companyName' | 'managerName' | 'phone' | 'email' | 'content' | 'privacyAgreed';
type QuoteFieldErrors = Partial<Record<QuoteFieldName, string>>;

interface QuoteFormValues {
  companyName: string;
  managerName: string;
  phone: string;
  email: string;
  content: string;
  isPrivacyAgreed: boolean;
}

function quoteListQueryKey(memberId: string) {
  return ['quotes', 'mine', memberId] as const;
}

function formatQuoteDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? '날짜 미제공'
    : new Intl.DateTimeFormat('ko-KR', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(date);
}

/** 서버 계약과 같은 기준으로 입력을 확인합니다. 비회원은 개인정보 동의가 필요합니다. */
function validateQuote(values: QuoteFormValues, isGuest: boolean): QuoteFieldErrors {
  const errors: QuoteFieldErrors = {};
  const companyName = values.companyName.trim();
  const managerName = values.managerName.trim();
  const phone = values.phone.trim();
  const email = values.email.trim();
  const content = values.content.trim();
  if (!companyName) errors.companyName = '회사명을 입력해 주세요.';
  else if (companyName.length > 100) errors.companyName = '회사명은 100자 이하로 입력해 주세요.';
  if (!managerName) errors.managerName = '담당자 이름을 입력해 주세요.';
  else if (managerName.length > 50) errors.managerName = '담당자 이름은 50자 이하로 입력해 주세요.';
  if (!phone) errors.phone = '연락처를 입력해 주세요.';
  else if (!QUOTE_PHONE_PATTERN.test(phone))
    errors.phone = '연락처 형식을 확인해 주세요. 예: 010-1234-5678';
  if (email && (email.length > 255 || !INQUIRY_EMAIL_PATTERN.test(email)))
    errors.email = '이메일 형식을 확인해 주세요.';
  if (!content) errors.content = '문의 내용을 입력해 주세요.';
  else if (content.length > 5000) errors.content = '문의 내용은 5,000자 이내로 입력해 주세요.';
  if (isGuest && !values.isPrivacyAgreed)
    errors.privacyAgreed = '개인정보 수집·이용에 동의해 주세요.';
  return errors;
}

/** 접수 실패 문구입니다. 서버 message 원문은 화면에 쓰지 않고 고정 문구만 씁니다. */
function toQuoteSubmitFailureMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === 'VALIDATION') return '입력 내용을 확인해 주세요.';
    if (error.code === 'INVALID_CREDENTIALS') return '로그인 상태를 확인한 뒤 다시 시도해 주세요.';
    if (error.status === 429) return '요청이 많습니다. 잠시 후 다시 시도해 주세요.';
  }
  return '견적 문의 접수에 실패했습니다. 다시 시도해 주세요.';
}

/** 접수 상태(received)인 견적만 취소합니다. 서버 취소 API가 없으면 준비 중 안내를 보여 줍니다. */
function MemberQuoteRow({ quote, memberId }: { quote: Quote; memberId: string }) {
  const queryClient = useQueryClient();
  const [isConfirming, setIsConfirming] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  async function handleCancelConfirm() {
    if (isCancelling) return;
    setIsCancelling(true);
    setNotice(null);
    try {
      const api = await getShopApi();
      if (!api.quotes.cancelMine) {
        setNotice(CANCEL_UNAVAILABLE_MESSAGE);
        return;
      }
      await api.quotes.cancelMine(quote.id);
      await queryClient.invalidateQueries({ queryKey: quoteListQueryKey(memberId) });
      setIsConfirming(false);
    } catch (error) {
      // 실패하면 목록은 그대로 두고 확인 단계를 유지해 같은 버튼으로 다시 시도할 수 있게 합니다.
      setNotice(
        isCancelEndpointUnavailable(error)
          ? CANCEL_UNAVAILABLE_MESSAGE
          : '견적 문의를 취소하지 못했습니다. 다시 시도해 주세요.',
      );
    } finally {
      setIsCancelling(false);
    }
  }

  return (
    <li className="py-16">
      <div className="mb-8 flex items-center justify-between gap-8">
        {quote.status === 'completed' ? (
          <Badge tone="success">{QUOTE_STATUS_LABEL[quote.status]}</Badge>
        ) : (
          <span className="rounded-capsule border border-line-strong px-10 py-4 text-caption text-text-2">
            {QUOTE_STATUS_LABEL[quote.status]}
          </span>
        )}
        <time className="text-caption text-text-3" dateTime={quote.createdAt}>
          {formatQuoteDate(quote.createdAt)}
        </time>
      </div>
      <p className="text-body-s font-medium break-words">{quote.companyName}</p>
      <p className="mt-4 text-body-s break-words whitespace-pre-wrap text-text-2">
        {quote.content}
      </p>
      {quote.status === 'received' ? (
        <div className="mt-12">
          {isConfirming ? (
            <div className="flex flex-col items-start gap-8 sm:flex-row sm:items-center">
              <p className="text-body-s text-text-2">취소하면 되돌릴 수 없습니다. 취소할까요?</p>
              <div className="flex gap-8">
                <Button
                  type="button"
                  size="s"
                  variant="secondary"
                  disabled={isCancelling}
                  onClick={() => setIsConfirming(false)}
                >
                  닫기
                </Button>
                <Button
                  type="button"
                  size="s"
                  disabled={isCancelling}
                  onClick={() => void handleCancelConfirm()}
                >
                  {isCancelling ? '취소 중…' : '견적 문의 취소'}
                </Button>
              </div>
            </div>
          ) : (
            <Button
              type="button"
              size="s"
              variant="secondary"
              onClick={() => {
                setNotice(null);
                setIsConfirming(true);
              }}
            >
              견적 문의 취소
            </Button>
          )}
        </div>
      ) : null}
      {notice ? (
        <p
          role="status"
          className={
            notice === CANCEL_UNAVAILABLE_MESSAGE
              ? 'mt-8 text-body-s text-text-2'
              : 'mt-8 text-body-s text-danger'
          }
        >
          {notice}
        </p>
      ) : null}
    </li>
  );
}

function MemberQuoteHistory({ memberId }: { memberId: string }) {
  const quotesQuery = useQuery({
    queryKey: quoteListQueryKey(memberId),
    queryFn: async ({ signal }) =>
      (await getShopApi()).quotes.listMine({ page: 1, pageSize: 20 }, { signal }),
  });

  return (
    <section aria-labelledby="member-quotes-heading" className="mb-24">
      <h2 id="member-quotes-heading" className="text-h4 mb-12">
        내 견적 내역
      </h2>
      {quotesQuery.isPending ? (
        <p role="status" className="py-24 text-center text-body-s text-text-3">
          견적 내역을 불러오는 중입니다.
        </p>
      ) : null}
      {quotesQuery.isError ? (
        <SupportQueryError
          message="견적 내역을 불러오지 못했습니다."
          onRetry={() => void quotesQuery.refetch()}
        />
      ) : null}
      {quotesQuery.isSuccess ? (
        quotesQuery.data.items.length === 0 ? (
          <p className="border-y border-line py-24 text-center text-body-s text-text-3">
            등록된 견적 문의가 없습니다.
          </p>
        ) : (
          <ul className="divide-y divide-line border-y border-line">
            {quotesQuery.data.items.map((quote: Quote) => (
              <MemberQuoteRow key={quote.id} quote={quote} memberId={memberId} />
            ))}
          </ul>
        )
      ) : null}
    </section>
  );
}

function QuoteForm({ memberId, productId }: { memberId?: string; productId?: string }) {
  const isGuest = memberId === undefined;
  const queryClient = useQueryClient();
  const [companyName, setCompanyName] = useState('');
  const [managerName, setManagerName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [content, setContent] = useState('');
  const [isPrivacyAgreed, setIsPrivacyAgreed] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<QuoteFieldErrors>({});
  const [submitError, setSubmitError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const clearFieldError = (field: QuoteFieldName) => {
    setFieldErrors((current) => {
      if (current[field] === undefined) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSubmitting) return;
    const values: QuoteFormValues = {
      companyName,
      managerName,
      phone,
      email,
      content,
      isPrivacyAgreed,
    };
    const errors = validateQuote(values, isGuest);
    setFieldErrors(errors);
    setSubmitError('');
    setFeedback('');
    if (Object.keys(errors).length > 0) return;

    const input: QuoteSubmitInput = {
      ...(memberId === undefined ? {} : { memberId }),
      ...(productId === undefined ? {} : { productId }),
      companyName: companyName.trim(),
      managerName: managerName.trim(),
      phone: phone.trim(),
      content: content.trim(),
      ...(email.trim() === '' ? {} : { email: email.trim() }),
      ...(isGuest ? { privacyAgreed: isPrivacyAgreed } : {}),
    };
    setIsSubmitting(true);
    try {
      await (await getShopApi()).quotes.create(input);
      setCompanyName('');
      setManagerName('');
      setPhone('');
      setEmail('');
      setContent('');
      setIsPrivacyAgreed(false);
      setFeedback('견적 문의가 접수되었습니다.');
      if (memberId !== undefined)
        void queryClient.invalidateQueries({ queryKey: quoteListQueryKey(memberId) });
    } catch (error) {
      setSubmitError(toQuoteSubmitFailureMessage(error));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <section aria-labelledby="quote-form-heading">
      <form
        aria-labelledby="quote-form-heading"
        className="space-y-20 rounded-12 border border-line p-16 sm:p-24"
        noValidate
        onSubmit={(event) => void handleSubmit(event)}
      >
        <div className="flex items-end justify-between gap-12">
          <h2 id="quote-form-heading" className="text-h4">
            견적 문의 작성
          </h2>
          <span className="text-caption text-text-3">
            <span aria-hidden="true" className="mr-4 text-danger">
              *
            </span>
            필수 입력 항목
          </span>
        </div>
        {productId !== undefined ? (
          <p className="rounded-8 bg-surface p-12 text-body-s text-text-2">
            특정 상품에 대한 견적 문의로 접수됩니다.
          </p>
        ) : null}
        <TextField
          label="회사명"
          showRequiredIndicator
          required
          aria-required="true"
          maxLength={100}
          placeholder="회사명을 입력해 주세요"
          value={companyName}
          onChange={(event) => {
            setCompanyName(event.currentTarget.value);
            clearFieldError('companyName');
          }}
          errorMessage={fieldErrors.companyName}
        />
        <TextField
          label="담당자 이름"
          showRequiredIndicator
          required
          aria-required="true"
          maxLength={50}
          placeholder="담당자 이름을 입력해 주세요"
          value={managerName}
          onChange={(event) => {
            setManagerName(event.currentTarget.value);
            clearFieldError('managerName');
          }}
          errorMessage={fieldErrors.managerName}
        />
        <TextField
          label="연락처"
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          showRequiredIndicator
          required
          aria-required="true"
          placeholder="010-1234-5678"
          value={phone}
          onChange={(event) => {
            setPhone(event.currentTarget.value);
            clearFieldError('phone');
          }}
          errorMessage={fieldErrors.phone}
        />
        <TextField
          label="이메일 (선택)"
          type="email"
          inputMode="email"
          autoComplete="email"
          placeholder="example@email.com"
          maxLength={255}
          value={email}
          onChange={(event) => {
            setEmail(event.currentTarget.value);
            clearFieldError('email');
          }}
          errorMessage={fieldErrors.email}
        />
        <div className="space-y-8">
          <label className="flex flex-col gap-8 text-label-m" htmlFor="quote-content">
            <span className="inline-flex items-center gap-4">
              문의 내용{' '}
              <span aria-hidden="true" className="text-danger">
                *
              </span>
            </span>
            <textarea
              id="quote-content"
              required
              aria-required="true"
              aria-invalid={fieldErrors.content ? true : undefined}
              aria-describedby={fieldErrors.content ? 'quote-content-error' : undefined}
              value={content}
              onChange={(event) => {
                setContent(event.currentTarget.value);
                clearFieldError('content');
              }}
              maxLength={5000}
              placeholder="필요한 자재, 수량, 납품 일정 등을 적어 주세요"
              className="min-h-160 w-full resize-y rounded-8 border border-line-strong bg-bg p-14 text-body-m outline-none placeholder:text-text-3 focus:border-text-1 focus:ring-[0.5px] focus:ring-text-1 focus:ring-inset"
            />
          </label>
          {fieldErrors.content ? (
            <p id="quote-content-error" className="text-caption text-danger">
              {fieldErrors.content}
            </p>
          ) : null}
        </div>
        {isGuest ? (
          <div className="space-y-8">
            <Checkbox
              checked={isPrivacyAgreed}
              onChange={(event) => {
                setIsPrivacyAgreed(event.currentTarget.checked);
                clearFieldError('privacyAgreed');
              }}
              required
              aria-invalid={fieldErrors.privacyAgreed ? true : undefined}
              aria-describedby={fieldErrors.privacyAgreed ? 'quote-privacy-error' : undefined}
              className="min-h-44 py-4"
            >
              개인정보 수집·이용에 동의합니다 (필수)
            </Checkbox>
            <p className="text-caption text-text-3">{QUOTE_PRIVACY_TEMP_TEXT}</p>
            {fieldErrors.privacyAgreed ? (
              <p id="quote-privacy-error" className="text-caption text-danger">
                {fieldErrors.privacyAgreed}
              </p>
            ) : null}
          </div>
        ) : null}
        {submitError ? (
          <p role="alert" className="rounded-8 bg-surface p-12 text-body-s text-danger">
            {submitError}
          </p>
        ) : null}
        {feedback ? (
          <p role="status" className="rounded-8 bg-surface p-12 text-body-s text-text-2">
            {feedback}
          </p>
        ) : null}
        <div className="flex flex-col gap-12 border-t border-line pt-16 sm:flex-row sm:items-center sm:justify-end">
          <Button type="submit" size="m" disabled={isSubmitting}>
            {isSubmitting ? '접수 중…' : '견적 문의 등록'}
          </Button>
        </div>
      </form>
    </section>
  );
}

export function QuotePage() {
  const { member, status: memberStatus, refreshMember } = useMemberSession();
  const searchParams = useSearchParams();
  const rawProductId = searchParams.get('productId')?.trim() ?? '';
  // 상품 번호는 서버 계약대로 안전한 숫자 형식일 때만 씁니다.
  const productId = /^(0|[1-9]\d*)$/.test(rawProductId) ? rawProductId : undefined;

  return (
    <SupportShell activePath="/support/quote">
      {memberStatus === 'loading' ? (
        <p role="status" className="py-24 text-center text-body-s text-text-3">
          회원 정보를 확인하는 중입니다.
        </p>
      ) : null}
      {memberStatus === 'ready' && member ? <MemberQuoteHistory memberId={member.id} /> : null}
      {memberStatus === 'ready' && !member ? (
        <div className="mb-16 flex flex-wrap items-center gap-12 rounded-8 bg-surface p-12">
          <p className="text-body-s text-text-2">로그인하면 견적 문의 내역을 확인할 수 있습니다.</p>
          <Link
            href={QUOTE_LOGIN_HREF}
            className="inline-flex min-h-40 items-center rounded-8 border border-line-strong px-14 text-label-s focus-ring"
          >
            로그인
          </Link>
        </div>
      ) : null}
      {memberStatus === 'error' ? (
        <div className="mb-16 flex flex-wrap items-center gap-12 rounded-8 bg-surface p-12">
          <p role="status" className="text-body-s text-text-2">
            로그인 상태를 확인하지 못했습니다.
          </p>
          <button
            type="button"
            onClick={() => void refreshMember()}
            className="inline-flex min-h-40 items-center rounded-8 border border-line-strong px-14 text-label-s focus-ring"
          >
            다시 확인
          </button>
        </div>
      ) : null}
      {memberStatus === 'ready' || memberStatus === 'error' ? (
        <QuoteForm memberId={member?.id} productId={productId} />
      ) : null}
    </SupportShell>
  );
}
