'use client';

import { getApiFailureKind } from '@eum/api/errors';
import type { BrandSummary } from '@eum/api/types';
import { Breadcrumb } from '@eum/ui/components/Breadcrumb';
import { EmptyState } from '@eum/ui/components/EmptyState';
import { NoticeInline } from '@eum/ui/components/NoticeInline';
import { cx } from '@eum/ui/lib/cx';
import { Store } from 'lucide-react';
import Link from 'next/link';
import { type ReactNode, type RefObject, useEffect, useRef, useState } from 'react';
import { PageContainer } from '@/components/page-container';
import { buildBrandDetailHref } from '@/features/products/product-navigation';
import {
  DESKTOP_QUERY,
  getScrollBehavior,
  useMediaQuery,
  usePrefersReducedMotion,
} from '@/lib/use-media-query';
import { BRAND_LIST_LINK_CLASS } from './brand-link-classes';
import { BRAND_LOAD_ERROR_COPY } from './brand-load-error';
import { BrandLogo } from './brand-media';
import { BrandProductsCarousel } from './brand-products-carousel';
import { useBrandsQuery } from './use-brands-query';

/** 펼친 상품 영역의 id입니다. 영역은 한 번에 하나만 있으므로 고정 id를 씁니다. */
const BRAND_PANEL_ID = 'brand-directory-panel';
/** 펼친 상품 영역의 제목 id입니다. 영역의 accessible name과 포커스 대상이 됩니다. */
const BRAND_PANEL_TITLE_ID = 'brand-directory-panel-title';
/**
 * 카드 그리드의 열 개수와 Tailwind 클래스를 한 곳에 둡니다. 열 개수는 화면 폭 분기(DESKTOP_QUERY)에 쓰고,
 * className은 같은 열 개수를 CSS로 만듭니다(lg:grid-cols-6이 desktop 값 6과 맞아야 합니다).
 * Tailwind는 소스의 문자열 리터럴만 인식하므로 클래스는 이 자리에 그대로 씁니다.
 */
const BRAND_GRID = {
  columns: { mobile: 2, desktop: 6 },
  className: 'grid grid-cols-2 gap-12 lg:grid-cols-6 lg:gap-24',
} as const;
/** sticky 헤더를 찾는 선택자입니다. site-header.tsx의 헤더는 id가 없고 sticky 클래스만 가집니다. */
const SITE_HEADER_SELECTOR = 'header.sticky';
/**
 * 헤더 요소를 찾지 못했을 때만 쓰는 헤더 하단 높이(px)입니다. 평소에는 측정한 값을 씁니다.
 * 모바일 97: site-header.tsx의 메뉴 패널 주석이 적은 헤더 하단 값입니다(검색 행이 열린 상태인지는 확인하지 못했습니다).
 * 데스크톱 73: 스크롤 전 헤더 h-72(72px)와 lg:border-b(1px)를 합한 값입니다.
 */
const FALLBACK_HEADER_BOTTOM_PX = { mobile: 97, desktop: 73 } as const;

/** 제품 수 글자는 카드 화면 글자와 접근성 이름이 같은 포맷을 쓰도록 이 함수 하나에서 만듭니다. */
function formatProductCount(productCount: number): string {
  return `제품 ${productCount.toLocaleString('ko-KR')}개`;
}

/** 현재 화면에서 sticky 헤더가 위쪽을 가리는 하단 위치(뷰포트 기준 px)입니다. 검색 행이 열리면 헤더가 커지므로 매번 잽니다. */
function measureStickyHeaderBottom(isDesktop: boolean): number {
  const header = document.querySelector<HTMLElement>(SITE_HEADER_SELECTOR);
  if (header) return header.getBoundingClientRect().bottom;
  return isDesktop ? FALLBACK_HEADER_BOTTOM_PX.desktop : FALLBACK_HEADER_BOTTOM_PX.mobile;
}

/**
 * 브랜드 목록 화면(/brands)입니다. 브랜드 카드 그리드를 보여 주며, 카드를 누르면 그 카드가 속한 행 바로 아래에
 * 그 브랜드의 상품 영역이 펼쳐집니다. 같은 카드를 다시 누르면 접힙니다.
 * 브랜드 상세 페이지(/brands/[brandId])로는 펼친 영역의 「전체 보기」 링크로 갑니다.
 */
