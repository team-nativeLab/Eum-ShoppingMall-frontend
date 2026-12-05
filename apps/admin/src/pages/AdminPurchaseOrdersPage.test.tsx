import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AdminPurchaseOrdersPage } from './AdminPurchaseOrdersPage';

const apiMocks = vi.hoisted(() => ({ getShopApi: vi.fn() }));

vi.mock('@/lib/shop-api', () => ({ getShopApi: apiMocks.getShopApi }));

describe('Admin 발주 관리 real API 계약', () => {
  it('발주 조회·전송·배송 API 미지원 안내를 보여 주고 ShopApi를 호출하지 않는다', () => {
    render(<AdminPurchaseOrdersPage />);

    expect(screen.getByRole('heading', { name: '발주 관리' })).toBeInTheDocument();
    expect(
      screen.getByText(
        '발주 현황 조회·발주 전송·배송 처리 API가 지원되지 않아 이 화면에서는 주문 상태를 변경할 수 없습니다.',
      ),
    ).toBeInTheDocument();
    expect(apiMocks.getShopApi).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: /발주 전송|배송 처리/ })).not.toBeInTheDocument();
  });
});
