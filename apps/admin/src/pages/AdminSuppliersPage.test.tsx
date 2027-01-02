import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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

const DEADLINE_LABEL = '발주 마감 기한';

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
    expect(screen.getByLabelText(DEADLINE_LABEL)).toHaveValue('2');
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
    const deadlineInput = screen.getByLabelText(DEADLINE_LABEL);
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
    const deadlineInput = screen.getByLabelText(DEADLINE_LABEL);
    await user.clear(deadlineInput);
    await user.type(deadlineInput, '1');
    await user.click(screen.getByRole('button', { name: '저장' }));
    await waitFor(() => expect(apiMocks.saveAdmin).toHaveBeenCalledTimes(1));
    expect(apiMocks.saveAdmin).toHaveBeenLastCalledWith(
      expect.objectContaining({ orderDeadlineDays: 1 }),
    );
    expect(deadlineInput).toBeValid();
  });

  it('마감 기한은 숫자만 입력되고 단위와 허용 범위를 입력란 옆에 보여 준다', async () => {
    const user = userEvent.setup();
    renderPage();

    await screen.findByLabelText('회사명');
    const deadlineInput = screen.getByLabelText(DEADLINE_LABEL);
    await user.clear(deadlineInput);
    await user.type(deadlineInput, 'a1b');
    expect(deadlineInput).toHaveValue('1');
    expect(screen.getByText('일')).toBeInTheDocument();
    expect(screen.getByText(/1~14일 사이의 정수/)).toBeInTheDocument();
  });

  it('필수 항목에 required를 설정하고 주소·메모는 필수로 두지 않는다', async () => {
    renderPage();

    await screen.findByLabelText('회사명');
    expect(screen.getByLabelText('회사명')).toBeRequired();
    expect(screen.getByLabelText('담당자 이름')).toBeRequired();
    expect(screen.getByLabelText('주문 수신 이메일')).toBeRequired();
    expect(screen.getByLabelText('주소')).not.toBeRequired();
    expect(screen.getByLabelText('메모')).not.toBeRequired();
  });

  it('수신 방식을 팩스로 바꾸면 수신 이메일 대신 팩스 번호를 필수로 보여 준다', async () => {
    const user = userEvent.setup();
    renderPage();

    await screen.findByLabelText('회사명');
    await user.selectOptions(screen.getByLabelText('주문 정보 수신 방식'), 'fax');
    expect(screen.queryByLabelText('주문 수신 이메일')).not.toBeInTheDocument();
    expect(screen.getByLabelText('주문 수신 팩스 번호')).toBeRequired();

    await user.selectOptions(screen.getByLabelText('주문 정보 수신 방식'), 'email');
    expect(screen.queryByLabelText('주문 수신 팩스 번호')).not.toBeInTheDocument();
    expect(screen.getByLabelText('주문 수신 이메일')).toBeRequired();
  });

  it('이메일 형식이 틀리면 입력 중에는 숨기고 필드를 벗어날 때 오류를 보여 준다', async () => {
    const user = userEvent.setup();
    renderPage();

    await screen.findByLabelText('회사명');
    const contactEmail = screen.getByLabelText('담당자 이메일');
    await user.type(contactEmail, 'not-an-email');
    expect(screen.queryByText(/이메일 형식을 확인해 주세요/)).not.toBeInTheDocument();

    await user.tab();
    expect(await screen.findByText(/이메일 형식을 확인해 주세요/)).toBeInTheDocument();
    expect(contactEmail).toHaveAttribute('aria-invalid', 'true');
    expect(contactEmail).toHaveAccessibleDescription(/이메일 형식을 확인해 주세요/);
  });

  it('전화번호 형식이 틀리면 제출 시 오류를 보여 주고 저장하지 않는다', async () => {
    const user = userEvent.setup();
    renderPage();

    await screen.findByLabelText('회사명');
    await fillRequiredSupplierFields(user);
    await user.clear(screen.getByLabelText('담당자 전화번호'));
    await user.type(screen.getByLabelText('담당자 전화번호'), 'abc');
    await user.click(screen.getByRole('button', { name: '저장' }));

    expect(await screen.findByText(/전화번호는 0으로 시작하는 숫자 9~11자리/)).toBeInTheDocument();
    expect(screen.getByLabelText('담당자 전화번호')).toHaveAttribute('aria-invalid', 'true');
    expect(apiMocks.saveAdmin).not.toHaveBeenCalled();
  });

  it('제출 시 첫 오류 필드로 포커스를 옮긴다', async () => {
    const user = userEvent.setup();
    renderPage();

    await screen.findByLabelText('회사명');
    await user.type(screen.getByLabelText('담당자 이름'), '담당자');
    await user.click(screen.getByRole('button', { name: '저장' }));

    expect(screen.getByLabelText('회사명')).toHaveFocus();
    expect(screen.getByText('회사명을 입력해 주세요.')).toBeInTheDocument();
    expect(apiMocks.saveAdmin).not.toHaveBeenCalled();
  });

  it('저장이 실패하면 입력을 유지하고 서버 원문 대신 안내 문구를 보여 준다', async () => {
    apiMocks.saveAdmin.mockRejectedValue(new Error('INTERNAL_SQL_DETAIL: duplicate key'));
    const user = userEvent.setup();
    renderPage();

    await screen.findByLabelText('회사명');
    await fillRequiredSupplierFields(user);
    await user.click(screen.getByRole('button', { name: '저장' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '발주처를 저장하지 못했습니다. 입력 내용을 확인한 뒤 다시 시도해 주세요.',
    );
    expect(screen.queryByText(/INTERNAL_SQL_DETAIL/)).not.toBeInTheDocument();
    expect(screen.getByLabelText('회사명')).toHaveValue('테스트 회사');
    expect(screen.getByLabelText('주문 수신 이메일')).toHaveValue('order@example.com');
  });

  it('저장 요청이 진행 중이면 같은 제출을 한 번만 보낸다', async () => {
    let resolveSave: () => void = () => undefined;
    apiMocks.saveAdmin.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          resolveSave = resolve;
        }),
    );
    const user = userEvent.setup();
    renderPage();

    await screen.findByLabelText('회사명');
    await fillRequiredSupplierFields(user);
    const form = screen.getByRole('button', { name: '저장' }).closest('form');
    if (!form) throw new Error('발주처 등록 form을 찾지 못했습니다.');
    fireEvent.submit(form);
    fireEvent.submit(form);

    // 저장 호출은 토큰 조회 뒤에 일어나므로 호출될 때까지 기다린 뒤 확인합니다.
    await waitFor(() => expect(apiMocks.saveAdmin).toHaveBeenCalledTimes(1));
    resolveSave();
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('저장했습니다'));
  });

  it('수정 화면은 서버의 마감 기한과 자동 발주 값을 채우고 바꾼 값을 저장한다', async () => {
    apiMocks.adminList.mockResolvedValue([
      { ...supplierFixture, orderDeadlineDays: 5, autoOrderEnabled: true },
    ]);
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole('button', { name: '수정' }));
    const dialog = await screen.findByRole('dialog', { name: '발주처 수정' });
    expect(within(dialog).getByLabelText(DEADLINE_LABEL)).toHaveValue('5');
    expect(within(dialog).getByRole('checkbox', { name: '자동 발주 사용' })).toBeChecked();
    await user.clear(within(dialog).getByLabelText(DEADLINE_LABEL));
    await user.type(within(dialog).getByLabelText(DEADLINE_LABEL), '14');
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

  it('수정 화면에서 저장이 실패하면 모달을 유지하고 안내 문구를 보여 준다', async () => {
    apiMocks.adminList.mockResolvedValue([supplierFixture]);
    apiMocks.saveAdmin.mockRejectedValue(new Error('raw server text'));
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole('button', { name: '수정' }));
    const dialog = await screen.findByRole('dialog', { name: '발주처 수정' });
    await user.click(within(dialog).getByRole('button', { name: '변경 사항 저장' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      '발주처 수정에 실패했습니다.',
    );
    expect(screen.getByRole('dialog', { name: '발주처 수정' })).toBeInTheDocument();
    expect(within(dialog).queryByText(/raw server text/)).not.toBeInTheDocument();
  });

  it('수정 화면에서도 수신 방식을 팩스로 바꿔 지원 필드로 수정 저장한다', async () => {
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
