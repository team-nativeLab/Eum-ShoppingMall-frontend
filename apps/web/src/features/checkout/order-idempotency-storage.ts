import { isValidOrderNo } from '@eum/api/order-no';
import {
  clearUnverifiedOrderNotice,
  clearOrderNoticesOfMember,
  resetOrderNoticeMemoryForTests,
  writeOrderNotice,
} from './accepted-order-notice';
import {
  createMemberRecordStore,
  memberRecordStorageKey,
  type MemberRecordRead,
} from './member-record-storage';

/**
 * 접수 여부를 모르는 주문 표식(미확인 표식)을 회원 ID별로 브라우저 localStorage에 둡니다.
 * 저장 키는 `<접두사>.real.<회원 ID>` 형식으로 회원별 분리됩니다. 저장 값에는 fingerprint 해시와 재시도 키를 넣지 않습니다.
 */
export const ORDER_RECORD_STORAGE_PREFIX = 'eum.checkout.orderRecord';

/** 미확인 표식의 저장 키입니다. 테스트와 화면이 같은 키 규칙을 씁니다. */
export function orderRetryStorageKey(memberId: string): string {
  return memberRecordStorageKey(ORDER_RECORD_STORAGE_PREFIX, memberId);
}

/**
 * 일반 재시도 키(접수 여부가 확실한 실패 뒤의 재사용)의 한도입니다. 페이지 메모리의 키에만 적용합니다.
 * 키를 만든 시각(createdAt)부터 이 시간이 지나면 재사용하지 않습니다.
 */
export const ORDER_IDEMPOTENCY_TTL_MS = 30 * 60 * 1000;

/**
 * 요청을 보낸 뒤 응답이 없는 진행 중 표식(inFlight)에 답변을 막는 시간입니다.
 * 이 시간이 지나면 같은 회원이 목록을 보고 답할 수 있습니다(응답이 끝내 오지 않은 경우의 출구).
 */
export const ORDER_IN_FLIGHT_GUARD_MS = 2 * 60 * 1000;

/**
 * 주문 생성 요청의 클라이언트 타임아웃입니다. 2분 진행 중 가드(ORDER_IN_FLIGHT_GUARD_MS)보다 짧아야 합니다.
 * 타임아웃으로 끊은 요청은 서버 처리 여부를 모르므로 미확인 표식으로 남기고, 진행 중 가드를 2분까지 유지합니다.
 */
export const ORDER_REQUEST_TIMEOUT_MS = 90 * 1000;

/**
 * 접수 여부를 알 수 없는 주문의 저장 표식입니다. 해시·재시도 키·상품 정보는 담지 않습니다.
 * 사용자가 주문 내역에서 "접수됨" 또는 "접수 안 됨"을 고를 때까지 남으며, 남아 있는 동안 이 회원의 새 주문은 모두 막힙니다.
 * - attemptedAt: 이 시도의 식별자이자 시각입니다.
 * - inFlight/sentAt: 요청을 보내기 직전에 true와 그 시각을 남깁니다. 전송 뒤 접수 여부를 모르게 된 표식도 true로 남겨 sentAt 기준 2분 가드를 유지합니다.
 *   sentAt이 2분 이내인 진행 중 표식에서는 답변을 막습니다.
 */
export interface StoredUnknownOrderAttempt {
  memberId: string;
  state: 'unknown';
  attemptedAt: string;
  inFlight?: boolean;
  sentAt?: string;
}

/**
 * 같은 페이지 메모리에만 두는 일반 재시도 키입니다. 저장소에는 쓰지 않습니다.
 * fingerprintHash는 같은 전송 값인지 판정할 때 이 메모리에서만 계산합니다.
 */
export interface StoredOrderIdempotency {
  fingerprintHash: string;
  key: string;
  /** 키를 만든 시각(ISO 8601)입니다. */
  createdAt: string;
}