export function BrandDirectoryView() {
  const brandsQuery = useBrandsQuery();

  return (
    <>
      <PageContainer className="flex flex-col gap-8 py-24 lg:gap-24 lg:pt-40 lg:pb-48">
        <Breadcrumb
          items={[{ label: '홈', href: '/' }, { label: '브랜드' }]}
          className="hidden lg:block"
          renderLink={(item, className) => (
            <Link href={item.href} className={className}>
              {item.label}
            </Link>
          )}
        />
        <div className="flex flex-col gap-8 lg:gap-12">
          <div className="flex items-baseline gap-8 lg:gap-12">
            <h1 className="text-h1 lg:text-web-display-l">브랜드</h1>
            {brandsQuery.data ? (
              <p className="text-label-s text-text-3">브랜드 {brandsQuery.data.length}개</p>
            ) : null}
          </div>
          <p className="text-body-s text-text-2 lg:text-web-body-xl">
            현장에서 검증한 안전용품 브랜드를 한곳에 모았습니다.
          </p>
        </div>
      </PageContainer>
      <section aria-labelledby="brand-directory-heading" className="pb-32 lg:pb-56">
        <h2 id="brand-directory-heading" className="sr-only">
          전체 브랜드
        </h2>
        {brandsQuery.isPending ? (
          <PageContainer className="pt-24 lg:pt-48">
            <div aria-busy="true" className={BRAND_GRID.className}>
              {Array.from({ length: 12 }, (_, index) => (
                <div
                  key={index}
                  className="h-164 animate-pulse rounded-8 border border-line bg-surface"
                />
              ))}
            </div>
          </PageContainer>
        ) : brandsQuery.isError ? (
          <PageContainer className="pt-16 lg:pt-24">
            <BrandDirectoryError
              error={brandsQuery.error}
              onRetry={() => void brandsQuery.refetch()}
            />
          </PageContainer>
        ) : brandsQuery.data.length === 0 ? (
          <EmptyState
            icon={Store}
            title="등록된 브랜드가 없습니다"
            description="브랜드가 등록되면 이곳에 표시합니다."
            headingLevel="h3"
          />
        ) : (
          <BrandCardDirectory brands={brandsQuery.data} />
        )}
      </section>
    </>
  );
}

function BrandDirectoryError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const failureKind = getApiFailureKind(error);
  const errorCopy = BRAND_LOAD_ERROR_COPY[failureKind];
  return (
    <NoticeInline tone="danger" role="alert">
      {errorCopy.title}. {errorCopy.description}
      {failureKind === 'temporary' ? (
        <button
          type="button"
          onClick={onRetry}
          className="ml-8 min-h-32 rounded-4 px-8 text-label-s underline focus-ring"
        >
          다시 시도
        </button>
      ) : null}
    </NoticeInline>
  );
}

/**
 * 브랜드 카드 그리드입니다. 목록은 ul 하나로 두고, 펼친 영역은 펼친 카드가 속한 행의 마지막 칸 뒤에
 * 전체 너비(col-span-full) 항목으로 끼웁니다. 그래서 화면 폭이 바뀌어도 항목 key가 그대로여서 다시 마운트하지 않습니다.
 */
