import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdminSupplier } from '@eum/api/types';
import { AdminSuppliersPage } from './AdminSuppliersPage';

const apiMocks = vi.hoisted(() => ({
  getShopApi: vi.fn(),
  adminList: vi.fn(),
  saveAdmin: vi.fn(),
  deleteAdmin: vi.fn(),
}));

vi.mock('@/lib/shop-api', () => ({ getShopApi: apiMocks.getShopApi }));

const supplierFixture: AdminSupplier = {
  id: 'supplier-42',
  companyName: '한결 자재',
  contactName: '김담당',
  contactPhone: '0212345678',
  contactEmail: 'kim@example.test',
  orderChannel: 'email',
  orderEmail: 'order@example.test',
  orderFax: null,
  address: '서울시 중구',
  memo: '',
};

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <AdminSuppliersPage />
    </QueryClientProvider>,
  );
  return queryClient;
}

async function fillRequiredSupplierFields(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText('회사명'), '테스트 회사');
  await user.type(screen.getByLabelText('담당자 이름'), '담당자');
  await user.type(screen.getByLabelText('담당자 전화번호'), '01012345678');
  await user.type(screen.getByLabelText('담당자 이메일'), 'contact@example.com');
  await user.type(screen.getByLabelText('주문 수신 이메일'), 'order@example.com');
}

