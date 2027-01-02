import { Button } from '@eum/ui/components/Button';
import { Modal } from '@eum/ui/components/Modal';
import { queryKeys } from '@eum/api/query-keys';
import type { AdminSupplierInput } from '@eum/api/shop-api';
import type { AdminSupplier, SupplierOrderChannel } from '@eum/api/types';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState, type FormEvent, type ReactNode } from 'react';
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
import {
  MAX_ORDER_DEADLINE_DAYS,
  MIN_ORDER_DEADLINE_DAYS,
  SUPPLIER_FIELD_ORDER,
  parseOrderDeadlineDays,
  validateSupplierFormValues,
  type SupplierFieldErrors,
  type SupplierFieldKey,
  type SupplierFormValues,
} from '@/lib/supplier-form-validation';

const supplierQueryKey = queryKeys.suppliers.adminList;
/** 새 발주처의 기본 마감 기한(일). 서버 기본값과 같습니다. */
const DEFAULT_ORDER_DEADLINE_DAYS_TEXT = '2';
const CREATE_ID_PREFIX = 'supplier-create';
const EDIT_ID_PREFIX = 'supplier-edit';
const SAVE_FAILED_MESSAGE =
  '발주처를 저장하지 못했습니다. 입력 내용을 확인한 뒤 다시 시도해 주세요.';
const UPDATE_FAILED_MESSAGE =
  '발주처 수정에 실패했습니다. 입력 내용을 확인한 뒤 다시 시도해 주세요.';
const REQUIRED_LABEL_CLASS = "after:ml-4 after:text-danger after:content-['*']";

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
  markTouched: (field: SupplierFieldKey) => void;
}

/**
 * 오류는 blur한 필드와 제출 시도 뒤의 전체 필드에만 보여 줍니다.
 * 입력 중에는 오류를 띄우지 않아 타이핑하는 동안 깜빡이지 않습니다.
 */
interface SupplierTouchState {
  submitted: boolean;
  fields: Partial<Record<SupplierFieldKey, true>>;
}

interface SupplierFormView {
  idPrefix: string;
  draft: SupplierDraft;
  handlers: SupplierDraftHandlers;
  errors: SupplierFieldErrors;
  disabled: boolean;
}

