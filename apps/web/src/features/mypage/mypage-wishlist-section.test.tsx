import type { Product } from '@eum/api/types';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MyPageWishlistSection } from './mypage-wishlist-section';

const mocks = vi.hoisted(() => ({
  page: {
    data: undefined as undefined | Record<string, unknown>,
    isPending: false,
    isError: false,
    isPlaceholderData: false,
    refetch: vi.fn(),
  },
  requestedPages: [] as number[],
  remove: vi.fn(),
  addToCart: vi.fn(),
  push: vi.fn(),
  getDetailById: vi.fn(),
}));

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: mocks.push }) }));
vi.mock('@/features/wishlist/use-wishlist-queries', () => ({
  useWishlistPage: (page: number) => {
    mocks.requestedPages.push(page);
    return mocks.page;
  },
}));
vi.mock('@/features/wishlist/wishlist-context', () => ({
  useWishlist: () => ({ remove: mocks.remove }),
}));
vi.mock('@/features/cart/cart-context', () => ({
  useCartActions: () => ({ addToCart: mocks.addToCart }),
  useCartStatus: () => ({ isOrderPending: false }),
}));
vi.mock('@/lib/shop-api', () => ({
  getShopApi: async () => ({ products: { getDetailById: mocks.getDetailById } }),
}));
vi.mock('@/features/products/product-card', () => ({
  ProductCard: ({ product }: { product: Product }) => <p>{product.name}</p>,
}));
vi.mock('./mypage-shell', () => ({
  MyPageActionLink: ({ children }: { children: React.ReactNode }) => <span>{children}</span>,
}));

function summary(id: string, overrides: Record<string, unknown> = {}) {
  return { id, name: `상품${id}`, stockStatus: 'inStock', ...overrides };
}

function setPage(items: unknown[], totalCount = items.length, page = 0) {
  mocks.page.data = {
    items: items.map((product) => ({ product, wishedAt: '2026-12-01T00:00:00Z' })),
    page,
    pageSize: 20,
    totalCount,
  };
}

function fullProduct(id: string, required = false) {
  return {
    id,
    name: `상품${id}`,
    options: required ? [{ id: 'o', required: true }] : [],
  };
}

beforeEach(() => {
  Object.assign(mocks.page, {
    data: undefined,
    isPending: false,
    isError: false,
    isPlaceholderData: false,
  });
  mocks.requestedPages.length = 0;
  mocks.remove.mockReset().mockResolvedValue(undefined);
  mocks.addToCart.mockReset().mockResolvedValue({ status: 'added' });
  mocks.push.mockReset();
  mocks.getDetailById.mockReset();
  mocks.page.refetch.mockReset();
});

