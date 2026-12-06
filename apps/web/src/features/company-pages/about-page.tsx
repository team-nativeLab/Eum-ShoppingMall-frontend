'use client';

import { Button } from '@eum/ui/components/Button';
import { NoticeInline } from '@eum/ui/components/NoticeInline';
import { useQuery } from '@tanstack/react-query';
import { PageContainer } from '@/components/page-container';
import { getShopApi } from '@/lib/shop-api';

/** 회사 소개 본문은 서버의 plain text만 표시합니다. */
export function AboutPageContent() {
  const companyQuery = useQuery({
    queryKey: ['public-content', 'company'],
    queryFn: async ({ signal }) => (await getShopApi()).contents.get('company', { signal }),
  });

  return (
    <PageContainer className="px-16 py-40 sm:px-20 lg:py-64">
      <header className="border-b border-line pb-24">
        <p className="text-overline text-text-3">ABOUT US</p>
        <h1 className="mt-8 text-h1">{companyQuery.data?.title ?? '회사 소개'}</h1>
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
        <p className="py-40 text-body-s text-text-3">등록된 회사 소개가 없습니다.</p>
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