interface PageMessage {
  text: string;
  tone: 'success' | 'error';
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

const untouchedState: SupplierTouchState = { submitted: false, fields: {} };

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

function toSupplierFormValues(draft: SupplierDraft): SupplierFormValues {
  return {
    companyName: draft.companyName,
    contactName: draft.contactName,
    contactPhone: draft.contactPhone,
    contactEmail: draft.contactEmail,
    orderChannel: draft.orderChannel,
    orderEmail: draft.orderEmail ?? '',
    orderFax: draft.orderFax ?? '',
    orderDeadlineDays: draft.orderDeadlineDays,
  };
}

function isValidatedField(key: string): key is SupplierFieldKey {
  return (SUPPLIER_FIELD_ORDER as readonly string[]).includes(key);
}

function getShownErrors(
  errors: SupplierFieldErrors,
  touch: SupplierTouchState,
): SupplierFieldErrors {
  const shown: SupplierFieldErrors = {};
  for (const key of SUPPLIER_FIELD_ORDER) {
    const message = errors[key];
    if (message && (touch.submitted || touch.fields[key])) shown[key] = message;
  }
  return shown;
}

function buildFormView(
  idPrefix: string,
  draft: SupplierDraft,
  handlers: SupplierDraftHandlers,
  touch: SupplierTouchState,
  disabled: boolean,
): SupplierFormView {
  const errors = validateSupplierFormValues(toSupplierFormValues(draft));
  return { idPrefix, draft, handlers, errors: getShownErrors(errors, touch), disabled };
}

type SupplierDraftParseResult =
  { isValid: true; input: AdminSupplierInput } | { isValid: false; errors: SupplierFieldErrors };

/** 저장 본문을 만듭니다. 마감 기한은 검증한 정수로 바꿔 보냅니다. */
function parseSupplierDraft(draft: SupplierDraft): SupplierDraftParseResult {
  const errors = validateSupplierFormValues(toSupplierFormValues(draft));
  const orderDeadlineDays = parseOrderDeadlineDays(draft.orderDeadlineDays);
  if (orderDeadlineDays === null || Object.keys(errors).length > 0) {
    return { isValid: false, errors };
  }
  return {
    isValid: true,
    input: { ...draft, orderDeadlineDays, autoOrderEnabled: draft.autoOrderEnabled },
  };
}

/** 첫 오류 필드로 포커스를 옮깁니다. 필드 id는 폼마다 접두사를 붙여 두 폼이 겹치지 않게 합니다. */
function focusFirstError(idPrefix: string, errors: SupplierFieldErrors) {
  const firstKey = SUPPLIER_FIELD_ORDER.find((key) => errors[key]);
  if (!firstKey) return;
  document.getElementById(`${idPrefix}-${firstKey}`)?.focus();
}

function touchField(touch: SupplierTouchState, key: SupplierFieldKey): SupplierTouchState {
  return { ...touch, fields: { ...touch.fields, [key]: true } };
}

function submitAttempted(touch: SupplierTouchState): SupplierTouchState {
  return { ...touch, submitted: true };
}

function createDraftHandlers(
  applyChange: (change: (draft: SupplierDraft) => SupplierDraft) => void,
  markTouched: (field: SupplierFieldKey) => void,
): SupplierDraftHandlers {
  return {
    updateText: (field, value) => applyChange((draft) => ({ ...draft, [field]: value })),
    updateOrderChannel: (orderChannel) => applyChange((draft) => ({ ...draft, orderChannel })),
    updateOrderDeadlineDays: (value) =>
      applyChange((draft) => ({ ...draft, orderDeadlineDays: value })),
    updateAutoOrderEnabled: (isEnabled) =>
      applyChange((draft) => ({ ...draft, autoOrderEnabled: isEnabled })),
    markTouched,
  };
}

export function AdminSuppliersPage() {
  const queryClient = useQueryClient();
  const suppliersQuery = useQuery({
    queryKey: supplierQueryKey,
    queryFn: async ({ signal }) => (await getShopApi()).suppliers.adminList({ signal }),
  });
  const [createDraft, setCreateDraft] = useState<SupplierDraft>(emptyDraft);
  const [createTouch, setCreateTouch] = useState<SupplierTouchState>(untouchedState);
  const [editDraft, setEditDraft] = useState<SupplierDraft | null>(null);
  const [editTouch, setEditTouch] = useState<SupplierTouchState>(untouchedState);
  const [message, setMessage] = useState<PageMessage | null>(null);
  const [editMessage, setEditMessage] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  // 상태 반영 전 연타로 두 번 들어오는 제출을 막습니다.
  const createSubmitLock = useRef(false);
  const updateSubmitLock = useRef(false);
  // 삭제는 확인 모달에서 확인한 뒤에만 요청합니다. null이면 모달이 닫혀 있습니다.
  const [deleteTarget, setDeleteTarget] = useState<AdminSupplier | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const suppliers = suppliersQuery.data ?? [];
  const createHandlers = createDraftHandlers(
    (change) => setCreateDraft(change),
    (key) => setCreateTouch((touch) => touchField(touch, key)),
  );
  const editHandlers = createDraftHandlers(
    (change) => setEditDraft((current) => (current ? change(current) : current)),
    (key) => setEditTouch((touch) => touchField(touch, key)),
  );
  const closeEditModal = () => {
    if (isUpdating) return;
    setEditDraft(null);
    setEditMessage('');
    setEditTouch(untouchedState);
  };
  // 발주처 정보가 바뀌면 발주 관리 묶음도 달라지므로 함께 무효화합니다.
  const invalidateSupplierRelatedQueries = async () => {
    await queryClient.invalidateQueries({ queryKey: supplierQueryKey });
    await queryClient.invalidateQueries({ queryKey: queryKeys.purchaseOrders.all });
  };
  const handleCreate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (createSubmitLock.current) return;
    const parsedDraft = parseSupplierDraft(createDraft);
    if (!parsedDraft.isValid) {
      setCreateTouch(submitAttempted);
      focusFirstError(CREATE_ID_PREFIX, parsedDraft.errors);
      return;
    }
    createSubmitLock.current = true;
    setIsCreating(true);
    setMessage(null);
    try {
      await (await getShopApi()).suppliers.saveAdmin(parsedDraft.input);
      setCreateDraft(emptyDraft);
      setCreateTouch(untouchedState);
      await invalidateSupplierRelatedQueries();
      setMessage({ text: '발주처 정보를 저장했습니다.', tone: 'success' });
    } catch {
      // 입력은 그대로 두고, 서버 원문 대신 안내 문구만 보여 줍니다.
      setMessage({ text: SAVE_FAILED_MESSAGE, tone: 'error' });
    } finally {
      createSubmitLock.current = false;
      setIsCreating(false);
    }
  };
  const handleUpdate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editDraft || updateSubmitLock.current) return;
    const parsedDraft = parseSupplierDraft(editDraft);
    if (!parsedDraft.isValid) {
      setEditTouch(submitAttempted);
      focusFirstError(EDIT_ID_PREFIX, parsedDraft.errors);
      return;
    }
    updateSubmitLock.current = true;
    setIsUpdating(true);
    setEditMessage('');
    try {
      await (await getShopApi()).suppliers.saveAdmin(parsedDraft.input);
      await invalidateSupplierRelatedQueries();
      setEditDraft(null);
      setEditTouch(untouchedState);
      setMessage({ text: '발주처 정보를 수정했습니다.', tone: 'success' });
    } catch {
      setEditMessage(UPDATE_FAILED_MESSAGE);
    } finally {
      updateSubmitLock.current = false;
      setIsUpdating(false);
    }
  };
  const edit = (supplier: AdminSupplier) => {
    setMessage(null);
    setEditMessage('');
    setEditTouch(untouchedState);
    setEditDraft(toSupplierDraft(supplier));
  };
  const remove = async (supplier: AdminSupplier) => {
    if (isDeleting) return;
    setIsDeleting(true);
    setMessage(null);
    try {
      await (await getShopApi()).suppliers.deleteAdmin(supplier.id);
      await invalidateSupplierRelatedQueries();
      setMessage({ text: '발주처를 삭제했습니다.', tone: 'success' });
    } catch (error) {
      setMessage({
        text: error instanceof Error ? error.message : '발주처를 삭제하지 못했습니다.',
        tone: 'error',
      });
    } finally {
      setIsDeleting(false);
      setDeleteTarget(null);
    }
  };

  const renderTextField = (
    view: SupplierFormView,
    label: string,
    key: SupplierTextFieldKey,
    type = 'text',
    required = false,
  ) => {
    const inputId = `${view.idPrefix}-${key}`;
    const errorId = `${inputId}-error`;
    const errorMessage = isValidatedField(key) ? view.errors[key] : undefined;
    return (
      <div className="grid content-start gap-4">
        <label htmlFor={inputId} className={`text-label-s ${required ? REQUIRED_LABEL_CLASS : ''}`}>
          {label}
        </label>
        <input
          id={inputId}
          type={type}
          required={required}
          disabled={view.disabled}
          value={view.draft[key] ?? ''}
          onChange={(event) => view.handlers.updateText(key, event.target.value)}
          onBlur={() => {
            if (isValidatedField(key)) view.handlers.markTouched(key);
          }}
          aria-invalid={errorMessage ? true : undefined}
          aria-describedby={errorMessage ? errorId : undefined}
          className={`h-40 w-full rounded-6 border px-12 text-body-s ${
            errorMessage ? 'border-danger' : 'border-line-control'
          }`}
        />
        {errorMessage ? (
          <p id={errorId} className="text-caption text-danger">
            {errorMessage}
          </p>
        ) : null}
      </div>
    );
  };

  const renderOrderDeadlineField = (view: SupplierFormView) => {
    const inputId = `${view.idPrefix}-orderDeadlineDays`;
    const hintId = `${inputId}-hint`;
    const errorId = `${inputId}-error`;
    const errorMessage = view.errors.orderDeadlineDays;
    return (
      <div className="grid content-start gap-4">
        <label htmlFor={inputId} className={`text-label-s ${REQUIRED_LABEL_CLASS}`}>
          발주 마감 기한
        </label>
        <div className="flex items-center gap-8">
          <input
            id={inputId}
            type="text"
            inputMode="numeric"
            autoComplete="off"
            maxLength={2}
            required
            disabled={view.disabled}
            value={view.draft.orderDeadlineDays}
            onChange={(event) =>
              // 숫자 이외의 문자는 입력되지 않게 걸러서 상태에 넣습니다.
              view.handlers.updateOrderDeadlineDays(event.target.value.replace(/\D/g, ''))
            }
            onBlur={() => view.handlers.markTouched('orderDeadlineDays')}
            aria-invalid={errorMessage ? true : undefined}
            aria-describedby={errorMessage ? `${hintId} ${errorId}` : hintId}
            className={`h-40 w-full rounded-6 border px-12 text-body-s ${
              errorMessage ? 'border-danger' : 'border-line-control'
            }`}
          />
          <span className="shrink-0 text-body-s text-text-2">일</span>
        </div>
        <p id={hintId} className="text-caption text-text-3">
          {MIN_ORDER_DEADLINE_DAYS}~{MAX_ORDER_DEADLINE_DAYS}일 사이의 정수. 발주 관리에서 주문
          수집이 끝나는 시점입니다.
        </p>
        {errorMessage ? (
          <p id={errorId} className="text-caption text-danger">
            {errorMessage}
          </p>
        ) : null}
      </div>
    );
  };

  const renderAutoOrderField = (view: SupplierFormView) => (
    <div className="grid content-start gap-4">
      <span className="text-label-s">자동 발주</span>
      <label className="flex h-40 items-center gap-8 text-body-s">
        <input
          type="checkbox"
          checked={view.draft.autoOrderEnabled}
          disabled={view.disabled}
          onChange={(event) => view.handlers.updateAutoOrderEnabled(event.target.checked)}
        />
        자동 발주 사용
      </label>
      <p className="text-caption text-text-3">
        켜면 마감 후 자동 발주 대상으로 표시됩니다. 발주는 자동으로 보내지 않습니다.
      </p>
    </div>
  );

  const renderSupplierFields = (view: SupplierFormView) => (
    <div className="grid gap-12">
      <p className="text-caption text-text-3">* 표시는 필수 입력 항목입니다.</p>
      <div className="grid gap-12 md:grid-cols-2">
        {renderTextField(view, '회사명', 'companyName', 'text', true)}
        {renderTextField(view, '담당자 이름', 'contactName', 'text', true)}
        {renderTextField(view, '담당자 전화번호', 'contactPhone', 'tel', true)}
        {renderTextField(view, '담당자 이메일', 'contactEmail', 'email', true)}
        <label className="grid content-start gap-4 text-label-s">
          주문 정보 수신 방식
          <AdminSelect
            wrapperClassName="w-full"
            disabled={view.disabled}
            value={view.draft.orderChannel}
            onChange={(event) => {
              const orderChannel: SupplierOrderChannel =
                event.target.value === 'fax' ? 'fax' : 'email';
              view.handlers.updateOrderChannel(orderChannel);
            }}
            className="h-40 rounded-6 border border-line-control bg-bg px-12 text-body-s"
          >
            <option value="email">이메일</option>
            <option value="fax">팩스</option>
          </AdminSelect>
        </label>
        {view.draft.orderChannel === 'email'
          ? renderTextField(view, '주문 수신 이메일', 'orderEmail', 'email', true)
          : renderTextField(view, '주문 수신 팩스 번호', 'orderFax', 'tel', true)}
        {renderOrderDeadlineField(view)}
        {renderAutoOrderField(view)}
        <div className="md:col-span-2">{renderTextField(view, '주소', 'address')}</div>
        <div className="md:col-span-2">{renderTextField(view, '메모', 'memo')}</div>
      </div>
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
          <form onSubmit={handleCreate} noValidate className="grid gap-12 p-16">
            {renderSupplierFields(
              buildFormView(CREATE_ID_PREFIX, createDraft, createHandlers, createTouch, isCreating),
            )}
            <div className="flex items-center justify-between gap-12">
              <div className="min-w-0 text-caption">
                {message ? (
                  <p
                    role={message.tone === 'error' ? 'alert' : 'status'}
                    className={message.tone === 'error' ? 'text-danger' : 'text-text-2'}
                  >
                    {message.text}
                  </p>
                ) : null}
              </div>
              <Button type="submit" disabled={isCreating}>
                {isCreating ? '저장 중' : '저장'}
              </Button>
            </div>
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
          <form id="supplier-edit-form" noValidate onSubmit={handleUpdate}>
            <div className="mt-16 text-body-s">
              {renderSupplierFields(
                buildFormView(EDIT_ID_PREFIX, editDraft, editHandlers, editTouch, isUpdating),
              )}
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
