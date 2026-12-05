import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import { Button } from '@eum/ui/components/Button';
import { Modal } from '@eum/ui/components/Modal';
import {
  AdminEmpty,
  AdminError,
  AdminLoading,
  AdminNotice,
  AdminPageHeader,
  AdminPanel,
  AdminSelect,
  formatAdminCurrency,
  formatAdminDate,
} from '@/components/AdminUI';
import { getShopApi } from '@/lib/shop-api';

/** 반환된 회원 정보와 회원별 주문 이력을 표시합니다. */
function RealAdminMemberDetailPage() {
  const { memberId } = useParams();
  const client = useQueryClient();
  const [reason, setReason] = useState('');
  const [message, setMessage] = useState('');
  const [pending, setPending] = useState(false);
  const pendingRef = useRef(false);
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
        회원 권한은 role API의 권한 의미가 확인될 때까지 조회 전용입니다. 탈퇴 회원은 상태와 권한을
        변경할 수 없습니다.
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
                <dd>{member.role}</dd>
              </>
            ) : null}
            {member.status !== undefined ? (
              <>
                <dt>상태</dt>
                <dd>{member.status}</dd>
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
          </dl>
        </AdminPanel>
        <AdminPanel title="상태 변경">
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
              onClick={() => void update('SUSPENDED')}
            >
              정지
            </Button>
            <Button
              variant="secondary"
              disabled={!canChangeStatus || pending || member.status === 'ACTIVE'}
              onClick={() => void update('ACTIVE')}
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
        </AdminPanel>
      </div>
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
                    <td className="px-12 py-12">{o.status}</td>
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
  return <RealAdminMemberDetailPage />;
}

function MemberAccountPanel() {
  const [accountState, setAccountState] = useState('unchanged');
  const [memo, setMemo] = useState('');
  const [message, setMessage] = useState('');
  const [isWithdrawConfirmOpen, setIsWithdrawConfirmOpen] = useState(false);
  const [withdrawConfirmation, setWithdrawConfirmation] = useState('');
  const closeWithdrawConfirm = () => {
    setIsWithdrawConfirmOpen(false);
    setWithdrawConfirmation('');
  };

  return (
    <AdminPanel title="계정 관리">
      <div className="grid gap-16 px-20 py-16">
        <AdminNotice tone="warning">
          계정 관리 값은 현재 화면에서만 미리보기로 유지됩니다. 회원 계정 변경이나 메일 발송은
          실행되지 않습니다.
        </AdminNotice>
        <label className="grid gap-6 text-label-s">
          계정 상태 미리보기
          <AdminSelect
            value={accountState}
            onChange={(event) => setAccountState(event.target.value)}
            className="h-40 rounded-8 border border-line-control bg-bg px-12 text-body-s"
          >
            <option value="unchanged">상태 미선택</option>
            <option value="active">활성 · 미리보기</option>
            <option value="restricted">이용 제한 · 미리보기</option>
          </AdminSelect>
        </label>
        <label className="grid gap-6 text-label-s">
          관리자 메모 미리보기
          <textarea
            value={memo}
            onChange={(event) => setMemo(event.target.value)}
            placeholder="메모를 입력해 주세요"
            rows={3}
            className="resize-y rounded-8 border border-line-control bg-bg px-12 py-10 text-body-s"
          />
        </label>
        <Button
          onClick={() =>
            setMessage('입력값은 이 화면에만 유지됩니다. 회원 데이터는 변경되지 않았습니다.')
          }
        >
          화면에 임시 반영
        </Button>
        <div className="border-t border-line pt-16">
          <p className="text-label-s">계정 동작 미리보기</p>
          <Button
            variant="secondary"
            isFullWidth
            className="mt-10"
            onClick={() => setMessage('비밀번호 재설정 API가 없어 메일은 발송되지 않았습니다.')}
          >
            비밀번호 재설정 안내 미리보기
          </Button>
        </div>
        <div className="border-t border-line pt-16">
          <p className="text-label-s">회원 탈퇴 처리</p>
          <p className="mt-6 text-caption text-text-3">실제 탈퇴 처리 API는 연결되지 않았습니다.</p>
          <Button
            variant="danger"
            isFullWidth
            className="mt-10"
            onClick={() => {
              setWithdrawConfirmation('');
              setIsWithdrawConfirmOpen(true);
            }}
          >
            탈퇴 처리 안내
          </Button>
        </div>
        {message ? (
          <p role="status" className="text-caption text-warning">
            {message}
          </p>
        ) : null}
      </div>
      <Modal
        isOpen={isWithdrawConfirmOpen}
        onClose={closeWithdrawConfirm}
        title="강제 탈퇴 미리보기 확인"
        actions={
          <>
            <Button variant="secondary" onClick={closeWithdrawConfirm}>
              취소
            </Button>
            <Button
              variant="danger"
              disabled={withdrawConfirmation !== '탈퇴'}
              onClick={() => {
                setMessage(
                  '탈퇴 처리는 실행되지 않았습니다. 실제 회원 데이터는 변경되지 않았습니다.',
                );
                closeWithdrawConfirm();
              }}
            >
              확인 미리보기
            </Button>
          </>
        }
      >
        <div className="mt-16 grid gap-12 text-body-s">
          <AdminNotice tone="warning">
            실제 탈퇴 처리나 API 요청은 실행하지 않는 확인 미리보기입니다.
          </AdminNotice>
          <p>
            실제 서비스에서 탈퇴가 진행되면 쿠폰·포인트 사용, 진행 중 주문 처리, 법정 보관 정보와
            이용 제한에 영향을 줄 수 있습니다. 이 데모에서는 회원 상태나 기록을 변경하지 않습니다.
          </p>
          <label className="grid gap-6">
            계속하려면 <strong>탈퇴</strong>를 입력해 주세요.
            <input
              value={withdrawConfirmation}
              onChange={(event) => setWithdrawConfirmation(event.target.value)}
              className="h-40 rounded-8 border border-line-control bg-bg px-12"
              autoComplete="off"
            />
          </label>
        </div>
      </Modal>
    </AdminPanel>
  );
}
