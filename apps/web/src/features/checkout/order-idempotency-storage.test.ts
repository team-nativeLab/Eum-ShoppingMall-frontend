import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  acceptedOrderNoticeStorageKey,
  readOrderNotice,
  writeOrderNotice,
} from './accepted-order-notice';
import { memberRecordStorageKey, runWithOrderRecordLock } from './member-record-storage';
import {
  ORDER_IDEMPOTENCY_TTL_MS,
  ORDER_IN_FLIGHT_GUARD_MS,
  answerUnknownOrderAttempt,
  clearOwnOrderAttempt,
  decideOrderRetry,
  dropOrderIdempotencyForAllMembers,
  hasUnconfirmedOrderAttempt,
  orderRetryStorageKey,
  purgeOrderRecordsForMember,
  readMemoryOrderIdempotency,
  readStoredOrderRetry,
  readUnconfirmedOrderState,
  recordOrderAttemptUnverified,
  resetOrderRetryMemoryForTests,
  revertOrderAttemptInFlight,
  startOrderAttempt,
  type StoredUnknownOrderAttempt,
} from './order-idempotency-storage';

const apiMode = vi.hoisted(() => ({ mode: 'mock' as 'mock' | 'real' }));
vi.mock('@/lib/api-config', () => ({ getWebApiConfig: () => ({ mode: apiMode.mode }) }));

const now = Date.parse('2026-12-01T10:00:00.000Z');
const attemptedAt = new Date(now - 60 * 1000).toISOString();
const freshCreatedAt = new Date(now - 5 * 60 * 1000).toISOString();
const expiredCreatedAt = new Date(now - ORDER_IDEMPOTENCY_TTL_MS - 1000).toISOString();
const HASH_A = 'a'.repeat(64);
const HASH_B = 'b'.repeat(64);

function readRawRecord(memberId: string): Record<string, unknown> | undefined {
  const raw = window.localStorage.getItem(orderRetryStorageKey(memberId));
  return raw === null ? undefined : (JSON.parse(raw) as Record<string, unknown>);
}

function writeRawRecord(memberId: string, value: unknown): void {
  window.localStorage.setItem(orderRetryStorageKey(memberId), JSON.stringify(value));
}

function unknownMarker(
  memberId: string,
  overrides: Partial<StoredUnknownOrderAttempt> = {},
): StoredUnknownOrderAttempt {
  return { memberId, state: 'unknown', attemptedAt, ...overrides };
}

function memoryEntry(key: string, fingerprintHash = HASH_A) {
  return { fingerprintHash, key, createdAt: freshCreatedAt };
}

function start(memberId: string, fingerprintHash: string | null = HASH_A, key = 'key-1') {
  return startOrderAttempt({
    memberId,
    fingerprintHash,
    attemptedAt,
    now,
    createKey: () => key,
  });
}

beforeEach(() => {
  window.localStorage.clear();
  resetOrderRetryMemoryForTests();
});

afterEach(() => {
  vi.restoreAllMocks();
  Reflect.deleteProperty(globalThis.navigator, 'locks');
});

