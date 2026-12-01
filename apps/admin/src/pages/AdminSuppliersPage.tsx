import { Button } from '@eum/ui/components/Button';
import { Checkbox } from '@eum/ui/components/Checkbox';
import { Modal } from '@eum/ui/components/Modal';
import { TextField } from '@eum/ui/components/TextField';
import { queryKeys } from '@eum/api/query-keys';
import type { AdminSupplierInput } from '@eum/api/shop-api';
import type { AdminSupplier, SupplierOrderChannel } from '@eum/api/types';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronDown } from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import {
  AdminEmpty,
  AdminError,
  AdminLoading,
  AdminNotice,
  AdminPageHeader,
  AdminPanel,
} from '@/components/AdminUI';
import { getAdminApiConfig } from '@/lib/api-config';
import { getShopApi } from '@/lib/shop-api';

const supplierQueryKey = queryKeys.suppliers.adminList;
// 발주 기한 검증 범위와 기본값. 목 API 계약(정수 1~14, 기본 2)과 같은 값입니다.
const ORDER_DEADLINE_MIN_DAYS = 1;
const ORDER_DEADLINE_MAX_DAYS = 14;
const DEFAULT_ORDER_DEADLINE_DAYS = 2;
const ORDER_DEADLINE_ERROR_MESSAGE = `발주 기한은 ${ORDER_DEADLINE_MIN_DAYS}~${ORDER_DEADLINE_MAX_DAYS}일 사이의 정수(일)로 입력해 주세요.`;
const REAL_MODE_SETTINGS_NOTICE =
  '발주 기한과 자동 발주 설정은 목 모드에서만 쓸 수 있으며, 서버 연결 후 저장됩니다.';
const MOCK_DATA_NOTICE = '목 데이터입니다. 자동 발송은 하지 않습니다.';

/** 문자열 그대로 편집하는 발주처 필드. 수신 방식·기한·자동 발주는 전용 핸들러로 바꿉니다. */
type SupplierTextFieldKey =
  | 'companyName'
  | 'contactName'
  | 'contactPhone'
  | 'contactEmail'
  | 'orderEmail'
  | 'orderFax'
  | 'address'
  | 'memo';

/** 폼 초안. 기한은 입력 중 문자열이며 저장 직전에 정수·범위를 검사합니다. */
interface SupplierDraft extends Omit<AdminSupplierInput, 'orderDeadlineDays' | 'autoOrderEnabled'> {
  orderDeadlineDraft: string;
  autoOrderEnabled: boolean;
}

interface SupplierDraftHandlers {
  updateText: (field: SupplierTextFieldKey, value: string) => void;
  updateOrderChannel: (orderChannel: SupplierOrderChannel) => void;
  updateOrderDeadlineDraft: (orderDeadlineDraft: string) => void;
  updateAutoOrderEnabled: (autoOrderEnabled: boolean) => void;
}

/** 기한 오류는 입력 필드에 직접 붙으므로 실패 결과에는 문구를 싣지 않습니다. */
type SupplierInputResult = { ok: true; input: AdminSupplierInput } | { ok: false };

const emptyDraft: SupplierDraft = {
  companyName: '',
  contactName: '',
  contactPhone: '',
  contactEmail: '',
  orderChannel: 'email',
  orderEmail: '',
  orderFax: null,
  address: '',
  memo: '',
  orderDeadlineDraft: String(DEFAULT_ORDER_DEADLINE_DAYS),
  autoOrderEnabled: false,
};

function toSupplierDraft(supplier: AdminSupplier): SupplierDraft {
  const { orderDeadlineDays, autoOrderEnabled, ...supplierFields } = supplier;
  return {
    ...supplierFields,
    orderDeadlineDraft: String(orderDeadlineDays ?? DEFAULT_ORDER_DEADLINE_DAYS),
    autoOrderEnabled: autoOrderEnabled ?? false,
  };
}

/**
 * 기한 입력 문자열을 정수 일수로 바꿉니다. 숫자가 아니거나 소수·음수·지수 표기면 null을 돌려줍니다.
 */