function BrandCardDirectory({ brands }: { brands: BrandSummary[] }) {
  // 사용자가 펼치라고 요청한 브랜드 id입니다. 목록에서 사라지면 아래 렌더 중 정리로 비웁니다.
  const [requestedOpenBrandId, setRequestedOpenBrandId] = useState<string | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const cardButtonsRef = useRef(new Map<string, HTMLButtonElement>());
  // 사용자가 카드를 눌러 펼친 직후인지입니다. 스크롤과 포커스 이동은 이때만 합니다.
  const openRequestedRef = useRef(false);
  const prefersReducedMotion = usePrefersReducedMotion();
  const isDesktop = useMediaQuery(DESKTOP_QUERY);
  const columnCount = isDesktop ? BRAND_GRID.columns.desktop : BRAND_GRID.columns.mobile;

  const requestedIndex = brands.findIndex((brand) => brand.id === requestedOpenBrandId);
  // 목록에 있어서 실제로 펼쳐 보이는 브랜드입니다.
  const expandedBrand = requestedIndex === -1 ? undefined : brands[requestedIndex];
  const expandedBrandId = expandedBrand?.id ?? null;
  // 펼친 영역을 끼울 자리입니다. 펼친 카드가 속한 행의 마지막 칸(목록 끝을 넘지 않게)의 항목 뒤입니다.
  const expandedRowEndIndex =
    requestedIndex === -1
      ? -1
      : Math.min(
          Math.floor(requestedIndex / columnCount) * columnCount + columnCount - 1,
          brands.length - 1,
        );

  // 재조회로 펼친 브랜드가 목록에서 사라지면 펼침 요청을 버립니다. 같은 브랜드가 다시 나와도 자동으로 펼치지 않습니다.
  // 렌더 중에 이전 상태를 조정하는 React 권장 패턴입니다(effect에서 setState를 부르면 한 번 더 그립니다).
  if (requestedOpenBrandId !== null && requestedIndex === -1) {
    setRequestedOpenBrandId(null);
  }

  // 방금 카드를 눌러 펼친 경우에만 실행합니다. 접을 때, 화면 폭이나 감속 모드가 바뀔 때는 스크롤하지 않습니다.
  useEffect(() => {
    if (expandedBrandId === null || !openRequestedRef.current) return;
    openRequestedRef.current = false;
    const panel = panelRef.current;
    if (panel) {
      const headerBottomPx = measureStickyHeaderBottom(isDesktop);
      const { top } = panel.getBoundingClientRect();
      const isCoveredByHeader = top < headerBottomPx;
      const isBelowViewport = top > window.innerHeight;
      if (isCoveredByHeader || isBelowViewport) {
        // 스크롤 목표가 헤더 아래에 오도록 측정한 헤더 하단을 여백으로 줍니다.
        panel.style.scrollMarginTop = `${headerBottomPx}px`;
        panel.scrollIntoView({ block: 'start', behavior: getScrollBehavior(prefersReducedMotion) });
      }
    }
    // 위치는 위 scrollIntoView가 맡으므로 포커스 이동은 스크롤하지 않습니다.
    titleRef.current?.focus({ preventScroll: true });
  }, [expandedBrandId, isDesktop, prefersReducedMotion]);

  function handleToggleBrand(brandId: string) {
    if (expandedBrandId === brandId) {
      setRequestedOpenBrandId(null);
      // 접으면 펼침을 누른 카드로 포커스를 돌려보냅니다.
      cardButtonsRef.current.get(brandId)?.focus();
      return;
    }
    openRequestedRef.current = true;
    setRequestedOpenBrandId(brandId);
  }

  function registerCardButton(brandId: string) {
    return (element: HTMLButtonElement | null) => {
      if (element) cardButtonsRef.current.set(brandId, element);
      else cardButtonsRef.current.delete(brandId);
    };
  }

  const gridItems: ReactNode[] = [];
  brands.forEach((brand, index) => {
    gridItems.push(
      <li key={brand.id} className="min-w-0">
        <BrandTile
          brand={brand}
          isOpen={brand.id === expandedBrandId}
          onToggle={() => handleToggleBrand(brand.id)}
          buttonRef={registerCardButton(brand.id)}
        />
      </li>,
    );
    if (expandedBrand && index === expandedRowEndIndex) {
      gridItems.push(
        <li key={BRAND_PANEL_ID} className="col-span-full min-w-0">
          <BrandProductsPanel
            key={expandedBrand.id}
            brand={expandedBrand}
            panelRef={panelRef}
            titleRef={titleRef}
          />
        </li>,
      );
    }
  });

  return (
    <PageContainer className="pt-24 lg:pt-48">
      <ul className={BRAND_GRID.className}>{gridItems}</ul>
    </PageContainer>
  );
}