describe('decideOrderRetry', () => {
  it('같은 페이지 메모리의 같은 전송 값 키는 TTL 안에서 재사용한다', () => {
    expect(
      decideOrderRetry({
        fingerprintHash: HASH_A,
        stored: { kind: 'absent' },
        idempotency: memoryEntry('key-1'),
        now,
      }),
    ).toEqual({ kind: 'reuse', key: 'key-1', createdAt: freshCreatedAt });
  });

  it('TTL이 지난 메모리 키이거나 전송 값이 다르면 새 키를 쓴다', () => {
    expect(
      decideOrderRetry({
        fingerprintHash: HASH_A,
        stored: { kind: 'absent' },
        idempotency: { fingerprintHash: HASH_A, key: 'key-1', createdAt: expiredCreatedAt },
        now,
      }),
    ).toEqual({ kind: 'new' });
    expect(
      decideOrderRetry({
        fingerprintHash: HASH_B,
        stored: { kind: 'absent' },
        idempotency: memoryEntry('key-1', HASH_A),
        now,
      }),
    ).toEqual({ kind: 'new' });
  });

  it('미확인 표식이 있으면 같은 내용이어도 막고 키를 재사용하지 않는다', () => {
    expect(
      decideOrderRetry({
        fingerprintHash: HASH_A,
        stored: { kind: 'present', value: unknownMarker('member-a') },
        idempotency: memoryEntry('key-1'),
        now,
      }),
    ).toEqual({ kind: 'blocked' });
  });

  it('저장 값이 손상됐으면 같은 회원의 주문을 막는다(fail-closed)', () => {
    expect(
      decideOrderRetry({
        fingerprintHash: HASH_A,
        stored: { kind: 'corrupt' },
        idempotency: null,
        now,
      }),
    ).toEqual({ kind: 'blocked' });
  });

  it('해시를 구하지 못하면 메모리 키와 같다고 보지 않는다', () => {
    expect(
      decideOrderRetry({
        fingerprintHash: null,
        stored: { kind: 'absent' },
        idempotency: memoryEntry('key-1'),
        now,
      }),
    ).toEqual({ kind: 'new' });
  });
});

describe('저장 값과 시도 기록', () => {
  it('저장 값 어디에도 fingerprint 해시와 재시도 키가 없다', () => {
    start('member-a', HASH_A, 'key-secret');

    const raw = window.localStorage.getItem(orderRetryStorageKey('member-a')) ?? '';
    expect(raw).not.toContain(HASH_A);
    expect(raw).not.toContain('key-secret');
    expect(readRawRecord('member-a')).toEqual({
      memberId: 'member-a',
      state: 'unknown',
      attemptedAt,
      inFlight: true,
      sentAt: attemptedAt,
    });
  });

  it('진행 중 표식을 남긴 뒤 같은 회원의 두 번째 시도는 막힌다', () => {
    expect(start('member-a', HASH_A, 'key-1')).not.toBeNull();
    expect(start('member-a', HASH_A, 'key-2')).toBeNull();
  });

  it('회원마다 키가 다르고 API mode does not create a separate storage namespace', () => {
    apiMode.mode = 'mock';
    const mockKeyA = orderRetryStorageKey('member-a');
    const mockKeyB = orderRetryStorageKey('member-b');
    apiMode.mode = 'real';
    const realKeyA = orderRetryStorageKey('member-a');
    apiMode.mode = 'mock';

    expect(mockKeyA).not.toBe(mockKeyB);
    expect(mockKeyA).toBe(realKeyA);
    expect(acceptedOrderNoticeStorageKey('member-a')).not.toBe(realKeyA);
    expect(memberRecordStorageKey('eum.x', 'member-a')).toContain('member-a');
  });

  it('회원 A의 쓰기는 회원 B의 기록을 건드리지 않는다', () => {
    writeRawRecord('member-b', unknownMarker('member-b'));

    start('member-a', HASH_A, 'key-a');
    clearOwnOrderAttempt('member-a', { key: 'key-a', attemptedAt });
    dropOrderIdempotencyForAllMembers();

    expect(readStoredOrderRetry('member-b')).toEqual({
      kind: 'present',
      value: unknownMarker('member-b'),
    });
  });

  it('요청 전 실패 되돌림 저장 함수는 이 시도의 진행 중 표식만 되돌리고, 같은 페이지 키는 남긴다', () => {
    start('member-a', HASH_A, 'key-1');

    revertOrderAttemptInFlight('member-a', attemptedAt);

    expect(hasUnconfirmedOrderAttempt('member-a')).toBe(false);
    expect(readMemoryOrderIdempotency('member-a', now)).toMatchObject({ key: 'key-1' });
    expect(start('member-a', HASH_A, 'key-2')).toMatchObject({ key: 'key-1' });
  });

  it('되돌리기는 다른 시도의 표식을 지우지 않는다', () => {
    writeRawRecord(
      'member-a',
      unknownMarker('member-a', { attemptedAt: '2026-12-01T09:00:00.000Z' }),
    );

    revertOrderAttemptInFlight('member-a', attemptedAt);

    expect(hasUnconfirmedOrderAttempt('member-a')).toBe(true);
  });

  it('접수 여부를 모르게 된 시도(403·5xx 등)는 진행 중 가드가 붙은 미확인 표식을 남기고 메모리 키는 지운다', () => {
    start('member-a', HASH_A, 'key-1');

    recordOrderAttemptUnverified('member-a', { attemptedAt, key: 'key-1' });

    expect(readRawRecord('member-a')).toEqual({
      memberId: 'member-a',
      state: 'unknown',
      attemptedAt,
      inFlight: true,
      sentAt: attemptedAt,
    });
    expect(readMemoryOrderIdempotency('member-a', now)).toBeNull();
  });

  it('확정 정리는 이 시도의 시각이 같은 표식만 지운다', () => {
    start('member-a', HASH_A, 'key-1');

    clearOwnOrderAttempt('member-a', { key: 'key-other', attemptedAt: '2026-12-01T09:00:00.000Z' });
    expect(hasUnconfirmedOrderAttempt('member-a')).toBe(true);

    clearOwnOrderAttempt('member-a', { key: 'key-1', attemptedAt });
    expect(hasUnconfirmedOrderAttempt('member-a')).toBe(false);
  });

  it('TTL이 지난 메모리 키는 읽을 때 지운다', () => {
    startOrderAttempt({
      memberId: 'member-a',
      fingerprintHash: HASH_A,
      attemptedAt,
      now,
      createKey: () => 'key-1',
    });
    revertOrderAttemptInFlight('member-a', attemptedAt);
    const later = now + ORDER_IDEMPOTENCY_TTL_MS + 1000;

    expect(readMemoryOrderIdempotency('member-a', later)).toBeNull();
    expect(readMemoryOrderIdempotency('member-a', now)).toBeNull();
  });

  it('키 생성이 실패하면 진행 중 표식을 남기지 않는다', () => {
    expect(() =>
      startOrderAttempt({
        memberId: 'member-a',
        fingerprintHash: HASH_A,
        attemptedAt,
        now,
        createKey: () => {
          throw new Error('crypto unavailable');
        },
      }),
    ).toThrow('crypto unavailable');
    expect(hasUnconfirmedOrderAttempt('member-a')).toBe(false);
  });
});

