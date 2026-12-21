'use client';

import { ApiError } from '@eum/api/errors';
import { queryKeys } from '@eum/api/query-keys';
import { NoticeInline } from '@eum/ui/components/NoticeInline';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createContext,
  use,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useMemberSession } from '@/features/auth/member-session';
import { getShopApi } from '@/lib/shop-api';
import {
  readLocalWishlist,
  WISHLIST_LOCAL_LIMIT,
  WISHLIST_STORAGE_KEY,
  writeLocalWishlist,
} from './wishlist-storage';

const LIMIT_NOTICE =
  '찜은 최대 1,000개까지 담을 수 있어요. 일부 상품을 찜 취소한 뒤 다시 시도해 주세요.';
const FAILURE_NOTICE = '찜 상태를 바꾸지 못했어요. 잠시 후 다시 시도해 주세요.';
const MERGE_LIMIT_NOTICE =
  '찜이 1,000개를 넘어 일부 상품을 서버에 옮기지 못했어요. 다음 로그인 때 다시 시도해요.';
const UNAVAILABLE_NOTICE =
  '찜 정보를 불러오지 못했어요. 잠시 후 다시 시도하거나 페이지를 새로고침해 주세요.';
const NOTICE_DURATION_MS = 4000;
const MERGE_FLUSH_SIZE = 20;
const MERGE_RETRY_LIMIT = 3;
const MERGE_RETRY_DELAY_MS = 1500;
// 영구 실패가 이만큼 이어지면 비정상 응답으로 보고 이번 병합을 멈춥니다(남은 ID는 로컬 유지).
const MERGE_PERMANENT_FAILURE_LIMIT = 20;

export interface WishlistValue {
  /** 로그인 상태가 확정되고 찜 상태를 알 때만 true입니다. false면 하트를 비활성화합니다. */
  isReady: boolean;
  isWishlisted: (productId: string) => boolean;
  /** 찜한 상품 개수. 서버 목록 개수는 useWishlistPage의 totalElements를 우선합니다. */
  count: number;
  /** 현재 알고 있는 찜 상품 ID(최근 찜 먼저가 아닐 수 있는 비회원 로컬은 오래된 순). */
  ids: string[];
  /** 서버·로컬에 반영됐으면 true, 막히거나 실패해 되돌렸으면 false입니다. */
  add: (productId: string) => Promise<boolean>;
  remove: (productId: string) => Promise<boolean>;
  /** 찜 정보를 불러오지 못해 하트를 쓸 수 없는 상태(재시도 대상)입니다. */
  isUnavailable: boolean;
  /** 찜 정보를 다시 불러옵니다. 안내를 띄우고 가능한 경우 재조회합니다. */
  retry: () => void;
}

const WishlistContext = createContext<WishlistValue | null>(null);

class MemberSwitchedError extends Error {}

function readLatestLocalIds(fallback: string[]): string[] {
  try {
    return window.localStorage.getItem(WISHLIST_STORAGE_KEY) === null
      ? fallback
      : readLocalWishlist();
  } catch {
    return fallback;
  }
}

interface LocalWishlistState {
  ids: string[];
  hasRestored: boolean;
}

function replaceLocalState(_previous: LocalWishlistState, next: LocalWishlistState) {
  return next;
}

function isPermanentMergeFailure(error: unknown): boolean {
  if (!(error instanceof ApiError)) return false;
  if (error.serverCode === 'WISHLIST_LIMIT_EXCEEDED') return false;
  if (error.code === 'VALIDATION') return true;
  if (error.serverCode === 'PRODUCT_NOT_FOUND') return true;
  return error.status === 400 && error.serverCode !== 'WISHLIST_LIMIT_EXCEEDED';
}

function isLimitError(error: unknown): boolean {
  return error instanceof ApiError && error.serverCode === 'WISHLIST_LIMIT_EXCEEDED';
}