/**
 * 재사용 판정 결과입니다.
 * - reuse: 같은 페이지 메모리의 키이고 같은 전송 값이며 TTL 안일 때만 같은 키를 씁니다.
 * - blocked: 접수 여부를 모르는 주문이 있거나 저장 값이 손상됐습니다. 같은 내용이라도 새 주문을 보내지 않습니다.
 * - new: 새 키를 만듭니다.
 */
export type OrderRetryDecision =
  { kind: 'new' } | { kind: 'blocked' } | { kind: 'reuse'; key: string; createdAt: string };

export interface OrderRetryLookup {
  /** fingerprint의 SHA-256 해시입니다. 해시를 못 구했으면 null입니다. */
  fingerprintHash: string | null;
  /** 이 회원의 미확인 표식 읽기 결과입니다. */
  stored: MemberRecordRead<StoredUnknownOrderAttempt>;
  /** 같은 페이지 메모리의 일반 재시도 키입니다. 없으면 null입니다. */
  idempotency: StoredOrderIdempotency | null;
  now: number;
}

/**
 * 주문 내역 패널에서 사용자가 고른 답입니다.
 * - accepted: 주문 목록에서 고른 주문번호를 함께 줍니다. 형식 검증을 통과한 번호만 씁니다.
 * - notAccepted: 같은 주문이 목록에 없다고 확인한 답입니다.
 */
export type UnknownOrderAnswer = { kind: 'accepted'; orderNo: string } | { kind: 'notAccepted' };

/** 패널이 그릴 미확인 표식 상태입니다. corrupt면 안내만 보여 주고 답변을 받지 않습니다. */
export type UnconfirmedOrderState =
  | { kind: 'none' }
  | { kind: 'corrupt' }
  | { kind: 'unverified'; attemptedAt: string; answerLockedUntil: number | null };

/** 요청을 보내도 된다고 판정된 시도입니다. 키와 시각은 응답 처리 때 같은 시도인지 가리는 데 씁니다. */
export interface StartedOrderAttempt {
  memberId: string;
  key: string;
  attemptedAt: string;
}

const memoryIdempotencyByMember = new Map<string, StoredOrderIdempotency>();

const orderRetryStore = createMemberRecordStore<StoredUnknownOrderAttempt>(
  ORDER_RECORD_STORAGE_PREFIX,
  isStoredUnknownAttempt,
);

function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isStoredUnknownAttempt(value: unknown): value is StoredUnknownOrderAttempt {
  return (
    isObjectRecord(value) &&
    typeof value.memberId === 'string' &&
    value.state === 'unknown' &&
    typeof value.attemptedAt === 'string' &&
    (value.inFlight === undefined || typeof value.inFlight === 'boolean') &&
    (value.sentAt === undefined || typeof value.sentAt === 'string')
  );
}

/** fingerprint의 SHA-256 16진 문자열입니다. 보안 컨텍스트가 아니어서 subtle을 쓸 수 없으면 null입니다. */
export async function hashOrderFingerprint(fingerprint: string): Promise<string | null> {
  try {
    const subtle = globalThis.crypto?.subtle;
    if (!subtle) return null;
    const digest = await subtle.digest('SHA-256', new TextEncoder().encode(fingerprint));
    return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join(
      '',
    );
  } catch {
    return null;
  }
}

function isIdempotencyExpired(idempotency: StoredOrderIdempotency, now: number): boolean {
  const createdAtMs = Date.parse(idempotency.createdAt);
  return Number.isNaN(createdAtMs) || now - createdAtMs >= ORDER_IDEMPOTENCY_TTL_MS;
}

/**
 * 진행 중 표식이면 답변을 풀 수 있는 시각(ms)을 돌려줍니다. 진행 중이 아니거나 sentAt을 읽을 수 없으면 null입니다.
 * 살아 있는 요청을 가리키는 표식만 잠급니다.
 */