describe('답변 패널과 진행 중 잠금', () => {
  it('진행 중 요청이 2분 안이면 답변이 막히고, 2분 뒤에는 허용된다', () => {
    start('member-a', HASH_A, 'key-1');

    expect(readUnconfirmedOrderState('member-a', now)).toEqual({
      kind: 'unverified',
      attemptedAt,
      answerLockedUntil: now - 60 * 1000 + ORDER_IN_FLIGHT_GUARD_MS,
    });
    expect(
      answerUnknownOrderAttempt('member-a', { kind: 'notAccepted' }, freshCreatedAt, now),
    ).toBe(false);
    expect(hasUnconfirmedOrderAttempt('member-a')).toBe(true);

    const twoMinutesLater = now + ORDER_IN_FLIGHT_GUARD_MS;
    expect(readUnconfirmedOrderState('member-a', twoMinutesLater)).toMatchObject({
      answerLockedUntil: null,
    });
    expect(
      answerUnknownOrderAttempt(
        'member-a',
        { kind: 'notAccepted' },
        freshCreatedAt,
        twoMinutesLater,
      ),
    ).toBe(true);
    expect(hasUnconfirmedOrderAttempt('member-a')).toBe(false);
  });

  it('전송 뒤 미확인 표식은 보낸 시각부터 2분 동안 답변을 막고, 2분이 지나면 답변할 수 있다', () => {
    start('member-a', HASH_A, 'key-1');
    recordOrderAttemptUnverified('member-a', { attemptedAt, key: 'key-1' });
    const sentMs = Date.parse(attemptedAt);
    const twoMinutesMs = 2 * 60 * 1000;

    expect(readUnconfirmedOrderState('member-a', sentMs + 60 * 1000)).toEqual({
      kind: 'unverified',
      attemptedAt,
      answerLockedUntil: sentMs + twoMinutesMs,
    });
    expect(readUnconfirmedOrderState('member-a', sentMs + twoMinutesMs + 1000)).toEqual({
      kind: 'unverified',
      attemptedAt,
      answerLockedUntil: null,
    });
  });

  it('접수됨은 검증을 통과한 주문번호로 접수 알림을 남기고 표식을 지운다', () => {
    writeRawRecord('member-a', unknownMarker('member-a'));

    expect(
      answerUnknownOrderAttempt(
        'member-a',
        { kind: 'accepted', orderNo: 'EUM-2026-001' },
        freshCreatedAt,
      ),
    ).toBe(true);

    expect(hasUnconfirmedOrderAttempt('member-a')).toBe(false);
    expect(readOrderNotice('member-a')).toEqual({
      kind: 'accepted',
      memberId: 'member-a',
      orderNo: 'EUM-2026-001',
      createdAt: freshCreatedAt,
    });
  });

  it('검증을 통과하지 못한 주문번호로는 접수됨을 저장하지 않는다', () => {
    writeRawRecord('member-a', unknownMarker('member-a'));

    expect(
      answerUnknownOrderAttempt('member-a', { kind: 'accepted', orderNo: '..' }, freshCreatedAt),
    ).toBe(false);
    expect(hasUnconfirmedOrderAttempt('member-a')).toBe(true);
    expect(readOrderNotice('member-a')).toBeNull();
  });

  it('접수 안 됨은 표식만 지우고 알림은 남기지 않는다', () => {
    writeRawRecord('member-a', unknownMarker('member-a'));

    expect(answerUnknownOrderAttempt('member-a', { kind: 'notAccepted' }, freshCreatedAt)).toBe(
      true,
    );

    expect(hasUnconfirmedOrderAttempt('member-a')).toBe(false);
    expect(readOrderNotice('member-a')).toBeNull();
  });
});

