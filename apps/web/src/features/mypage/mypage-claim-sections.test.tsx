import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ApiError } from '@eum/api/errors';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Address, Order } from '@eum/api/types';
import { ClaimFormView } from './mypage-claim-sections';

const apiMocks = vi.hoisted(() => ({
  uploadImage: vi.fn(),
  submitBuyer: vi.fn(),
  membersUploadAvailable: true,
}));
const routerMock = vi.hoisted(() => ({ push: vi.fn() }));

vi.mock('@/lib/shop-api', () => ({
  getShopApi: async () => ({
    members: apiMocks.membersUploadAvailable ? { uploadImage: apiMocks.uploadImage } : {},
    claims: { submitBuyer: apiMocks.submitBuyer },
    orders: {},
  }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => routerMock }));
vi.mock('next/image', () => ({ default: () => null }));

const address: Address = {
  id: 'address-1',
  label: '기본 배송지',
  recipientName: '회원',
  phone: '010-0000-0000',
  postalCode: '00000',
  address1: '서울시',
  address2: '마포구',
  isDefault: true,
};

const order: Order = {
  id: 'order-1',
  orderNumber: 'ORD-001',
  orderedAt: '2026-12-01T00:00:00+09:00',
  status: 'delivered',
  claimReturnEligible: true,
  memberId: 'member-1',
  lines: [
    {
      productId: 'product-1',
      orderItemId: '11',
      productName: '안전화',
      unitPrice: 12000,
      quantity: 1,
    },
  ],
  productTotal: 12000,
  shippingFee: 0,
  discountTotal: 0,
  pointUsed: 0,
  paymentTotal: 12000,
  shippingAddress: address,
};

function renderForm(claimOrder = order, preferredClaimType?: 'cancel' | 'return' | 'exchange') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <ClaimFormView
        orders={[claimOrder]}
        addresses={[address]}
        memberId="member-1"
        preferredClaimType={preferredClaimType}
      />
    </QueryClientProvider>,
  );
}

