import { isValidOrderNo } from '@eum/api/order-no';
import { createMemberRecordStore, memberRecordStorageKey } from './member-record-storage';

/**
 * 주문 접수 알림을 회원 ID별로 브라우저 localStorage에 둡니다(키: 접두사·API 모드·회원 ID). 다른 회원의 알림은 보이지 않습니다.
 * 회원마다 알림은 하나이며, 새 알림이 생기면 같은 회원의 이전 알림을 덮습니다.
 */
export const ACCEPTED_ORDER_NOTICE_STORAGE_PREFIX = 'eum.checkout.acceptedOrderNotice';

/** 회원의 접수 알림 저장 키입니다. 테스트와 화면이 같은 키 규칙을 씁니다. */
export function acceptedOrderNoticeStorageKey(memberId: string): string {
  return memberRecordStorageKey(ACCEPTED_ORDER_NOTICE_STORAGE_PREFIX, memberId);
}

/**
 * accepted는 접수가 확인된 주문입니다. 주문번호를 아는 경우에만 담고, 주문 내역에서 사용자가 "접수됨"을 고른 경우에는 없습니다.
 * orderNo는 있을 때 isValidOrderNo를 통과한 값만 저장합니다.
 * unverified는 서버 접수 여부를 알 수 없는 주문입니다. 확인 필요 기록과 함께 지워집니다.
 */
export type OrderNotice =
  | { kind: 'accepted'; memberId: string; orderNo?: string; createdAt: string }
  | { kind: 'unverified'; memberId: string; createdAt: string };

function isOrderNotice(value: unknown): value is OrderNotice {
  if (typeof value !== 'object' || value === null) return false;
  const notice: Record<string, unknown> = { ...value };
  if (typeof notice.memberId !== 'string' || typeof notice.createdAt !== 'string') return false;
  if (notice.kind === 'unverified') return true;
  if (notice.kind !== 'accepted') return false;
  return notice.orderNo === undefined || isValidOrderNo(notice.orderNo);
}

const noticeStore = createMemberRecordStore<OrderNotice>(
  ACCEPTED_ORDER_NOTICE_STORAGE_PREFIX,
  isOrderNotice,
);

/** 회원의 알림을 기록합니다. orderNo 형식이 어긋나면 저장하지 않습니다. 저장 실패는 메모리로 대체합니다. */
export function writeOrderNotice(notice: OrderNotice): void {
  if (notice.kind === 'accepted' && notice.orderNo !== undefined && !isValidOrderNo(notice.orderNo))
    return;
  noticeStore.updateMember(notice.memberId, () => notice);
}

/** 해당 회원의 알림을 읽습니다. 다른 회원의 알림은 돌려주지 않습니다. */
export function readOrderNotice(memberId: string): OrderNotice | null {
  const read = noticeStore.readMember(memberId);
  return read.kind === 'present' ? read.value : null;
}

/** 접수 확인 알림(unverified)만 지웁니다. 확인 필요 기록을 지울 때 함께 씁니다. */
export function clearUnverifiedOrderNotice(memberId: string): void {
  noticeStore.updateMember(memberId, (current) =>
    current?.kind === 'unverified' ? null : current,
  );
}

/** 접수 완료 알림(accepted)만 지웁니다. 로그아웃이나 회원 전환 때 이전 회원 알림을 정리합니다. 확인 필요 알림은 남깁니다. */
export function clearAcceptedOrderNoticeOf(memberId: string): void {
  noticeStore.updateMember(memberId, (current) => (current?.kind === 'accepted' ? null : current));
}

/**
 * 회원의 알림을 모두 지웁니다. 실제 탈퇴 API 성공 뒤에만 호출합니다(현재 탈퇴 API가 없어 호출처는 없습니다).
 */
export function clearOrderNoticesOfMember(memberId: string): void {
  noticeStore.updateMember(memberId, () => null);
}

export function resetOrderNoticeMemoryForTests(): void {
  noticeStore.resetMemoryFallback();
}
