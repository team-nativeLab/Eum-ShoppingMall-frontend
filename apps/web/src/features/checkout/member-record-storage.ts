import { getWebApiConfig } from '@/lib/api-config';

/**
 * 회원 ID별 브라우저 localStorage 기록입니다. 키는 `<prefix>.<API 모드>.<회원 ID>`로 나뉘어,
 * 한 회원의 쓰기가 다른 회원 값을 건드리지 않고 mock 세션의 기록이 real 세션을 막지 않습니다.
 *
 * 읽기·쓰기는 예외를 밖으로 던지지 않습니다. 형식이 어긋난 값은 추측해 고치지 않고 'corrupt'로 돌려주며,
 * 손상된 회원 항목에는 쓰지 않습니다(차단 유지). 저장소 쓰기가 막힌 환경에서는 같은 값을 모듈 메모리에 두어
 * 이 탭에서만 계속 동작합니다. 이 메모리 기록이 남아 있는 동안 같은 페이지에서는 차단이 유지되며, 탭을 벗어나면 사라집니다.
 */
export type MemberRecordRead<T> =
  { kind: 'absent' } | { kind: 'present'; value: T } | { kind: 'corrupt' };

export interface MemberRecordStore<T> {
  readMember(memberId: string): MemberRecordRead<T>;
  /**
   * 한 회원 항목을 갱신합니다. update가 null을 주면 그 회원 항목을 지웁니다.
   * 이 회원 항목이 손상됐으면 아무것도 쓰지 않습니다.
   */
  updateMember(memberId: string, update: (current: T | null) => T | null): void;
  /** 테스트에서 메모리 대체 상태를 비웁니다. */
  resetMemoryFallback(): void;
}

/** 같은 회원 안의 기록 쓰기를 직렬화하는 Web Locks 이름입니다. */
const ORDER_RECORD_LOCK_NAME = 'eum-order-record';

/**
 * 과거 빌드가 회원 접미사 없이 localStorage·sessionStorage에 쓰던 키입니다. 현재 키 규칙과 맞지 않아 읽히지 않는 잔여 값입니다.
 * 배포 전 브랜치 전제: 구버전 키는 개발 브라우저의 잔여물이며, 운영에 구버전 미확인 표식이 남아 있지 않다고 가정합니다.
 */
const LEGACY_CHECKOUT_KEYS = [
  'eum.checkout.orderIdempotency',
  'eum.checkout.acceptedOrderNotice',
] as const;

/** 회원 항목의 localStorage 키입니다. API 모드를 키에 넣어 mock과 real 기록을 나눕니다. */
export function memberRecordStorageKey(keyPrefix: string, memberId: string): string {
  return `${keyPrefix}.${getWebApiConfig().mode}.${memberId}`;
}

/**
 * 과거 빌드의 잔여 키를 지웁니다. localStorage와 sessionStorage를 각각 따로 시도하므로 한쪽이 막혀도 다른 쪽은 지웁니다.
 * 모듈 로드 때 한 번 호출합니다(아래 호출부 참고).
 */
export function removeLegacyCheckoutKeys(): void {
  for (const readStorage of [() => window.localStorage, () => window.sessionStorage]) {
    try {
      const storage = readStorage();
      for (const key of LEGACY_CHECKOUT_KEYS) storage.removeItem(key);
    } catch {
      // 저장소 접근이 막힌 환경입니다. 잔여 키를 지우지 못해도 현재 기록의 읽기·쓰기에는 영향이 없습니다.
    }
  }
}

if (typeof window !== 'undefined') {
  try {
    removeLegacyCheckoutKeys();
  } catch {
    // 정리 실패는 화면 동작을 막지 않습니다.
  }
}

/**
 * 저장 기록 쓰기를 같은 잠금 안에서 실행합니다. navigator.locks가 없으면 판정·표식을 같은 탭에서 동기로만 처리합니다.
 * 탭 간 원자성 없음(보안 컨텍스트 밖 환경): navigator.locks는 보안 컨텍스트에서만 있으므로, 그 밖의 환경에서는 여러 탭의 동시 제출을 막지 못합니다.
 * 추가 차단 정책은 두지 않았습니다.
 * 결과는 항상 Promise로 돌려주므로 호출하는 쪽은 await로 쓰기 완료를 기다릴 수 있습니다.
 */
export function runWithOrderRecordLock<T>(task: () => T): Promise<T> {
  const locks: LockManager | undefined = globalThis.navigator?.locks;
  if (!locks) return new Promise<T>((resolve) => resolve(task()));
  return locks.request(ORDER_RECORD_LOCK_NAME, async () => task());
}

export function createMemberRecordStore<T>(
  keyPrefix: string,
  isRecord: (value: unknown) => value is T,
): MemberRecordStore<T> {
  /** 저장소 쓰기가 실패한 회원의 값입니다(null은 삭제 표식). 쓰기가 성공하면 지웁니다. */
  const memoryOverrides = new Map<string, T | null>();

  function readStoredMember(
    memberId: string,
  ):
    | { kind: 'unreadable' }
    | { kind: 'absent' }
    | { kind: 'present'; value: T }
    | { kind: 'corrupt' } {
    let raw: string | null;
    try {
      raw = window.localStorage.getItem(memberRecordStorageKey(keyPrefix, memberId));
    } catch {
      return { kind: 'unreadable' };
    }
    if (raw === null) return { kind: 'absent' };
    try {
      const parsed: unknown = JSON.parse(raw);
      return isRecord(parsed) ? { kind: 'present', value: parsed } : { kind: 'corrupt' };
    } catch {
      return { kind: 'corrupt' };
    }
  }

  function readMember(memberId: string): MemberRecordRead<T> {
    if (memoryOverrides.has(memberId)) {
      const value = memoryOverrides.get(memberId);
      return value ? { kind: 'present', value } : { kind: 'absent' };
    }
    const stored = readStoredMember(memberId);
    if (stored.kind === 'unreadable') return { kind: 'absent' };
    return stored;
  }

  return {
    readMember,
    updateMember(memberId, update) {
      const read = readMember(memberId);
      // 손상된 항목은 덮어쓰지 않습니다. 덮어쓰면 차단 근거가 사라지기 때문입니다.
      if (read.kind === 'corrupt') return;
      const next = update(read.kind === 'present' ? read.value : null);
      try {
        const key = memberRecordStorageKey(keyPrefix, memberId);
        if (next) window.localStorage.setItem(key, JSON.stringify(next));
        else window.localStorage.removeItem(key);
        memoryOverrides.delete(memberId);
      } catch {
        // 저장소 접근이 막힌 환경입니다. 같은 값을 이 탭의 메모리에서 계속 씁니다.
        memoryOverrides.set(memberId, next);
      }
    },
    resetMemoryFallback() {
      memoryOverrides.clear();
    },
  };
}