function inFlightAnswerLockedUntil(marker: StoredUnknownOrderAttempt): number | null {
  if (marker.inFlight !== true || marker.sentAt === undefined) return null;
  const sentAtMs = Date.parse(marker.sentAt);
  return Number.isNaN(sentAtMs) ? null : sentAtMs + ORDER_IN_FLIGHT_GUARD_MS;
}

function isInFlightLocked(marker: StoredUnknownOrderAttempt, now: number): boolean {
  const lockedUntil = inFlightAnswerLockedUntil(marker);
  return lockedUntil !== null && now < lockedUntil;
}

/**
 * 이 회원이 보낼 주문의 재시도 키를 고릅니다.
 * - 미확인 표식이 있거나 저장 값이 손상됐으면 같은 내용이어도 막습니다. 키도 재사용하지 않습니다(fail-closed).
 * - 없으면 같은 페이지 메모리의 키가 같은 전송 값이고 TTL 안일 때만 재사용합니다.
 */
export function decideOrderRetry(lookup: OrderRetryLookup): OrderRetryDecision {
  const { fingerprintHash, stored, idempotency, now } = lookup;
  if (stored.kind !== 'absent') return { kind: 'blocked' };
  if (
    idempotency &&
    fingerprintHash !== null &&
    idempotency.fingerprintHash === fingerprintHash &&
    !isIdempotencyExpired(idempotency, now)
  ) {
    return { kind: 'reuse', key: idempotency.key, createdAt: idempotency.createdAt };
  }
  return { kind: 'new' };
}

/** 같은 페이지 메모리의 일반 재시도 키를 읽습니다. TTL이 지났으면 지우고 null을 돌려줍니다. */
export function readMemoryOrderIdempotency(
  memberId: string,
  now: number = Date.now(),
): StoredOrderIdempotency | null {
  const entry = memoryIdempotencyByMember.get(memberId);
  if (!entry) return null;
  if (isIdempotencyExpired(entry, now)) {
    memoryIdempotencyByMember.delete(memberId);
    return null;
  }
  return entry;
}

/** 이 회원의 미확인 표식을 읽습니다. 회원 ID가 키와 다르면 손상으로 봅니다. */
export function readStoredOrderRetry(
  memberId: string,
): MemberRecordRead<StoredUnknownOrderAttempt> {
  const read = orderRetryStore.readMember(memberId);
  if (read.kind === 'present' && read.value.memberId !== memberId) return { kind: 'corrupt' };
  return read;
}

/** 이 회원에게 접수 여부를 모르는 주문이 있거나 저장 값이 손상됐는지 봅니다. */
export function hasUnconfirmedOrderAttempt(memberId: string): boolean {
  return readStoredOrderRetry(memberId).kind !== 'absent';
}

/** 패널이 그릴 상태입니다. answerLockedUntil이 있으면 진행 중 응답을 기다리는 중이라 답변을 잠급니다(해제 시각은 읽는 시점 기준 미래일 때만 줍니다). */
export function readUnconfirmedOrderState(
  memberId: string,
  now: number = Date.now(),
): UnconfirmedOrderState {
  const read = readStoredOrderRetry(memberId);
  if (read.kind === 'absent') return { kind: 'none' };
  if (read.kind === 'corrupt') return { kind: 'corrupt' };
  const lockedUntil = inFlightAnswerLockedUntil(read.value);
  return {
    kind: 'unverified',
    attemptedAt: read.value.attemptedAt,
    answerLockedUntil: lockedUntil !== null && now < lockedUntil ? lockedUntil : null,
  };
}

/**
 * 요청을 보내기 직전의 판정과 기록을 한 번에 합니다. 판정과 진행 중 표식 기록은 같은 동기 블록에서 일어납니다.
 * 막히면 null을 돌려주고 아무것도 쓰지 않습니다. 호출하는 쪽은 runWithOrderRecordLock 안에서 부릅니다.
 */