describe('손상된 저장 값', () => {
  it('손상된 회원 항목에서 답변해도 저장 값이 바뀌지 않는다', () => {
    const corrupt = '{"memberId":"member-a","state":"unknown"}';
    window.localStorage.setItem(orderRetryStorageKey('member-a'), corrupt);

    expect(answerUnknownOrderAttempt('member-a', { kind: 'notAccepted' }, freshCreatedAt)).toBe(
      false,
    );
    expect(
      answerUnknownOrderAttempt('member-a', { kind: 'accepted', orderNo: 'EUM-1' }, freshCreatedAt),
    ).toBe(false);

    expect(window.localStorage.getItem(orderRetryStorageKey('member-a'))).toBe(corrupt);
    expect(readOrderNotice('member-a')).toBeNull();
    expect(readUnconfirmedOrderState('member-a', now)).toEqual({ kind: 'corrupt' });
  });

  it('손상된 항목이 있으면 새 주문 시도도 기록하지 않는다', () => {
    window.localStorage.setItem(orderRetryStorageKey('member-a'), '{broken');

    expect(start('member-a', HASH_A)).toBeNull();
    expect(window.localStorage.getItem(orderRetryStorageKey('member-a'))).toBe('{broken');
  });

  it('탈퇴 정리도 손상된 항목이 있으면 아무것도 지우지 않는다', () => {
    window.localStorage.setItem(orderRetryStorageKey('member-a'), '{broken');
    writeOrderNotice({ kind: 'accepted', memberId: 'member-a', createdAt: freshCreatedAt });

    purgeOrderRecordsForMember('member-a');

    expect(window.localStorage.getItem(orderRetryStorageKey('member-a'))).toBe('{broken');
    expect(readOrderNotice('member-a')).not.toBeNull();
  });

  it('회원 ID가 키와 다른 기록은 손상으로 본다', () => {
    writeRawRecord('member-a', unknownMarker('member-z'));

    expect(readStoredOrderRetry('member-a')).toEqual({ kind: 'corrupt' });
  });

  it('형식이 맞는 다른 회원의 기록은 손상된 회원의 존재와 무관하다', () => {
    window.localStorage.setItem(orderRetryStorageKey('member-a'), '{broken');
    writeRawRecord('member-b', unknownMarker('member-b'));

    expect(readStoredOrderRetry('member-b')).toEqual({
      kind: 'present',
      value: unknownMarker('member-b'),
    });
  });
});

