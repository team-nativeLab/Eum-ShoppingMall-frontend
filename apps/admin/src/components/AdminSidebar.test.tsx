import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AdminSidebar } from './AdminSidebar';

const expectedGroups = {
  '상품 관리': ['상품 관리', '브랜드 관리'],
  '주문 관리': ['주문 관리', '발주 관리', '발주처 관리', '취소·반품·교환'],
  '회원 관리': ['회원 관리'],
  '노출 관리': ['팝업 관리', '이벤트 관리'],
  '공지·정보': ['공지사항', 'FAQ 관리', '회사·정책 정보'],
  '고객 문의': ['1:1 문의', '상품 문의', '상품 리뷰'],
  '운영 설정': ['배송·할인 설정', '쿠폰 관리', '적립금 관리', '추천 검색어', '감사 로그'],
} as const;

function CurrentPath() {
  const location = useLocation();

  return <output aria-label="현재 경로">{location.pathname + location.hash}</output>;
}

function renderSidebar(path = '/') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AdminSidebar />
      <CurrentPath />
    </MemoryRouter>,
  );
}

describe('관리자 사이드바 그룹 탐색', () => {
  it('대시보드를 단독으로 두고 업무 메뉴를 Figma 그룹으로 나눈다', () => {
    renderSidebar();

    const dashboardGroup = screen.getByRole('region', { name: '대시보드' });
    const dashboardList = within(dashboardGroup).getByRole('list');
    expect(within(dashboardList).getAllByRole('link')).toHaveLength(1);
    expect(within(dashboardList).getByRole('link', { name: '대시보드' })).toHaveAttribute(
      'href',
      '/',
    );

    for (const [groupName, menuLabels] of Object.entries(expectedGroups)) {
      const group = screen.getByRole('region', { name: groupName });
      const groupLinks = within(group).getAllByRole('link');
      expect(groupLinks).toHaveLength(menuLabels.length);

      for (const menuLabel of menuLabels) {
        expect(within(group).getAllByRole('link', { name: menuLabel })).toHaveLength(1);
      }
    }

    expect(screen.getByRole('button', { name: '홈 편성' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );

    expect(screen.getAllByRole('link')).toHaveLength(21);
    expect(screen.queryByRole('heading', { name: '콘텐츠' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: '견적 문의' })).not.toBeInTheDocument();
  });

  it('발주 관리 링크는 /purchase-orders로 이동하고 주문 관리 메뉴와 따로 활성화된다', () => {
    renderSidebar('/purchase-orders');

    const orderGroup = screen.getByRole('region', { name: '주문 관리' });
    expect(within(orderGroup).getByRole('link', { name: '발주 관리' })).toHaveAttribute(
      'href',
      '/purchase-orders',
    );
    expect(within(orderGroup).getByRole('link', { name: '발주 관리' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(within(orderGroup).getByRole('link', { name: '주문 관리' })).not.toHaveAttribute(
      'aria-current',
    );
  });

  it('상품 하위 경로에서 상품 메뉴와 현재 하위 링크만 활성화하고 대시보드는 비활성으로 둔다', () => {
    renderSidebar('/products/new');

    const productGroup = screen.getByRole('region', { name: '상품 관리' });
    expect(screen.getByRole('link', { name: '상품 관리' })).toHaveAttribute('aria-current', 'page');
    expect(within(productGroup).getByRole('link', { name: '상품 등록' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(within(productGroup).getByRole('link', { name: '상품 목록' })).not.toHaveAttribute(
      'aria-current',
    );
    expect(screen.getByRole('link', { name: '대시보드' })).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('link', { name: '브랜드 관리' })).not.toHaveAttribute('aria-current');
  });

  it('상품 수정 경로에서도 상품 하위 메뉴를 유지하며 목록 링크는 활성화하지 않는다', () => {
    renderSidebar('/products/product-42');

    expect(screen.getByRole('link', { name: '상품 관리' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: '상품 목록' })).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('link', { name: '상품 등록' })).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('link', { name: '대시보드' })).not.toHaveAttribute('aria-current');
  });

  it('발주처 경로에서 주문 관리 그룹의 발주처 관리를 활성화하고 상품 하위 메뉴는 펼치지 않는다', () => {
    renderSidebar('/suppliers/supplier-42');

    const orderGroup = screen.getByRole('region', { name: '주문 관리' });
    expect(within(orderGroup).getByRole('link', { name: '발주처 관리' })).toHaveAttribute(
      'href',
      '/suppliers',
    );
    expect(within(orderGroup).getByRole('link', { name: '발주처 관리' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(within(orderGroup).getByRole('link', { name: '발주 관리' })).not.toHaveAttribute(
      'aria-current',
    );

    const productGroup = screen.getByRole('region', { name: '상품 관리' });
    expect(within(productGroup).queryByRole('link', { name: '상품 등록' })).not.toBeInTheDocument();
    expect(
      within(productGroup).queryByRole('link', { name: '발주처 관리' }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: '상품 관리' })).not.toHaveAttribute('aria-current');
  });

  it('브랜드 목록·등록·수정 경로를 브랜드 메뉴와 하위 메뉴에 반영한다', () => {
    const renderedBrandRegistration = renderSidebar('/brands/new');

    expect(screen.getByRole('link', { name: '브랜드 관리' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    const productGroup = screen.getByRole('region', { name: '상품 관리' });
    expect(within(productGroup).getByRole('link', { name: '브랜드 등록' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(screen.getByRole('link', { name: '대시보드' })).not.toHaveAttribute('aria-current');

    renderedBrandRegistration.unmount();
    renderSidebar('/brands/brand-42');

    expect(screen.getByRole('link', { name: '브랜드 관리' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    const brandGroupAfterRoute = screen.getByRole('region', { name: '상품 관리' });
    expect(
      within(brandGroupAfterRoute).getByRole('link', { name: '브랜드 목록' }),
    ).not.toHaveAttribute('aria-current');
    expect(
      within(brandGroupAfterRoute).getByRole('link', { name: '브랜드 등록' }),
    ).not.toHaveAttribute('aria-current');
  });

  it('대시보드에서만 루트 링크가 활성화된다', () => {
    renderSidebar('/');

    expect(screen.getByRole('link', { name: '대시보드' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getAllByRole('link')).toHaveLength(21);
  });

  it('콘텐츠 섹션을 노출 관리·공지·정보·고객 문의 소제목으로 나눈다', async () => {
    renderSidebar();

    const subgroups = {
      '노출 관리': ['팝업 관리', '이벤트 관리'],
      '공지·정보': ['공지사항', 'FAQ 관리', '회사·정책 정보'],
      '고객 문의': ['1:1 문의', '상품 문의', '상품 리뷰'],
    } as const;

    for (const [subgroupName, menuLabels] of Object.entries(subgroups)) {
      const subgroup = screen.getByRole('region', { name: subgroupName });
      expect(within(subgroup).getAllByRole('link')).toHaveLength(menuLabels.length);

      for (const menuLabel of menuLabels) {
        expect(within(subgroup).getAllByRole('link', { name: menuLabel })).toHaveLength(1);
      }
    }

    const user = userEvent.setup();
    const homeMenu = screen.getByRole('button', { name: '홈 편성' });
    await user.click(homeMenu);
    const homeSubmenu = screen.getByRole('list', { name: '홈 편성 하위 메뉴' });
    for (const label of ['히어로 슬라이드', '프로모션', '배송·서비스 혜택', '홈 추천 상품']) {
      expect(within(homeSubmenu).getByRole('link', { name: label })).toBeInTheDocument();
    }
    expect(within(homeSubmenu).getByRole('link', { name: '프로모션' })).toHaveAttribute(
      'href',
      '/home-content#home-promotions',
    );

    expect(screen.getByRole('heading', { name: '고객 문의' })).toHaveClass('text-label-s');
    expect(screen.getByRole('heading', { name: '공지·정보' })).toHaveClass('text-body-s');
  });

  it('Tab으로 링크에 초점을 이동하고 Enter로 라우트를 연다', async () => {
    const user = userEvent.setup();
    renderSidebar('/products/new');

    await user.tab();
    expect(screen.getByRole('link', { name: '대시보드' })).toHaveFocus();
    expect(screen.getByRole('link', { name: '대시보드' })).toHaveClass('focus-ring');

    await user.keyboard('{Enter}');
    expect(screen.getByLabelText('현재 경로')).toHaveTextContent('/');
  });

  it('홈 편성 경로에서 하위 메뉴를 펼쳐 현재 섹션으로 이동한다', async () => {
    const user = userEvent.setup();
    renderSidebar('/home-content');

    const homeMenu = screen.getByRole('button', { name: '홈 편성' });
    expect(homeMenu).toHaveAttribute('aria-expanded', 'true');
    await user.click(screen.getByRole('link', { name: '배송·서비스 혜택' }));
    expect(screen.getByLabelText('현재 경로')).toHaveTextContent('/home-content#home-benefits');
    expect(screen.getByRole('link', { name: '배송·서비스 혜택' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });
});
