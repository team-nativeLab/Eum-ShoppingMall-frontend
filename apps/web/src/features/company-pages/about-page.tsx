'use client';

import { ApiError } from '@eum/api/errors';
import { Button } from '@eum/ui/components/Button';
import { NoticeInline } from '@eum/ui/components/NoticeInline';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { PageContainer } from '@/components/page-container';
import { getShopApi } from '@/lib/shop-api';

/** 회사 소개 본문은 서버의 plain text만 표시합니다. */
export function AboutPageContent() {
  const companyQuery = useQuery({
    queryKey: ['public-content', 'company'],
    queryFn: async ({ signal }) => {
      try {
        return await (await getShopApi()).contents.get('company', { signal });
      } catch (error) {
        // 아직 등록되지 않은 콘텐츠는 오류가 아니라 준비 중 상태이므로 null로 돌려줍니다.
        if (
          error instanceof ApiError &&
          error.status === 404 &&
          error.serverCode === 'CONTENT_NOT_FOUND'
        ) {
          return null;
        }
        throw error;
      }
    },
  });
  // 제목이 비었거나 공백뿐이면 기본 제목을 씁니다.
  const companyTitle = companyQuery.data?.title.trim() || '회사 소개';

  return (
    <PageContainer className="px-16 py-40 sm:px-20 lg:py-64">
      <header className="border-b border-line pb-24">
        <p className="text-overline text-text-3">ABOUT US</p>
        <h1 className="mt-8 text-h1">{companyTitle}</h1>
      </header>
      {companyQuery.isPending ? (
        <p role="status" className="py-40 text-body-s text-text-3">
          회사 소개를 불러오는 중입니다.
        </p>
      ) : null}
      {companyQuery.isError ? (
        <NoticeInline tone="danger" role="alert" className="mt-24">
          <div className="flex flex-wrap items-center justify-between gap-12">
            <span>회사 소개를 불러오지 못했습니다.</span>
            <Button size="s" variant="secondary" onClick={() => void companyQuery.refetch()}>
              다시 시도
            </Button>
          </div>
        </NoticeInline>
      ) : null}
      {companyQuery.isSuccess && (!companyQuery.data || !companyQuery.data.body.trim()) ? (
        <div className="space-y-8 py-40">
          <p role="status" className="text-body-s text-text-3">
            회사 소개 준비 중입니다.
          </p>
          <p className="text-body-s text-text-3">
            궁금한 점은{' '}
            <Link href="/support/inquiry" className="rounded-4 text-text-1 underline focus-ring">
              1:1 문의
            </Link>
            로 남겨 주세요.
          </p>
        </div>
      ) : null}
      {companyQuery.data?.body.trim() ? (
        <article className="max-w-[856px] py-32">
          <p className="text-body-m leading-28 whitespace-pre-wrap text-text-2">
            {companyQuery.data.body}
          </p>
        </article>
      ) : null}
    </PageContainer>
  );
}