export function startOrderAttempt(input: {
  memberId: string;
  fingerprintHash: string | null;
  attemptedAt: string;
  now: number;
  createKey: () => string;
}): StartedOrderAttempt | null {
  const { memberId, fingerprintHash, attemptedAt, now } = input;
  const decision = decideOrderRetry({
    fingerprintHash,
    stored: readStoredOrderRetry(memberId),
    idempotency: readMemoryOrderIdempotency(memberId, now),
    now,
  });
  if (decision.kind === 'blocked') return null;
  // 키 생성이 실패해도 표식이 남지 않도록 표식 기록보다 먼저 키를 만듭니다.
  const key = decision.kind === 'reuse' ? decision.key : input.createKey();
  const createdAt = decision.kind === 'reuse' ? decision.createdAt : attemptedAt;
  if (!markOrderAttemptInFlight(memberId, attemptedAt, attemptedAt)) return null;
  // 해시를 못 구했으면 같은 전송 값인지 판정할 근거가 없으므로 일반 키를 페이지 메모리에 남기지 않습니다.
  if (fingerprintHash !== null) {
    memoryIdempotencyByMember.set(memberId, { fingerprintHash, key, createdAt });
  }
  return { memberId, key, attemptedAt };
}

/**
 * 요청을 보내기 직전에 진행 중 표식을 남깁니다. 다른 시도의 표식이 있으면 쓰지 않고 false를 돌려줍니다.
 * 손상된 저장 값이 있어도 쓰지 않습니다.
 */
function markOrderAttemptInFlight(memberId: string, attemptedAt: string, sentAt: string): boolean {
  const read = readStoredOrderRetry(memberId);
  if (read.kind === 'corrupt') return false;
  if (read.kind === 'present' && read.value.attemptedAt !== attemptedAt) return false;
  orderRetryStore.updateMember(memberId, () => ({
    memberId,
    state: 'unknown',
    attemptedAt,
    inFlight: true,
    sentAt,
  }));
  return true;
}

/**
 * 요청 전에 실패했거나 서버가 처리 전 거절(INVALID_CREDENTIALS, 401)을 확정한 경우 이 시도가 남긴 진행 중 표식만 되돌립니다.
 * 401은 백엔드 확인 필요(처리 전 거절인지 보장되는지 서버 계약 미확인)입니다. 429는 처리 여부가 보장되지 않으므로 여기서 되돌리지 않습니다.
 * 다른 시도의 표식과 손상된 저장 값은 건드리지 않습니다.
 */
export function revertOrderAttemptInFlight(memberId: string, attemptedAt: string): void {
  const read = readStoredOrderRetry(memberId);
  if (read.kind !== 'present' || read.value.attemptedAt !== attemptedAt) return;
  orderRetryStore.updateMember(memberId, () => null);
}

/**
 * 요청을 보냈지만 접수 여부를 모르게 됐을 때(403, 429, 네트워크, 5xx, 409, 응답 형식 오류, 타임아웃 등) 이 시도의 표식을 미확인으로 확정합니다.
 * 같은 시도의 표식이면 처음 시각을 유지하고, 표식이 없으면 만듭니다. 다른 시도의 표식은 덮어쓰지 않습니다.
 * 이 시도의 메모리 재시도 키는 지웁니다. 접수 여부를 모르는 키를 다시 쓰지 않도록 하기 위함입니다.
 * 전송 뒤 접수 여부를 모르는 모든 경우(타임아웃·네트워크·5xx·403·429 등)에 씁니다. 표식은 진행 중(inFlight)으로 남깁니다.
 * 시도 시각은 요청을 보낸 시각(sentAt)과 같으므로 답변은 보낸 시각부터 2분이 지나야 열립니다.
 */
export function recordOrderAttemptUnverified(
  memberId: string,
  attempt: { attemptedAt: string; key: string },
): void {
  dropMemoryKeyIfSame(memberId, attempt.key);
  const read = readStoredOrderRetry(memberId);
  if (read.kind === 'corrupt') return;
  if (read.kind === 'present' && read.value.attemptedAt !== attempt.attemptedAt) return;
  orderRetryStore.updateMember(memberId, () => ({
    memberId,
    state: 'unknown',
    attemptedAt: attempt.attemptedAt,
    inFlight: true,
    sentAt: attempt.attemptedAt,
  }));
}

