import type { Address, Claim, Coupon, Member, Order } from '@eum/api/types';
import { ApiError } from '@eum/api/errors';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useMemberSession } from '@/features/auth/member-session';
import { useLocalCollections } from '@/features/products/local-collections-context';
import { MyPageScreen } from './mypage-screen';
import { useMyPageData, type MyPageData } from './mypage-data';

const routerMock = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
const apiMocks = vi.hoisted(() => ({
  submitClaim: vi.fn(),
  listClaims: vi.fn(),
  listClaimPage: vi.fn(),
  listPointPage: vi.fn(),
  listOrderDetailsPage: vi.fn(),
  listRefundBanks: vi.fn(),
  verifyRefundAccount: vi.fn(),
  uploadImage: vi.fn(),
  updateCurrentProfile: vi.fn(),
  updateAddress: vi.fn(),
  createAddress: vi.fn(),
}));
type PostcodeMockOptions = {
  oncomplete: (result: {
    zonecode: string;
    userSelectedType: 'R' | 'J';
    roadAddress: string;
    jibunAddress: string;
  }) => void;
  onclose: () => void;
};
const postcodeMock = vi.hoisted(() => ({ options: null as PostcodeMockOptions | null }));
const queryClientMock = vi.hoisted(() => ({
  invalidateQueries: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: routerMock.push, replace: routerMock.replace }),
}));
vi.mock('@/features/auth/member-session', () => ({ useMemberSession: vi.fn() }));
vi.mock('@/features/wishlist/use-wishlist-queries', () => ({
  useWishlistPage: () => ({ data: { items: [], page: 0, pageSize: 1, totalCount: 0 } }),
}));
vi.mock('@/features/wishlist/wishlist-context', () => ({
  useWishlist: () => ({
    isReady: true,
    isWishlisted: () => false,
    count: 0,
    ids: [],
    add: vi.fn(),
    remove: vi.fn(),
  }),
}));
vi.mock('@/features/products/local-collections-context', () => ({
  useLocalCollections: vi.fn(),
}));
vi.mock('@/lib/shop-api', () => ({
  getShopApi: async () => ({
    claims: {
      submit: apiMocks.submitClaim,
      submitBuyer: apiMocks.submitClaim,
      listByMember: apiMocks.listClaims,
      listBuyerPage: apiMocks.listClaimPage,
    },
    points: { listBuyerPage: apiMocks.listPointPage },
    orders: {
      listBuyerDetailsPage: apiMocks.listOrderDetailsPage,
      listRefundBanks: apiMocks.listRefundBanks,
      verifyRefundAccount: apiMocks.verifyRefundAccount,
    },
    members: {
      updateCurrentProfile: apiMocks.updateCurrentProfile,
      uploadImage: apiMocks.uploadImage,
    },
    addresses: { update: apiMocks.updateAddress, create: apiMocks.createAddress },
  }),
}));
vi.mock('./mypage-data', () => ({
  formatMyPageDate: (value: string) => value,
  formatMyPagePrice: (value: number) => `${value}원`,
  getCollectionProductIds: () => [],
  useMyPageData: vi.fn(),
}));
vi.mock('@tanstack/react-query', async (importOriginal) => ({
  ...(await importOriginal()),
  useQueryClient: () => queryClientMock,
}));

const member: Member = {
  id: 'member-claim-form-test',
  email: 'member@example.com',
  name: '목 회원',
  phone: '',
  joinedAt: '2026-10-01T00:00:00+09:00',
  pointBalance: 0,
};

const claim: Claim = {
  id: 'claim-1',
  orderId: 'order-1',
  type: 'exchange',
  status: 'processing',
  reason: '사이즈 교환',
  requestedAt: '2026-10-10T12:00:00+09:00',
};

const address: Address = {
  id: 'address-1',
  label: '기본 배송지',
  recipientName: '목 회원',
  phone: '010-0000-0000',
  postalCode: '00000',
  address1: '서울시',
  address2: '마포구',
  isDefault: true,
};

const order: Order = {
  id: 'order-1',
  orderNumber: 'ORD-001',
  orderedAt: '2026-10-01T00:00:00+09:00',
  status: 'delivered',
  claimReturnEligible: true,
  memberId: member.id,
  lines: [{ productId: 'product-1', productName: '안전모', unitPrice: 12000, quantity: 2 }],
  productTotal: 24000,
  shippingFee: 0,
  discountTotal: 0,
  pointUsed: 0,
  paymentTotal: 24000,
  shippingAddress: address,
};

