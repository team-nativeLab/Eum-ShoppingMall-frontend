import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AdminLegalDocument } from '@eum/api/types';
import type { AdminFaqInput } from '@eum/api/shop-api';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminInquiriesPage } from './AdminInquiriesPage';
import { AdminProductQuestionsPage } from './AdminProductQuestionsPage';
import { AdminReviewsPage } from './AdminReviewsPage';
import { AdminCompanyPoliciesPage } from './AdminCompanyPoliciesPage';
import { AdminFaqsPage } from './AdminSupportContentPage';

const mocks = vi.hoisted(() => ({
  getShopApi: vi.fn(),
  updateInquiry: vi.fn(),
  updateQuestion: vi.fn(),
  updateReview: vi.fn(),
}));
vi.mock('@/lib/shop-api', () => ({ getShopApi: mocks.getShopApi }));

function renderPage(page: React.ReactNode) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={queryClient}>{page}</QueryClientProvider>);
}

function asPage<TItem>(items: TItem[]) {
  return { items, page: 1, pageSize: 20, totalCount: items.length };
}

describe('고객지원 운영 화면', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getShopApi.mockResolvedValue({
      inquiries: {
        adminList: async () => [
          {
            id: 'inq-test',
            memberId: 'mem-test',
            title: '상품 문의 · 안전모',
            body: '상품: 안전모 · 옵션: 대형 · 수량: 2\n가격 안내를 부탁드립니다.',
            status: 'waiting',
            createdAt: '2026-10-18T09:00:00Z',
            answer: null,
            attachments: [],
            adminMemo: '',
            statusHistory: [
              { status: 'waiting', occurredAt: '2026-10-18T09:00:00Z', note: '문의 접수' },
            ],
          },
        ],
        adminListPage: async () =>
          asPage([
            {
              id: 'inq-test',
              memberId: 'mem-test',
              title: '상품 문의 · 안전모',
              status: 'waiting',
              createdAt: '2026-10-18T09:00:00Z',
            },
          ]),
        adminGetById: async () => ({
          id: 'inq-test',
          memberId: 'mem-test',
          inquiryType: 'ORDER',
          title: '상품 문의 · 안전모',
          body: '상품: 안전모 · 옵션: 대형 · 수량: 2\n가격 안내를 부탁드립니다.',
          status: 'waiting',
          createdAt: '2026-10-18T09:00:00Z',
          answer: null,
          adminMemo: '',
          statusHistory: [],
        }),
        updateAdmin: mocks.updateInquiry.mockResolvedValue(undefined),
      },
      products: {
        adminList: async () => [{ id: 'p-1', name: '안전모' }],
        adminListReviewsPage: async () =>
          asPage([
            {
              id: 'r-1',
              productId: 'p-1',
              productName: '안전모',
              authorName: '김*수',
              rating: 5,
              content: '잘 받았습니다.',
              optionLabel: null,
              createdAt: '2026-10-18T09:00:00Z',
              isVisible: true,
              adminReply: '',
              adminMemo: '',
            },
          ]),
        adminListReviews: async () => [
          {
            id: 'r-1',
            productId: 'p-1',
            authorName: '김*수',
            rating: 5,
            content: '잘 받았습니다.',
            optionLabel: null,
            createdAt: '2026-10-18T09:00:00Z',
            isVisible: true,
            adminReply: '',
            adminMemo: '',
          },
        ],
        updateReviewAdmin: mocks.updateReview.mockResolvedValue(undefined),
        adminListQuestionsPage: async () =>
          asPage([
            {
              id: 'q-1',
              productId: 'p-1',
              productName: '안전모',
              authorName: '이*영',
              title: '사이즈 문의',
              body: '58cm에 맞나요?',
              isPrivate: false,
              status: 'waiting',
              createdAt: '2026-10-18T09:00:00Z',
              answer: null,
              adminMemo: '',
              statusHistory: [],
            },
          ]),
        adminGetQuestionById: async () => ({
          id: 'q-1',
          productId: 'p-1',
          productName: '안전모',
          authorName: '이*영',
          title: '사이즈 문의',
          body: '58cm에 맞나요?',
          isPrivate: false,
          status: 'waiting',
          createdAt: '2026-10-18T09:00:00Z',
          answer: null,
          adminMemo: '',
          statusHistory: [],
        }),
        adminListQuestions: async () => [
          {
            id: 'q-1',
            productId: 'p-1',
            authorName: '이*영',
            title: '사이즈 문의',
            body: '58cm에 맞나요?',
            isPrivate: false,
            status: 'waiting',
            createdAt: '2026-10-18T09:00:00Z',
            answer: null,
            adminMemo: '',
            statusHistory: [
              { status: 'waiting', occurredAt: '2026-10-18T09:00:00Z', note: '문의 접수' },
            ],
          },
        ],
        updateQuestionAdmin: mocks.updateQuestion.mockResolvedValue(undefined),
      },
      company: {
        getAdminInfo: async () => ({
          companyName: '안전맛집',
          representative: '대표',
          businessRegistrationNumber: '000-00-00000',
          mailOrderSalesNumber: '',
          address: '서울',
          email: 'info@example.com',
          privacyOfficer: '담당자',
          customerCenterPhone: '02-000-0000',
          customerCenterTel: '0200000000',
          customerCenterHours: '평일 9-18시',
        }),
        saveAdminInfo: vi.fn(async (input) => input),
      },
      legalDocuments: { adminList: async () => [], saveAdmin: vi.fn(async (input) => input) },
      faqs: {
        adminList: async () => [],
        saveAdmin: vi.fn(async (input) => input),
        deleteAdmin: vi.fn(),
      },
    });
  });

  it('가격 미표시 상품 문의를 확인하고 공개답변과 내부 메모를 저장한다', async () => {
    const user = userEvent.setup();
    renderPage(<AdminInquiriesPage />);
    await screen.findByRole('heading', { name: '상품 문의 · 안전모' });
    expect(
      screen.getByText(/현재 브라우저의 localStorage 목 저장소에 보관되므로/),
    ).toBeInTheDocument();
    expect(screen.getByText(/실제 개인정보나 민감정보 대신 테스트 데이터만/)).toBeInTheDocument();
    expect(screen.getByText(/저장 데이터는 자동 만료되지 않으며/)).toBeInTheDocument();
    expect(screen.getByText(/브라우저 사이트 데이터를 삭제해야 정리됩니다/)).toBeInTheDocument();
    expect(screen.getByText(/상품: 안전모 · 옵션: 대형 · 수량: 2/)).toBeInTheDocument();
    await user.type(screen.getByLabelText('고객 공개 답변'), '내일 출고 예정입니다.');
    await user.type(screen.getByLabelText('내부 메모'), '창고 확인 완료');
    await user.selectOptions(screen.getByLabelText('처리 상태'), 'answered');
    await user.click(screen.getByRole('button', { name: '답변 저장' }));
    expect(mocks.updateInquiry).toHaveBeenCalledWith(
      'inq-test',
      expect.objectContaining({
        answer: '내일 출고 예정입니다.',
        adminMemo: '창고 확인 완료',
        status: 'answered',
      }),
    );
  });

  it('상품 문의 답변을 공개 필드와 내부 메모에 나누어 저장한다', async () => {
    const user = userEvent.setup();
    renderPage(<AdminProductQuestionsPage />);
    await screen.findByRole('heading', { name: '안전모' });
    await user.type(screen.getByLabelText('고객 공개 답변'), '착용 가능합니다.');
    await user.type(screen.getByLabelText('내부 메모'), '제품팀 확인 완료');
    await user.click(screen.getByRole('button', { name: '답변 저장' }));
    expect(mocks.updateQuestion).toHaveBeenCalledWith(
      'q-1',
      expect.objectContaining({
        answer: '착용 가능합니다.',
        adminMemo: '제품팀 확인 완료',
        status: 'answered',
      }),
    );
  });

  it('리뷰 공개 여부·답변·내부 메모를 저장한다', async () => {
    const user = userEvent.setup();
    renderPage(<AdminReviewsPage />);
    await screen.findByRole('heading', { name: '안전모' });
    await user.type(screen.getByLabelText('고객 공개 답변'), '리뷰 감사합니다.');
    await user.type(screen.getByLabelText('내부 메모'), '추가 조치 없음');
    await user.click(screen.getByRole('button', { name: '변경 저장' }));
    expect(mocks.updateReview).toHaveBeenCalledWith(
      'r-1',
      expect.objectContaining({
        adminReply: '리뷰 감사합니다.',
        adminMemo: '추가 조치 없음',
        isVisible: true,
      }),
    );
  });

  it('회사·정책 Admin에서 시행일·버전·공개 상태를 포함해 문서를 저장한다', async () => {
    const user = userEvent.setup();
    const saveLegal = vi.fn(async (input: AdminLegalDocument) => input);
    const shopApi = await mocks.getShopApi();
    shopApi.legalDocuments.saveAdmin = saveLegal;
    mocks.getShopApi.mockResolvedValue(shopApi);
    renderPage(<AdminCompanyPoliciesPage />);
    await screen.findByRole('heading', { name: '회사·정책 정보' });
    await user.clear(screen.getByLabelText('버전'));
    await user.type(screen.getByLabelText('버전'), '2.0');
    await user.type(screen.getByLabelText('시행일'), '2026-11-01');
    await user.type(screen.getByLabelText('문서 본문'), '개정 이용약관 본문');
    await user.click(screen.getByRole('checkbox', { name: 'Web에 공개' }));
    await user.click(screen.getByRole('button', { name: '정책 문서 저장' }));
    expect(saveLegal).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'terms',
        version: '2.0',
        effectiveAt: '2026-11-01',
        body: '개정 이용약관 본문',
        isPublished: true,
      }),
    );
  });

  it('전체 보기와 빈 분류·공백 분류 필터를 구분한다', async () => {
    const faqs = [
      {
        id: 'faq-empty-category',
        category: '',
        question: '빈 분류 질문',
        answer: '빈 분류 답변',
        isVisible: true,
        sortOrder: 1,
      },
      {
        id: 'faq-whitespace-category',
        category: '   ',
        question: '공백 분류 질문',
        answer: '공백 분류 답변',
        isVisible: true,
        sortOrder: 2,
      },
      {
        id: 'faq-delivery-category',
        category: '배송',
        question: '배송 분류 질문',
        answer: '배송 분류 답변',
        isVisible: true,
        sortOrder: 3,
      },
    ];
    const shopApi = await mocks.getShopApi();
    shopApi.faqs.adminList = async () => faqs;
    mocks.getShopApi.mockResolvedValue(shopApi);

    const user = userEvent.setup();
    renderPage(<AdminFaqsPage />);

    const table = await screen.findByRole('table');
    expect(within(table).getByText('빈 분류 질문')).toBeInTheDocument();
    expect(within(table).getByText('공백 분류 질문')).toBeInTheDocument();
    expect(within(table).getByText('배송 분류 질문')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '빈 분류' }));
    expect(within(table).getByText('빈 분류 질문')).toBeInTheDocument();
    expect(within(table).queryByText('공백 분류 질문')).not.toBeInTheDocument();
    expect(within(table).queryByText('배송 분류 질문')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '공백 분류' }));
    expect(within(table).getByText('공백 분류 질문')).toBeInTheDocument();
    expect(within(table).queryByText('빈 분류 질문')).not.toBeInTheDocument();
    expect(within(table).queryByText('배송 분류 질문')).not.toBeInTheDocument();
  });

  it('공백 FAQ 분류를 저장할 때 기존처럼 빈 문자열로 정리한다', async () => {
    const saveFaq = vi.fn(async (input: AdminFaqInput) => input);
    const shopApi = await mocks.getShopApi();
    shopApi.faqs.saveAdmin = saveFaq;
    mocks.getShopApi.mockResolvedValue(shopApi);

    const user = userEvent.setup();
    renderPage(<AdminFaqsPage />);
    await user.click(await screen.findByRole('button', { name: '새로 등록' }));
    await user.type(screen.getByLabelText('분류'), '   ');
    await user.type(screen.getByLabelText('질문'), '분류 확인 질문');
    await user.type(screen.getByLabelText('답변'), '분류 확인 답변');
    await user.click(screen.getByRole('button', { name: '저장' }));

    expect(saveFaq).toHaveBeenCalledWith(
      expect.objectContaining({ category: '', question: '분류 확인 질문' }),
    );
  });
});