function prepareClaim() {
  fireEvent.click(screen.getByRole('checkbox', { name: '안전화 주문 품목 1 선택' }));
  fireEvent.click(screen.getByRole('radio', { name: '상품 불량·파손' }));
  fireEvent.change(screen.getByPlaceholderText('상세 사유를 입력해 주세요.'), {
    target: { value: '상품에 손상이 있습니다.' },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  apiMocks.membersUploadAvailable = true;
  apiMocks.uploadImage.mockResolvedValue({
    fileKey: 'uploaded-key',
    url: 'https://cdn.example.test/photo.jpg',
  });
  apiMocks.submitBuyer.mockResolvedValue({ id: 'claim-1' });
  Object.defineProperty(URL, 'createObjectURL', {
    configurable: true,
    value: vi.fn(() => 'blob:test-photo'),
  });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
});

describe('구매자 반품·교환 사진 첨부', () => {
  it('같은 상품의 다른 주문 품목 중 선택한 품목 ID만 신청에 전달합니다', async () => {
    renderForm({
      ...order,
      lines: [
        {
          orderItemId: '11',
          skuId: '101',
          productName: '안전화',
          optionLabel: '중형',
          unitPrice: 12000,
          quantity: 1,
        },
        {
          orderItemId: '12',
          skuId: '102',
          productName: '안전화',
          optionLabel: '대형',
          unitPrice: 15000,
          quantity: 2,
        },
      ],
    });
    expect(
      screen.getByRole('checkbox', { name: '안전화 옵션 중형 주문 품목 1 선택' }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: '안전화 옵션 대형 주문 품목 2 선택' }));
    expect(
      screen.getByRole('button', { name: '안전화 옵션 대형 주문 품목 2 수량 감소' }),
    ).toBeEnabled();
    expect(
      screen.getByRole('button', { name: '안전화 옵션 대형 주문 품목 2 수량 증가' }),
    ).toBeDisabled();
    fireEvent.click(screen.getByRole('radio', { name: '상품 불량·파손' }));
    fireEvent.change(screen.getByPlaceholderText('상세 사유를 입력해 주세요.'), {
      target: { value: '상품에 손상이 있습니다.' },
    });
    fireEvent.click(screen.getByRole('button', { name: '신청하기' }));
    await waitFor(() => expect(apiMocks.submitBuyer).toHaveBeenCalledOnce());
    expect(apiMocks.submitBuyer.mock.calls[0]?.[1].items).toEqual([
      { orderItemId: '12', skuId: '102', quantity: 2 },
    ]);
  });

  it('파일 선택 업로드 후 신청에 fileKey를 전달합니다', async () => {
    renderForm();
    prepareClaim();
    const photo = new File(['photo'], 'damage.jpg', { type: 'image/jpeg' });
    fireEvent.change(screen.getByLabelText('사진 파일 선택'), { target: { files: [photo] } });

    await waitFor(() => expect(apiMocks.uploadImage).toHaveBeenCalledWith(photo));
    fireEvent.click(screen.getByRole('button', { name: '신청하기' }));

    await waitFor(() =>
      expect(apiMocks.submitBuyer).toHaveBeenCalledWith(
        'order-1',
        expect.objectContaining({
          attachments: [
            {
              fileName: 'damage.jpg',
              mimeType: 'image/jpeg',
              sizeBytes: 5,
              fileKey: 'uploaded-key',
            },
          ],
        }),
        undefined,
      ),
    );
  });

  it('드롭으로 받은 파일도 같은 업로드 API를 사용합니다', async () => {
    renderForm();
    const photo = new File(['photo'], 'dropped.webp', { type: 'image/webp' });
    const dropTarget = screen.getByText(
      '사진을 여기에 끌어 놓거나 파일을 선택해 주세요.',
    ).parentElement;
    if (!dropTarget) throw new Error('사진 드롭 영역을 찾지 못했습니다.');
    fireEvent.drop(dropTarget, { dataTransfer: { files: [photo] } });

    await waitFor(() => expect(apiMocks.uploadImage).toHaveBeenCalledWith(photo));
    expect(await screen.findByText('dropped.webp')).toBeInTheDocument();
  });

  it('업로드 실패를 표시하고 같은 파일을 다시 업로드할 수 있습니다', async () => {
    apiMocks.uploadImage.mockRejectedValueOnce(new Error('network')).mockResolvedValueOnce({
      fileKey: 'retried-key',
      url: 'https://cdn.example.test/photo.jpg',
    });
    renderForm();
    const photo = new File(['photo'], 'damage.jpg', { type: 'image/jpeg' });
    fireEvent.change(screen.getByLabelText('사진 파일 선택'), { target: { files: [photo] } });

    expect(await screen.findByText('업로드 실패')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '신청하기' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: '다시 업로드' }));
    await waitFor(() => expect(apiMocks.uploadImage).toHaveBeenCalledTimes(2));
    expect(await screen.findByText('0.0 KB')).toBeInTheDocument();
  });

  it('업로드 API가 없으면 첨부 기능을 사용할 수 없다고 알립니다', async () => {
    apiMocks.membersUploadAvailable = false;
    renderForm();
    fireEvent.change(screen.getByLabelText('사진 파일 선택'), {
      target: { files: [new File(['photo'], 'damage.jpg', { type: 'image/jpeg' })] },
    });

    expect(await screen.findByText('사진 첨부 기능을 사용할 수 없습니다.')).toBeInTheDocument();
    expect(apiMocks.uploadImage).not.toHaveBeenCalled();
  });

  it('신청 실패 후에도 업로드된 fileKey를 유지해 재신청합니다', async () => {
    apiMocks.submitBuyer.mockRejectedValueOnce(
      new ApiError('VALIDATION', '신청을 접수하지 못했습니다.', { status: 400 }),
    );
    renderForm();
    prepareClaim();
    fireEvent.change(screen.getByLabelText('사진 파일 선택'), {
      target: { files: [new File(['photo'], 'damage.jpg', { type: 'image/jpeg' })] },
    });
    await waitFor(() => expect(apiMocks.uploadImage).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('button', { name: '신청하기' }));
    await screen.findByText('신청을 접수하지 못했습니다. 신청 내역에서 접수 여부를 확인해 주세요.');
    fireEvent.click(screen.getByRole('button', { name: '신청하기' }));

    await waitFor(() => expect(apiMocks.submitBuyer).toHaveBeenCalledTimes(2));
    expect(apiMocks.submitBuyer.mock.calls[1]?.[1]).toMatchObject({
      attachments: [{ fileKey: 'uploaded-key' }],
    });
    expect(apiMocks.uploadImage).toHaveBeenCalledTimes(1);
  });

  it('최대 5장을 초과하면 추가 업로드를 막습니다', async () => {
    renderForm();
    const photos = Array.from(
      { length: 6 },
      (_, index) => new File(['photo'], `photo-${index}.jpg`, { type: 'image/jpeg' }),
    );
    fireEvent.change(screen.getByLabelText('사진 파일 선택'), { target: { files: photos } });

    await waitFor(() => expect(apiMocks.uploadImage).toHaveBeenCalledTimes(5));
    expect(await screen.findByRole('alert')).toHaveTextContent('최대 5장');
    expect(screen.getByLabelText('사진 파일 선택')).toBeDisabled();
  });

  it('업로드가 끝날 때까지 첨부를 제거할 수 없습니다', async () => {
    let resolveUpload: ((value: { fileKey: string; url: string }) => void) | undefined;
    apiMocks.uploadImage.mockImplementationOnce(
      () => new Promise((resolve) => (resolveUpload = resolve)),
    );
    renderForm();
    const photo = new File(['photo'], 'replace.jpg', { type: 'image/jpeg' });
    fireEvent.change(screen.getByLabelText('사진 파일 선택'), { target: { files: [photo] } });
    const removeButton = screen.getByRole('button', { name: 'replace.jpg 첨부 제거' });
    expect(removeButton).toBeDisabled();
    await waitFor(() => expect(apiMocks.uploadImage).toHaveBeenCalledTimes(1));
    resolveUpload?.({ fileKey: 'late-key', url: 'https://cdn.example.test/photo.jpg' });

    await waitFor(() => expect(removeButton).toBeEnabled());
    fireEvent.click(removeButton);
    expect(screen.queryByText('replace.jpg')).not.toBeInTheDocument();
  });

  it('취소 신청에는 사진 첨부를 표시하지 않습니다', () => {
    const cancelOrder = {
      ...order,
      status: 'paid' as const,
      claimReturnEligible: false,
      claimCancelEligible: true,
    };
    renderForm(cancelOrder, 'cancel');

    expect(screen.queryByRole('heading', { name: '사진 첨부' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('사진 파일 선택')).not.toBeInTheDocument();
  });
});