/** 회원은 서버 찜, 비회원은 브라우저 찜을 쓰는 provider입니다. MemberSessionProvider 안쪽에 둡니다. */
export function WishlistProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const { member, status } = useMemberSession();
  const memberId = member?.id ?? null;
  const [{ ids: localIds, hasRestored }, setLocalState] = useReducer(replaceLocalState, {
    ids: [],
    hasRestored: false,
  });
  const [notice, setNotice] = useState<string | null>(null);
  const localIdsRef = useRef<string[]>([]);
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // 병합이 끝날 때까지 하트 쓰기를 대기시키는 문(회원 전환마다 새로 만듭니다).
  const mergeGateRef = useRef<Promise<void>>(Promise.resolve());
  const mergeStartedForRef = useRef<string | null>(null);
  const mergeRetryCountRef = useRef(0);
  const [mergeAttempt, setMergeAttempt] = useState(0);
  // 현재 회원 ID와 회원별 요청 취소기. 회원이 바뀌면 이전 회원의 요청은 보내지 않고 취소합니다.
  const memberIdRef = useRef<string | null>(null);
  const writeControllersRef = useRef(new Map<string, AbortController>());
  // 같은 상품 ID 쓰기는 하나씩 직렬화하고 마지막 의도만 서버에 남깁니다.
  const intentsRef = useRef(new Map<string, boolean>());
  const inFlightRef = useRef(new Map<string, Promise<boolean>>());

  useEffect(() => {
    const restored = readLocalWishlist();
    localIdsRef.current = restored;
    setLocalState({ ids: restored, hasRestored: true });
  }, []);

  useLayoutEffect(() => {
    memberIdRef.current = memberId;
    mergeRetryCountRef.current = 0;
    for (const [controllerMemberId, controller] of writeControllersRef.current) {
      if (controllerMemberId === memberId) continue;
      controller.abort();
      writeControllersRef.current.delete(controllerMemberId);
    }
  }, [memberId]);

  // 다른 탭에서 바뀐 비회원 찜을 반영해, 병합이 오래된 값을 보지 않게 합니다.
  useEffect(() => {
    const handleStorage = (event: StorageEvent) => {
      if (event.key !== null && event.key !== WISHLIST_STORAGE_KEY) return;
      const synced = readLocalWishlist();
      localIdsRef.current = synced;
      setLocalState({ ids: synced, hasRestored: true });
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, []);

  useEffect(
    () => () => {
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    },
    [],
  );

  const updateLocalIds = useCallback((update: (previous: string[]) => string[]) => {
    // 다른 탭의 변경을 덮어쓰지 않도록 가능하면 쓰기 직전 저장소 값을 기준으로 합칩니다.
    const next = update(readLatestLocalIds(localIdsRef.current));
    localIdsRef.current = next;
    setLocalState({ ids: next, hasRestored: true });
    writeLocalWishlist(next);
  }, []);

  const showNotice = useCallback((message: string) => {
    setNotice(message);
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = setTimeout(() => setNotice(null), NOTICE_DURATION_MS);
  }, []);

  const isMemberReady = status === 'ready' && memberId !== null;
  const productIdsQuery = useQuery({
    queryKey: queryKeys.wishlist.productIds(memberId ?? ''),
    queryFn: async ({ signal }) => (await getShopApi()).wishlist.listProductIds({ signal }),
    enabled: isMemberReady,
  });
  const serverIds = productIdsQuery.data;
  const serverIdSet = useMemo(() => new Set(serverIds ?? []), [serverIds]);
  const hasServerIds = serverIds !== undefined;

  // 로그인 순간 비회원 찜을 서버로 한 번 옮깁니다. 성공한 ID만 로컬에서 지웁니다.
  useEffect(() => {
    if (!memberId) {
      mergeStartedForRef.current = null;
      return;
    }
    if (!isMemberReady || !hasRestored || !hasServerIds) return;
    if (mergeStartedForRef.current === memberId) return;
    mergeStartedForRef.current = memberId;
    const controller = new AbortController();
    const productIdsKey = queryKeys.wishlist.productIds(memberId);
    let isFinished = false;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    const runMerge = async () => {
      const serverIdsNow = new Set(queryClient.getQueryData<string[]>(productIdsKey) ?? []);
      // 다른 탭의 변경을 놓치지 않도록 병합 직전에 저장소를 다시 읽습니다.
      const snapshot = readLocalWishlist();
      localIdsRef.current = snapshot;
      setLocalState({ ids: snapshot, hasRestored: true });
      if (snapshot.length === 0) return;
      const alreadyOnServer = snapshot.filter((productId) => serverIdsNow.has(productId));
      if (alreadyOnServer.length > 0)
        updateLocalIds((previous) =>
          previous.filter((productId) => !alreadyOnServer.includes(productId)),
        );
      const shopApi = await getShopApi();
      let limitReached = false;
      // 영구 실패가 이어지는 구간의 ID. 이어지던 실패가 끊기거나 끝나야 지우고, 상한에 걸리면 로컬에 남깁니다.
      let permanentStreakIds: string[] = [];
      // 건별 저장소 쓰기를 피하려고 처리된 ID를 모았다가 묶어서 지웁니다.
      const settledIds = new Set<string>();
      const flushSettled = () => {
        if (settledIds.size === 0) return;
        const flushedIds = new Set(settledIds);
        settledIds.clear();
        updateLocalIds((previous) => previous.filter((entry) => !flushedIds.has(entry)));
      };
      try {
        for (const productId of snapshot.filter((entry) => !serverIdsNow.has(entry))) {
          // 회원이 바뀌었으면 새 회원에게 옛 찜이 올라가지 않게 요청 없이 멈춥니다.
          if (controller.signal.aborted || memberIdRef.current !== memberId) return;
          try {
            await shopApi.wishlist.add(productId, { signal: controller.signal });
            permanentStreakIds.forEach((streakId) => settledIds.add(streakId));
            permanentStreakIds = [];
            settledIds.add(productId);
            if (settledIds.size >= MERGE_FLUSH_SIZE) flushSettled();
          } catch (error) {
            if (controller.signal.aborted) return;
            // 서버 응답 없이 클라이언트가 거부한 형식 오류 ID는 재시도해도 소용없어 바로 정리합니다(연속 실패 수에 넣지 않음).
            if (
              error instanceof ApiError &&
              error.code === 'VALIDATION' &&
              error.status === undefined
            ) {
              settledIds.add(productId);
              continue;
            }
            if (isPermanentMergeFailure(error)) {
              permanentStreakIds.push(productId);
              if (permanentStreakIds.length >= MERGE_PERMANENT_FAILURE_LIMIT) {
                permanentStreakIds = [];
                break;
              }
              continue;
            }
            limitReached = isLimitError(error);
            permanentStreakIds = [];
            break;
          }
        }
        permanentStreakIds.forEach((streakId) => settledIds.add(streakId));
      } finally {
        flushSettled();
        // 중단·회원 전환으로 끝나도 서버 상태를 다시 맞춥니다.
        void queryClient.invalidateQueries({ queryKey: queryKeys.wishlist.byMember(memberId) });
      }
      if (limitReached) showNotice(MERGE_LIMIT_NOTICE);
    };
    const lockName = `eum.wishlist.merge.${memberId}`;
    const guardedMerge = () =>
      typeof navigator !== 'undefined' && navigator.locks
        ? navigator.locks.request(lockName, { ifAvailable: true }, (lock) =>
            lock ? runMerge().then(() => true) : false,
          )
        : runMerge().then(() => true);
    const mergePromise = guardedMerge()
      .catch(() => undefined)
      .then((didRun) => {
        if (didRun !== false) {
          isFinished = true;
          mergeRetryCountRef.current = 0;
          return;
        }
        // 다른 탭이 병합 중이라 락을 못 얻었으면 잠그지 않고 잠시 뒤 다시 시도합니다.
        if (mergeStartedForRef.current === memberId) mergeStartedForRef.current = null;
        if (controller.signal.aborted) return;
        if (mergeRetryCountRef.current < MERGE_RETRY_LIMIT) {
          mergeRetryCountRef.current += 1;
          retryTimer = setTimeout(
            () => setMergeAttempt((attempt) => attempt + 1),
            MERGE_RETRY_DELAY_MS,
          );
        }
      });
    mergeGateRef.current = mergePromise;
    return () => {
      controller.abort();
      if (retryTimer) clearTimeout(retryTimer);
      // 다시 실행(StrictMode·회원 전환)되면 새로 시작할 수 있게 표식을 풉니다.
      if (!isFinished && mergeStartedForRef.current === memberId) mergeStartedForRef.current = null;
    };
  }, [
    hasRestored,
    hasServerIds,
    isMemberReady,
    memberId,
    mergeAttempt,
    queryClient,
    showNotice,
    updateLocalIds,
  ]);

  const writeServerWish = useCallback(
    async (targetMemberId: string, productId: string, isWished: boolean): Promise<boolean> => {
      if (memberIdRef.current !== targetMemberId) return false;
      const productIdsKey = queryKeys.wishlist.productIds(targetMemberId);
      const intentKey = `${targetMemberId}:${productId}`;
      intentsRef.current.set(intentKey, isWished);
      await queryClient.cancelQueries({ queryKey: productIdsKey });
      const baseline = (queryClient.getQueryData<string[]>(productIdsKey) ?? []).includes(
        productId,
      );
      queryClient.setQueryData<string[]>(productIdsKey, (previous = []) =>
        isWished
          ? [productId, ...previous.filter((entry) => entry !== productId)]
          : previous.filter((entry) => entry !== productId),
      );
      // 같은 상품이 이미 전송 중이면 새 요청을 만들지 않고 진행 중 결과를 함께 기다립니다(마지막 의도는 위에서 기록됨).
      const runningWrite = inFlightRef.current.get(intentKey);
      if (runningWrite) return runningWrite;
      const run = (async (): Promise<boolean> => {
        // 이 ID의 마지막으로 확인된 서버 상태. 실패하면 이 ID만 여기로 되돌립니다.
        let confirmedWished = baseline;
        let isSucceeded = true;
        const controller = writeControllersRef.current.get(targetMemberId) ?? new AbortController();
        writeControllersRef.current.set(targetMemberId, controller);
        try {
          await mergeGateRef.current;
          const shopApi = await getShopApi();
          for (;;) {
            // 회원이 바뀌었으면 요청을 보내지 않습니다. 낙관 반영은 아래에서 이 회원 키 안에서만 되돌립니다.
            if (memberIdRef.current !== targetMemberId || controller.signal.aborted) {
              throw new MemberSwitchedError();
            }
            const wanted = intentsRef.current.get(intentKey) ?? confirmedWished;
            if (wanted !== confirmedWished) {
              const requestOptions = { signal: controller.signal };
              if (wanted) await shopApi.wishlist.add(productId, requestOptions);
              else await shopApi.wishlist.remove(productId, requestOptions);
              confirmedWished = wanted;
            }
            if (intentsRef.current.get(intentKey) === confirmedWished) break;
          }
        } catch (error) {
          // 회원 전환·로그아웃으로 지워진 캐시는 되살리지 않습니다.
          if (
            !(error instanceof MemberSwitchedError) &&
            queryClient.getQueryData<string[]>(productIdsKey) !== undefined
          ) {
            queryClient.setQueryData<string[]>(productIdsKey, (previous = []) =>
              confirmedWished
                ? [productId, ...previous.filter((entry) => entry !== productId)]
                : previous.filter((entry) => entry !== productId),
            );
          }
          if (memberIdRef.current === targetMemberId && !(error instanceof MemberSwitchedError))
            showNotice(isLimitError(error) ? LIMIT_NOTICE : FAILURE_NOTICE);
          isSucceeded = false;
        } finally {
          inFlightRef.current.delete(intentKey);
          intentsRef.current.delete(intentKey);
          const hasOtherWrites = [...inFlightRef.current.keys()].some((key) =>
            key.startsWith(`${targetMemberId}:`),
          );
          if (!hasOtherWrites)
            void queryClient.invalidateQueries({
              queryKey: queryKeys.wishlist.byMember(targetMemberId),
            });
        }
        return isSucceeded;
      })();
      inFlightRef.current.set(intentKey, run);
      return run;
    },
    [queryClient, showNotice],
  );

  const setWished = useCallback(
    async (productId: string, isWished: boolean): Promise<boolean> => {
      if (status !== 'ready') return false;
      if (memberId) {
        if (!hasServerIds) return false;
        return writeServerWish(memberId, productId, isWished);
      }
      if (
        isWished &&
        localIdsRef.current.length >= WISHLIST_LOCAL_LIMIT &&
        !localIdsRef.current.includes(productId)
      ) {
        showNotice(LIMIT_NOTICE);
        return false;
      }
      updateLocalIds((previous) =>
        isWished
          ? previous.includes(productId)
            ? previous
            : [...previous, productId]
          : previous.filter((entry) => entry !== productId),
      );
      return true;
    },
    [hasServerIds, memberId, showNotice, status, updateLocalIds, writeServerWish],
  );

  const add = useCallback((productId: string) => setWished(productId, true), [setWished]);
  const remove = useCallback((productId: string) => setWished(productId, false), [setWished]);
  const isReady = status === 'ready' && hasRestored && (memberId ? hasServerIds : true);
  const isUnavailable =
    status === 'error' || (isMemberReady && !hasServerIds && productIdsQuery.isError);
  const retry = useCallback(() => {
    showNotice(UNAVAILABLE_NOTICE);
    if (isMemberReady) void productIdsQuery.refetch();
  }, [isMemberReady, productIdsQuery, showNotice]);
  const value = useMemo<WishlistValue>(
    () => ({
      isReady,
      isWishlisted: (productId) =>
        memberId ? serverIdSet.has(productId) : localIds.includes(productId),
      count: memberId ? serverIdSet.size : localIds.length,
      ids: memberId ? (serverIds ?? []) : localIds,
      add,
      remove,
      isUnavailable,
      retry,
    }),
    [add, isReady, isUnavailable, localIds, memberId, remove, retry, serverIdSet, serverIds],
  );

  return (
    <WishlistContext value={value}>
      {children}
      {notice ? (
        <div className="fixed inset-x-16 bottom-96 z-50 flex justify-center">
          <NoticeInline tone="danger" role="status" className="max-w-350">
            {notice}
          </NoticeInline>
        </div>
      ) : null}
    </WishlistContext>
  );
}

/** 찜 상태와 추가·삭제 동작을 가져옵니다. 맹목 토글 대신 현재 상태에 맞춰 add·remove를 고르세요. */
export function useWishlist(): WishlistValue {
  const contextValue = use(WishlistContext);
  if (!contextValue) throw new Error('useWishlist는 WishlistProvider 안에서만 쓸 수 있습니다.');
  return contextValue;
}

/** 상품 하나의 하트용 훅입니다. toggle은 호출 시점의 현재 찜 상태에 맞춰 add·remove 중 하나만 보냅니다. */
export function useWishlistProduct(productId: string) {
  const { isReady, isUnavailable, isWishlisted, add, remove, retry } = useWishlist();
  const isProductWishlisted = isWishlisted(productId);
  const toggle = () => {
    if (isUnavailable) {
      retry();
      return;
    }
    if (!isReady) return;
    void (isProductWishlisted ? remove(productId) : add(productId));
  };
  // 로딩 중일 때만 하트를 막습니다. 불러오기 실패 상태는 누르면 안내하고 재조회합니다.
  return { isWishlisted: isProductWishlisted, isReady: isReady || isUnavailable, toggle };
}
