import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AdminClaimsPage } from './AdminClaimsPage';

const apiMocks = vi.hoisted(() => ({ getShopApi: vi.fn() }));
vi.mock('@/lib/shop-api', () => ({ getShopApi: apiMocks.getShopApi }));

describe('Admin 클레임 real API 계약', () => {
  it('조회·처리 API가 미지원임을 안내하고 ShopApi를 호출하지 않는다', () => {
    render(<AdminClaimsPage />);

    expect(screen.getByRole('heading', { name: '취소·반품·교환' })).toBeInTheDocument();
    expect(
      screen.getByText(
        '클레임 조회와 상태 변경 API 계약 및 취소·반품 처리 규칙이 확정되지 않아 사용할 수 없습니다.',
      ),
    ).toBeInTheDocument();
    expect(apiMocks.getShopApi).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: /저장|처리/ })).not.toBeInTheDocument();
  });
});