/**
 * 펼친 브랜드의 상품 영역입니다. 그리드 안의 전체 너비 항목으로 들어가므로 여백 컨테이너를 두지 않습니다.
 * 열릴 때만 마운트하므로 접힌 카드는 상품 목록을 요청하지 않습니다.
 * 상품이 0개인 브랜드는 상품 조회를 시작하지 않고, 상세 페이지와 같은 빈 상태 문구를 보여 줍니다.
 * 로딩·오류 상태는 BrandProductsCarousel이 맡습니다. 「전체 보기」는 브랜드 상세 페이지로 가는 링크입니다.
 */
function BrandProductsPanel({
  brand,
  panelRef,
  titleRef,
}: {
  brand: BrandSummary;
  panelRef: RefObject<HTMLDivElement | null>;
  titleRef: RefObject<HTMLHeadingElement | null>;
}) {
  return (
    <div
      id={BRAND_PANEL_ID}
      ref={panelRef}
      role="region"
      aria-labelledby={BRAND_PANEL_TITLE_ID}
      className="pb-8"
    >
      <div className="flex flex-wrap items-center justify-between gap-16 pt-16 lg:pt-24">
        <h2
          id={BRAND_PANEL_TITLE_ID}
          ref={titleRef}
          tabIndex={-1}
          className="text-title text-text-1 focus:outline-none"
        >
          {brand.name} 제품
        </h2>
        <Link
          href={buildBrandDetailHref(brand.id)}
          aria-label={`${brand.name} 전체 보기`}
          className={BRAND_LIST_LINK_CLASS}
        >
          전체 보기
        </Link>
      </div>
      {brand.productCount === 0 ? (
        <div className="pt-16">
          <EmptyState icon={Store} title="이 브랜드의 상품이 없습니다" headingLevel="h3" />
        </div>
      ) : (
        <BrandProductsCarousel
          brandName={brand.name}
          className="mt-16 lg:mt-24"
          contained={false}
          showOtherBrandsLink={false}
        />
      )}
    </div>
  );
}

/**
 * 브랜드 카드 버튼입니다. 누르면 그 브랜드의 상품 영역을 펼치거나 접습니다.
 * 펼친 카드만 aria-controls로 영역을 가리킵니다(접힌 카드는 영역이 DOM에 없으므로 가리키지 않습니다).
 * Tab 순서는 카드 하나가 정지점 하나입니다.
 */
function BrandTile({
  brand,
  isOpen,
  onToggle,
  buttonRef,
}: {
  brand: BrandSummary;
  isOpen: boolean;
  onToggle: () => void;
  buttonRef: (element: HTMLButtonElement | null) => void;
}) {
  const productCountText = formatProductCount(brand.productCount);
  return (
    <button
      type="button"
      ref={buttonRef}
      aria-expanded={isOpen}
      aria-controls={isOpen ? BRAND_PANEL_ID : undefined}
      aria-label={`${brand.name}, ${productCountText}`}
      onClick={onToggle}
      className={cx(
        // 높이 계산: 테두리 4 + 패딩 24(12×2) + 로고 줄 60 + 간격 8 + 이름 두 줄 예약 48 + 간격 4 + 개수 줄 16 = 164(h-164).
        'flex h-164 w-full flex-col gap-8 overflow-hidden rounded-8 border-2 bg-bg p-12 text-left shadow-1 focus-ring transition-colors',
        isOpen ? 'border-text-accent-black' : 'border-line hover:border-text-accent-black',
      )}
    >
      <span className="flex h-60 w-full items-center justify-center">
        <span className="flex h-60 w-full max-w-120 items-center justify-center overflow-hidden rounded-4 bg-surface">
          <BrandLogo
            logoUrl={brand.logoUrl}
            brandName={brand.name}
            className="size-full"
            settings={brand.logoSettings}
          />
        </span>
      </span>
      <span className="flex w-full min-w-0 flex-col gap-4">
        {/* 이름은 두 줄 높이를 항상 예약해, 한 줄 이름과 두 줄 이름 카드의 이름 시작 위치가 같게 합니다. */}
        <span className="line-clamp-2 min-h-48 text-title break-words text-text-1">
          {brand.name}
        </span>
        <span className="text-caption text-text-3">{productCountText}</span>
      </span>
    </button>
  );
}
