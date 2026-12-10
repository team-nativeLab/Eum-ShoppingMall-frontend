import { Button } from '@eum/ui/components/Button';
import { Modal } from '@eum/ui/components/Modal';
import { queryKeys } from '@eum/api/query-keys';
import type { AdminSupplierInput } from '@eum/api/shop-api';
import type { AdminSupplier, SupplierOrderChannel } from '@eum/api/types';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent, type ReactNode } from 'react';
import {
  AdminConfirmDialog,
  AdminEmpty,
  AdminError,
  AdminLoading,
  AdminPageHeader,
  AdminPanel,
  AdminSelect,
} from '@/components/AdminUI';
import { getShopApi } from '@/lib/shop-api';

const supplierQueryKey = queryKeys.suppliers.adminList;
/** 새 발주처의 기본 마감 기한(일). 서버 기본값과 같습니다. */
const DEFAULT_ORDER_DEADLINE_DAYS_TEXT = '2';
const SUPPLIER_ORDER_DEADLINE_MIN = 1;
const SUPPLIER_ORDER_DEADLINE_MAX = 14;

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

/**
 * 폼 초안. 마감 기한은 입력 중 문자열(검증 전)로 들고, 저장할 때 정수로 바꿉니다.
 */
type SupplierDraft = Omit<AdminSupplierInput, 'orderDeadlineDays' | 'autoOrderEnabled'> & {
  orderDeadlineDays: string;
  autoOrderEnabled: boolean;
};

interface SupplierDraftHandlers {
  updateText: (field: SupplierTextFieldKey, value: string) => void;
  updateOrderChannel: (orderChannel: SupplierOrderChannel) => void;
  updateOrderDeadlineDays: (value: string) => void;
  updateAutoOrderEnabled: (isEnabled: boolean) => void;
}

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
  orderDeadlineDays: DEFAULT_ORDER_DEADLINE_DAYS_TEXT,
  autoOrderEnabled: false,
};

function toSupplierDraft(supplier: AdminSupplier): SupplierDraft {
  return {
    id: supplier.id,
    companyName: supplier.companyName,
    contactName: supplier.contactName,
    contactPhone: supplier.contactPhone,
    contactEmail: supplier.contactEmail,
    orderChannel: supplier.orderChannel,
    orderEmail: supplier.orderEmail,
    orderFax: supplier.orderFax,
    address: supplier.address,
    memo: supplier.memo,
    orderDeadlineDays: String(supplier.orderDeadlineDays ?? DEFAULT_ORDER_DEADLINE_DAYS_TEXT),
    autoOrderEnabled: supplier.autoOrderEnabled ?? false,
  };
}

/** 마감 기한 입력을 1~14 정수로 검증합니다. 빈 값·소수·범위 밖은 저장하지 않습니다. */
function parseOrderDeadlineDays(text: string): number | null {
  const trimmed = text.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const days = Number(trimmed);
  if (days < SUPPLIER_ORDER_DEADLINE_MIN || days > SUPPLIER_ORDER_DEADLINE_MAX) return null;
  return days;
}

type SupplierDraftParseResult =
  { isValid: true; input: AdminSupplierInput } | { isValid: false; message: string };

/** 저장 본문을 만듭니다. 마감 기한은 검증한 정수로 바꿔 보냅니다. */
function parseSupplierDraft(draft: SupplierDraft): SupplierDraftParseResult {
  const orderDeadlineDays = parseOrderDeadlineDays(draft.orderDeadlineDays);
  if (orderDeadlineDays === null) {
    return {
      isValid: false,
      message: `발주 마감 기한은 ${SUPPLIER_ORDER_DEADLINE_MIN}일에서 ${SUPPLIER_ORDER_DEADLINE_MAX}일 사이의 정수로 입력해 주세요.`,
    };
  }
  return {
    isValid: true,
    input: { ...draft, orderDeadlineDays, autoOrderEnabled: draft.autoOrderEnabled },
  };
}