describe('MyPageWishlistSection', () => {
  it('로딩·오류·빈 상태를 보여 줍니다', async () => {
    mocks.page.isPending = true;
    const { rerender } = render(<MyPageWishlistSection />);
    expect(screen.queryByText('찜한 상품이 없습니다.')).not.toBeInTheDocument();

    mocks.page.isPending = false;
    mocks.page.isError = true;
    rerender(<MyPageWishlistSection />);
    expect(screen.getByRole('button', { name: /다시/ })).toBeInTheDocument();

    mocks.page.isError = false;
    setPage([], 0);
    rerender(<MyPageWishlistSection />);
    expect(screen.getByText('찜한 상품이 없습니다.')).toBeInTheDocument();
  });

  it('개수는 totalCount를 쓰고 페이지는 0부터 요청해 이동합니다', async () => {
    const user = userEvent.setup();
    setPage([summary('1'), summary('2')], 45);
    render(<MyPageWishlistSection />);
    expect(screen.getByText('찜한 상품 45개')).toBeInTheDocument();
    expect(mocks.requestedPages.at(-1)).toBe(0);
    await user.click(screen.getByRole('button', { name: '2페이지' }));
    expect(mocks.requestedPages.at(-1)).toBe(1);
  });

  it('전체 선택은 현재 페이지만 대상으로 하고 선택 삭제는 선택한 상품만 지웁니다', async () => {
    const user = userEvent.setup();
    setPage([summary('1'), summary('2')], 45);
    render(<MyPageWishlistSection />);
    await user.click(screen.getByLabelText('현재 페이지 상품 전체 선택'));
    await user.click(screen.getByRole('button', { name: '선택 삭제' }));
    expect(mocks.remove.mock.calls.map(([id]) => id)).toEqual(['1', '2']);
  });

  it('일괄 삭제에서 실패한 항목은 선택을 유지하고 건수를 안내합니다', async () => {
    const user = userEvent.setup();
    setPage([summary('1'), summary('2')], 2);
    mocks.remove.mockImplementation(async (id: string) => id !== '2');
    render(<MyPageWishlistSection />);
    await user.click(screen.getByLabelText('현재 페이지 상품 전체 선택'));
    await user.click(screen.getByRole('button', { name: '선택 삭제' }));
    expect(await screen.findByText(/1개를 삭제하지 못했어요/)).toBeInTheDocument();
    expect(screen.getByLabelText('상품2 선택')).toBeChecked();
    expect(screen.getByLabelText('상품1 선택')).not.toBeChecked();
  });

  it('일괄 삭제가 진행되는 동안 선택 삭제 버튼을 막습니다', async () => {
    const user = userEvent.setup();
    setPage([summary('1')], 1);
    let release!: () => void;
    mocks.remove.mockImplementation(
      () =>
        new Promise<boolean>((resolve) => {
          release = () => resolve(true);
        }),
    );
    render(<MyPageWishlistSection />);
    await user.click(screen.getByLabelText('상품1 선택'));
    const deleteButton = screen.getByRole('button', { name: '선택 삭제' });
    await user.click(deleteButton);
    expect(deleteButton).toBeDisabled();
    await user.click(deleteButton);
    expect(mocks.remove).toHaveBeenCalledTimes(1);
    release();
    await waitFor(() => expect(screen.getByLabelText('상품1 선택')).not.toBeChecked());
  });

  it('마지막 항목을 지워 페이지가 비면 이전 페이지로 이동합니다', async () => {
    setPage([summary('9')], 21, 1);
    const user = userEvent.setup();
    const { rerender } = render(<MyPageWishlistSection />);
    await user.click(screen.getByRole('button', { name: '2페이지' }));
    setPage([], 20, 1);
    rerender(<MyPageWishlistSection />);
    await waitFor(() => expect(mocks.requestedPages.at(-1)).toBe(0));
  });

  it('장바구니 버튼은 클릭할 때만 상세 1건을 조회하고 진행 중 재클릭은 무시합니다', async () => {
    const user = userEvent.setup();
    setPage([summary('1'), summary('2')]);
    let release!: () => void;
    mocks.getDetailById.mockImplementation(
      () =>
        new Promise((resolve) => {
          release = () => resolve(fullProduct('1'));
        }),
    );
    render(<MyPageWishlistSection />);
    expect(mocks.getDetailById).not.toHaveBeenCalled();
    const button = screen.getByRole('button', { name: '상품1 장바구니 담기' });
    await user.click(button);
    await user.click(button);
    expect(mocks.getDetailById).toHaveBeenCalledTimes(1);
    release();
    await waitFor(() => expect(mocks.addToCart).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('상품1을(를) 장바구니에 담았습니다.')).toBeInTheDocument();
  });

  it('필수 옵션이 있으면 담지 않고 상품 상세로 이동합니다', async () => {
    const user = userEvent.setup();
    setPage([summary('3')]);
    mocks.getDetailById.mockResolvedValue(fullProduct('3', true));
    render(<MyPageWishlistSection />);
    await user.click(screen.getByRole('button', { name: '상품3 장바구니 담기' }));
    await waitFor(() => expect(mocks.push).toHaveBeenCalledWith('/products/3'));
    expect(mocks.addToCart).not.toHaveBeenCalled();
  });

  it('상세 조회가 실패하면 안내하고 다시 누를 수 있습니다', async () => {
    const user = userEvent.setup();
    setPage([summary('4')]);
    mocks.getDetailById.mockRejectedValue(new Error('실패'));
    render(<MyPageWishlistSection />);
    await user.click(screen.getByRole('button', { name: '상품4 장바구니 담기' }));
    expect(await screen.findByText(/추가하지 못했습니다/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '상품4 장바구니 담기' })).toBeEnabled();
  });

  it('품절 상품은 장바구니 버튼을 막습니다', () => {
    setPage([summary('5', { stockStatus: 'soldOut' })]);
    render(<MyPageWishlistSection />);
    expect(screen.getByRole('button', { name: '상품5 장바구니 담기' })).toBeDisabled();
  });
});
