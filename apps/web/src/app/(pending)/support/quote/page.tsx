import type { Metadata } from 'next';
import { Suspense } from 'react';
import { QuotePage } from '@/features/company-support/quote-pages';

export const metadata: Metadata = { title: '견적 문의' };

export default function QuoteRoute() {
  return (
    <Suspense
      fallback={
        <main className="px-20 py-40 text-center text-body-s text-text-3">
          견적 문의 화면을 불러오는 중입니다.
        </main>
      }
    >
      <QuotePage />
    </Suspense>
  );
}
