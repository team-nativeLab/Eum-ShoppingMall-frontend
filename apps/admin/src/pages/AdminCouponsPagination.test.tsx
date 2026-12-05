import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AdminCouponsPage } from './AdminCouponsPage';

const apiMocks = vi.hoisted(() => ({ getShopApi: vi.fn() }));
vi.mock('@/lib/shop-api', () => ({ getShopApi: apiMocks.getShopApi }));

describe('Admin 쿠폰 real API 계약', () => {
  it('관리자 쿠폰 저장 API 미지원 안내를 표시하고 ShopApi를 호출하지 않는다', () => {
    render(<AdminCouponsPage />);

    expect(screen.getByRole('heading', { name: '쿠폰 관리' })).toBeInTheDocument();
    expect(
      screen.getByText('쿠폰 생성·수정·발급 API와 운영 정책이 확정되지 않아 사용할 수 없습니다.'),
    ).toBeInTheDocument();
    expect(apiMocks.getShopApi).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: /쿠폰|저장/ })).not.toBeInTheDocument();
  });
});
