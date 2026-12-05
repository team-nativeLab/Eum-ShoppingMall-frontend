import { Button } from '@eum/ui/components/Button';
import { Modal } from '@eum/ui/components/Modal';
import { queryKeys } from '@eum/api/query-keys';
import type { AdminSupplierInput } from '@eum/api/shop-api';
import type { AdminSupplier, SupplierOrderChannel } from '@eum/api/types';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent, type ReactNode } from 'react';
import {
  AdminEmpty,
  AdminError,
  AdminLoading,
  AdminPageHeader,
  AdminPanel,
  AdminSelect,
} from '@/components/AdminUI';
import { getShopApi } from '@/lib/shop-api';

const supplierQueryKey = queryKeys.suppliers.adminList;
const REAL_MODE_SETTINGS_NOTICE =
  '발주 기한과 자동 발주 설정은 서버 API에서 지원하지 않아 저장되지 않습니다.';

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

/** 폼 초안은 실제 공급처 API가 지원하는 필드만 보관합니다. */
type SupplierDraft = Omit<AdminSupplierInput, 'orderDeadlineDays' | 'autoOrderEnabled'>;

interface SupplierDraftHandlers {
  updateText: (field: SupplierTextFieldKey, value: string) => void;
  updateOrderChannel: (orderChannel: SupplierOrderChannel) => void;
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
  };
}

/**
 * 저장 본문을 만듭니다. real 모드에서는 설정 필드를 숨기므로 본문에도 새 필드를 넣지 않습니다.
 */
function buildSupplierInput(draft: SupplierDraft): AdminSupplierInput {
  return draft;
}

function createDraftHandlers(
  applyChange: (change: (draft: SupplierDraft) => SupplierDraft) => void,
): SupplierDraftHandlers {
  return {
    updateText: (field, value) => applyChange((draft) => ({ ...draft, [field]: value })),
    updateOrderChannel: (orderChannel) => applyChange((draft) => ({ ...draft, orderChannel })),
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
    const supplierInput = buildSupplierInput(createDraft);
    setIsCreating(true);
    setMessage('');
    try {
      await (await getShopApi()).suppliers.saveAdmin(supplierInput);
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
    const supplierInput = buildSupplierInput(editDraft);
    setIsUpdating(true);
    setEditMessage('');
    try {
      await (await getShopApi()).suppliers.saveAdmin(supplierInput);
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
  const renderOrderSettingsFields = () => (
    <p className="text-caption text-text-3 md:col-span-2">{REAL_MODE_SETTINGS_NOTICE}</p>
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
      {renderOrderSettingsFields()}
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