describe('정리와 쓰기 경계', () => {
  it('회원 탈퇴 정리는 이 회원의 표식·메모리 키·알림을 지우고 다른 회원은 남긴다', () => {
    start('member-a', HASH_A, 'key-a');
    writeRawRecord('member-b', unknownMarker('member-b'));
    writeOrderNotice({ kind: 'accepted', memberId: 'member-a', createdAt: freshCreatedAt });
    writeOrderNotice({ kind: 'accepted', memberId: 'member-b', createdAt: freshCreatedAt });

    purgeOrderRecordsForMember('member-a');

    expect(hasUnconfirmedOrderAttempt('member-a')).toBe(false);
    expect(readMemoryOrderIdempotency('member-a', now)).toBeNull();
    expect(readOrderNotice('member-a')).toBeNull();
    expect(hasUnconfirmedOrderAttempt('member-b')).toBe(true);
    expect(readOrderNotice('member-b')).not.toBeNull();
  });

  it('로그아웃·회원 전환은 메모리 키만 지우고 미확인 표식은 남긴다', () => {
    start('member-a', HASH_A, 'key-a');
    revertOrderAttemptInFlight('member-a', attemptedAt);
    recordOrderAttemptUnverified('member-b', { attemptedAt, key: 'key-b' });

    dropOrderIdempotencyForAllMembers();

    expect(readMemoryOrderIdempotency('member-a', now)).toBeNull();
    expect(hasUnconfirmedOrderAttempt('member-b')).toBe(true);
  });

  it('저장소 쓰기가 막히면 이 탭의 메모리에서 같은 차단을 유지한다', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota exceeded');
    });

    expect(start('member-a', HASH_A, 'key-1')).not.toBeNull();

    expect(hasUnconfirmedOrderAttempt('member-a')).toBe(true);
    expect(start('member-a', HASH_A, 'key-2')).toBeNull();
  });

  it('Web Locks가 있으면 "eum-order-record" 이름으로 감싸고, 없으면 바로 실행한다', async () => {
    const request = vi.fn((_name: string, callback: () => unknown) => callback());
    Object.defineProperty(globalThis.navigator, 'locks', {
      value: { request },
      configurable: true,
    });

    await expect(runWithOrderRecordLock(() => 'done')).resolves.toBe('done');
    expect(request).toHaveBeenCalledWith('eum-order-record', expect.any(Function));

    Reflect.deleteProperty(globalThis.navigator, 'locks');
    await expect(runWithOrderRecordLock(() => 'sync')).resolves.toBe('sync');
  });

  it('회원 A의 답변은 회원 B의 접수 알림을 건드리지 않는다', () => {
    writeRawRecord('member-a', unknownMarker('member-a'));
    writeOrderNotice({ kind: 'accepted', memberId: 'member-b', createdAt: freshCreatedAt });

    answerUnknownOrderAttempt('member-a', { kind: 'accepted', orderNo: 'EUM-A-1' }, freshCreatedAt);

    expect(readOrderNotice('member-b')).toEqual({
      kind: 'accepted',
      memberId: 'member-b',
      createdAt: freshCreatedAt,
    });
  });
});
