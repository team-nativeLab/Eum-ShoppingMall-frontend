import { render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SiteFooter } from './site-footer';

const companyInfoQueryMock = vi.hoisted(() => ({
  query: {
    data: undefined as unknown,
    isError: true,
    isSuccess: false,
    refetch: vi.fn(),
  },
}));

vi.mock('@/features/company/use-company-info-query', () => ({
  useCompanyInfoQuery: () => companyInfoQueryMock.query,
}));

beforeEach(() => {
  companyInfoQueryMock.query.data = undefined;
  companyInfoQueryMock.query.isError = true;
  companyInfoQueryMock.query.isSuccess = false;
});

/** 푸터 메뉴 nav는 데스크톱(전체 목록)과 모바일(모바일에서 보이는 목록) 두 개입니다. 데스크톱이 먼저입니다. */
function getFooterMenus() {
  const footerMenus = screen.getAllByRole('navigation', { name: '푸터 메뉴' });
  const [desktopFooterMenu, mobileFooterMenu] = footerMenus;
  if (!desktopFooterMenu || !mobileFooterMenu) throw new Error('푸터 메뉴를 찾을 수 없습니다.');
  return { desktopFooterMenu, mobileFooterMenu };
}

function getLinkLabels(menu: HTMLElement): string[] {
  return within(menu)
    .getAllByRole('link')
    .map((menuLink) => menuLink.textContent ?? '');
}

describe('SiteFooter 링크 목록', () => {
  it('데스크톱 푸터 메뉴는 회사소개 없이 나머지 링크를 기존 순서대로 보여 줍니다', () => {
    render(<SiteFooter />);

    const { desktopFooterMenu } = getFooterMenus();
    expect(getLinkLabels(desktopFooterMenu)).toEqual([
      '이용약관',
      '개인정보처리방침',
      '이용안내',
      '고객센터',
    ]);
    const { mobileFooterMenu } = getFooterMenus();
    expect(within(desktopFooterMenu).queryByRole('link', { name: '회사소개' })).toBeNull();
    expect(within(mobileFooterMenu).queryByRole('link', { name: '회사소개' })).toBeNull();
  });

  it('사업자 정보 조회가 실패해도 공개 정보 영역과 고객센터 안내를 표시합니다', () => {
    render(<SiteFooter />);

    expect(screen.getAllByText(/상호 · 대표자 · 사업자등록번호: 확인할 수 없습니다/)).toHaveLength(
      2,
    );
    expect(screen.getAllByText('고객센터 정보: 확인할 수 없습니다.')).toHaveLength(2);
    expect(screen.getAllByRole('button', { name: '다시 시도' })).toHaveLength(2);
  });

  it('사업자 정보가 미등록(404 CONTENT_NOT_FOUND)이면 오류 대신 빈 상태를 표시합니다', () => {
    companyInfoQueryMock.query.data = null;
    companyInfoQueryMock.query.isError = false;
    companyInfoQueryMock.query.isSuccess = true;
    render(<SiteFooter />);

    expect(
      screen.getAllByText(/상호 · 대표자 · 사업자등록번호: 등록된 정보가 없습니다/),
    ).toHaveLength(2);
    expect(screen.queryByRole('button', { name: '다시 시도' })).not.toBeInTheDocument();
    expect(screen.getAllByText(/고객센터 정보: 등록된 정보가 없습니다/)).toHaveLength(2);
  });

  it('상단 메뉴와 중복되던 제품·베스트·오늘의 상품·추천상품·브랜드몰·안전 솔루션 링크는 푸터에 없습니다', () => {
    render(<SiteFooter />);

    const { desktopFooterMenu, mobileFooterMenu } = getFooterMenus();
    const removedLabels = ['제품', '베스트', '오늘의 상품', '추천상품', '브랜드몰', '안전 솔루션'];
    for (const removedLabel of removedLabels) {
      expect(within(desktopFooterMenu).queryByRole('link', { name: removedLabel })).toBeNull();
      expect(within(mobileFooterMenu).queryByRole('link', { name: removedLabel })).toBeNull();
    }
  });

  it('모바일 푸터 메뉴는 이용약관·개인정보처리방침·고객센터 3개만 보여 줍니다', () => {
    render(<SiteFooter />);

    const { mobileFooterMenu } = getFooterMenus();
    expect(getLinkLabels(mobileFooterMenu)).toEqual(['이용약관', '개인정보처리방침', '고객센터']);
  });
});
