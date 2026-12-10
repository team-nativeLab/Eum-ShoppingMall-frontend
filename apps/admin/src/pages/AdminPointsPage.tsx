import { useEffect, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError } from '@eum/api/errors';
import type { AdminPoint } from '@eum/api/types';
import { Button } from '@eum/ui/components/Button';
import { Modal } from '@eum/ui/components/Modal';
import { Pagination } from '@eum/ui/components/Pagination';
import type { AdminUser } from '@eum/api/types';
import {
  AdminConfirmDialog,
  AdminEmpty,
  AdminError,
  AdminLoading,
  AdminNotice,
  AdminPageHeader,
  formatAdminCurrency,
  formatAdminDateTime,
} from '@/components/AdminUI';
import { getShopApi } from '@/lib/shop-api';
import { currentAdminQueryKey, getAdminAuth } from '@/lib/admin-auth';

const UNCERTAIN_ADJUSTMENT_MEMBER_KEY = 'admin.points.unresolvedAdjustmentMemberIds.v2';
const POINTS_ADJUSTMENT_LOCK_NAME = 'admin-points-adjustment';

interface UncertainAdjustmentState {
  memberIds: string[];
  createdAtByMemberId: Record<string, string>;
  storageAvailable: boolean;
}

function getUncertainAdjustmentStorageKey(adminId: string): string {
  return `${UNCERTAIN_ADJUSTMENT_MEMBER_KEY}.${encodeURIComponent(adminId)}`;
}

function readUncertainAdjustmentState(storageKey: string): UncertainAdjustmentState {
  try {
    const storedValue = window.localStorage.getItem(storageKey);
    if (!storedValue) return { memberIds: [], createdAtByMemberId: {}, storageAvailable: true };

    const parsedValue: unknown = JSON.parse(storedValue);
    if (
      !parsedValue ||
      typeof parsedValue !== 'object' ||
      !('entries' in parsedValue) ||
      !Array.isArray(parsedValue.entries) ||
      !parsedValue.entries.every(
        (entry) =>
          entry &&
          typeof entry === 'object' &&
          'memberId' in entry &&
          typeof entry.memberId === 'string' &&
          /^\d+$/.test(entry.memberId) &&
          'createdAt' in entry &&
          typeof entry.createdAt === 'string',
      )
    ) {
      return { memberIds: [], createdAtByMemberId: {}, storageAvailable: false };
    }
    const entries = parsedValue.entries as { memberId: string; createdAt: string }[];
    const createdAtByMemberId: Record<string, string> = {};
    for (const entry of entries) createdAtByMemberId[entry.memberId] = entry.createdAt;
    return {
      memberIds: Object.keys(createdAtByMemberId),
      createdAtByMemberId,
      storageAvailable: true,
    };
  } catch {
    return { memberIds: [], createdAtByMemberId: {}, storageAvailable: false };
  }
}

function persistUncertainAdjustmentMemberIds(
  storageKey: string,
  memberIds: string[],
  currentCreatedAtByMemberId: Record<string, string>,
): boolean {
  try {
    window.localStorage.setItem(
      storageKey,
      JSON.stringify({
        entries: [...new Set(memberIds)].map((memberId) => ({
          memberId,
          createdAt: currentCreatedAtByMemberId[memberId] ?? new Date().toISOString(),
        })),
      }),
    );
    return true;
  } catch {
    return false;
  }
}

interface PointDraft {
  memberId: string;
  direction: 'add' | 'subtract';
  amount: string;
  reason: string;
  description: string;
  expiresAt: string;
}

function emptyDraft(): PointDraft {
  return {
    memberId: '',
    direction: 'add',
    amount: '',
    reason: '',
    description: '',
    expiresAt: '',
  };
}