const myPageData: MyPageData = {
  member,
  orders: [order],
  claims: [claim],
  coupons: [],
  couponOffers: [],
  points: [],
  addresses: [address],
  products: [],
  unavailableProductIds: [],
  loadWarnings: [],
};

function renderMyPageSection(
  section: 'claim-new' | 'claims' | 'points' | 'addresses' | 'profile' | 'profile-edit',
) {
  vi.mocked(useMyPageData).mockReturnValue({
    data: myPageData,
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  } as never);
  return render(<MyPageScreen section={section} />);
}

function renderClaimApplication() {
  return renderMyPageSection('claim-new');
}

function getReasonCard(reason: string) {
  const reasonGroup = screen.getByRole('radiogroup', { name: '사유' });
  const radio = within(reasonGroup).getByRole('radio', { name: reason });
  const card = radio.closest('label');
  if (!card) throw new Error(`사유 카드 라벨을 찾지 못했습니다: ${reason}`);
  return { radio, card };
}

beforeEach(() => {
  postcodeMock.options = null;
  queryClientMock.invalidateQueries.mockReset().mockResolvedValue(undefined);
  routerMock.push.mockReset();
  routerMock.replace.mockReset();
  apiMocks.submitClaim.mockReset().mockResolvedValue({ id: 'claim-web-001' });
  apiMocks.uploadImage
    .mockReset()
    .mockResolvedValue({ fileKey: 'claim-file-key', url: '/claim.jpg' });
  apiMocks.updateCurrentProfile.mockReset().mockResolvedValue(undefined);
  apiMocks.updateAddress
    .mockReset()
    .mockImplementation(async (id, input) => ({ ...address, ...input, id }));
  apiMocks.createAddress
    .mockReset()
    .mockImplementation(async (input) => ({ ...address, ...input, id: 'address-new' }));
  apiMocks.listClaims.mockReset().mockResolvedValue([{ ...claim, id: 'claim-web-001' }]);
  apiMocks.listClaimPage
    .mockReset()
    .mockResolvedValue({ items: [], page: 1, pageSize: 20, totalCount: 21 });
  apiMocks.listPointPage
    .mockReset()
    .mockResolvedValue({ items: [], page: 1, pageSize: 20, totalCount: 21 });
  apiMocks.listOrderDetailsPage
    .mockReset()
    .mockResolvedValue({ items: [], page: 1, pageSize: 20, totalCount: 21 });
  apiMocks.listRefundBanks.mockReset().mockResolvedValue([{ code: '88', name: '신한은행' }]);
  apiMocks.verifyRefundAccount.mockReset().mockResolvedValue(true);
  vi.mocked(useMemberSession).mockReturnValue({
    member,
    status: 'ready',
    refreshMember: async () => member,
    setMember: vi.fn(),
    clearMember: async () => undefined,
  });
  vi.mocked(useLocalCollections).mockReturnValue({
    recentIds: [],
    recentViewedAt: {},
    recordRecent: vi.fn(),
    removeRecent: vi.fn(),
    clearRecent: vi.fn(),
    pruneProductIds: vi.fn(),
  });
});

describe('MyPageScreen signed-out entry', () => {
  it('keeps the mypage destination in the login link', () => {
    vi.mocked(useMemberSession).mockReturnValue({
      member: null,
      status: 'ready',
      refreshMember: async () => null,
      setMember: vi.fn(),
      clearMember: async () => undefined,
    });
    vi.mocked(useMyPageData).mockReturnValue({
      data: undefined,
      isPending: true,
      isError: false,
      refetch: vi.fn(),
    } as never);
    render(<MyPageScreen section="points" />);

    expect(
      screen
        .getAllByRole('link', { name: '로그인' })
        .map((loginLink) => loginLink.getAttribute('href')),
    ).toContain('/login?redirect=%2Fmypage');
  });
});

