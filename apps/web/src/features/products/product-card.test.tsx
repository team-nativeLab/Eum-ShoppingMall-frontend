import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Product, ProductSummary } from '@eum/api/types';
import { ProductCard } from './product-card';

const cardMocks = vi.hoisted(() => ({
  addToCart: vi.fn(),
  isOrderPending: false,
  toggleWishlist: vi.fn(),
  routerPush: vi.fn(),
  apiMode: 'mock',
  member: null as null | { id: string },
  memberStatus: 'ready',
}));

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: cardMocks.routerPush }) }));
vi.mock('@/features/cart/cart-context', () => ({
  useCartActions: () => ({
    addToCart: cardMocks.addToCart,
  }),
  useCartStatus: () => ({
    isOrderPending: cardMocks.isOrderPending,
  }),
}));
vi.mock('@/features/auth/member-session', () => ({
  useMemberSession: () => ({ member: cardMocks.member, status: cardMocks.memberStatus }),
}));
vi.mock('@/lib/api-config', () => ({ getWebApiConfig: () => ({ mode: cardMocks.apiMode }) }));
vi.mock('@/features/wishlist/wishlist-context', () => ({
  useWishlistProduct: () => ({
    isWishlisted: false,
    isReady: true,
    toggle: cardMocks.toggleWishlist,
  }),
}));

function createProduct(overrides: Partial<Product> = {}): Product {
  return {
    id: 'prd-card-test',
    name: '테스트 안전화',
    brand: '테스트 브랜드',
    categoryId: 'cat-test',
    price: 10560,
    listPrice: 20900,
    priceVisible: true,
    stockStatus: 'inStock',
    skus: [
      {
        id: '123',
        optionLabels: [],
        priceDelta: 0,
        isAvailable: true,
        imageUrl: null,
      },
    ],
    thumbnailUrl: null,
    summary: '',
    modelName: null,
    images: [],
    options: [],
    specifications: [],
    certifications: [],
    shipping: {
      method: '일반 배송',
      estimate: '2~3일 이내 출고',
      fee: 0,
      countryOfOrigin: '대한민국',
      policy: '',
    },
    purchaseNotices: [],
    rating: 4.7,
    reviewCount: 6,
    createdAt: '2026-01-01T00:00:00.000Z',
    isFeatured: false,
    ...overrides,
  };
}

function createProductSummary(overrides: Partial<ProductSummary> = {}): ProductSummary {
  return {
    kind: 'summary',
    id: '42',
    name: '목록 요약 상품',
    brand: '요약 브랜드',
    categoryId: '3',
    price: null,
    listPrice: null,
    priceVisible: false,
    stockStatus: 'inStock',
    thumbnailUrl: null,
    rating: null,
    reviewCount: 0,
    certifications: [],
    isFeatured: false,
    todayDeal: false,
    optionRequired: false,
    defaultSkuId: null,
    ...overrides,
  };
}

