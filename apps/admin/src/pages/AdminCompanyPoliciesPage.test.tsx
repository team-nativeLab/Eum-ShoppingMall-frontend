import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type {
  AdminLegalDocument,
  AdminLegalDocumentVersion,
  CompanyInfo,
  LegalDocumentId,
} from '@eum/api/types';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminCompanyPoliciesPage } from './AdminCompanyPoliciesPage';

const mocks = vi.hoisted(() => ({ getShopApi: vi.fn() }));
vi.mock('@/lib/shop-api', () => ({ getShopApi: mocks.getShopApi }));

const company: CompanyInfo = {
  companyName: '이음산업건설',
  representative: '대표자',
  businessRegistrationNumber: '000-00-00000',
  mailOrderSalesNumber: '',
  address: '서울시',
  email: 'info@example.com',
  privacyOfficer: '담당자',
  customerCenterPhone: '02-000-0000',
  customerCenterTel: '0200000000',
  quoteEmail: 'quote@example.com',
  customerCenterHours: '평일 9-18시',
};

const introContent = {
  code: 'company',
  title: '회사 소개 제목',
  body: '회사 소개 본문',
  updatedAt: '2026-12-01T09:00:00+09:00',
};

function adminContentsMock() {
  return {
    get: vi.fn(async () => structuredClone(introContent)),
    save: vi.fn(async (_code: string, input: { title: string; body: string }) => ({
      ...introContent,
      ...input,
    })),
  };
}

const lockedLegal: AdminLegalDocument = {
  id: 'terms',
  title: '이용약관',
  version: '1.0',
  effectiveAt: '2026-01-01',
  body: '시행 중인 약관',
  isPublished: true,
  locked: true,
};

const unlockedLegal: AdminLegalDocument = {
  ...lockedLegal,
  version: '1.1',
  isPublished: false,
  locked: false,
};

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <AdminCompanyPoliciesPage />
    </QueryClientProvider>,
  );
}

const versionRows: AdminLegalDocumentVersion[] = [
  {
    id: 'terms-1.0',
    documentId: 'terms',
    version: '1.0',
    title: '이용약관',
    effectiveAt: '2026-01-01T00:00:00+09:00',
    body: '시행 중인 약관',
    isPublished: true,
    locked: true,
    updatedAt: '2026-01-01T00:00:00+09:00',
  },
  {
    id: 'terms-1.1',
    documentId: 'terms',
    version: '1.1',
    title: '이용약관 개정안',
    effectiveAt: '2026-12-20T00:00:00+09:00',
    body: '예정 약관',
    isPublished: false,
    locked: false,
    updatedAt: '2026-12-01T00:00:00+09:00',
  },
];