/**
 * 서버가 주문을 만들지 않았다고 확정한 경우에 이 시도의 기록만 지웁니다. 확정 기준은 order-failure.ts의 분류(rejected·notProcessed)입니다.
 * 메모리 재시도 키는 키가 같을 때만, 미확인 표식은 시도 시각이 같을 때만 지웁니다.
 */
export function clearOwnOrderAttempt(
  memberId: string,
  attempt: { key: string; attemptedAt: string },
): void {
  dropMemoryKeyIfSame(memberId, attempt.key);
  const read = readStoredOrderRetry(memberId);
  if (read.kind !== 'present' || read.value.attemptedAt !== attempt.attemptedAt) return;
  orderRetryStore.updateMember(memberId, () => null);
  clearUnverifiedOrderNotice(memberId);
}

/**
 * 주문 내역 패널에서 사용자가 답한 경우입니다. 이 회원의 미확인 표식과 메모리 재시도 키를 지워 차단을 풉니다.
 * - 저장 값이 손상됐거나, 진행 중 표식이 2분 안이면 아무것도 쓰지 않고 false를 돌려줍니다.
 * - accepted는 검증을 통과한 주문번호로 접수 알림을 남깁니다. 번호가 검증을 통과하지 못하면 false입니다.
 */
export function answerUnknownOrderAttempt(
  memberId: string,
  answer: UnknownOrderAnswer,
  answeredAt: string,
  now: number = Date.now(),
): boolean {
  const read = readStoredOrderRetry(memberId);
  if (read.kind !== 'present') return false;
  if (isInFlightLocked(read.value, now)) return false;
  if (answer.kind === 'accepted' && !isValidOrderNo(answer.orderNo)) return false;
  orderRetryStore.updateMember(memberId, () => null);
  memoryIdempotencyByMember.delete(memberId);
  clearUnverifiedOrderNotice(memberId);
  if (answer.kind === 'accepted') {
    writeOrderNotice({
      kind: 'accepted',
      memberId,
      orderNo: answer.orderNo,
      createdAt: answeredAt,
    });
  }
  return true;
}

/**
 * 이 회원의 주문 재시도 기록(미확인 표식·메모리 키)과 주문 알림을 모두 지웁니다.
 * 현재 데모 탈퇴 흐름에서는 부르지 않습니다(실제 탈퇴 API가 없음). 실제 탈퇴 API 성공 뒤에만 호출합니다.
 * 손상된 저장 값이 있으면 아무것도 지우지 않습니다.
 */
export function purgeOrderRecordsForMember(memberId: string): void {
  if (readStoredOrderRetry(memberId).kind === 'corrupt') return;
  orderRetryStore.updateMember(memberId, () => null);
  memoryIdempotencyByMember.delete(memberId);
  clearOrderNoticesOfMember(memberId);
}

/**
 * 로그아웃, 세션 만료, 회원 전환 때 페이지 메모리의 일반 재시도 키를 모두 지웁니다.
 * 미확인 표식은 회원 ID에 묶여 있어 남겨 두므로, 같은 회원이 다시 들어와도 차단이 유지됩니다.
 */
export function dropOrderIdempotencyForAllMembers(): void {
  memoryIdempotencyByMember.clear();
}

function dropMemoryKeyIfSame(memberId: string, key: string): void {
  if (memoryIdempotencyByMember.get(memberId)?.key === key) {
    memoryIdempotencyByMember.delete(memberId);
  }
}

export function resetOrderRetryMemoryForTests(): void {
  orderRetryStore.resetMemoryFallback();
  memoryIdempotencyByMember.clear();
  resetOrderNoticeMemoryForTests();
}