describe('ProductCard', () => {
  it.each([
    ['options', '옵션별 가격'],
    ['unavailable', '상세에서 가격 확인'],
  ] as const)('shows %s when a catalog sale price cannot be displayed', (state, label) => {
    render(
      <ProductCard
        product={createProductSummary({
          priceVisible: true,
          price: null,
          listPrice: null,
          priceDisplayState: state,
        })}
      />,
    );
    expect(screen.getByText(label)).toBeInTheDocument();
    expect(screen.queryByText('금액 미표시')).not.toBeInTheDocument();
  });

  beforeEach(() => {
    cardMocks.addToCart.mockReset();
    cardMocks.addToCart.mockResolvedValue({ status: 'added' });
    cardMocks.isOrderPending = false;
    cardMocks.apiMode = 'real';
    cardMocks.member = { id: 'member-product-card-test' };
    cardMocks.memberStatus = 'ready';
  });

  it('renders catalog summaries without showing cart controls or using full Product data', () => {
    render(<ProductCard product={createProductSummary({ brand: '' })} />);

    expect(screen.getByRole('link', { name: '목록 요약 상품' })).toHaveAttribute(
      'href',
      '/products/42',
    );
    expect(screen.getByText('구매 불가')).toBeInTheDocument();
    expect(screen.getByText('금액 미표시')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /장바구니|옵션 선택/ })).not.toBeInTheDocument();
    expect(cardMocks.addToCart).not.toHaveBeenCalled();
  });

  it('dims the image link for sold-out catalog summaries', () => {
    render(
      <ProductCard
        product={createProductSummary({ stockStatus: 'soldOut', thumbnailUrl: '/sold-out.png' })}
      />,
    );

    const imageFrame = screen.getByRole('article').firstElementChild;
    expect(imageFrame?.querySelector('a')).toHaveClass('opacity-48');
    expect(screen.getByText('품절')).toBeInTheDocument();
  });

  it('keeps compact home-carousel summary layout and image sizing', () => {
    render(
      <ProductCard
        product={createProductSummary({ thumbnailUrl: '/catalog-summary.png' })}
        mobileVariant="compact"
        cardVariant="home-carousel"
      />,
    );

    const card = screen.getByRole('article');
    expect(card).toHaveClass(
      'aspect-[181/284]',
      'min-h-[384px]',
      'lg:min-h-[var(--home-carousel-card-min-height)]',
    );
    const imageFrame = card.firstElementChild;
    if (!(imageFrame instanceof HTMLElement)) throw new Error('Expected a product image frame.');
    expect(imageFrame).toHaveClass('aspect-[2/3]', 'max-w-[116px]', 'lg:aspect-video');
    expect(imageFrame.querySelector('img')?.getAttribute('sizes')).toContain('116px');
    expect(within(card).getByText('요약 브랜드')).toHaveClass('hidden', 'lg:block');
    expect(
      within(card).queryByRole('button', { name: /장바구니|옵션 선택/ }),
    ).not.toBeInTheDocument();
  });

  it('keeps list layout sizing and compact brand-card image sizing for summaries', () => {
    const { rerender } = render(
      <ProductCard
        product={createProductSummary({ thumbnailUrl: '/catalog-summary.png' })}
        layout="list"
      />,
    );
    let card = screen.getByRole('article');
    expect(card).toHaveClass('flex-row', 'gap-16');
    expect(card.firstElementChild?.querySelector('img')).toHaveAttribute('sizes', '144px');

    rerender(
      <ProductCard
        product={createProductSummary({ thumbnailUrl: '/catalog-summary.png' })}
        mobileVariant="compact"
      />,
    );
    card = screen.getByRole('article');
    expect(within(card).getByText('요약 브랜드')).toHaveClass('hidden', 'lg:block');
    expect(card.firstElementChild?.querySelector('img')?.getAttribute('sizes')).toContain('224px');
  });

  it('disables cart add while checkout is pending and restores it after the request settles', async () => {
    cardMocks.isOrderPending = true;
    const user = userEvent.setup();
    const { rerender } = render(<ProductCard product={createProduct()} />);

    const addButton = screen.getByRole('button', { name: '테스트 안전화 장바구니 담기' });
    expect(addButton).toBeDisabled();
    await user.click(addButton);
    expect(cardMocks.addToCart).not.toHaveBeenCalled();

    cardMocks.isOrderPending = false;
    rerender(<ProductCard product={createProduct()} />);
    await user.click(screen.getByRole('button', { name: '테스트 안전화 장바구니 담기' }));
    expect(cardMocks.addToCart).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('status')).toHaveTextContent(
      '테스트 안전화을(를) 장바구니에 담았습니다.',
    );
  });

  it('does not announce success when the asynchronous cart add fails', async () => {
    const user = userEvent.setup();
    cardMocks.addToCart.mockResolvedValue({ status: 'rejected' });
    render(<ProductCard product={createProduct()} />);

    await user.click(screen.getByRole('button', { name: '테스트 안전화 장바구니 담기' }));

    expect(screen.getByRole('status')).toHaveTextContent(
      '장바구니에 추가하지 못했습니다. 다시 시도해 주세요.',
    );
    expect(screen.getByRole('status')).not.toHaveTextContent('장바구니에 담았습니다.');
  });

  it('sends anonymous real cart actions to the member login flow without calling the API', async () => {
    const user = userEvent.setup();
    cardMocks.apiMode = 'real';
    cardMocks.member = null;
    render(<ProductCard product={createProduct()} />);

    await user.click(screen.getByRole('button', { name: '테스트 안전화 장바구니 담기' }));

    expect(cardMocks.routerPush).toHaveBeenCalledWith(
      '/login?redirect=%2Fproducts%2Fprd-card-test',
    );
    expect(cardMocks.addToCart).not.toHaveBeenCalled();
  });

  it('does not recommend retry when a real add outcome is unknown', async () => {
    const user = userEvent.setup();
    cardMocks.addToCart.mockResolvedValue({ status: 'unknown' });
    render(<ProductCard product={createProduct()} />);

    await user.click(screen.getByRole('button', { name: '테스트 안전화 장바구니 담기' }));

    expect(screen.getByRole('status')).toHaveTextContent(
      '장바구니 반영 여부를 확인하지 못했습니다. 장바구니에서 확인해 주세요.',
    );
    expect(screen.getByRole('status')).not.toHaveTextContent('다시 시도');
  });

  it('navigates home carousel required-option cart actions to the product detail page', async () => {
    cardMocks.routerPush.mockReset();
    const user = userEvent.setup();
    const product = createProduct({
      options: [{ id: 'size', label: '사이즈', required: true, choices: [] }],
    });
    render(<ProductCard product={product} mobileVariant="compact" cardVariant="home-carousel" />);

    const priceRow = screen.getByRole('article').querySelector('div.mt-auto');
    const optionButton = within(priceRow as HTMLElement).getByRole('button', {
      name: '테스트 안전화 옵션 선택',
    });
    expect(optionButton).toHaveClass('hidden', 'lg:inline-flex');

    await user.click(optionButton);

    expect(cardMocks.routerPush).toHaveBeenCalledWith('/products/prd-card-test');
    expect(cardMocks.addToCart).not.toHaveBeenCalled();
  });

  it('uses the home minimum height and keeps full-width prices untruncated', () => {
    const longProductName = '산업 현장용 고시인성 장시간 착용 안전화 상품명 길이 확인용';
    render(
      <ProductCard
        product={createProduct({
          name: longProductName,
          price: 1234567,
          listPrice: 2345678,
          reviewCount: 12345,
        })}
        mobileVariant="compact"
        cardVariant="home-carousel"
      />,
    );

    const card = screen.getByRole('article');
    expect(card).toHaveClass(
      'aspect-[181/284]',
      'lg:aspect-auto',
      'lg:min-h-[var(--home-carousel-card-min-height)]',
    );
    expect(within(card).getByRole('link', { name: longProductName })).toBeInTheDocument();
    expect(within(card).getByLabelText('리뷰 12,345개')).toHaveTextContent('(12,345)');
    expect(within(card).getByText('47%')).toBeInTheDocument();
    const listPrice = within(card).getByText('₩2,345,678');
    expect(listPrice).not.toHaveClass('truncate');
    expect(listPrice).toHaveClass('lg:break-all');
    const salePrice = within(card).getByText('₩1,234,567');
    expect(salePrice).toBeInTheDocument();
    expect(salePrice).not.toHaveClass('truncate');
    expect(salePrice).toHaveClass('lg:break-all');
    const imageFrame = card.firstElementChild;
    if (!(imageFrame instanceof HTMLElement)) throw new Error('Expected a product image frame.');
    expect(imageFrame).toHaveClass('aspect-[2/3]', 'lg:aspect-video');
    expect(
      within(imageFrame).queryByRole('button', { name: /장바구니 담기/ }),
    ).not.toBeInTheDocument();
    const priceRow = card.querySelector('div.mt-auto');
    const cartButton = within(priceRow as HTMLElement).getByRole('button', {
      name: `${longProductName} 장바구니 담기`,
    });
    expect(cartButton).toHaveClass('hidden', 'lg:inline-flex', 'shrink-0');
    expect(priceRow).toHaveClass('justify-between');
    expect(priceRow?.firstElementChild).toHaveClass('min-w-0');
    expect(within(card).getByText('47%')).toBeInTheDocument();
    expect(cartButton).toBeEnabled();
  });

  it('shows average stars, review count, integer discount, list price and highlighted sale price', () => {
    render(<ProductCard product={createProduct()} />);

    expect(screen.getByRole('img', { name: '평점 4.7점' })).toBeInTheDocument();
    const stars = screen.getByRole('img', { name: '평점 4.7점' }).querySelectorAll('svg');
    expect(stars).toHaveLength(5);
    expect(stars[0]).toHaveAttribute('fill', 'var(--color-rating-star-fill)');
    expect(stars[0]).toHaveClass('text-rating-star-stroke');
    expect(stars[4]).toHaveAttribute('fill', 'none');
    expect(stars[4]).toHaveClass('text-line-control');
    expect(screen.getByText('4.7')).toBeInTheDocument();
    expect(screen.getByLabelText('리뷰 6개')).toHaveTextContent('(6)');
    expect(screen.getByText('49%')).toBeInTheDocument();
    expect(screen.getByText('₩20,900')).toHaveClass('line-through');
    expect(screen.getByText('₩10,560')).toHaveClass('text-danger');
  });

  it('labels unrated products clearly and omits discount when the product has no discount', () => {
    render(
      <ProductCard
        product={createProduct({ rating: null, reviewCount: 0, price: 12000, listPrice: null })}
      />,
    );

    expect(screen.getByRole('img', { name: '평점 없음' })).toBeInTheDocument();
    expect(screen.getByText('평점 없음')).toBeInTheDocument();
    expect(screen.getByLabelText('리뷰 0개')).toHaveTextContent('(0)');
    expect(screen.getByRole('img', { name: '평점 없음' }).parentElement).not.toHaveClass(
      'max-lg:flex-col',
    );
    expect(screen.queryByText(/%$/)).not.toBeInTheDocument();
    expect(screen.getByText('₩12,000')).not.toHaveClass('text-danger');
  });

  it('shows a positive sub-one-percent discount as <1%', () => {
    render(<ProductCard product={createProduct({ price: 9999, listPrice: 10000 })} />);

    expect(screen.getByText('<1%')).toBeInTheDocument();
    expect(screen.queryByText('0%')).not.toBeInTheDocument();
  });

  it('gives home cards responsive image sizing, mobile height, and separate badge and favorite slots', () => {
    const longProductName = '테스트 현장용 고시인성 장시간 착용 안전화 상품명 길이 확인';
    render(
      <ProductCard
        product={createProduct({
          name: longProductName,
          stockStatus: 'soldOut',
          priceVisible: false,
          thumbnailUrl: '/test-placeholder.png',
        })}
        mobileVariant="compact"
        cardVariant="home-carousel"
      />,
    );

    const card = screen.getByRole('article');
    expect(card).toHaveClass('relative', 'pb-24', 'lg:pb-8', 'min-h-[384px]');
    expect(card).toHaveClass(
      'aspect-[181/284]',
      'lg:aspect-auto',
      'lg:min-h-[var(--home-carousel-card-min-height)]',
    );
    const imageFrame = card.firstElementChild;
    if (!(imageFrame instanceof HTMLElement)) throw new Error('Expected a product image frame.');

    expect(imageFrame).toHaveClass(
      'mx-auto',
      'w-[calc(100%_-_24px)]',
      'max-w-[116px]',
      'aspect-[2/3]',
      'lg:mx-0',
      'lg:aspect-video',
      'lg:w-full',
      'lg:max-w-none',
      'overflow-hidden',
    );
    expect(imageFrame).not.toHaveClass('lg:aspect-[181/284]', 'lg:min-h-0');
    expect(imageFrame.querySelector('img')).toHaveClass('object-cover');

    const homeStars = within(card).getByRole('img', { name: '평점 4.7점' }).querySelectorAll('svg');
    expect(homeStars).toHaveLength(5);
    expect(homeStars[0]).toHaveAttribute('fill', '#F2B72F');
    expect(homeStars[0]).toHaveClass('text-rating-star-stroke');
    expect(homeStars[4]).toHaveAttribute('fill', 'none');
    expect(homeStars[4]).toHaveClass('text-line-control');

    const favoriteButton = within(card).getByRole('button', {
      name: `${longProductName} 찜하기`,
    });
    expect(favoriteButton).toHaveClass('top-8', 'right-4', 'size-44', 'z-20');
    expect(favoriteButton.parentElement).toBe(card);

    const homeBadgeStack = within(card).getByText('금액 미표시').parentElement;
    expect(homeBadgeStack).toHaveClass(
      'absolute',
      'top-8',
      'left-12',
      'right-48',
      'pr-4',
      'z-10',
      'flex-col',
      'items-start',
      'gap-4',
    );
    expect(homeBadgeStack?.parentElement).toBe(card);
    expect(homeBadgeStack?.children).toHaveLength(2);
    expect(within(card).getByText('품절')).toBeInTheDocument();

    const productLink = within(card).getByRole('link', { name: longProductName });
    expect(productLink).toHaveClass('truncate');
    expect(productLink.parentElement).toHaveClass('px-4');
    const priceRow = card.querySelector('div.mt-auto');
    expect(priceRow).toHaveClass('mt-auto', 'items-end', 'justify-between');
    expect(priceRow?.parentElement).toHaveClass('px-4');
    expect(
      within(imageFrame).queryByRole('button', { name: /장바구니 담기/ }),
    ).not.toBeInTheDocument();
    const cartButton = within(priceRow as HTMLElement).getByRole('button', {
      name: `${longProductName} 장바구니 담기`,
    });
    expect(cartButton).toHaveClass('size-36', 'hidden', 'lg:inline-flex');
    expect(cartButton).toBeDisabled();
    expect(within(card).getByText('구매 불가')).toBeInTheDocument();
  });

  it('stacks home mobile unrated stars above a single-line rating summary', () => {
    render(
      <ProductCard
        product={createProduct({ rating: null, reviewCount: 0 })}
        mobileVariant="compact"
        cardVariant="home-carousel"
      />,
    );

    const ratingRow = screen.getByRole('img', { name: '평점 없음' }).parentElement;
    expect(ratingRow).toHaveClass('max-lg:flex-col', 'max-lg:items-start', 'max-lg:gap-2');

    const ratingSummary = screen.getByText('평점 없음').parentElement;
    if (!(ratingSummary instanceof HTMLElement)) {
      throw new Error('Expected an unrated home card summary.');
    }
    expect(ratingSummary).toHaveClass('max-lg:whitespace-nowrap');
    expect(ratingSummary.textContent).toContain('(0)');
    expect(within(ratingSummary).getByLabelText('리뷰 0개')).toHaveTextContent('(0)');
  });

  it('keeps default and shared compact card image sizing and spacing unchanged', () => {
    const soldOutProduct = createProduct({ stockStatus: 'soldOut' });
    const { rerender } = render(<ProductCard product={soldOutProduct} />);

    let card = screen.getByRole('article');
    let imageFrame = card.firstElementChild;
    if (!(imageFrame instanceof HTMLElement)) throw new Error('Expected a product image frame.');
    // 모바일은 세로 비율을 고정하지 않고(내용에 맞게 늘어남), 데스크톱(lg)에서만 181:284 비율을 씁니다.
    expect(card).toHaveClass('min-h-max', 'lg:aspect-[181/284]');
    expect(card).not.toHaveClass('aspect-[181/284]');
    expect(card).not.toHaveClass('@container');
    expect(imageFrame).toHaveClass('aspect-[23/20]');
    expect(imageFrame).not.toHaveClass('w-[calc(100%_-_16px)]', 'mx-auto');
    expect(card).not.toHaveClass('pb-24');
    expect(card).not.toHaveClass('min-h-[384px]');
    expect(within(imageFrame).getByText('품절').parentElement).toHaveClass('left-8');
    expect(within(imageFrame).getByText('품절').parentElement).not.toHaveClass('left-4');
    expect(within(imageFrame).getByRole('button', { name: '테스트 안전화 찜하기' })).toHaveClass(
      'top-4',
      'right-4',
      'size-40',
    );

    rerender(<ProductCard product={soldOutProduct} mobileVariant="compact" />);

    card = screen.getByRole('article');
    imageFrame = card.firstElementChild;
    if (!(imageFrame instanceof HTMLElement)) throw new Error('Expected a product image frame.');
    expect(card).not.toHaveClass('@container');
    expect(card).not.toHaveClass('min-h-[384px]');
    expect(card).toHaveClass('pb-10', 'lg:pb-8');
    expect(card).toHaveClass('min-h-max', 'lg:aspect-[181/284]');
    expect(card).not.toHaveClass('aspect-[181/284]');
    expect(imageFrame).toHaveClass('aspect-[23/20]');
    expect(imageFrame).not.toHaveClass('w-[calc(100%_-_16px)]', 'mx-auto');
    expect(within(imageFrame).getByText('품절').parentElement).toHaveClass('left-8');
    expect(within(imageFrame).getByText('품절').parentElement).not.toHaveClass('left-4');
  });

  it('keeps the list image square without applying the grid card ratio', () => {
    render(<ProductCard product={createProduct()} layout="list" />);

    const card = screen.getByRole('article');
    const imageFrame = card.firstElementChild;
    if (!(imageFrame instanceof HTMLElement)) throw new Error('Expected a product image frame.');

    expect(card).toHaveClass('flex-row');
    expect(card).not.toHaveClass('aspect-[181/284]');
    expect(imageFrame).toHaveClass('aspect-square', 'w-144');
  });
});
