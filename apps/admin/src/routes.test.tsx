import { render, screen } from '@testing-library/react';
import { createMemoryRouter, matchRoutes, Outlet, RouterProvider } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { adminRoutes } from './routes';

vi.mock('./layouts/AdminLayout', () => ({
  AdminLayout: () => (
    <div>
      <nav aria-label="관리자 메뉴">관리자 메뉴</nav>
      <Outlet />
    </div>
  ),
}));

vi.mock('./pages/AdminDashboardPage', () => {
  return {
    AdminDashboardPage: () => <div>대시보드</div>,
  };
});

vi.mock('./pages/AdminProductsPage', () => {
  throw new Error('페이지 모듈을 불러올 수 없습니다');
});

describe('관리자 페이지 로딩 실패', () => {
  it('홈 편성 각 화면과 기존 배너 별칭을 연결한다', () => {
    const banner = matchRoutes(adminRoutes, '/content/banners')?.at(-1);
    const homeSections = ['hero', 'promotions', 'benefits', 'products'].map(
      (section) => matchRoutes(adminRoutes, `/home-content/${section}`)?.at(-1)?.route.handle,
    );
    const keywords = matchRoutes(adminRoutes, '/settings/recommended-keywords')?.at(-1);

    expect(banner?.route.handle).toEqual({ title: '프로모션', section: '홈 편성' });
    expect(homeSections).toEqual([
      { title: '히어로 슬라이드', section: '홈 편성' },
      { title: '프로모션', section: '홈 편성' },
      { title: '배송·서비스 혜택', section: '홈 편성' },
      { title: '홈 추천 상품', section: '홈 편성' },
    ]);
    expect(keywords?.route.handle).toEqual({ title: '추천 검색어 관리', section: '운영 설정' });
  });

  it('감사 로그 route를 운영 설정 그룹에 연결한다', () => {
    const auditLogs = matchRoutes(adminRoutes, '/settings/audit-logs')?.at(-1);

    expect(auditLogs?.route.handle).toEqual({ title: '감사 로그', section: '운영 설정' });
  });

  it('견적 문의 route를 제거하고 나머지 고객 문의 route는 유지한다', () => {
    expect(matchRoutes(adminRoutes, '/content/quotes')?.at(-1)?.route.handle).toEqual({
      title: '페이지 없음',
    });
    expect(matchRoutes(adminRoutes, '/content/inquiries')?.at(-1)?.route.handle).toEqual({
      title: '1:1 문의',
      section: '고객 응대',
    });
    expect(matchRoutes(adminRoutes, '/content/product-questions')).not.toBeNull();
    expect(matchRoutes(adminRoutes, '/content/reviews')).not.toBeNull();
  });

  it('관리자 메뉴를 유지하며 새로고침 복구 방법을 보여줍니다', async () => {
    const router = createMemoryRouter(adminRoutes, { initialEntries: ['/products'] });
    render(<RouterProvider router={router} />);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '화면을 불러오지 못했습니다. 페이지를 새로고침해 다시 시도해 주세요.',
    );
    expect(screen.getByRole('navigation', { name: '관리자 메뉴' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '새로고침' })).toBeInTheDocument();
  });
});
