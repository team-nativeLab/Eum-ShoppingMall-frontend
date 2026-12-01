import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { queryKeys } from '@eum/api/query-keys';
import type { AdminSupplier } from '@eum/api/types';
import { AdminSuppliersPage } from './AdminSuppliersPage';

const apiMocks = vi.hoisted(() => ({
  getShopApi: vi.fn(),
  adminList: vi.fn(),
  saveAdmin: vi.fn(),
  deleteAdmin: vi.fn(),
}));
const apiConfigMocks = vi.hoisted(() => ({ mode: 'mock' }));

vi.mock('@/lib/shop-api', () => ({ getShopApi: apiMocks.getShopApi }));
vi.mock('@/lib/api-config', () => ({ getAdminApiConfig: () => ({ mode: apiConfigMocks.mode }) }));

const invalidDeadlineMessage = '발주 기한은 1~14일 사이의 정수(일)로 입력해 주세요.';
const realModeNotice =
  '발주 기한과 자동 발주 설정은 목 모드에서만 쓸 수 있으며, 서버 연결 후 저장됩니다.';
const mockDataNotice = '목 데이터입니다. 자동 발송은 하지 않습니다.';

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
  orderDeadlineDays: 7,
  autoOrderEnabled: true,
};

/** 렌더한 페이지의 QueryClient를 돌려줘 무효화 호출을 확인할 수 있게 합니다. */
function renderPage(): QueryClient {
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

describe('Admin 발주처 관리', () => {
  beforeEach(() => {
    Object.values(apiMocks).forEach((mock) => mock.mockReset());
    apiConfigMocks.mode = 'mock';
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

  it('수신 방식을 이메일에서 팩스로 바꾸고 팩스 번호를 저장한다', async () => {
    const user = userEvent.setup();
    renderPage();

    await screen.findByLabelText('회사명');
    const orderChannelSelect = screen.getByLabelText('주문 정보 수신 방식');
    expect(orderChannelSelect).toHaveAttribute('data-custom-chevron', 'true');
    expect(orderChannelSelect.parentElement?.querySelector('svg')).toHaveClass('right-32');
    await user.type(screen.getByLabelText('회사명'), '테스트 회사');
    await user.type(screen.getByLabelText('담당자 이름'), '담당자');
    await user.type(screen.getByLabelText('담당자 전화번호'), '01012345678');
    await user.type(screen.getByLabelText('담당자 이메일'), 'contact@example.com');
    expect(screen.getByLabelText('주문 수신 이메일')).toBeInTheDocument();

    await user.selectOptions(orderChannelSelect, 'fax');
    expect(screen.queryByLabelText('주문 수신 이메일')).not.toBeInTheDocument();
    await user.type(screen.getByLabelText('주문 수신 팩스 번호'), '0212345678');
    await user.click(screen.getByRole('button', { name: '저장' }));

    await waitFor(() =>
      expect(apiMocks.saveAdmin).toHaveBeenCalledWith(
        expect.objectContaining({
          companyName: '테스트 회사',
          orderChannel: 'fax',
          orderFax: '0212345678',
        }),
      ),
    );
  });

  it('신규 발주처의 기본값은 발주 기한 2일과 자동 발주 꺼짐이다', async () => {
    const user = userEvent.setup();
    renderPage();

    await screen.findByLabelText('회사명');
    expect(screen.getByLabelText('발주 기한 일수')).toHaveValue('2');
    expect(screen.getByRole('checkbox', { name: '자동 발주 사용' })).not.toBeChecked();
    await fillRequiredSupplierFields(user);
    await user.click(screen.getByRole('button', { name: '저장' }));

    await waitFor(() =>
      expect(apiMocks.saveAdmin).toHaveBeenCalledWith(
        expect.objectContaining({ orderDeadlineDays: 2, autoOrderEnabled: false }),
      ),
    );
  });

  it.each(['', '0', '15', '2.5', '-1'])(
    '발주 기한이 %s이면 저장을 막고 오류 문구를 보여 준다',
    async (invalidDays) => {
      const user = userEvent.setup();
      renderPage();

      await screen.findByLabelText('회사명');
      await fillRequiredSupplierFields(user);
      const deadlineInput = screen.getByLabelText('발주 기한 일수');
      await user.clear(deadlineInput);
      if (invalidDays) await user.type(deadlineInput, invalidDays);
      await user.click(screen.getByRole('button', { name: '저장' }));

      expect(await screen.findByText(invalidDeadlineMessage)).toBeInTheDocument();
      expect(deadlineInput).toHaveAttribute('aria-invalid', 'true');
      expect(deadlineInput).toHaveAccessibleDescription(invalidDeadlineMessage);
      expect(apiMocks.saveAdmin).not.toHaveBeenCalled();
    },
  );

  it('정상 발주 기한 5일과 자동 발주 켜짐을 목 저장 본문에 넣는다', async () => {
    const user = userEvent.setup();
    renderPage();

    await screen.findByLabelText('회사명');
    await fillRequiredSupplierFields(user);
    const deadlineInput = screen.getByLabelText('발주 기한 일수');
    await user.clear(deadlineInput);
    await user.type(deadlineInput, '5');
    await user.click(screen.getByRole('checkbox', { name: '자동 발주 사용' }));
    await user.click(screen.getByRole('button', { name: '저장' }));

    await waitFor(() =>
      expect(apiMocks.saveAdmin).toHaveBeenCalledWith(
        expect.objectContaining({ orderDeadlineDays: 5, autoOrderEnabled: true }),
      ),
    );
  });

  it('수정 모달은 기존 기한과 자동 발주 값을 보여 주고 잘못된 기한의 저장을 막는다', async () => {
    apiMocks.adminList.mockResolvedValue([supplierFixture]);
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole('button', { name: '수정' }));
    const dialog = await screen.findByRole('dialog', { name: '발주처 수정' });
    expect(within(dialog).getByLabelText('발주 기한 일수')).toHaveValue('7');
    expect(within(dialog).getByRole('checkbox', { name: '자동 발주 사용' })).toBeChecked();

    const deadlineInput = within(dialog).getByLabelText('발주 기한 일수');
    await user.clear(deadlineInput);
    await user.type(deadlineInput, '0');
    await user.click(within(dialog).getByRole('button', { name: '변경 사항 저장' }));

    expect(within(dialog).getByLabelText('발주 기한 일수')).toHaveAttribute('aria-invalid', 'true');
    expect(within(dialog).getByLabelText('발주 기한 일수')).toHaveAccessibleDescription(
      invalidDeadlineMessage,
    );
    expect(apiMocks.saveAdmin).not.toHaveBeenCalled();
  });

  it('수정 저장 본문에 바뀐 기한과 자동 발주 끔 상태를 넣는다', async () => {
    apiMocks.adminList.mockResolvedValue([supplierFixture]);
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole('button', { name: '수정' }));
    const dialog = await screen.findByRole('dialog', { name: '발주처 수정' });
    const deadlineInput = within(dialog).getByLabelText('발주 기한 일수');
    await user.clear(deadlineInput);
    await user.type(deadlineInput, '10');
    await user.click(within(dialog).getByRole('checkbox', { name: '자동 발주 사용' }));
    await user.click(within(dialog).getByRole('button', { name: '변경 사항 저장' }));

    await waitFor(() =>
      expect(apiMocks.saveAdmin).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'supplier-42',
          orderDeadlineDays: 10,
          autoOrderEnabled: false,
        }),
      ),
    );
  });

  it('real 모드에서는 발주 기한과 자동 발주 입력을 숨기고 안내 문구를 보여 준다', async () => {
    apiConfigMocks.mode = 'real';
    const user = userEvent.setup();
    renderPage();

    await screen.findByLabelText('회사명');
    expect(screen.queryByLabelText('발주 기한 일수')).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: '자동 발주 사용' })).not.toBeInTheDocument();
    expect(screen.getByText(realModeNotice)).toBeInTheDocument();

    await fillRequiredSupplierFields(user);
    await user.click(screen.getByRole('button', { name: '저장' }));

    await waitFor(() => expect(apiMocks.saveAdmin).toHaveBeenCalledTimes(1));
    const [savedInput] = apiMocks.saveAdmin.mock.calls[0] ?? [];
    expect(savedInput).not.toHaveProperty('orderDeadlineDays');
    expect(savedInput).not.toHaveProperty('autoOrderEnabled');
  });

  it('목 데이터 안내는 목록을 불러오는 중에도 보여 준다', () => {
    apiMocks.adminList.mockImplementation(() => new Promise(() => {}));
    renderPage();

    expect(screen.getByText(mockDataNotice)).toBeInTheDocument();
    expect(screen.getByText('발주처를 불러오고 있습니다.')).toBeInTheDocument();
  });

  it('real 모드에서는 목 데이터 안내를 보여 주지 않는다', async () => {
    apiConfigMocks.mode = 'real';
    renderPage();

    await screen.findByLabelText('회사명');
    expect(screen.queryByText(mockDataNotice)).not.toBeInTheDocument();
  });

  it('발주처를 저장하면 발주 관리 쿼리도 함께 무효화한다', async () => {
    const user = userEvent.setup();
    const queryClient = renderPage();
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

    await screen.findByLabelText('회사명');
    await fillRequiredSupplierFields(user);
    await user.click(screen.getByRole('button', { name: '저장' }));

    await waitFor(() =>
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.purchaseOrders.all }),
    );
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.suppliers.adminList });
  });

  it('발주처를 삭제하면 발주 관리 쿼리도 함께 무효화한다', async () => {
    apiMocks.adminList.mockResolvedValue([supplierFixture]);
    apiMocks.deleteAdmin.mockResolvedValue(undefined);
    const user = userEvent.setup();
    const queryClient = renderPage();
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

    await user.click(await screen.findByRole('button', { name: '삭제' }));

    await waitFor(() => expect(apiMocks.deleteAdmin).toHaveBeenCalledWith('supplier-42'));
    await waitFor(() =>
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.purchaseOrders.all }),
    );
  });
});