function parseOrderDeadlineDays(orderDeadlineDraft: string): number | null {
  const trimmed = orderDeadlineDraft.trim();
  // Number("1e1")이나 Number("2.0")처럼 정수로 보이는 다른 표기를 막기 위해 자릿수만 허용합니다.
  if (!/^\d+$/.test(trimmed)) return null;
  const days = Number(trimmed);
  return days >= ORDER_DEADLINE_MIN_DAYS && days <= ORDER_DEADLINE_MAX_DAYS ? days : null;
}

function getOrderDeadlineErrorMessage(orderDeadlineDraft: string): string | undefined {
  return parseOrderDeadlineDays(orderDeadlineDraft) === null
    ? ORDER_DEADLINE_ERROR_MESSAGE
    : undefined;
}

/**
 * 저장 본문을 만듭니다. real 모드에서는 설정 필드를 숨기므로 본문에도 새 필드를 넣지 않습니다.
 */
function buildSupplierInput(draft: SupplierDraft, isRealMode: boolean): SupplierInputResult {
  const { orderDeadlineDraft, autoOrderEnabled, ...supplierFields } = draft;
  if (isRealMode) return { ok: true, input: supplierFields };

  const orderDeadlineDays = parseOrderDeadlineDays(orderDeadlineDraft);
  if (orderDeadlineDays === null) return { ok: false };
  return { ok: true, input: { ...supplierFields, orderDeadlineDays, autoOrderEnabled } };
}

function createDraftHandlers(
  applyChange: (change: (draft: SupplierDraft) => SupplierDraft) => void,
): SupplierDraftHandlers {
  return {
    updateText: (field, value) => applyChange((draft) => ({ ...draft, [field]: value })),
    updateOrderChannel: (orderChannel) => applyChange((draft) => ({ ...draft, orderChannel })),
    updateOrderDeadlineDraft: (orderDeadlineDraft) =>
      applyChange((draft) => ({ ...draft, orderDeadlineDraft })),
    updateAutoOrderEnabled: (autoOrderEnabled) =>
      applyChange((draft) => ({ ...draft, autoOrderEnabled })),
  };
}

