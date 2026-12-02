import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runWithOrderRecordLock } from './member-record-storage';

const LEGACY_KEYS = ['eum.checkout.orderIdempotency', 'eum.checkout.acceptedOrderNotice'];

describe('과거 빌드 잔여 키 정리', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    vi.resetModules();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('모듈 로드 시 과거 빌드의 잔여 키를 localStorage와 sessionStorage에서 지운다', async () => {
    for (const key of LEGACY_KEYS) {
      window.localStorage.setItem(key, '{"legacy":true}');
      window.sessionStorage.setItem(key, '{"legacy":true}');
    }

    await import('./member-record-storage');

    for (const key of LEGACY_KEYS) {
      expect(window.localStorage.getItem(key)).toBeNull();
      expect(window.sessionStorage.getItem(key)).toBeNull();
    }
  });

  it('잔여 키를 지울 때 현재 회원 키의 기록은 건드리지 않는다', async () => {
    const currentKey = 'eum.checkout.orderRecord.mock.mem-001';
    window.localStorage.setItem(currentKey, '{"keep":true}');
    window.localStorage.setItem(LEGACY_KEYS[0] ?? '', '{"legacy":true}');

    await import('./member-record-storage');

    expect(window.localStorage.getItem(currentKey)).toBe('{"keep":true}');
    expect(window.localStorage.getItem(LEGACY_KEYS[0] ?? '')).toBeNull();
  });

  it('잔여 키를 정리해도 현재 키의 미확인 표식은 남고 답변 잠금도 그대로 유지된다', async () => {
    const attemptedAt = '2026-12-01T10:00:00.000Z';
    const before = await import('./order-idempotency-storage');
    window.localStorage.setItem(
      before.orderRetryStorageKey('mem-001'),
      JSON.stringify({
        memberId: 'mem-001',
        state: 'unknown',
        attemptedAt,
        inFlight: true,
        sentAt: attemptedAt,
      }),
    );
    for (const key of LEGACY_KEYS) window.localStorage.setItem(key, '{"legacy":true}');

    // 모듈을 다시 읽어 로드 시 정리를 한 번 더 돌립니다.
    vi.resetModules();
    const reloaded = await import('./order-idempotency-storage');

    for (const key of LEGACY_KEYS) expect(window.localStorage.getItem(key)).toBeNull();
    const attemptedMs = Date.parse(attemptedAt);
    expect(reloaded.readUnconfirmedOrderState('mem-001', attemptedMs + 60_000)).toEqual({
      kind: 'unverified',
      attemptedAt,
      answerLockedUntil: attemptedMs + 120_000,
    });
  });

  it('저장소 접근이 막혀도 모듈 로드는 실패하지 않는다', async () => {
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError');
    });

    await expect(import('./member-record-storage')).resolves.toBeDefined();
  });
});

describe('runWithOrderRecordLock (navigator.locks 없음)', () => {
  it('잠금 API가 없으면 작업을 호출 시점에 같은 탭에서 동기로 실행한다', () => {
    let isRan = false;

    void runWithOrderRecordLock(() => {
      isRan = true;
    });

    expect(isRan).toBe(true);
  });
});