function createDraftHandlers(
  applyChange: (change: (draft: SupplierDraft) => SupplierDraft) => void,
): SupplierDraftHandlers {
  return {
    updateText: (field, value) => applyChange((draft) => ({ ...draft, [field]: value })),
    updateOrderChannel: (orderChannel) => applyChange((draft) => ({ ...draft, orderChannel })),
    updateOrderDeadlineDays: (value) =>
      applyChange((draft) => ({ ...draft, orderDeadlineDays: value })),
    updateAutoOrderEnabled: (isEnabled) =>
      applyChange((draft) => ({ ...draft, autoOrderEnabled: isEnabled })),
  };
}

export function AdminSuppliersPage() {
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
  // 삭제는 확인 모달에서 확인한 뒤에만 요청합니다. null이면 모달이 닫혀 있습니다.
  const [deleteTarget, setDeleteTarget] = useState<AdminSupplier | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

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
    const parsedDraft = parseSupplierDraft(createDraft);
    if (!parsedDraft.isValid) {
      setMessage(parsedDraft.message);
      return;
    }
    setIsCreating(true);
    setMessage('');
    try {
      await (await getShopApi()).suppliers.saveAdmin(parsedDraft.input);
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
    const parsedDraft = parseSupplierDraft(editDraft);
    if (!parsedDraft.isValid) {
      setEditMessage(parsedDraft.message);
      return;
    }
    setIsUpdating(true);
    setEditMessage('');
    try {
      await (await getShopApi()).suppliers.saveAdmin(parsedDraft.input);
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
    if (isDeleting) return;
    setIsDeleting(true);
    setMessage('');
    try {
      await (await getShopApi()).suppliers.deleteAdmin(supplier.id);
      await invalidateSupplierRelatedQueries();
      setMessage('발주처를 삭제했습니다.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '발주처를 삭제하지 못했습니다.');
    } finally {
      setIsDeleting(false);
      setDeleteTarget(null);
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
  ) => (
    <>
      <label className="grid gap-4 text-label-s">
        발주 마감 기한 (일)
        <input
          type="number"
          inputMode="numeric"
          min={SUPPLIER_ORDER_DEADLINE_MIN}
          max={SUPPLIER_ORDER_DEADLINE_MAX}
          step={1}
          required
          disabled={disabled}
          value={draft.orderDeadlineDays}
          onChange={(event) => handlers.updateOrderDeadlineDays(event.target.value)}
          className="h-40 w-full rounded-6 border border-line-control px-12"
        />
      </label>
      <label className="flex h-40 items-center gap-8 self-end text-label-s">
        <input
          type="checkbox"
          checked={draft.autoOrderEnabled}
          disabled={disabled}
          onChange={(event) => handlers.updateAutoOrderEnabled(event.target.checked)}
        />
        자동 발주 사용
      </label>
      <p className="text-caption text-text-3 md:col-span-2">
        마감 기한은 발주 관리에서 수집 기간이 끝나는 시점을 정합니다. 자동 발주를 켜면 마감 후 자동
        발주 대상으로 표시되며, 발주를 자동으로 보내지는 않습니다.
      </p>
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
        <AdminSelect
          wrapperClassName="w-full"
          disabled={disabled}
          value={draft.orderChannel}
          onChange={(event) => {
            const orderChannel: SupplierOrderChannel =
              event.target.value === 'fax' ? 'fax' : 'email';
            handlers.updateOrderChannel(orderChannel);
          }}
          className="h-40 rounded-6 border border-line-control bg-bg px-12 text-body-s"
        >
          <option value="email">이메일</option>
          <option value="fax">팩스</option>
        </AdminSelect>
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
                            onClick={() => setDeleteTarget(supplier)}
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
      {listContent}
      <AdminConfirmDialog
        isOpen={deleteTarget !== null}
        title="발주처를 삭제할까요?"
        description={
          deleteTarget
            ? `${deleteTarget.companyName} 발주처를 서버에서 삭제합니다. 삭제한 발주처는 되돌릴 수 없습니다.`
            : undefined
        }
        confirmLabel="발주처 삭제"
        tone="danger"
        isPending={isDeleting}
        onCancel={() => {
          if (!isDeleting) setDeleteTarget(null);
        }}
        onConfirm={() => {
          if (deleteTarget) void remove(deleteTarget);
        }}
      />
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