describe('회사·정책 관리', () => {
  const saveLegal = vi.fn(async (input: AdminLegalDocument) => input);
  const saveCompany = vi.fn(async (input: CompanyInfo) => input);
  const adminListVersions = vi.fn(
    async (_documentId: LegalDocumentId) => [] as AdminLegalDocumentVersion[],
  );

  beforeEach(() => {
    vi.unstubAllEnvs();
    saveLegal.mockClear();
    saveCompany.mockClear();
    adminListVersions.mockReset();
    adminListVersions.mockResolvedValue([]);
    mocks.getShopApi.mockResolvedValue({
      company: {
        getAdminInfo: vi.fn(async () => structuredClone(company)),
        saveAdminInfo: saveCompany,
      },
      adminContents: adminContentsMock(),
      legalDocuments: {
        adminList: vi.fn(async () => [structuredClone(lockedLegal)]),
        saveAdmin: saveLegal,
        adminListVersions,
      },
    });
  });

  it('잠긴 정책 문서는 읽기 전용으로 표시하고 저장 요청을 보내지 않는다', async () => {
    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByLabelText('문서 제목')).toBeDisabled();
    expect(screen.getByLabelText('버전')).toBeDisabled();
    expect(screen.getByLabelText('시행일')).toBeDisabled();
    expect(screen.getByLabelText('문서 본문')).toBeDisabled();
    expect(screen.getByRole('checkbox', { name: 'Web에 공개' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '정책 문서 저장' })).toBeDisabled();
    expect(screen.getByText(/시행 중이거나 공개된 버전이라 잠겨 있습니다/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '이용약관' }));
    expect(saveLegal).not.toHaveBeenCalled();
  });

  it('저장 응답에서 잠금으로 바뀐 문서는 즉시 편집과 저장을 막는다', async () => {
    const user = userEvent.setup();
    const savedLockedLegal = {
      ...unlockedLegal,
      title: '저장된 약관 제목',
      locked: true,
    };
    saveLegal.mockResolvedValueOnce(savedLockedLegal);
    mocks.getShopApi.mockResolvedValue({
      company: {
        getAdminInfo: vi.fn(async () => structuredClone(company)),
        saveAdminInfo: saveCompany,
      },
      adminContents: adminContentsMock(),
      legalDocuments: {
        adminList: vi.fn(async () => [structuredClone(unlockedLegal)]),
        saveAdmin: saveLegal,
        adminListVersions,
      },
    });
    renderPage();

    const titleField = await screen.findByLabelText('문서 제목');
    expect(titleField).toBeEnabled();
    await user.clear(titleField);
    await user.type(titleField, '사용자가 수정한 제목');
    await user.click(screen.getByRole('button', { name: '정책 문서 저장' }));

    await waitFor(() => expect(titleField).toBeDisabled());
    expect(saveLegal).toHaveBeenCalledWith(
      expect.objectContaining({ title: '사용자가 수정한 제목', locked: false }),
    );
    expect(titleField).toHaveValue('저장된 약관 제목');
    expect(screen.getByRole('button', { name: '정책 문서 저장' })).toBeDisabled();
    expect(
      screen.getByText(/버전 이력에서 새 버전을 등록하는 흐름은 아직 연결되지 않았습니다/),
    ).toBeInTheDocument();
  });

  it('선택형 전화 링크를 지우면 null로 보내고 견적 이메일을 보존한다', async () => {
    const user = userEvent.setup();
    vi.stubEnv('VITE_API_MODE', 'real');
    renderPage();

    await user.clear(await screen.findByLabelText('전화 링크 번호'));
    await user.click(screen.getByRole('button', { name: '회사 정보 저장' }));

    expect(saveCompany).toHaveBeenCalledWith(
      expect.objectContaining({ customerCenterTel: null, quoteEmail: 'quote@example.com' }),
    );
  });

  it('회사정보 저장 중에는 입력과 저장을 잠그고 중복 submit을 무시한다', async () => {
    const user = userEvent.setup();
    let finishSave!: () => void;
    saveCompany.mockImplementationOnce(
      () => new Promise<CompanyInfo>((resolve) => (finishSave = () => resolve(company))),
    );
    renderPage();

    const phoneField = await screen.findByLabelText('전화 링크 번호');
    await user.click(screen.getByRole('button', { name: '회사 정보 저장' }));

    const saveButton = screen.getByRole('button', { name: '저장 중…' });
    expect(phoneField).toBeDisabled();
    expect(saveButton).toBeDisabled();
    const companyForm = phoneField.closest('form');
    expect(companyForm).not.toBeNull();
    fireEvent.submit(companyForm!);
    expect(saveCompany).toHaveBeenCalledTimes(1);

    await act(async () => finishSave());
    await waitFor(() =>
      expect(screen.getByRole('button', { name: '회사 정보 저장' })).toBeEnabled(),
    );
    expect(phoneField).toBeEnabled();
  });

  it('선택한 문서 종류의 버전 이력을 읽기 전용 표로 보여 준다', async () => {
    adminListVersions.mockResolvedValue(structuredClone(versionRows));
    renderPage();

    const table = await screen.findByRole('table', { name: '이용약관 버전 목록' });
    expect(adminListVersions).toHaveBeenCalledWith('terms', expect.anything());
    expect(screen.getByRole('columnheader', { name: '버전' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: '제목' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: '시행일' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: '공개 여부' })).toBeInTheDocument();
    expect(table).toHaveTextContent('1.0');
    expect(table).toHaveTextContent('이용약관 개정안');
    expect(table).toHaveTextContent('비공개');
    expect(table).toHaveTextContent('수정 잠김');
    expect(screen.queryByRole('button', { name: /버전 (추가|생성|수정|삭제)/ })).toBeNull();
  });

  it('버전이 없으면 빈 상태를 보여 준다', async () => {
    renderPage();

    expect(await screen.findByText('등록된 버전이 없습니다')).toBeInTheDocument();
    expect(screen.queryByRole('table', { name: '이용약관 버전 목록' })).toBeNull();
  });

  it('버전 이력 조회에 실패하면 오류를 보여 주고 다시 불러올 수 있다', async () => {
    const user = userEvent.setup();
    adminListVersions.mockRejectedValueOnce(new Error('network'));
    adminListVersions.mockResolvedValueOnce(structuredClone(versionRows));
    renderPage();

    expect(await screen.findByText('버전 이력을 불러오지 못했습니다')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '다시 불러오기' }));

    expect(await screen.findByRole('table', { name: '이용약관 버전 목록' })).toBeInTheDocument();
  });

  it('버전 이력 조회가 실패해도 페이지 전역 오류 없이 편집 폼이 유지된다', async () => {
    adminListVersions.mockRejectedValue(new Error('network'));
    renderPage();

    expect(await screen.findByText('버전 이력을 불러오지 못했습니다')).toBeInTheDocument();
    expect(screen.queryByText('회사·정책 정보를 불러오지 못했습니다')).toBeNull();
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(screen.getByLabelText('문서 제목')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '회사 정보 저장' })).toBeInTheDocument();
  });

  it('정책 문서 저장에 성공하면 버전 이력을 다시 조회한다', async () => {
    const user = userEvent.setup();
    const unlocked = structuredClone(unlockedLegal);
    mocks.getShopApi.mockResolvedValue({
      company: {
        getAdminInfo: vi.fn(async () => structuredClone(company)),
        saveAdminInfo: saveCompany,
      },
      adminContents: adminContentsMock(),
      legalDocuments: {
        adminList: vi.fn(async () => [unlocked]),
        adminListVersions,
        saveAdmin: saveLegal,
      },
    });
    adminListVersions.mockResolvedValue(structuredClone(versionRows));
    renderPage();

    await screen.findByRole('table', { name: '이용약관 버전 목록' });
    const callsBeforeSave = adminListVersions.mock.calls.length;
    await user.click(screen.getByRole('button', { name: '정책 문서 저장' }));

    await waitFor(() =>
      expect(adminListVersions.mock.calls.length).toBeGreaterThan(callsBeforeSave),
    );
    expect(adminListVersions).toHaveBeenLastCalledWith('terms', expect.anything());
    expect(await screen.findByText('정책 문서를 서버 API에 저장했습니다.')).toBeInTheDocument();
  });

  it('문서 종류를 바꾸면 해당 종류의 버전 이력을 다시 조회한다', async () => {
    const user = userEvent.setup();
    renderPage();

    await screen.findByText('등록된 버전이 없습니다');
    await user.click(screen.getByRole('button', { name: '개인정보처리방침' }));

    await waitFor(() =>
      expect(adminListVersions).toHaveBeenLastCalledWith('privacy', expect.anything()),
    );
    expect(await screen.findByText('등록된 버전이 없습니다')).toBeInTheDocument();
  });
});