describe('Admin 발주처 관리 real API 계약', () => {
  beforeEach(() => {
    Object.values(apiMocks).forEach((mock) => mock.mockReset());
    apiMocks.adminList.mockResolvedValue([]);
    apiMocks.saveAdmin.mockResolvedValue(undefined);
    apiMocks.deleteAdmin.mockResolvedValue(undefined);
    apiMocks.getShopApi.mockResolvedValue({
      suppliers: {
        adminList: apiMocks.adminList,
        saveAdmin: apiMocks.saveAdmin,
        deleteAdmin: apiMocks.deleteAdmin,
      },
    });
  });

  it('마감 기한 정수 입력과 자동 발주 사용 체크박스를 보여 주고 서버 미지원 안내는 표시하지 않는다', async () => {
    renderPage();

    await screen.findByLabelText('회사명');
    expect(screen.getByLabelText('발주 마감 기한 (일)')).toHaveValue(2);
    expect(screen.getByRole('checkbox', { name: '자동 발주 사용' })).not.toBeChecked();
    expect(screen.queryByText(/서버 API에서 지원하지 않아/)).not.toBeInTheDocument();
    expect(screen.queryByText(/서버 연동이/)).not.toBeInTheDocument();
  });

  it('새 이메일 발주처는 마감 기한과 자동 발주 설정을 함께 저장한다', async () => {
    const user = userEvent.setup();
    renderPage();

    await screen.findByLabelText('회사명');
    await fillRequiredSupplierFields(user);
    await user.click(screen.getByRole('checkbox', { name: '자동 발주 사용' }));
    await user.click(screen.getByRole('button', { name: '저장' }));

    await waitFor(() => expect(apiMocks.saveAdmin).toHaveBeenCalledTimes(1));
    expect(apiMocks.saveAdmin).toHaveBeenCalledWith({
      companyName: '테스트 회사',
      contactName: '담당자',
      contactPhone: '01012345678',
      contactEmail: 'contact@example.com',
      orderChannel: 'email',
      orderEmail: 'order@example.com',
      orderFax: null,
      address: '',
      memo: '',
      orderDeadlineDays: 2,
      autoOrderEnabled: true,
    });
  });

  it('마감 기한이 1~14 정수가 아니면 입력을 무효로 표시하고 저장 요청을 보내지 않는다', async () => {
    const user = userEvent.setup();
    renderPage();

    await screen.findByLabelText('회사명');
    await fillRequiredSupplierFields(user);
    const deadlineInput = screen.getByLabelText('발주 마감 기한 (일)');
    for (const invalidValue of ['0', '15', '1.5', '']) {
      await user.clear(deadlineInput);
      if (invalidValue) await user.type(deadlineInput, invalidValue);
      await user.click(screen.getByRole('button', { name: '저장' }));
      expect(deadlineInput).toBeInvalid();
    }
    expect(apiMocks.saveAdmin).not.toHaveBeenCalled();
  });

  it('마감 기한 1일과 14일 경계값은 유효하게 저장된다', async () => {
    const user = userEvent.setup();
    renderPage();

    await screen.findByLabelText('회사명');
    await fillRequiredSupplierFields(user);
    const deadlineInput = screen.getByLabelText('발주 마감 기한 (일)');
    await user.clear(deadlineInput);
    await user.type(deadlineInput, '1');
    await user.click(screen.getByRole('button', { name: '저장' }));
    await waitFor(() => expect(apiMocks.saveAdmin).toHaveBeenCalledTimes(1));
    expect(apiMocks.saveAdmin).toHaveBeenLastCalledWith(
      expect.objectContaining({ orderDeadlineDays: 1 }),
    );
    expect(deadlineInput).toBeValid();
  });

  it('수정 화면은 서버의 마감 기한과 자동 발주 값을 채우고 바꾼 값을 저장한다', async () => {
    apiMocks.adminList.mockResolvedValue([
      { ...supplierFixture, orderDeadlineDays: 5, autoOrderEnabled: true },
    ]);
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole('button', { name: '수정' }));
    const dialog = await screen.findByRole('dialog', { name: '발주처 수정' });
    expect(within(dialog).getByLabelText('발주 마감 기한 (일)')).toHaveValue(5);
    expect(within(dialog).getByRole('checkbox', { name: '자동 발주 사용' })).toBeChecked();
    await user.clear(within(dialog).getByLabelText('발주 마감 기한 (일)'));
    await user.type(within(dialog).getByLabelText('발주 마감 기한 (일)'), '14');
    await user.click(within(dialog).getByRole('checkbox', { name: '자동 발주 사용' }));
    await user.click(within(dialog).getByRole('button', { name: '변경 사항 저장' }));

    await waitFor(() => expect(apiMocks.saveAdmin).toHaveBeenCalledTimes(1));
    expect(apiMocks.saveAdmin).toHaveBeenCalledWith(
      expect.objectContaining({
        id: supplierFixture.id,
        orderDeadlineDays: 14,
        autoOrderEnabled: false,
      }),
    );
  });

  it('수신 방식을 팩스로 바꿔 지원 필드로 수정 저장한다', async () => {
    apiMocks.adminList.mockResolvedValue([supplierFixture]);
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole('button', { name: '수정' }));
    const dialog = await screen.findByRole('dialog', { name: '발주처 수정' });
    await user.selectOptions(within(dialog).getByLabelText('주문 정보 수신 방식'), 'fax');
    await user.type(within(dialog).getByLabelText('주문 수신 팩스 번호'), '0212345678');
    await user.click(within(dialog).getByRole('button', { name: '변경 사항 저장' }));

    await waitFor(() => expect(apiMocks.saveAdmin).toHaveBeenCalledTimes(1));
    expect(apiMocks.saveAdmin).toHaveBeenCalledWith(
      expect.objectContaining({
        id: supplierFixture.id,
        orderChannel: 'fax',
        orderFax: '0212345678',
      }),
    );
  });

  it('서버 응답 공급처를 표시하고 성공 결과를 알린다', async () => {
    apiMocks.adminList.mockResolvedValue([supplierFixture]);
    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByText('한결 자재')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '삭제' }));
    const confirmDialog = await screen.findByRole('dialog', { name: '발주처를 삭제할까요?' });
    await user.click(within(confirmDialog).getByRole('button', { name: '발주처 삭제' }));

    await waitFor(() => expect(apiMocks.deleteAdmin).toHaveBeenCalledWith('supplier-42'));
    expect(await screen.findByRole('status')).toHaveTextContent('발주처를 삭제했습니다.');
  });
});