describe('MyPageScreen claim application', () => {
  it('keeps native claim selects keyboard accessible and spaces custom chevrons from the edge', () => {
    renderClaimApplication();

    for (const label of ['주문 선택', '회수 주소 선택']) {
      const select = screen.getByRole('combobox', { name: label });
      expect(select.tagName).toBe('SELECT');
      expect(select).toHaveClass('appearance-none', 'pr-40', 'focus-ring');

      const wrapper = select.parentElement;
      if (!wrapper) throw new Error(`${label}의 화살표 래퍼가 없습니다.`);
      expect(wrapper).toHaveClass('relative');

      const chevron = wrapper.querySelector('svg[aria-hidden="true"]');
      if (!chevron) throw new Error(`${label}의 장식용 화살표를 찾지 못했습니다.`);
      expect(chevron).toHaveClass('pointer-events-none', 'right-14');
    }
  });

  it('keeps the points-period select native and explains that delivery requests are unsupported', () => {
    const pointsPage = renderMyPageSection('points');
    const periodSelect = screen.getByRole('combobox', { name: '조회 기간' });
    expect(periodSelect.tagName).toBe('SELECT');
    expect(periodSelect).toHaveClass('appearance-none', 'pr-32');
    expect(periodSelect.parentElement).toHaveClass('relative');
    expect(periodSelect.parentElement?.querySelector('svg[aria-hidden="true"]')).toHaveClass(
      'right-14',
    );
    pointsPage.unmount();

    renderMyPageSection('addresses');
    expect(
      screen.getByText(/기본 배송지는 삭제할 수 없습니다\. .*기본 배송지로 설정/),
    ).toBeInTheDocument();
    const addressLabel = screen.getAllByText(address.label)[0];
    if (!addressLabel) throw new Error('배송지 이름을 찾지 못했습니다.');
    const addressRow = addressLabel.closest('li');
    if (!addressRow) throw new Error('배송지 행을 찾지 못했습니다.');
    fireEvent.click(within(addressRow).getByRole('button', { name: '수정' }));
    expect(screen.getByRole('dialog', { name: '배송지 수정' })).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: '배송 요청사항' })).not.toBeInTheDocument();
  });

  it('dims unselected reason cards and resets the selection when the claim type changes', () => {
    const payableOrder = {
      ...order,
      id: 'order-paid',
      status: 'paid' as const,
      claimReturnEligible: false,
      claimCancelEligible: true,
    };
    vi.mocked(useMyPageData).mockReturnValue({
      data: { ...myPageData, orders: [order, payableOrder] },
      isPending: false,
      isError: false,
      refetch: vi.fn(),
    } as never);
    render(<MyPageScreen section="claim-new" />);

    const reasonGroup = screen.getByRole('radiogroup', { name: '사유' });
    expect(within(reasonGroup).getAllByRole('radio')).toHaveLength(5);
    const { radio: selectedRadio, card: selectedCard } = getReasonCard('단순 변심');
    const { card: unselectedCard } = getReasonCard('상품 불량·파손');
    expect(unselectedCard).toHaveClass('bg-bg', 'text-text-1');
    fireEvent.click(selectedRadio);

    expect(selectedRadio).toBeChecked();
    expect(selectedCard).toHaveClass('bg-bg', 'border-text-1', 'text-text-1');
    expect(unselectedCard).toHaveClass('bg-surface', 'border-line', 'text-text-2');
    expect(unselectedCard).toHaveClass('focus-within:ring-2', 'focus-within:ring-text-1');

    const claimTypeGroup = screen.getByRole('group', { name: '신청 종류' });
    fireEvent.click(within(claimTypeGroup).getByRole('button', { name: '취소' }));
    fireEvent.change(screen.getByRole('combobox', { name: '주문 선택' }), {
      target: { value: payableOrder.id },
    });
    const resetReason = getReasonCard('주문 변경');

    expect(resetReason.radio).not.toBeChecked();
    expect(resetReason.card).toHaveClass('bg-bg', 'text-text-1');
  });

  it('submits the selected order claim and verifies it through the buyer claim list', async () => {
    const { container } = renderClaimApplication();
    fireEvent.click(screen.getByRole('checkbox', { name: '안전모 주문 품목 1 선택' }));
    fireEvent.click(getReasonCard('상품 불량·파손').radio);
    fireEvent.click(screen.getByRole('radio', { name: '직접 발송' }));
    const attachment = new File(['sample'], 'damage.jpg', { type: 'image/jpeg' });
    const fileInput = container.querySelector('input[type="file"]');
    if (!fileInput) throw new Error('클레임 첨부 입력을 찾을 수 없습니다.');
    fireEvent.change(fileInput, { target: { files: [attachment] } });
    await screen.findByText('0.0 KB');
    fireEvent.change(screen.getByPlaceholderText('상세 사유를 입력해 주세요.'), {
      target: { value: '상품이 파손되어 도착했습니다.' },
    });
    fireEvent.click(screen.getByRole('button', { name: '신청하기' }));

    await waitFor(() =>
      expect(apiMocks.submitClaim).toHaveBeenCalledWith(
        'order-1',
        {
          orderId: 'order-1',
          type: 'return',
          reason: '상품 불량·파손',
          description: '상품이 파손되어 도착했습니다.',
          items: [{ productId: 'product-1', quantity: 2 }],
          returnMethod: 'direct',
          returnAddress: {
            recipientName: '목 회원',
            phone: '010-0000-0000',
            postalCode: '00000',
            address1: '서울시',
            address2: '마포구',
          },
          attachments: [
            {
              fileName: 'damage.jpg',
              mimeType: 'image/jpeg',
              sizeBytes: 6,
              fileKey: 'claim-file-key',
            },
          ],
        },
        undefined,
      ),
    );
    expect(await screen.findByText(/신청번호 claim-web-001/)).toBeInTheDocument();
  });

  it('opens the cancel request mode for an eligible order and submits it through the buyer API', async () => {
    const payableOrder = {
      ...order,
      status: 'paid' as const,
      claimReturnEligible: false,
      claimCancelEligible: true,
    };
    vi.mocked(useMyPageData).mockReturnValue({
      data: { ...myPageData, orders: [payableOrder] },
      isPending: false,
      isError: false,
      refetch: vi.fn(),
    } as never);

    render(
      <MyPageScreen section="claim-new" itemId={payableOrder.id} preferredClaimType="cancel" />,
    );

    expect(
      within(screen.getByRole('group', { name: '신청 종류' })).getByRole('button', {
        name: '취소',
      }),
    ).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('checkbox', { name: '안전모 주문 품목 1 선택' }));
    fireEvent.click(getReasonCard('주문 변경').radio);
    fireEvent.change(screen.getByPlaceholderText('상세 사유를 입력해 주세요.'), {
      target: { value: '주문을 잘못했습니다.' },
    });
    fireEvent.click(screen.getByRole('button', { name: '신청하기' }));

    await waitFor(() =>
      expect(apiMocks.submitClaim).toHaveBeenCalledWith(
        payableOrder.id,
        {
          orderId: payableOrder.id,
          type: 'cancel',
          reason: '주문 변경',
          description: '주문을 잘못했습니다.',
          items: [{ productId: 'product-1', quantity: 2 }],
        },
        undefined,
      ),
    );
    expect(await screen.findByText(/신청번호 claim-web-001/)).toBeInTheDocument();
  });

  it('locks claim resubmission when a successful server response cannot be verified', async () => {
    const payableOrder = { ...order, status: 'paid' as const, claimCancelEligible: true };
    vi.mocked(useMyPageData).mockReturnValue({
      data: { ...myPageData, orders: [payableOrder] },
      isPending: false,
      isError: false,
      refetch: vi.fn(),
    } as never);
    apiMocks.submitClaim.mockRejectedValue(
      new ApiError('INVALID_RESPONSE', '응답을 확인할 수 없습니다.', {
        status: 201,
        serverCode: 'CLAIM_ACCEPTED_UNVERIFIED',
      }),
    );
    render(
      <MyPageScreen section="claim-new" itemId={payableOrder.id} preferredClaimType="cancel" />,
    );
    fireEvent.click(getReasonCard('주문 변경').radio);
    fireEvent.change(screen.getByPlaceholderText('상세 사유를 입력해 주세요.'), {
      target: { value: '주문 취소 요청' },
    });
    fireEvent.click(screen.getByRole('button', { name: '신청하기' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('접수 여부를 확인할 수 없습니다');
    expect(screen.getByRole('button', { name: '신청하기' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '신청 내역 확인' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '신청 내역 확인' }));
    await waitFor(() => expect(routerMock.push).toHaveBeenCalledWith('/mypage/claims'));
    expect(queryClientMock.invalidateQueries).toHaveBeenCalledWith({
      queryKey: expect.arrayContaining(['claims']),
      refetchType: 'all',
    });
    expect(queryClientMock.invalidateQueries.mock.invocationCallOrder[0] ?? Infinity).toBeLessThan(
      routerMock.push.mock.invocationCallOrder[0] ?? 0,
    );
  });

  it('loads later server pages for claims and points instead of treating the first page as complete', async () => {
    const point = {
      id: 'point-1',
      description: '적립',
      amount: 100,
      occurredAt: new Date().toISOString(),
      expiresAt: null,
    };
    vi.mocked(useMyPageData).mockReturnValue({
      data: {
        ...myPageData,
        claimsPage: { items: [claim], page: 0, pageSize: 20, totalCount: 21 },
        points: [point],
        pointsPage: { items: [point], page: 0, pageSize: 20, totalCount: 21 },
        pointsBalance: 100,
      },
      isPending: false,
      isError: false,
      refetch: vi.fn(),
    } as never);

    const claimsView = render(<MyPageScreen section="claims" />);
    expect(screen.getByText('1 / 21건 조회')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '신청 내역 더 보기' }));
    await waitFor(() => expect(apiMocks.listClaimPage).toHaveBeenCalledWith(1, 20));
    claimsView.unmount();

    render(<MyPageScreen section="points" />);
    expect(screen.getByText('1 / 21건 조회')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '적립금 내역 더 보기' }));
    await waitFor(() => expect(apiMocks.listPointPage).toHaveBeenCalledWith(1, 20));
  });

  it('loads later order pages in the claim application order selector', async () => {
    vi.mocked(useMyPageData).mockReturnValue({
      data: {
        ...myPageData,
        buyerOrderPage: { items: [order], page: 0, pageSize: 20, totalCount: 21 },
      },
      isPending: false,
      isError: false,
      refetch: vi.fn(),
    } as never);
    render(<MyPageScreen section="claim-new" />);

    expect(screen.getByText('1 / 21건 조회')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '신청 대상 주문 더 보기' }));
    await waitFor(() => expect(apiMocks.listOrderDetailsPage).toHaveBeenCalledWith(1, 20));
  });

  it('shows paused coupons in a separate state instead of counting them as used or expired', () => {
    const pausedCoupon: Coupon = {
      id: 'coupon-paused',
      name: '중지된 쿠폰',
      discountType: 'amount',
      discountValue: 1000,
      minOrderAmount: 0,
      expiresAt: '2099-12-31T23:59:00+09:00',
      isUsed: false,
      status: 'paused',
      couponType: 'ORDER',
      targetType: 'ALL',
      memberTarget: 'ALL',
      productIds: [],
      categoryIds: [],
    };
    vi.mocked(useMyPageData).mockReturnValue({
      data: { ...myPageData, coupons: [pausedCoupon] },
      isPending: false,
      isError: false,
      refetch: vi.fn(),
    } as never);
    render(<MyPageScreen section="coupons" />);

    const couponTabs = screen.getByRole('group', { name: '쿠폰 상태' });
    expect(
      within(couponTabs).getByRole('button', { name: /사용 완료 · 만료0/ }),
    ).toBeInTheDocument();
    fireEvent.click(within(couponTabs).getByRole('button', { name: /사용 중지1/ }));
    expect(screen.getByText('중지된 쿠폰')).toBeInTheDocument();
    expect(screen.getAllByText('사용 중지')).toHaveLength(2);
  });

  it('discards a claim refund account verification response after account input changes', async () => {
    let resolveVerification: ((valid: boolean) => void) | undefined;
    apiMocks.verifyRefundAccount.mockReturnValue(
      new Promise<boolean>((resolve) => {
        resolveVerification = resolve;
      }),
    );
    const payableOrder = {
      ...order,
      status: 'paid' as const,
      claimCancelEligible: true,
      refundAccountRequired: true,
    };
    vi.mocked(useMyPageData).mockReturnValue({
      data: { ...myPageData, orders: [payableOrder] },
      isPending: false,
      isError: false,
      refetch: vi.fn(),
    } as never);
    render(
      <MyPageScreen section="claim-new" itemId={payableOrder.id} preferredClaimType="cancel" />,
    );
    await screen.findByRole('combobox', { name: '환불 은행' });
    fireEvent.change(screen.getByRole('textbox', { name: '환불 계좌번호' }), {
      target: { value: '12345678' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: '예금주' }), {
      target: { value: '목 회원' },
    });
    fireEvent.click(screen.getByRole('button', { name: '계좌 확인' }));
    await waitFor(() =>
      expect(apiMocks.verifyRefundAccount).toHaveBeenCalledWith(payableOrder.id, {
        bankCode: '88',
        accountNumber: '12345678',
        holderName: '목 회원',
      }),
    );
    fireEvent.change(screen.getByRole('textbox', { name: '환불 계좌번호' }), {
      target: { value: '87654321' },
    });
    resolveVerification?.(true);

    expect(await screen.findByRole('alert')).toHaveTextContent('입력 정보가 바뀌었습니다');
    expect(screen.queryByText('환불 계좌를 확인했습니다.')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '신청하기' })).toBeDisabled();
  });

  it('limits orders by claim type and clears an order that is no longer eligible', () => {
    const claimOrders: Order[] = [
      ...(['paymentPending', 'paid', 'preparing'] as const).map((status) => ({
        ...order,
        id: `order-${status}`,
        orderNumber: `ORD-${status}`,
        status,
        claimReturnEligible: false,
        claimCancelEligible: true,
      })),
      ...(['shipping', 'delivered'] as const).map((status) => ({
        ...order,
        id: `order-${status}`,
        orderNumber: `ORD-${status}`,
        status,
        claimReturnEligible: true,
        claimCancelEligible: false,
      })),
    ];
    const shippingOrder = claimOrders.find((candidate) => candidate.status === 'shipping');
    if (!shippingOrder) throw new Error('배송 중 주문 fixture가 필요합니다.');
    vi.mocked(useMyPageData).mockReturnValue({
      data: { ...myPageData, orders: claimOrders },
      isPending: false,
      isError: false,
      refetch: vi.fn(),
    } as never);

    render(<MyPageScreen section="claim-new" itemId={shippingOrder.id} />);

    const orderSelect = screen.getByRole('combobox', { name: '주문 선택' });
    expect(within(orderSelect).getByRole('option', { name: /ORD-shipping/ })).toBeInTheDocument();
    expect(within(orderSelect).getByRole('option', { name: /ORD-delivered/ })).toBeInTheDocument();
    expect(
      within(orderSelect).queryByRole('option', { name: /ORD-paymentPending/ }),
    ).not.toBeInTheDocument();
    expect(within(orderSelect).queryByRole('option', { name: /ORD-paid/ })).not.toBeInTheDocument();
    expect(
      within(orderSelect).queryByRole('option', { name: /ORD-preparing/ }),
    ).not.toBeInTheDocument();

    fireEvent.click(
      within(screen.getByRole('group', { name: '신청 종류' })).getByRole('button', {
        name: '취소',
      }),
    );

    expect(orderSelect).toHaveValue('');
    expect(
      within(orderSelect).getByRole('option', { name: /ORD-paymentPending/ }),
    ).toBeInTheDocument();
    expect(within(orderSelect).getByRole('option', { name: /ORD-paid/ })).toBeInTheDocument();
    expect(within(orderSelect).getByRole('option', { name: /ORD-preparing/ })).toBeInTheDocument();
    expect(
      within(orderSelect).queryByRole('option', { name: /ORD-shipping/ }),
    ).not.toBeInTheDocument();
    expect(
      within(orderSelect).queryByRole('option', { name: /ORD-delivered/ }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(
      '취소 신청은 입금대기·결제완료·배송준비 주문',
    );
  });

  it('shows one eligibility notice when changing type leaves no valid orders', () => {
    const shippingOrder = { ...order, status: 'shipping' as const };
    vi.mocked(useMyPageData).mockReturnValue({
      data: { ...myPageData, orders: [shippingOrder] },
      isPending: false,
      isError: false,
      refetch: vi.fn(),
    } as never);
    render(<MyPageScreen section="claim-new" itemId={shippingOrder.id} />);

    fireEvent.click(
      within(screen.getByRole('group', { name: '신청 종류' })).getByRole('button', {
        name: '취소',
      }),
    );

    expect(screen.getAllByRole('status')).toHaveLength(1);
    expect(screen.getByRole('status')).toHaveTextContent('현재 신청 가능한 주문이 없습니다.');
    expect(screen.getByRole('combobox', { name: '주문 선택' })).toHaveValue('');
  });
});