export function AdminSuppliersPage() {
  const isRealMode = getAdminApiConfig().mode === 'real';
  const queryClient = useQueryClient();
  const suppliersQuery = useQuery({
    queryKey: supplierQueryKey,
    queryFn: async ({ signal }) => (await getShopApi()).suppliers.adminList({ signal }),
  });
  const [createDraft, setCreateDraft] = useState<SupplierDraft>(emptyDraft);
  const [editDraft, setEditDraft] = useState<SupplierDraft | null>(null);
  const [message, setMessage] = useState('');
  const [editMessage, setEditMessage] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);

  const suppliers = suppliersQuery.data ?? [];
  const createHandlers = createDraftHandlers((change) => setCreateDraft(change));
  const editHandlers = createDraftHandlers((change) =>
    setEditDraft((current) => (current ? change(current) : current)),
  );
  const closeEditModal = () => {
    if (isUpdating) return;
    setEditDraft(null);
    setEditMessage('');
  };
  // 발주처 정보가 바뀌면 발주 관리 묶음도 달라지므로 함께 무효화합니다.
  const invalidateSupplierRelatedQueries = async () => {
    await queryClient.invalidateQueries({ queryKey: supplierQueryKey });
    await queryClient.invalidateQueries({ queryKey: queryKeys.purchaseOrders.all });
  };
  const handleCreate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isCreating) return;
    const result = buildSupplierInput(createDraft, isRealMode);
    if (!result.ok) return;
    setIsCreating(true);
    setMessage('');
    try {
      await (await getShopApi()).suppliers.saveAdmin(result.input);
      setCreateDraft(emptyDraft);
      await invalidateSupplierRelatedQueries();
      setMessage('발주처 정보를 저장했습니다.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '발주처 정보를 저장하지 못했습니다.');
    } finally {
      setIsCreating(false);
    }
  };
  const handleUpdate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editDraft || isUpdating) return;
    const result = buildSupplierInput(editDraft, isRealMode);
    if (!result.ok) return;
    setIsUpdating(true);
    setEditMessage('');
    try {
      await (await getShopApi()).suppliers.saveAdmin(result.input);
      await invalidateSupplierRelatedQueries();
      setEditDraft(null);
      setMessage('발주처 정보를 수정했습니다.');
    } catch (error) {
      setEditMessage(error instanceof Error ? error.message : '발주처 정보를 수정하지 못했습니다.');
    } finally {
      setIsUpdating(false);
    }
  };
  const edit = (supplier: AdminSupplier) => {
    setMessage('');
    setEditMessage('');
    setEditDraft(toSupplierDraft(supplier));
  };
  const remove = async (supplier: AdminSupplier) => {
    setMessage('');
    try {
      await (await getShopApi()).suppliers.deleteAdmin(supplier.id);
      await invalidateSupplierRelatedQueries();
      setMessage('발주처를 삭제했습니다.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '발주처를 삭제하지 못했습니다.');
    }
  };
  const field = (
    draft: SupplierDraft,
    handlers: SupplierDraftHandlers,
    label: string,
    key: SupplierTextFieldKey,
    type = 'text',
    required = false,
    disabled = false,
  ) => (
    <label className="grid gap-4 text-label-s" key={key}>
      {label}
      <input
        type={type}
        required={required}
        disabled={disabled}
        value={draft[key] ?? ''}
        onChange={(event) => handlers.updateText(key, event.target.value)}
        className="h-40 w-full rounded-6 border border-line-control px-12"
      />
    </label>
  );
  const renderOrderSettingsFields = (
    draft: SupplierDraft,
    handlers: SupplierDraftHandlers,
    disabled: boolean,
  ) =>
    isRealMode ? (
      <p className="text-caption text-text-3 md:col-span-2">{REAL_MODE_SETTINGS_NOTICE}</p>
    ) : (
      <>
        <div className="grid content-start gap-4">
          <TextField
            label="발주 기한 일수"
            inputMode="numeric"
            autoComplete="off"
            disabled={disabled}
            value={draft.orderDeadlineDraft}
            errorMessage={getOrderDeadlineErrorMessage(draft.orderDeadlineDraft)}
            onChange={(event) => handlers.updateOrderDeadlineDraft(event.target.value)}
          />
          <p className="text-caption text-text-3">
            발주 후 이 기간 동안 쌓인 주문을 한 번에 묶어 발주합니다.
          </p>
        </div>
        <div className="grid content-start gap-4">
          <Checkbox
            checked={draft.autoOrderEnabled}
            disabled={disabled}
            onChange={(event) => handlers.updateAutoOrderEnabled(event.target.checked)}
          >
            자동 발주 사용
          </Checkbox>
          <p className="text-caption text-text-3">
            수집 기간이 끝나면 자동 발주 대상으로 표시합니다.
          </p>
        </div>
      </>
    );
  const renderSupplierFields = (
    draft: SupplierDraft,
    handlers: SupplierDraftHandlers,
    disabled = false,
  ) => (
    <div className="grid gap-12 md:grid-cols-2">
      {field(draft, handlers, '회사명', 'companyName', 'text', true, disabled)}
      {field(draft, handlers, '담당자 이름', 'contactName', 'text', true, disabled)}
      {field(draft, handlers, '담당자 전화번호', 'contactPhone', 'tel', true, disabled)}
      {field(draft, handlers, '담당자 이메일', 'contactEmail', 'email', true, disabled)}
      <label className="grid gap-4 text-label-s">
        주문 정보 수신 방식
        <div className="relative">
          <select
            data-custom-chevron="true"
            disabled={disabled}
            value={draft.orderChannel}
            onChange={(event) => {
              const orderChannel: SupplierOrderChannel =
                event.target.value === 'fax' ? 'fax' : 'email';
              handlers.updateOrderChannel(orderChannel);
            }}
            className="h-40 w-full appearance-none rounded-6 border border-line-control px-12 pr-40 focus-ring"
          >
            <option value="email">이메일</option>
            <option value="fax">팩스</option>
          </select>
          <ChevronDown
            size={16}
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 right-32 -translate-y-1/2 text-text-3"
          />
        </div>
      </label>
      {draft.orderChannel === 'email'
        ? field(draft, handlers, '주문 수신 이메일', 'orderEmail', 'email', true, disabled)
        : field(draft, handlers, '주문 수신 팩스 번호', 'orderFax', 'tel', true, disabled)}
      {renderOrderSettingsFields(draft, handlers, disabled)}
      {field(draft, handlers, '주소', 'address', 'text', false, disabled)}
      {field(draft, handlers, '메모', 'memo', 'text', false, disabled)}
    </div>
  );

  let listContent: ReactNode;
  if (suppliersQuery.isPending) {
    listContent = <AdminLoading label="발주처를 불러오고 있습니다." />;
  } else if (suppliersQuery.isError) {
    listContent = (
      <AdminError
        title="발주처를 불러오지 못했습니다"
        onRetry={() => void suppliersQuery.refetch()}
      />
    );
  } else {
    listContent = (
      <>
        <AdminPanel title="발주처 등록">
          <form onSubmit={handleCreate} className="grid gap-12 p-16">
            {renderSupplierFields(createDraft, createHandlers)}
            <div className="flex gap-8">
              <Button type="submit" disabled={isCreating}>
                {isCreating ? '저장 중' : '저장'}
              </Button>
            </div>
            {message ? (
              <p role="status" className="text-caption text-text-2">
                {message}
              </p>
            ) : null}
            <p className="text-caption text-text-3">
              수신 방식 변경은 이후 주문부터 서버가 적용해야 합니다. 주문 발송은 서버 연동이
              필요합니다.
            </p>
          </form>
        </AdminPanel>
        <AdminPanel title={`등록된 발주처 (${suppliers.length})`}>
          {suppliers.length ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-body-s">
                <thead>
                  <tr className="border-b border-line text-text-3">
                    <th className="p-12">회사명</th>
                    <th className="p-12">담당자</th>
                    <th className="p-12">연락처</th>
                    <th className="p-12">주문 수신</th>
                    <th className="p-12">관리</th>
                  </tr>
                </thead>
                <tbody>
                  {suppliers.map((supplier) => (
                    <tr key={supplier.id} className="border-b border-line">
                      <td className="p-12">
                        {supplier.companyName}
                        <small className="block text-caption text-text-3">{supplier.address}</small>
                      </td>
                      <td className="p-12">
                        {supplier.contactName}
                        <small className="block text-caption text-text-3">
                          {supplier.contactEmail}
                        </small>
                      </td>
                      <td className="p-12">{supplier.contactPhone}</td>
                      <td className="p-12">
                        {supplier.orderChannel === 'email'
                          ? supplier.orderEmail
                          : supplier.orderFax}
                        <small className="block text-caption text-text-3">
                          {supplier.orderChannel === 'email' ? '이메일' : '팩스'}
                        </small>
                      </td>
                      <td className="p-12">
                        <div className="flex gap-6">
                          <Button
                            type="button"
                            variant="secondary"
                            size="s"
                            onClick={() => edit(supplier)}
                          >
                            수정
                          </Button>
                          <Button
                            type="button"
                            variant="secondary"
                            size="s"
                            onClick={() => void remove(supplier)}
                          >
                            삭제
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <AdminEmpty
              title="등록된 발주처가 없습니다"
              description="위에서 발주처를 등록해 주세요."
            />
          )}
        </AdminPanel>
      </>
    );
  }

  return (
    <div className="grid gap-16">
      <AdminPageHeader
        title="발주처 관리"
        description="상품 발주처와 주문 정보 수신 방식을 관리합니다."
      />
      {isRealMode ? null : <AdminNotice tone="info">{MOCK_DATA_NOTICE}</AdminNotice>}
      {listContent}
      <Modal
        isOpen={editDraft !== null}
        onClose={closeEditModal}
        title="발주처 수정"
        className="max-h-[calc(100dvh-32px)] max-w-720 overflow-y-auto"
        actions={
          <>
            <Button variant="secondary" disabled={isUpdating} onClick={closeEditModal}>
              취소
            </Button>
            <Button
              type="submit"
              form="supplier-edit-form"
              disabled={isUpdating || editDraft === null}
            >
              {isUpdating ? '저장 중' : '변경 사항 저장'}
            </Button>
          </>
        }
      >
        {editDraft ? (
          <form id="supplier-edit-form" onSubmit={handleUpdate}>
            <div className="mt-16 text-body-s">
              {renderSupplierFields(editDraft, editHandlers, isUpdating)}
              <p className="mt-12 text-caption text-text-3">
                수신 방식 변경은 이후 주문부터 서버가 적용해야 합니다. 주문 발송은 서버 연동이
                필요합니다.
              </p>
              {editMessage ? (
                <p role="alert" className="mt-12 text-caption text-danger">
                  {editMessage}
                </p>
              ) : null}
            </div>
          </form>
        ) : null}
      </Modal>
    </div>
  );
}