export function AdminPointsPage() {
  const queryClient = useQueryClient();
  const [uncertainAdjustmentState, setUncertainAdjustmentState] = useState(
    (): UncertainAdjustmentState => ({
      memberIds: [],
      createdAtByMemberId: {},
      storageAvailable: false,
    }),
  );
  const currentAdminQuery = useQuery<AdminUser | null>({
    queryKey: currentAdminQueryKey,
    queryFn: async ({ signal }) => (await getAdminAuth()).getCurrentUser({ signal }),
  });
  const adminId = currentAdminQuery.data?.id;
  const uncertainAdjustmentStorageKey = adminId ? getUncertainAdjustmentStorageKey(adminId) : null;
  const [memberIdInput, setMemberIdInput] = useState(
    () => uncertainAdjustmentState.memberIds[0] ?? '',
  );
  const [memberIdFilter, setMemberIdFilter] = useState(
    () => uncertainAdjustmentState.memberIds[0] ?? '',
  );
  const [page, setPage] = useState(1);
  const [draft, setDraft] = useState<PointDraft | null>(null);
  const [message, setMessage] = useState('');
  // window.confirm 대신 쓰는 확인 모달. run은 확인 버튼을 눌렀을 때만 실행됩니다.
  const [pendingConfirm, setPendingConfirm] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    run: () => void;
  } | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const { memberIds: uncertainMemberIds, storageAvailable } = uncertainAdjustmentState;
  useEffect(() => {
    if (!uncertainAdjustmentStorageKey) {
      // The account identity arrives asynchronously; refresh this snapshot when it changes.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setUncertainAdjustmentState({
        memberIds: [],
        createdAtByMemberId: {},
        storageAvailable: false,
      });
      return;
    }
    const loadedState = readUncertainAdjustmentState(uncertainAdjustmentStorageKey);
    setUncertainAdjustmentState(loadedState);
    if (loadedState.memberIds[0]) {
      setMemberIdInput(loadedState.memberIds[0]);
      setMemberIdFilter(loadedState.memberIds[0]);
    }
  }, [uncertainAdjustmentStorageKey]);
  useEffect(() => {
    if (!uncertainAdjustmentStorageKey) return;
    const handleStorageChange = (event: StorageEvent) => {
      try {
        if (
          event.storageArea !== window.localStorage ||
          (event.key !== uncertainAdjustmentStorageKey && event.key !== null)
        )
          return;
        if (event.key === null || event.newValue === null) {
          setUncertainAdjustmentState((current) => ({
            memberIds: current.memberIds,
            createdAtByMemberId: current.createdAtByMemberId,
            storageAvailable: false,
          }));
          return;
        }
        const nextState = readUncertainAdjustmentState(uncertainAdjustmentStorageKey);
        setUncertainAdjustmentState(nextState);
        if (nextState.memberIds[0]) {
          setMemberIdInput(nextState.memberIds[0]);
          setMemberIdFilter(nextState.memberIds[0]);
        }
      } catch {
        setUncertainAdjustmentState({
          memberIds: [],
          createdAtByMemberId: {},
          storageAvailable: false,
        });
      }
    };
    window.addEventListener('storage', handleStorageChange);
    return () => window.removeEventListener('storage', handleStorageChange);
  }, [uncertainAdjustmentStorageKey]);
  const pageSize = 20;
  const pointsQuery = useQuery({
    queryKey: ['admin', 'points', page, pageSize, memberIdFilter],
    queryFn: async ({ signal }) =>
      (await getShopApi()).points.adminListPage(
        { memberId: memberIdFilter || undefined, page: page - 1, size: pageSize },
        { signal },
      ),
  });

  const closeEditor = () => {
    if (!isSaving) setDraft(null);
  };

  const submitAdjustment = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!draft || isSaving) return;
    const memberId = draft.memberId.trim();
    const amountInput = Number(draft.amount);
    if (
      !/^\d+$/.test(memberId) ||
      !Number.isSafeInteger(Number(memberId)) ||
      Number(memberId) <= 0
    ) {
      setMessage('회원 ID는 1 이상의 안전한 정수로 입력해 주세요.');
      return;
    }
    if (!storageAvailable) {
      setMessage(
        '현재 관리자 계정 또는 이 계정의 미확정 잠금 상태를 확인할 수 없어 적립금 조정을 시작할 수 없습니다.',
      );
      return;
    }
    if (!uncertainAdjustmentStorageKey) {
      setMessage('현재 관리자 계정을 확인할 수 없어 적립금 조정을 시작할 수 없습니다.');
      return;
    }
    if (uncertainMemberIds.includes(memberId)) {
      setMessage(
        '이 회원의 이전 조정 결과가 확인되지 않았습니다. 적립금 내역을 확인하기 전까지 재조정할 수 없습니다.',
      );
      return;
    }
    if (!Number.isSafeInteger(amountInput) || amountInput <= 0 || amountInput > 1_000_000_000) {
      setMessage('적립금 조정 금액은 1원부터 10억 원까지 입력해 주세요.');
      return;
    }
    if (!draft.reason.trim()) {
      setMessage('관리자 전용 조정 사유를 입력해 주세요.');
      return;
    }
    const amount = draft.direction === 'add' ? amountInput : -amountInput;
    const expiresAt = draft.expiresAt ? new Date(draft.expiresAt).toISOString() : null;
    const amountText = `${draft.direction === 'add' ? '지급' : '차감'} ${formatAdminCurrency(amountInput)}`;
    const confirmDescription = `회원 ID ${memberId}에게 적립금 ${amountText}을(를) 적용할까요? 이 변경은 서버 원장에 기록됩니다.`;
    const executeAdjustment = async () => {
      let adjustmentLockManager: LockManager | null = null;
      try {
        if (typeof navigator !== 'undefined') adjustmentLockManager = navigator.locks;
      } catch {
        adjustmentLockManager = null;
      }
      if (!adjustmentLockManager) {
        setMessage(
          '이 브라우저에서 탭 간 적립금 조정 잠금을 사용할 수 없어 요청을 보내지 않았습니다.',
        );
        return;
      }
      setIsSaving(true);
      setMessage('');
      try {
        await adjustmentLockManager.request(
          POINTS_ADJUSTMENT_LOCK_NAME,
          { mode: 'exclusive' },
          async (lock) => {
            if (!lock) {
              setMessage('탭 간 적립금 조정 잠금을 얻지 못해 요청을 보내지 않았습니다.');
              return;
            }

            const latestUncertainAdjustmentState = readUncertainAdjustmentState(
              uncertainAdjustmentStorageKey,
            );
            setUncertainAdjustmentState(latestUncertainAdjustmentState);
            if (!latestUncertainAdjustmentState.storageAvailable) {
              setMessage(
                '브라우저에서 최신 미확정 조정 잠금 상태를 확인할 수 없어 적립금 조정을 시작하지 않았습니다.',
              );
              return;
            }
            if (latestUncertainAdjustmentState.memberIds.includes(memberId)) {
              setMessage(
                '다른 탭에서 이 회원의 조정 요청 결과를 확인 중입니다. 적립금 내역을 확인하기 전까지 재조정할 수 없습니다.',
              );
              return;
            }

            const reservedMemberIds = [...latestUncertainAdjustmentState.memberIds, memberId];
            if (
              !persistUncertainAdjustmentMemberIds(
                uncertainAdjustmentStorageKey,
                reservedMemberIds,
                latestUncertainAdjustmentState.createdAtByMemberId,
              )
            ) {
              setUncertainAdjustmentState({
                memberIds: latestUncertainAdjustmentState.memberIds,
                createdAtByMemberId: latestUncertainAdjustmentState.createdAtByMemberId,
                storageAvailable: false,
              });
              setMessage(
                '브라우저에서 미확정 조정 잠금을 저장할 수 없어 적립금 조정을 시작하지 않았습니다.',
              );
              return;
            }
            const reservedState = readUncertainAdjustmentState(uncertainAdjustmentStorageKey);
            setUncertainAdjustmentState(reservedState);

            try {
              await (
                await getShopApi()
              ).points.adjustAdmin({
                memberId,
                amount,
                reason: draft.reason.trim(),
                description: draft.description.trim() || undefined,
                expiresAt,
              });
              setMemberIdInput(memberId);
              setMemberIdFilter(memberId);
              setPage(1);
              await queryClient.invalidateQueries({ queryKey: ['admin', 'points'] });
              const remainingMemberIds = reservedMemberIds.filter(
                (lockedMemberId) => lockedMemberId !== memberId,
              );
              const isStorageAvailable = persistUncertainAdjustmentMemberIds(
                uncertainAdjustmentStorageKey,
                remainingMemberIds,
                reservedState.createdAtByMemberId,
              );
              if (isStorageAvailable) {
                setUncertainAdjustmentState({
                  memberIds: remainingMemberIds,
                  createdAtByMemberId: Object.fromEntries(
                    Object.entries(reservedState.createdAtByMemberId).filter(([lockedMemberId]) =>
                      remainingMemberIds.includes(lockedMemberId),
                    ),
                  ),
                  storageAvailable: true,
                });
              } else {
                setUncertainAdjustmentState({
                  memberIds: reservedMemberIds,
                  createdAtByMemberId: reservedState.createdAtByMemberId,
                  storageAvailable: false,
                });
              }
              setDraft(null);
              setMessage(
                isStorageAvailable
                  ? `회원 ID ${memberId} 적립금 ${amountText}을 서버 원장에 기록했습니다.`
                  : `회원 ID ${memberId} 적립금 ${amountText}은 서버 원장에 기록됐지만 안전 잠금을 정리할 수 없습니다. 적립금 내역을 확인해 잠금을 해제해 주세요.`,
              );
            } catch (error) {
              if (
                error instanceof ApiError &&
                error.code === 'VALIDATION' &&
                error.status === undefined
              ) {
                const remainingMemberIds = reservedMemberIds.filter(
                  (lockedMemberId) => lockedMemberId !== memberId,
                );
                const remainingCreatedAtByMemberId = Object.fromEntries(
                  Object.entries(reservedState.createdAtByMemberId).filter(([lockedMemberId]) =>
                    remainingMemberIds.includes(lockedMemberId),
                  ),
                );
                const isStorageAvailable = persistUncertainAdjustmentMemberIds(
                  uncertainAdjustmentStorageKey,
                  remainingMemberIds,
                  remainingCreatedAtByMemberId,
                );
                setUncertainAdjustmentState({
                  memberIds: isStorageAvailable ? remainingMemberIds : reservedMemberIds,
                  createdAtByMemberId: isStorageAvailable
                    ? remainingCreatedAtByMemberId
                    : reservedState.createdAtByMemberId,
                  storageAvailable: isStorageAvailable,
                });
                setMessage(
                  isStorageAvailable
                    ? '전송 전 입력 검증에서 요청이 거부되어 잠금을 해제했습니다. 입력값을 확인해 주세요.'
                    : '전송 전 요청은 거부됐지만 브라우저 잠금을 정리하지 못했습니다. 저장소와 잠금 상태를 확인해 주세요.',
                );
                return;
              }
              const isStorageAvailable = persistUncertainAdjustmentMemberIds(
                uncertainAdjustmentStorageKey,
                reservedMemberIds,
                reservedState.createdAtByMemberId,
              );
              setMemberIdInput(memberId);
              setMemberIdFilter(memberId);
              setPage(1);
              setDraft(null);
              setUncertainAdjustmentState({
                memberIds: reservedMemberIds,
                createdAtByMemberId: reservedState.createdAtByMemberId,
                storageAvailable: isStorageAvailable,
              });
              setMessage(
                isStorageAvailable
                  ? error instanceof ApiError && error.serverCode === 'POINTS_INSUFFICIENT'
                    ? `회원 ID ${memberId}의 서버 응답은 차감 불가를 알렸지만, 결과 확인 전까지 미확정 잠금을 유지합니다. 원장과 운영 기록을 확인해 주세요.`
                    : `회원 ID ${memberId}의 조정 요청 이후 오류가 발생했습니다. 상태 코드와 관계없이 결과가 확인될 때까지 미확정 잠금을 유지합니다. 원장과 운영 기록을 확인해 주세요.`
                  : `회원 ID ${memberId}의 조정 결과가 불명확하고 잠금 저장도 확인되지 않습니다. 추가 조정을 중단하고 원장과 운영 기록을 확인해 주세요.`,
              );
              await queryClient.invalidateQueries({ queryKey: ['admin', 'points'] });
            }
          },
        );
      } catch {
        setUncertainAdjustmentState({
          memberIds: uncertainMemberIds,
          createdAtByMemberId: uncertainAdjustmentState.createdAtByMemberId,
          storageAvailable: false,
        });
        setMessage(
          '탭 간 적립금 잠금을 처리하지 못해 요청을 보내지 않았습니다. 새로고침 후 다시 확인해 주세요.',
        );
      } finally {
        setIsSaving(false);
      }
    };
    setPendingConfirm({
      title: '적립금을 조정할까요?',
      description: confirmDescription,
      confirmLabel: '조정 적용',
      run: () => void executeAdjustment(),
    });
  };

  if (pointsQuery.isPending) return <AdminLoading label="적립금 내역을 불러오고 있습니다." />;
  if (pointsQuery.isError)
    return (
      <AdminError
        title="적립금 내역을 불러오지 못했습니다"
        onRetry={() => void pointsQuery.refetch()}
      />
    );

  const result = pointsQuery.data;
  const points = result?.content ?? [];
  const totalElements = result?.totalElements ?? 0;
  const totalPages = Math.max(1, result?.totalPages ?? 1);
  return (
    <section aria-label="적립금 관리">
      <AdminPageHeader
        title="적립금 관리"
        description={`내역 ${totalElements.toLocaleString('ko-KR')}건`}
        action={
          <Button
            type="button"
            disabled={!storageAvailable || isSaving}
            onClick={() => {
              setMessage('');
              setDraft(emptyDraft());
            }}
          >
            적립금 조정
          </Button>
        }
      />
      <AdminNotice tone="info" className="mb-16">
        지급 금액은 양수, 차감 금액은 음수로 서버 원장에 저장합니다. 차감 사유는 관리자에게만
        표시되고, 설명은 회원의 적립금 내역에 보입니다. 요청 응답이 끊기거나 결과가 불명확하면
        재조정하지 말고 해당 회원의 최신 원장과 운영 기록을 먼저 확인해 주세요. 중복 방지 잠금은 이
        브라우저의 탭에서만 공유되므로 다른 기기나 브라우저에서도 같은 회원을 조정하지 마세요.
      </AdminNotice>
      {!storageAvailable || uncertainMemberIds.length > 0 ? (
        <div className="mb-16 grid gap-12">
          {!storageAvailable ? (
            <AdminNotice tone="warning">
              미확정 조정 잠금 상태를 읽거나 저장할 수 없습니다. 적립금 조정은 중단되며 브라우저
              저장소가 복구된 뒤 내역을 확인해 주세요.
            </AdminNotice>
          ) : null}
          {uncertainMemberIds.map((uncertainMemberId) => (
            <div key={uncertainMemberId} className="grid gap-8">
              <AdminNotice tone="warning">
                회원 ID {uncertainMemberId}의 조정 요청 결과가 불명확합니다. 다시 요청하지 마세요.
                아래 최신 원장 내역과 운영 기록을 먼저 대조해 주세요. 확인 전까지 이 브라우저에서
                해당 회원의 재조정을 차단합니다. 이 잠금은 다른 브라우저나 기기에는 적용되지
                않습니다. 현재 관리자 계정별로 저장한 잠금이며, 기록 시각은{' '}
                {formatAdminDateTime(
                  uncertainAdjustmentState.createdAtByMemberId[uncertainMemberId] ?? '',
                )}
                입니다.
              </AdminNotice>
              {memberIdFilter === uncertainMemberId ? (
                <div className="flex flex-wrap items-center gap-8">
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={
                      isSaving || !storageAvailable || pointsQuery.isFetching || pointsQuery.isError
                    }
                    onClick={() => {
                      setPendingConfirm({
                        title: '반영을 확인했나요?',
                        description: `회원 ID ${uncertainMemberId}의 최신 원장에서 이전 조정이 반영된 것을 확인했습니까? 확인 후 잠금을 해제하면 다음 조정 요청을 새로 보낼 수 있습니다.`,
                        confirmLabel: '반영 확인 · 잠금 해제',
                        run: () => {
                          const remainingMemberIds = uncertainMemberIds.filter(
                            (memberId) => memberId !== uncertainMemberId,
                          );
                          const remainingCreatedAtByMemberId = Object.fromEntries(
                            Object.entries(uncertainAdjustmentState.createdAtByMemberId).filter(
                              ([memberId]) => remainingMemberIds.includes(memberId),
                            ),
                          );
                          if (
                            !uncertainAdjustmentStorageKey ||
                            !persistUncertainAdjustmentMemberIds(
                              uncertainAdjustmentStorageKey,
                              remainingMemberIds,
                              remainingCreatedAtByMemberId,
                            )
                          ) {
                            setUncertainAdjustmentState({
                              memberIds: uncertainMemberIds,
                              createdAtByMemberId: uncertainAdjustmentState.createdAtByMemberId,
                              storageAvailable: false,
                            });
                            setMessage('브라우저 저장소를 쓸 수 없어 잠금을 해제하지 않았습니다.');
                            return;
                          }
                          setUncertainAdjustmentState({
                            memberIds: remainingMemberIds,
                            createdAtByMemberId: remainingCreatedAtByMemberId,
                            storageAvailable: true,
                          });
                          setMessage('원장 내역을 확인해 미확정 조정을 해제했습니다.');
                        },
                      });
                    }}
                  >
                    반영 확인 · 잠금 해제
                  </Button>
                  <Button
                    type="button"
                    disabled={
                      isSaving || !storageAvailable || pointsQuery.isFetching || pointsQuery.isError
                    }
                    onClick={() => {
                      setPendingConfirm({
                        title: '미반영을 확인했나요?',
                        description: `회원 ID ${uncertainMemberId}의 최신 원장 내역을 확인했고, 이전 조정이 반영되지 않은 것을 확인했습니까?`,
                        confirmLabel: '미반영 확인 · 잠금 해제',
                        run: () => {
                          const remainingMemberIds = uncertainMemberIds.filter(
                            (memberId) => memberId !== uncertainMemberId,
                          );
                          const remainingCreatedAtByMemberId = Object.fromEntries(
                            Object.entries(uncertainAdjustmentState.createdAtByMemberId).filter(
                              ([memberId]) => remainingMemberIds.includes(memberId),
                            ),
                          );
                          if (
                            !uncertainAdjustmentStorageKey ||
                            !persistUncertainAdjustmentMemberIds(
                              uncertainAdjustmentStorageKey,
                              remainingMemberIds,
                              remainingCreatedAtByMemberId,
                            )
                          ) {
                            setUncertainAdjustmentState({
                              memberIds: uncertainMemberIds,
                              createdAtByMemberId: uncertainAdjustmentState.createdAtByMemberId,
                              storageAvailable: false,
                            });
                            setMessage('브라우저 저장소를 쓸 수 없어 잠금을 해제하지 않았습니다.');
                            return;
                          }
                          setUncertainAdjustmentState({
                            memberIds: remainingMemberIds,
                            createdAtByMemberId: remainingCreatedAtByMemberId,
                            storageAvailable: true,
                          });
                          setMessage(
                            '미반영 내역 확인을 기록했습니다. 필요하면 새 조정을 진행할 수 있습니다.',
                          );
                        },
                      });
                    }}
                  >
                    미반영 확인 · 잠금 해제
                  </Button>
                </div>
              ) : (
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => {
                    setMemberIdInput(uncertainMemberId);
                    setMemberIdFilter(uncertainMemberId);
                    setPage(1);
                  }}
                >
                  회원 ID {uncertainMemberId} 원장 내역 조회
                </Button>
              )}
            </div>
          ))}
        </div>
      ) : null}
      {message ? (
        <p role="status" className="mb-12 text-body-s text-text-2">
          {message}
        </p>
      ) : null}
      <form
        className="mb-16 flex flex-wrap items-end gap-8 rounded-12 border border-line bg-bg p-12"
        onSubmit={(event) => {
          event.preventDefault();
          const normalizedMemberId = memberIdInput.trim();
          if (normalizedMemberId && !/^\d+$/.test(normalizedMemberId)) {
            setMessage('회원 ID는 숫자로 입력해 주세요.');
            return;
          }
          setMessage('');
          setMemberIdFilter(normalizedMemberId);
          setPage(1);
        }}
      >
        <label className="grid gap-4 text-label-s" htmlFor="admin-points-member-id">
          회원 ID로 조회
          <input
            id="admin-points-member-id"
            inputMode="numeric"
            value={memberIdInput}
            onChange={(event) => setMemberIdInput(event.target.value)}
            className="h-40 w-220 rounded-8 border border-line-control px-10"
          />
        </label>
        <Button type="submit" variant="secondary">
          조회
        </Button>
        <Button
          type="button"
          variant="ghost"
          onClick={() => {
            setMemberIdInput('');
            setMemberIdFilter('');
            setPage(1);
          }}
        >
          전체 내역
        </Button>
      </form>
      {points.length === 0 ? (
        <AdminEmpty
          title={memberIdFilter ? '해당 회원의 내역이 없습니다' : '적립금 내역이 없습니다'}
          description="검색 조건을 확인하거나 회원 ID를 비우고 전체 내역을 조회해 주세요."
        />
      ) : (
        <div className="overflow-x-auto rounded-12 border border-line bg-bg">
          <table className="w-full min-w-760 border-collapse text-left text-body-s">
            <thead className="bg-surface text-label-s text-text-2">
              <tr>
                {[
                  '발생 시각',
                  '회원 ID',
                  '금액',
                  '회원 표시 문구',
                  '관리자 사유',
                  '소멸 예정',
                  '주문',
                ].map((heading) => (
                  <th key={heading} scope="col" className="px-12 py-12">
                    {heading}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {points.map((point: AdminPoint) => (
                <tr key={point.id} className="border-t border-line">
                  <td className="px-12 py-12 whitespace-nowrap">
                    {formatAdminDateTime(point.occurredAt)}
                  </td>
                  <td className="px-12 py-12">{point.memberId}</td>
                  <td
                    className={`px-12 py-12 font-medium ${point.amount < 0 ? 'text-danger' : 'text-success'}`}
                  >
                    {point.amount > 0 ? '+' : ''}
                    {formatAdminCurrency(point.amount)}
                  </td>
                  <td className="px-12 py-12">{point.description || '미제공'}</td>
                  <td className="px-12 py-12">{point.reason || '미제공'}</td>
                  <td className="px-12 py-12 whitespace-nowrap">
                    {point.expiresAt ? formatAdminDateTime(point.expiresAt) : '없음'}
                  </td>
                  <td className="px-12 py-12">{point.orderId ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {totalPages > 1 ? (
        <Pagination
          currentPage={page}
          totalPages={totalPages}
          onPageChange={setPage}
          className="mt-20 flex justify-center"
        />
      ) : null}
      <Modal
        isOpen={draft !== null}
        onClose={closeEditor}
        title="적립금 조정"
        description={
          uncertainMemberIds.includes(draft?.memberId.trim() ?? '')
            ? '이 회원은 이전 조정 결과를 확인할 때까지 재조정할 수 없습니다.'
            : !storageAvailable
              ? '브라우저 저장소에서 조정 잠금을 확인할 수 없어 적립금 조정이 중단되었습니다.'
              : '회원 잔액과 원장에 즉시 반영됩니다. 회원 ID와 금액을 확인한 뒤 제출해 주세요.'
        }
        actions={
          <>
            <Button type="button" variant="secondary" disabled={isSaving} onClick={closeEditor}>
              취소
            </Button>
            <Button
              type="submit"
              form="admin-point-adjustment"
              disabled={
                isSaving ||
                !storageAvailable ||
                uncertainMemberIds.includes(draft?.memberId.trim() ?? '')
              }
            >
              {isSaving ? '저장 중…' : '조정 적용'}
            </Button>
          </>
        }
      >
        {draft ? (
          <form
            id="admin-point-adjustment"
            onSubmit={(event) => void submitAdjustment(event)}
            className="mt-16 grid gap-12"
          >
            <label className="grid gap-4 text-label-s" htmlFor="admin-point-adjust-member">
              회원 ID
              <input
                id="admin-point-adjust-member"
                required
                inputMode="numeric"
                value={draft.memberId}
                onChange={(event) => setDraft({ ...draft, memberId: event.target.value })}
                className="h-40 rounded-8 border border-line-control px-10"
              />
            </label>
            <label className="grid gap-4 text-label-s" htmlFor="admin-point-direction">
              조정 방향
              <select
                id="admin-point-direction"
                value={draft.direction}
                onChange={(event) =>
                  setDraft({ ...draft, direction: event.target.value as PointDraft['direction'] })
                }
                className="h-40 rounded-8 border border-line-control px-10"
              >
                <option value="add">지급 (양수)</option>
                <option value="subtract">차감 (음수)</option>
              </select>
            </label>
            <label className="grid gap-4 text-label-s" htmlFor="admin-point-amount">
              금액 (원, 0보다 큰 정수)
              <input
                id="admin-point-amount"
                required
                type="number"
                min={1}
                max={1_000_000_000}
                step="1"
                value={draft.amount}
                onChange={(event) => setDraft({ ...draft, amount: event.target.value })}
                className="h-40 rounded-8 border border-line-control px-10"
              />
            </label>
            <label className="grid gap-4 text-label-s" htmlFor="admin-point-reason">
              관리자 조정 사유
              <input
                id="admin-point-reason"
                required
                maxLength={200}
                value={draft.reason}
                onChange={(event) => setDraft({ ...draft, reason: event.target.value })}
                className="h-40 rounded-8 border border-line-control px-10"
              />
            </label>
            <label className="grid gap-4 text-label-s" htmlFor="admin-point-description">
              회원에게 보일 문구 (선택)
              <input
                id="admin-point-description"
                maxLength={100}
                value={draft.description}
                onChange={(event) => setDraft({ ...draft, description: event.target.value })}
                className="h-40 rounded-8 border border-line-control px-10"
              />
            </label>
            <label className="grid gap-4 text-label-s" htmlFor="admin-point-expires-at">
              소멸 예정 시각 (안내용, 선택)
              <input
                id="admin-point-expires-at"
                type="datetime-local"
                value={draft.expiresAt}
                onChange={(event) => setDraft({ ...draft, expiresAt: event.target.value })}
                className="h-40 rounded-8 border border-line-control px-10"
              />
            </label>
          </form>
        ) : null}
      </Modal>
      <AdminConfirmDialog
        isOpen={pendingConfirm !== null}
        title={pendingConfirm?.title ?? ''}
        description={pendingConfirm?.description}
        confirmLabel={pendingConfirm?.confirmLabel ?? '확인'}
        isPending={isSaving}
        onCancel={() => setPendingConfirm(null)}
        onConfirm={() => {
          const run = pendingConfirm?.run;
          setPendingConfirm(null);
          run?.();
        }}
      />
    </section>
  );
}