describe('MyPageScreen address form validation', () => {
  it('requires address selection and keeps address fields read-only', () => {
    renderMyPageSection('addresses');
    const addressLabel = screen.getAllByText(address.label)[0];
    if (!addressLabel) throw new Error('배송지 이름을 찾지 못했습니다.');
    const addressRow = addressLabel.closest('li');
    if (!addressRow) throw new Error('배송지 행을 찾지 못했습니다.');
    fireEvent.click(within(addressRow).getByRole('button', { name: '수정' }));
    const dialog = screen.getByRole('dialog', { name: '배송지 수정' });

    const postalCodeField = within(dialog).getByRole('textbox', { name: '우편번호' });
    const addressField = within(dialog).getByRole('textbox', { name: '주소' });
    expect(postalCodeField).toHaveAttribute('readonly');
    expect(addressField).toHaveAttribute('readonly');
    expect(postalCodeField).toHaveClass('bg-surface', 'text-text-2');
    expect(addressField).toHaveClass('bg-surface', 'text-text-2');
    expect(within(dialog).getByRole('button', { name: '주소 검색' })).toBeEnabled();
    expect(within(dialog).getByRole('textbox', { name: '상세 주소' })).not.toHaveAttribute(
      'readonly',
    );
    fireEvent.change(postalCodeField, { target: { value: '1234' } });
    fireEvent.click(within(dialog).getByRole('button', { name: '저장' }));

    expect(postalCodeField).toHaveValue(address.postalCode);
    expect(apiMocks.updateAddress).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: '배송지 수정' })).toBeInTheDocument();
  });

  it('uses the Kakao-selected address and preserves existing values when search is canceled', async () => {
    class MockPostcode {
      constructor(options: typeof postcodeMock.options) {
        postcodeMock.options = options;
      }
      embed() {}
    }
    Object.defineProperty(window, 'kakao', {
      configurable: true,
      value: { Postcode: MockPostcode },
    });
    const originalRaf = window.requestAnimationFrame;
    window.requestAnimationFrame = (callback) => window.setTimeout(callback, 0);

    renderMyPageSection('addresses');
    const addressLabel = screen.getAllByText(address.label)[0];
    if (!addressLabel) throw new Error('배송지 이름을 찾지 못했습니다.');
    const addressRow = addressLabel.closest('li');
    if (!addressRow) throw new Error('배송지 행을 찾지 못했습니다.');
    fireEvent.click(within(addressRow).getByRole('button', { name: '수정' }));
    const dialog = screen.getByRole('dialog', { name: '배송지 수정' });
    expect(within(dialog).getByRole('textbox', { name: '주소' })).toHaveValue('서울시');
    fireEvent.click(within(dialog).getByRole('button', { name: '주소 검색' }));
    await waitFor(() => expect(postcodeMock.options).not.toBeNull());
    const canceledPostcodeOptions = postcodeMock.options as unknown as PostcodeMockOptions;
    act(() => canceledPostcodeOptions.onclose());
    expect(within(dialog).getByRole('textbox', { name: '주소' })).toHaveValue('서울시');
    expect(within(dialog).getByRole('textbox', { name: '우편번호' })).toHaveValue('00000');

    postcodeMock.options = null;
    fireEvent.click(within(dialog).getByRole('button', { name: '주소 검색' }));
    await waitFor(() => expect(postcodeMock.options).not.toBeNull());
    const completedPostcodeOptions = postcodeMock.options as unknown as PostcodeMockOptions;
    act(() =>
      completedPostcodeOptions.oncomplete({
        zonecode: '04524',
        userSelectedType: 'R',
        roadAddress: '서울특별시 중구 테스트로 1',
        jibunAddress: '서울특별시 중구 테스트동 1',
      }),
    );
    expect(within(dialog).getByRole('textbox', { name: '주소' })).toHaveValue(
      '서울특별시 중구 테스트로 1',
    );
    expect(within(dialog).getByRole('textbox', { name: '우편번호' })).toHaveValue('04524');
    expect(within(dialog).getByRole('textbox', { name: '상세 주소' })).toHaveValue('');

    fireEvent.change(within(dialog).getByRole('textbox', { name: '휴대폰 번호' }), {
      target: { value: '01012345678' },
    });
    expect(within(dialog).getByRole('textbox', { name: '휴대폰 번호' })).toHaveValue(
      '010-1234-5678',
    );
    window.requestAnimationFrame = originalRaf;
  });
});

