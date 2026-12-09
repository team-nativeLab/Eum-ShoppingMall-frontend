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
      legalDocuments: {
        adminList: async () => [],
        adminListVersions: async () => [],
        saveAdmin: vi.fn(async (input) => input),
      },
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
    expect(screen.getByText(/고객 답변과 내부 메모를 서버에 저장합니다/)).toBeInTheDocument();
    expect(screen.getByText(/상품: 안전모 · 옵션: 대형 · 수량: 2/)).toBeInTheDocument();
    await user.type(screen.getByLabelText('고객 공개 답변'), '내일 출고 예정입니다.');
    await user.type(screen.getByLabelText('내부 메모'), '창고 확인 완료');
    await user.click(screen.getByRole('button', { name: '답변 저장' }));
    expect(mocks.updateInquiry).toHaveBeenCalledWith(
      'inq-test',
      expect.objectContaining({
        answer: '내일 출고 예정입니다.',
        adminMemo: '창고 확인 완료',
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

describe('리뷰 신고 관리 화면', () => {
  const adminListPage = vi.fn();
  const adminUpdate = vi.fn();
  const sampleReport = {
    id: 'rep-1',
    reviewId: 'r-1',
    productId: 'p-1',
    productName: '안전모',
    reviewAuthorId: 'mem-1',
    reviewContent: '상대를 비방하는 내용의 리뷰입니다.',
    reviewVisible: true,
    reviewDeleted: false,
    reporterId: 'mem-2',
    reporterName: '신고 회원',
    reason: 'ABUSE',
    detail: '욕설이 포함되어 있습니다.',
    status: 'RECEIVED',
    adminMemo: null,
    createdAt: '2026-10-18T09:00:00Z',
    handledAt: null,
    handledBy: null,
  } as const;

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getShopApi.mockResolvedValue({
      reviewReports: { adminListPage, adminUpdate },
    });
  });

  async function openReportTab(user: ReturnType<typeof userEvent.setup>) {
    renderPage(<AdminReviewsPage />);
    const viewGroup = screen.getByRole('group', { name: '리뷰 관리 화면' });
    await user.click(within(viewGroup).getByRole('button', { name: '리뷰 신고' }));
  }

  it('신고 목록의 사유·상품·대상 리뷰 내용을 렌더링한다', async () => {
    const user = userEvent.setup();
    adminListPage.mockResolvedValue(asPage([sampleReport]));
    await openReportTab(user);

    expect(await screen.findByRole('button', { name: /욕설·비방 · 안전모/ })).toBeInTheDocument();
    const detail = screen.getByRole('region', { name: '리뷰 신고 상세' });
    expect(within(detail).getByText('욕설이 포함되어 있습니다.', { exact: false })).toBeVisible();
    expect(within(detail).getByText('상대를 비방하는 내용의 리뷰입니다.')).toBeVisible();
    expect(adminListPage).toHaveBeenCalledWith(
      expect.objectContaining({ page: 1, pageSize: 20 }),
      expect.anything(),
    );
  });

  it('신고가 없으면 빈 상태와 선택 안내를 보여 준다', async () => {
    const user = userEvent.setup();
    adminListPage.mockResolvedValue(asPage([]));
    await openReportTab(user);

    expect(await screen.findByText('리뷰 신고가 없습니다')).toBeVisible();
    expect(screen.getByText('신고를 선택해 주세요')).toBeVisible();
  });

  it('처리 상태와 관리자 메모만 바꿔 저장 함수를 호출한다', async () => {
    const user = userEvent.setup();
    adminListPage.mockResolvedValue(asPage([sampleReport]));
    adminUpdate.mockResolvedValue({ ...sampleReport, status: 'RESOLVED' });
    await openReportTab(user);
    await screen.findByRole('button', { name: /욕설·비방 · 안전모/ });

    const saveButton = screen.getByRole('button', { name: '신고 처리 저장' });
    expect(saveButton).toBeDisabled();
    await user.selectOptions(
      screen.getByRole('combobox', { name: '신고 처리 상태 변경' }),
      'RESOLVED',
    );
    await user.type(screen.getByLabelText('관리자 메모'), '확인 완료');
    await user.click(saveButton);

    expect(adminUpdate).toHaveBeenCalledWith('rep-1', {
      status: 'RESOLVED',
      adminMemo: '확인 완료',
    });
  });

  it('목록 조회가 실패하면 오류 상태를 보여 주고 다시 시도할 수 있다', async () => {
    const user = userEvent.setup();
    adminListPage
      .mockRejectedValueOnce(new Error('network down'))
      .mockResolvedValue(asPage([sampleReport]));
    await openReportTab(user);

    expect(await screen.findByRole('alert')).toBeVisible();
    await user.click(within(screen.getByRole('alert')).getByRole('button', { name: /다시/ }));
    expect(await screen.findByRole('button', { name: /욕설·비방 · 안전모/ })).toBeInTheDocument();
  });
});
