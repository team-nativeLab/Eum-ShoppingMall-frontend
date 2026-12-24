import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import { Button } from '@eum/ui/components/Button';
import {
  ADMIN_MEMBER_ROLE_LABEL,
  ADMIN_MEMBER_STATUS_LABEL,
  ADMIN_ORDER_STATUS_LABEL,
  AdminConfirmDialog,
  AdminEmpty,
  AdminError,
  AdminLoading,
  AdminNotice,
  AdminPageHeader,
  AdminPanel,
  formatAdminCurrency,
  formatAdminDate,
  getAdminLabel,
} from '@/components/AdminUI';
import { getShopApi } from '@/lib/shop-api';
import { currentAdminQueryKey, getAdminAuth } from '@/lib/admin-auth';
import type { AdminAssignableRole } from '@eum/api/shop-api';

/** 반환된 회원 정보와 회원별 주문 이력을 표시합니다. */
function RealAdminMemberDetailPage() {
  const { memberId } = useParams();
  const client = useQueryClient();
  const [reason, setReason] = useState('');
  const [message, setMessage] = useState('');
  const [pending, setPending] = useState(false);
  // 상태 변경은 확인 모달을 거친 뒤에만 요청합니다. null이면 모달이 닫혀 있습니다.
  const [pendingStatusChange, setPendingStatusChange] = useState<'ACTIVE' | 'SUSPENDED' | null>(
    null,
  );
  const [pendingRoleChange, setPendingRoleChange] = useState<AdminAssignableRole | null>(null);
  const pendingRef = useRef(false);
  const currentAdmin = useQuery({
    queryKey: currentAdminQueryKey,
    queryFn: async ({ signal }) => (await getAdminAuth()).getCurrentUser({ signal }),
    retry: false,
  });
  const query = useQuery({
    queryKey: ['admin', 'members', 'contract-detail', memberId],
    enabled: Boolean(memberId),
    queryFn: ({ signal }) => {
      if (!memberId) throw new Error('회원 번호가 없습니다.');
      return getShopApi().then((api) => api.adminMembers.getById(memberId, { signal }));
    },
  });
  if (query.isPending) return <AdminLoading label="회원 상세 정보를 불러오고 있습니다." />;
  if (query.isError)
    return (
      <AdminError
        title="회원 정보를 불러오지 못했습니다"
        description="회원 번호와 조회 권한을 확인해 주세요."
        onRetry={() => void query.refetch()}
      />
    );
  const member = query.data;
  const withdrawn = member.status === 'WITHDRAWN';
  const memberIdForMutation = member.id;
  const canChangeStatus =
    memberIdForMutation !== undefined && member.status !== undefined && !withdrawn;
  const canChangeRole =
    currentAdmin.isSuccess &&
    currentAdmin.data?.role === 'SUPER_ADMIN' &&
    Boolean(
      currentAdmin.data.id &&
      member.id &&
      member.id === memberId &&
      currentAdmin.data.id !== member.id,
    ) &&
    (member.role === 'USER' || member.role === 'ADMIN') &&
    (member.status === 'ACTIVE' || member.status === 'SUSPENDED');
  const updateRole = async (role: AdminAssignableRole) => {
    if (
      !canChangeRole ||
      !member.id ||
      member.role === role ||
      (role === 'ADMIN' && member.status === 'SUSPENDED') ||
      pendingRef.current
    )
      return;
    pendingRef.current = true;
    setPending(true);
    setMessage('');
    try {
      await (await getShopApi()).adminMembers.updateRole(member.id, role);
      await Promise.all([
        client.invalidateQueries({ queryKey: ['admin', 'members', 'contract-detail', memberId] }),
        client.invalidateQueries({ queryKey: ['admin', 'members', 'contract-list'] }),
      ]);
      setMessage('회원 권한을 저장했습니다.');
    } catch {
      setMessage('회원 권한을 저장하지 못했습니다. 회원 정보를 확인한 후 다시 시도해 주세요.');
      void query.refetch();
    } finally {
      pendingRef.current = false;
      setPending(false);
    }
  };
  const update = async (status: 'ACTIVE' | 'SUSPENDED') => {
    if (!canChangeStatus || pendingRef.current) return;
    pendingRef.current = true;
    setPending(true);
    setMessage('');
    try {
      await getShopApi().then((api) =>
        api.adminMembers.updateStatus(
          memberIdForMutation,
          status,
          status === 'SUSPENDED' ? reason : undefined,
        ),
      );
      await Promise.all([
        client.invalidateQueries({ queryKey: ['admin', 'members', 'contract-detail', memberId] }),
        client.invalidateQueries({ queryKey: ['admin', 'members', 'contract-list'] }),
      ]);
      setReason('');
      setMessage('회원 상태를 저장했습니다.');
    } catch (e) {
      setMessage(e instanceof Error ? e.message : '회원 상태를 저장하지 못했습니다.');
    } finally {
      pendingRef.current = false;
      setPending(false);
    }
  };
  return (
    <section aria-label="회원 상세">
      <AdminPageHeader
        title={member.name ?? '회원 상세'}
        leading={
          <Link
            to="/members"
            aria-label="회원 목록으로 돌아가기"
            className="rounded-8 border border-line-strong px-12 py-8"
          >
            회원 목록
          </Link>
        }
      />
      <AdminNotice className="mb-16">
        최고 관리자만 다른 회원의 권한을 변경할 수 있습니다.
      </AdminNotice>
      <div className="grid gap-16 lg:grid-cols-2">
        <AdminPanel title="회원 정보">
          <dl className="grid grid-cols-[110px_1fr] gap-12 p-20 text-body-s">
            {member.email !== undefined ? (
              <>
                <dt>이메일</dt>
                <dd>{member.email}</dd>
              </>
            ) : null}
            {member.phone?.trim() ? (
              <>
                <dt>연락처</dt>
                <dd>{member.phone}</dd>
              </>
            ) : null}
            {member.role !== undefined ? (
              <>
                <dt>권한</dt>
                <dd>{getAdminLabel(ADMIN_MEMBER_ROLE_LABEL, member.role)}</dd>
              </>
            ) : null}
            {member.status !== undefined ? (
              <>
                <dt>상태</dt>
                <dd>{getAdminLabel(ADMIN_MEMBER_STATUS_LABEL, member.status)}</dd>
              </>
            ) : null}
            {member.createdAt !== undefined ? (
              <>
                <dt>가입일</dt>
                <dd>{formatAdminDate(member.createdAt)}</dd>
              </>
            ) : null}
            {member.suspensionReason !== undefined ? (
              <>
                <dt>정지 사유</dt>
                <dd>{member.suspensionReason ?? '미제공'}</dd>
              </>
            ) : null}
            {member.withdrawnAt !== undefined ? (
              <>
                <dt>탈퇴일</dt>
                <dd>{member.withdrawnAt ? formatAdminDate(member.withdrawnAt) : '미제공'}</dd>
              </>
            ) : null}
            {member.withdrawalReason !== undefined ? (
              <>
                <dt>탈퇴 사유</dt>
                <dd>{member.withdrawalReason ?? '미제공'}</dd>
              </>
            ) : null}
            {member.withdrawalReasonDetail !== undefined ? (
              <>
                <dt>탈퇴 상세 사유</dt>
                <dd>{member.withdrawalReasonDetail ?? '미제공'}</dd>
              </>
            ) : null}
            {member.pointBalance !== undefined ? (
              <>
                <dt>적립금 잔액</dt>
                <dd>{formatAdminCurrency(member.pointBalance)}</dd>
              </>
            ) : null}
          </dl>
        </AdminPanel>
        <AdminPanel title="권한 변경">
          <div className="p-20">
            <div className="flex flex-wrap gap-8">
              {(['USER', 'ADMIN'] as const).map((role) => (
                <Button
                  key={role}
                  variant="secondary"
                  disabled={
                    !canChangeRole ||
                    pending ||
                    member.role === role ||
                    (role === 'ADMIN' && member.status === 'SUSPENDED')
                  }
                  onClick={() => setPendingRoleChange(role)}
                >
                  {getAdminLabel(ADMIN_MEMBER_ROLE_LABEL, role)} 권한으로 변경
                </Button>
              ))}
            </div>
            {member.status === 'SUSPENDED' ? (
              <p className="mt-8">정지 회원은 관리자 권한으로 변경할 수 없습니다.</p>
            ) : null}
            {!canChangeRole ? (
              <p className="mt-8">현재 계정이나 대상 회원은 권한 변경이 제한됩니다.</p>
            ) : null}
          </div>
        </AdminPanel>
        <AdminPanel title="상태 변경">
          <div className="p-20">
            <label htmlFor="member-suspension-reason">정지 사유 (200자 이내)</label>
            <textarea
              id="member-suspension-reason"
              maxLength={200}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              disabled={!canChangeStatus}
              className="mt-8 w-full rounded-8 border border-line-control p-12"
            />
            <div className="mt-12 flex gap-8">
              <Button
                disabled={!canChangeStatus || pending || !reason.trim()}
                onClick={() => setPendingStatusChange('SUSPENDED')}
              >
                정지
              </Button>
              <Button
                variant="secondary"
                disabled={!canChangeStatus || pending || member.status === 'ACTIVE'}
                onClick={() => setPendingStatusChange('ACTIVE')}
              >
                정상 전환
              </Button>
            </div>
            {withdrawn ? <p className="mt-8">탈퇴 계정 변경은 비활성화되어 있습니다.</p> : null}
            {!withdrawn && !canChangeStatus ? (
              <p className="mt-8">
                회원 ID 또는 상태 정보가 응답에 없어 상태 변경을 사용할 수 없습니다.
              </p>
            ) : null}
            {message ? (
              <p role="status" className="mt-8">
                {message}
              </p>
            ) : null}
          </div>
        </AdminPanel>
      </div>
      <AdminConfirmDialog
        isOpen={pendingRoleChange !== null}
        title="회원 권한을 변경할까요?"
        description={`${member.name ?? '이 회원'}의 권한을 ${pendingRoleChange ? getAdminLabel(ADMIN_MEMBER_ROLE_LABEL, pendingRoleChange) : ''}로 변경합니다.`}
        confirmLabel="권한 변경 저장"
        tone="confirm"
        isPending={pending}
        onCancel={() => setPendingRoleChange(null)}
        onConfirm={() => {
          const role = pendingRoleChange;
          setPendingRoleChange(null);
          if (role) void updateRole(role);
        }}
      />
      <AdminConfirmDialog
        isOpen={pendingStatusChange !== null}
        title={
          pendingStatusChange === 'SUSPENDED'
            ? '회원을 정지할까요?'
            : '회원을 정상 상태로 바꿀까요?'
        }
        description={`${member.name ?? '이 회원'}의 상태를 ${
          pendingStatusChange === 'SUSPENDED' ? '정지' : '정상'
        }으로 서버에 저장합니다.`}
        confirmLabel={pendingStatusChange === 'SUSPENDED' ? '정지 저장' : '정상 전환 저장'}
        tone={pendingStatusChange === 'SUSPENDED' ? 'danger' : 'confirm'}
        isPending={pending}
        onCancel={() => setPendingStatusChange(null)}
        onConfirm={() => {
          const nextStatus = pendingStatusChange;
          setPendingStatusChange(null);
          if (nextStatus) void update(nextStatus);
        }}
      />
      {member.recentOrders !== undefined ? (
        <AdminPanel
          title={`최근 주문 (${member.recentOrders.length})`}
          className="mt-16"
          bodyClassName="overflow-hidden"
        >
          {member.recentOrders.length === 0 ? (
            <AdminEmpty title="최근 주문이 없습니다" />
          ) : (
            <table className="w-full border-collapse text-left text-body-s">
              <thead>
                <tr>
                  {['주문번호', '주문명', '상태', '결제금액', '주문일'].map((x) => (
                    <th key={x} className="px-12 py-10">
                      {x}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {member.recentOrders.map((o, index) => (
                  <tr key={o.id ?? o.orderNo ?? index} className="border-t border-line">
                    <td className="px-12 py-12">
                      {o.orderNo === undefined ? null : o.id !== undefined ? (
                        <Link to={`/orders/${o.id}`} className="text-primary underline">
                          {o.orderNo}
                        </Link>
                      ) : (
                        o.orderNo
                      )}
                    </td>
                    <td className="px-12 py-12">{o.orderName}</td>
                    <td className="px-12 py-12">
                      {getAdminLabel(ADMIN_ORDER_STATUS_LABEL, o.status)}
                    </td>
                    <td className="px-12 py-12">
                      {o.totalAmount !== undefined ? formatAdminCurrency(o.totalAmount) : null}
                    </td>
                    <td className="px-12 py-12">
                      {o.createdAt !== undefined ? formatAdminDate(o.createdAt) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </AdminPanel>
      ) : null}
    </section>
  );
}
export function AdminMemberDetailPage() {
  const { memberId } = useParams();
  return <RealAdminMemberDetailPage key={memberId} />;
}