describe('MyPageScreen profile edit route', () => {
  it('shows the login prompt on the edit route for a signed-out visitor', () => {
    vi.mocked(useMemberSession).mockReturnValue({
      member: null,
      status: 'ready',
      refreshMember: async () => null,
      setMember: vi.fn(),
      clearMember: async () => undefined,
    });
    renderMyPageSection('profile-edit');

    expect(routerMock.replace).not.toHaveBeenCalled();
    expect(
      screen
        .getAllByRole('link', { name: '로그인' })
        .some((loginLink) => loginLink.getAttribute('href') === '/login?redirect=%2Fmypage'),
    ).toBe(true);
  });

  it('opens the editable profile form directly on the edit route without redirecting', () => {
    renderMyPageSection('profile-edit');

    expect(routerMock.replace).not.toHaveBeenCalled();
    expect(screen.queryByText('프로필 수정 기능 준비 중')).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: '이름' })).toHaveValue('목 회원');
    expect(screen.getByRole('button', { name: '저장' })).toBeEnabled();
  });

  it('shows the same editable form on the profile route', () => {
    renderMyPageSection('profile');

    expect(screen.getByRole('textbox', { name: '이름' })).toHaveValue('목 회원');
    expect(screen.queryByRole('button', { name: '프로필 수정' })).not.toBeInTheDocument();
  });

  it('separates profile sections and keeps withdrawal as a red outlined action', () => {
    renderMyPageSection('profile-edit');

    expect(document.querySelector('.max-w-960.flex.flex-col.gap-40')).toBeInTheDocument();
    expect(
      screen.queryByText('저장 버튼은 이름 변경 사항에만 적용됩니다.'),
    ).not.toBeInTheDocument();
    const withdrawalButton = screen.getByRole('button', { name: '회원 탈퇴' });
    expect(withdrawalButton).toHaveClass('border', 'border-danger', '!text-danger');
    const accountSection = screen.getByRole('heading', { name: '계정 관리' }).closest('section');
    expect(accountSection).toHaveClass('mt-24');
    expect(accountSection).not.toHaveClass('border-danger-tint', 'bg-danger-tint');

    fireEvent.click(withdrawalButton);
    expect(routerMock.push).toHaveBeenCalledWith('/mypage/withdrawal');
  });

  it('rejects a blank name and a name over 50 characters without calling the API', async () => {
    renderMyPageSection('profile-edit');
    const nameInput = screen.getByRole('textbox', { name: '이름' });

    fireEvent.change(nameInput, { target: { value: '   ' } });
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    expect(await screen.findByText('이름을 입력해 주세요.')).toBeInTheDocument();

    fireEvent.change(nameInput, { target: { value: 'a'.repeat(51) } });
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    expect(await screen.findByText('이름은 50자 이하로 입력해 주세요.')).toBeInTheDocument();
    expect(apiMocks.updateCurrentProfile).not.toHaveBeenCalled();
  });

  it('cancel restores the last saved name, not the value from before the edit', async () => {
    renderMyPageSection('profile-edit');
    const nameInput = screen.getByRole('textbox', { name: '이름' });

    fireEvent.change(nameInput, { target: { value: '저장된 이름' } });
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    await waitFor(() =>
      expect(apiMocks.updateCurrentProfile).toHaveBeenCalledWith({ name: '저장된 이름' }),
    );
    fireEvent.change(nameInput, { target: { value: '임시 입력' } });
    fireEvent.click(screen.getByRole('button', { name: '취소' }));

    expect(screen.getByRole('textbox', { name: '이름' })).toHaveValue('저장된 이름');
  });

  it('saves the trimmed name only through the profile update', async () => {
    renderMyPageSection('profile-edit');

    fireEvent.change(screen.getByRole('textbox', { name: '이름' }), {
      target: { value: '  새 이름  ' },
    });
    fireEvent.click(screen.getByRole('button', { name: '저장' }));

    await waitFor(() =>
      expect(apiMocks.updateCurrentProfile).toHaveBeenCalledWith({ name: '새 이름' }),
    );
    expect(await screen.findByRole('status')).toHaveTextContent('회원 정보를 서버에 저장했습니다.');
  });
});
