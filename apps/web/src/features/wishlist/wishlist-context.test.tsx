import { ApiError } from '@eum/api/errors';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useEffect, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  LocalCollectionsProvider,
  useLocalCollections,
} from '../products/local-collections-context';
import { useWishlist, useWishlistProduct, WishlistProvider } from './wishlist-context';
import { WISHLIST_STORAGE_KEY } from './wishlist-storage';

const mocks = vi.hoisted(() => ({
  session: { member: null as null | { id: string }, status: 'ready' as string },
  api: {
    listProductIds: vi.fn(),
    add: vi.fn(),
    remove: vi.fn(),
  },
}));

vi.mock('@/features/auth/member-session', () => ({
  useMemberSession: () => mocks.session,
}));
vi.mock('@/lib/shop-api', () => ({
  getShopApi: async () => ({ wishlist: mocks.api }),
}));

function Probe({ productId = '1' }: { productId?: string }) {
  const wishlist = useWishlist();
  const { recordRecent } = useLocalCollections();
  return (
    <div>
      <p data-testid="ready">{String(wishlist.isReady)}</p>
      <p data-testid="wished">{String(wishlist.isWishlisted(productId))}</p>
      <p data-testid="ids">{wishlist.ids.join(',')}</p>
      <p data-testid="count">{wishlist.count}</p>
      <button type="button" onClick={() => void wishlist.add(productId)}>
        add
      </button>
      <button type="button" onClick={() => void wishlist.remove(productId)}>
        remove
      </button>
      <button type="button" onClick={() => recordRecent('99')}>
        recent
      </button>
    </div>
  );
}

function Wrapper({ queryClient, children }: { queryClient: QueryClient; children: ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>
      <LocalCollectionsProvider>
        <WishlistProvider>{children}</WishlistProvider>
      </LocalCollectionsProvider>
    </QueryClientProvider>
  );
}

function renderProbe(productId?: string) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(<Probe productId={productId} />, {
    wrapper: ({ children }) => <Wrapper queryClient={queryClient}>{children}</Wrapper>,
  });
  return { ...view, queryClient };
}

function readLocal(): string[] {
  return JSON.parse(window.localStorage.getItem(WISHLIST_STORAGE_KEY) ?? '[]');
}

function deferred() {
  let resolve!: () => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<void>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  window.localStorage.clear();
  mocks.session.member = { id: 'mem-1' };
  mocks.session.status = 'ready';
  mocks.api.listProductIds.mockReset().mockResolvedValue([]);
  mocks.api.add.mockReset().mockResolvedValue(undefined);
  mocks.api.remove.mockReset().mockResolvedValue(undefined);
});

describe('WishlistProvider 회원', () => {
  it('서버 찜 ID를 불러온 뒤에만 준비 완료가 되고 하트를 채웁니다', async () => {
    const pending = deferred();
    mocks.api.listProductIds.mockImplementation(async () => {
      await pending.promise;
      return ['1', '5'];
    });
    renderProbe();
    expect(screen.getByTestId('ready')).toHaveTextContent('false');
    pending.resolve();
    await waitFor(() => expect(screen.getByTestId('ready')).toHaveTextContent('true'));
    expect(screen.getByTestId('wished')).toHaveTextContent('true');
    expect(screen.getByTestId('count')).toHaveTextContent('2');
  });

  it('세션이 확정되기 전에는 서버를 부르지 않고 쓰기도 막습니다', async () => {
    mocks.session.status = 'loading';
    const user = userEvent.setup();
    renderProbe();
    await user.click(screen.getByRole('button', { name: 'add' }));
    expect(mocks.api.listProductIds).not.toHaveBeenCalled();
    expect(mocks.api.add).not.toHaveBeenCalled();
    expect(screen.getByTestId('ready')).toHaveTextContent('false');
  });

  it('낙관적으로 반영하고 실패하면 그 상품만 되돌린 뒤 알립니다', async () => {
    mocks.api.listProductIds.mockResolvedValue(['5']);
    mocks.api.add.mockRejectedValue(new ApiError('NETWORK', '실패'));
    const user = userEvent.setup();
    renderProbe();
    await waitFor(() => expect(screen.getByTestId('ready')).toHaveTextContent('true'));
    await user.click(screen.getByRole('button', { name: 'add' }));
    await waitFor(() => expect(screen.getByRole('status')).toBeInTheDocument());
    expect(screen.getByTestId('wished')).toHaveTextContent('false');
    expect(screen.getByTestId('ids')).toHaveTextContent('5');
  });

  it('한도 초과(WISHLIST_LIMIT_EXCEEDED)는 서버 문구가 아닌 로컬 안내를 보여 줍니다', async () => {
    mocks.api.add.mockRejectedValue(
      new ApiError('VALIDATION', '서버 원문', {
        status: 400,
        serverCode: 'WISHLIST_LIMIT_EXCEEDED',
      }),
    );
    const user = userEvent.setup();
    renderProbe();
    await waitFor(() => expect(screen.getByTestId('ready')).toHaveTextContent('true'));
    await user.click(screen.getByRole('button', { name: 'add' }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('최대 1,000개'));
    expect(screen.getByRole('status')).not.toHaveTextContent('서버 원문');
  });

  it('같은 상품의 연속 클릭은 직렬화하고 마지막 의도만 남깁니다', async () => {
    const firstAdd = deferred();
    mocks.api.add.mockImplementationOnce(() => firstAdd.promise);
    const user = userEvent.setup();
    renderProbe();
    await waitFor(() => expect(screen.getByTestId('ready')).toHaveTextContent('true'));
    await user.click(screen.getByRole('button', { name: 'add' }));
    await user.click(screen.getByRole('button', { name: 'remove' }));
    await waitFor(() => expect(mocks.api.add).toHaveBeenCalledTimes(1));
    expect(mocks.api.remove).not.toHaveBeenCalled();
    expect(screen.getByTestId('wished')).toHaveTextContent('false');
    await act(async () => firstAdd.resolve());
    await waitFor(() => expect(mocks.api.remove).toHaveBeenCalledTimes(1));
    expect(mocks.api.add).toHaveBeenCalledTimes(1);
  });

  it('로그아웃하면 이전 회원의 하트가 보이지 않고 비회원 로컬로 돌아갑니다', async () => {
    mocks.api.listProductIds.mockResolvedValue(['1']);
    const { rerender } = renderProbe();
    await waitFor(() => expect(screen.getByTestId('wished')).toHaveTextContent('true'));
    mocks.session.member = null;
    rerender(<Probe />);
    await waitFor(() => expect(screen.getByTestId('wished')).toHaveTextContent('false'));
    expect(readLocal()).toEqual([]);
  });

  it('서버 찜 ID를 로컬 저장소에 쓰지 않습니다', async () => {
    mocks.api.listProductIds.mockResolvedValue(['1', '2']);
    const user = userEvent.setup();
    renderProbe();
    await waitFor(() => expect(screen.getByTestId('count')).toHaveTextContent('2'));
    await user.click(screen.getByRole('button', { name: 'remove' }));
    await waitFor(() => expect(mocks.api.remove).toHaveBeenCalled());
    expect(readLocal()).toEqual([]);
  });
});

describe('WishlistProvider 비회원', () => {
  it('로컬 저장소에 토글을 저장하고 저장된 찜을 복원합니다', async () => {
    mocks.session.member = null;
    window.localStorage.setItem(WISHLIST_STORAGE_KEY, JSON.stringify(['7', 7, '8']));
    const user = userEvent.setup();
    renderProbe();
    await waitFor(() => expect(screen.getByTestId('ids')).toHaveTextContent('7,8'));
    await user.click(screen.getByRole('button', { name: 'add' }));
    expect(readLocal()).toEqual(['7', '8', '1']);
    await user.click(screen.getByRole('button', { name: 'remove' }));
    expect(readLocal()).toEqual(['7', '8']);
    expect(mocks.api.add).not.toHaveBeenCalled();
  });

  it('세션 상태가 ready가 아니면 쓰기를 막습니다', async () => {
    mocks.session.member = null;
    mocks.session.status = 'error';
    const user = userEvent.setup();
    renderProbe();
    await user.click(screen.getByRole('button', { name: 'add' }));
    expect(readLocal()).toEqual([]);
    expect(screen.getByTestId('ready')).toHaveTextContent('false');
  });
});

describe('WishlistProvider 로그인 병합', () => {
  beforeEach(() => {
    window.localStorage.setItem(WISHLIST_STORAGE_KEY, JSON.stringify(['1', '2', '3']));
  });

  it('서버에 없는 로컬 찜만 오래된 순서로 올리고 성공한 ID를 로컬에서 지웁니다', async () => {
    mocks.api.listProductIds.mockResolvedValue(['2']);
    renderProbe('9');
    await waitFor(() => expect(readLocal()).toEqual([]));
    expect(mocks.api.add.mock.calls.map(([productId]) => productId)).toEqual(['1', '3']);
    await waitFor(() => expect(mocks.api.listProductIds.mock.calls.length).toBeGreaterThan(1));
  });

  it('404·영구 400은 로컬에서 지우고 이어서 진행합니다', async () => {
    mocks.api.add.mockImplementation(async (productId: string) => {
      if (productId === '1')
        throw new ApiError('NOT_FOUND', '없음', { status: 404, serverCode: 'PRODUCT_NOT_FOUND' });
      if (productId === '2')
        throw new ApiError('VALIDATION', '잘못됨', { status: 400, serverCode: 'INVALID_INPUT' });
    });
    renderProbe('9');
    await waitFor(() => expect(readLocal()).toEqual([]));
    expect(mocks.api.add).toHaveBeenCalledTimes(3);
  });

  it('한도 초과면 즉시 멈추고 남은 ID는 로컬에 두며 안내합니다', async () => {
    mocks.api.add.mockImplementation(async (productId: string) => {
      if (productId === '2')
        throw new ApiError('VALIDATION', '초과', {
          status: 400,
          serverCode: 'WISHLIST_LIMIT_EXCEEDED',
        });
    });
    renderProbe('9');
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('다음 로그인'));
    expect(readLocal()).toEqual(['2', '3']);
    expect(mocks.api.add).toHaveBeenCalledTimes(2);
  });

  it('401·네트워크 오류는 멈추고 로컬을 유지합니다', async () => {
    mocks.api.add.mockRejectedValue(new ApiError('NETWORK', '끊김'));
    renderProbe('9');
    await waitFor(() => expect(mocks.api.add).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(mocks.api.listProductIds.mock.calls.length).toBeGreaterThan(1));
    expect(readLocal()).toEqual(['1', '2', '3']);
  });

  it('병합 뒤 최근 본 상품이 바뀌어도 지운 로컬 찜이 되살아나지 않습니다', async () => {
    const user = userEvent.setup();
    renderProbe('9');
    await waitFor(() => expect(readLocal()).toEqual([]));
    await user.click(screen.getByRole('button', { name: 'recent' }));
    expect(readLocal()).toEqual([]);
  });

  it('병합이 진행되는 동안의 하트 쓰기는 병합이 끝난 뒤에 보냅니다', async () => {
    const gate = deferred();
    mocks.api.add.mockImplementation(async (productId: string) => {
      if (productId === '1') await gate.promise;
    });
    const user = userEvent.setup();
    renderProbe('9');
    await waitFor(() => expect(mocks.api.add).toHaveBeenCalledWith('1', expect.anything()));
    await user.click(screen.getByRole('button', { name: 'add' }));
    expect(mocks.api.add).not.toHaveBeenCalledWith('9', expect.anything());
    await act(async () => gate.resolve());
    await waitFor(() => expect(mocks.api.add).toHaveBeenCalledWith('9', expect.anything()));
  });
});

describe('WishlistProvider 보안 보강', () => {
  it('회원이 바뀐 뒤에는 대기 중이던 쓰기를 새 회원에게 보내지 않습니다', async () => {
    window.localStorage.setItem(WISHLIST_STORAGE_KEY, JSON.stringify(['1']));
    const gate = deferred();
    mocks.api.add.mockImplementation(async (productId: string) => {
      if (productId === '1') await gate.promise;
    });
    const user = userEvent.setup();
    const { rerender } = renderProbe('9');
    await waitFor(() => expect(mocks.api.add).toHaveBeenCalledWith('1', expect.anything()));
    await user.click(screen.getByRole('button', { name: 'add' }));
    mocks.session.member = { id: 'mem-2' };
    rerender(<Probe productId="9" />);
    await act(async () => gate.resolve());
    // 게이트가 풀린 뒤 쓰기 루프가 실제로 돌 시간을 줍니다.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(mocks.api.add).not.toHaveBeenCalledWith('9', expect.anything());
  });

  it('저장된 값이 1,000개를 넘으면 오래된 순으로 잘라 읽습니다', async () => {
    mocks.session.member = null;
    const stored = ['abc', '01', ...Array.from({ length: 1005 }, (_, index) => String(index + 1))];
    window.localStorage.setItem(WISHLIST_STORAGE_KEY, JSON.stringify(stored));
    renderProbe();
    await waitFor(() => expect(screen.getByTestId('count')).toHaveTextContent('1000'));
  });

  it('영구 실패가 연속으로 쌓이면 병합을 멈추고 그 구간 ID도 로컬에 둡니다', async () => {
    const ids = Array.from({ length: 30 }, (_, index) => String(index + 1));
    window.localStorage.setItem(WISHLIST_STORAGE_KEY, JSON.stringify(ids));
    mocks.api.add.mockRejectedValue(
      new ApiError('NOT_FOUND', '없음', { status: 404, serverCode: 'PRODUCT_NOT_FOUND' }),
    );
    renderProbe('99');
    await waitFor(() => expect(mocks.api.add).toHaveBeenCalledTimes(20));
    await waitFor(() => expect(mocks.api.listProductIds.mock.calls.length).toBeGreaterThan(1));
    expect(readLocal()).toEqual(ids);
  });

  it('병합 직전에 저장소를 다시 읽어 다른 탭의 변경을 반영합니다', async () => {
    window.localStorage.setItem(WISHLIST_STORAGE_KEY, JSON.stringify(['1']));
    const listGate = deferred();
    mocks.api.listProductIds.mockImplementation(async () => {
      await listGate.promise;
      return [];
    });
    renderProbe('99');
    await waitFor(() => expect(mocks.api.listProductIds).toHaveBeenCalled());
    window.localStorage.setItem(WISHLIST_STORAGE_KEY, JSON.stringify(['1', '2']));
    await act(async () => listGate.resolve());
    await waitFor(() => expect(readLocal()).toEqual([]));
    expect(mocks.api.add.mock.calls.map(([productId]) => productId)).toEqual(['1', '2']);
  });

  it('mock ID(prd-)의 비회원 찜도 새로고침 뒤 유지하되 긴 값은 버립니다', async () => {
    mocks.session.member = null;
    window.localStorage.setItem(
      WISHLIST_STORAGE_KEY,
      JSON.stringify(['prd-1001', 'x'.repeat(65), '../etc']),
    );
    renderProbe();
    await waitFor(() => expect(screen.getByTestId('ids')).toHaveTextContent('prd-1001,../etc'));
    expect(screen.getByTestId('ids').textContent).not.toContain('xxxx');
  });

  it('다른 탭의 storage 이벤트(키 변경·clear)를 반영합니다', async () => {
    mocks.session.member = null;
    window.localStorage.setItem(WISHLIST_STORAGE_KEY, JSON.stringify(['1']));
    renderProbe();
    await waitFor(() => expect(screen.getByTestId('ids')).toHaveTextContent('1'));
    window.localStorage.setItem(WISHLIST_STORAGE_KEY, JSON.stringify(['1', '2']));
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: WISHLIST_STORAGE_KEY }));
    });
    await waitFor(() => expect(screen.getByTestId('ids')).toHaveTextContent('1,2'));
    window.localStorage.clear();
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: null }));
    });
    await waitFor(() => expect(screen.getByTestId('count')).toHaveTextContent('0'));
  });

  it('로그아웃하면 진행 중이던 병합이 멈추고 남은 로컬 찜은 보존됩니다', async () => {
    window.localStorage.setItem(WISHLIST_STORAGE_KEY, JSON.stringify(['1', '2']));
    const gate = deferred();
    mocks.api.add.mockImplementation(async (productId: string) => {
      if (productId === '1') await gate.promise;
    });
    const { rerender } = renderProbe('9');
    await waitFor(() => expect(mocks.api.add).toHaveBeenCalledWith('1', expect.anything()));
    mocks.session.member = null;
    rerender(<Probe productId="9" />);
    await act(async () => gate.resolve());
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(mocks.api.add).not.toHaveBeenCalledWith('2', expect.anything());
    expect(readLocal()).toEqual(['2']);
  });

  it('회원 전환 뒤 실패한 쓰기는 지워진 캐시를 되살리지 않습니다', async () => {
    mocks.api.listProductIds.mockResolvedValue(['5']);
    const writeGate = deferred();
    mocks.api.add.mockImplementation(async () => {
      await writeGate.promise;
      throw new ApiError('NETWORK', '끊김');
    });
    const user = userEvent.setup();
    const { rerender, queryClient } = renderProbe('9');
    await waitFor(() => expect(screen.getByTestId('ready')).toHaveTextContent('true'));
    await user.click(screen.getByRole('button', { name: 'add' }));
    await waitFor(() => expect(mocks.api.add).toHaveBeenCalled());
    mocks.session.member = null;
    queryClient.removeQueries({ queryKey: ['wishlist'] });
    rerender(<Probe productId="9" />);
    await act(async () => writeGate.resolve());
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(
      queryClient.getQueryData(['wishlist', 'member', 'mem-1', 'product-ids']),
    ).toBeUndefined();
  });

  it('찜 정보를 불러오지 못하면 하트를 누를 때 안내하고 다시 불러옵니다', async () => {
    mocks.api.listProductIds.mockRejectedValue(new ApiError('NETWORK', '끊김'));
    const user = userEvent.setup();
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<UnavailableProbe />, {
      wrapper: ({ children }) => <Wrapper queryClient={queryClient}>{children}</Wrapper>,
    });
    await waitFor(() => expect(screen.getByRole('button', { name: 'heart' })).toBeEnabled());
    const callsBefore = mocks.api.listProductIds.mock.calls.length;
    await user.click(screen.getByRole('button', { name: 'heart' }));
    expect(await screen.findByRole('status')).toHaveTextContent('불러오지 못했어요');
    await waitFor(() =>
      expect(mocks.api.listProductIds.mock.calls.length).toBeGreaterThan(callsBefore),
    );
  });
});

function UnavailableProbe() {
  const { isReady, toggle } = useWishlistProduct('1');
  return (
    <button type="button" onClick={toggle} disabled={!isReady}>
      heart
    </button>
  );
}

describe('WishlistProvider 추가 보강', () => {
  it('비회원 찜이 1,000개이면 더 추가하지 않고 한도를 안내합니다', async () => {
    mocks.session.member = null;
    const full = Array.from({ length: 1000 }, (_, index) => String(index + 100));
    window.localStorage.setItem(WISHLIST_STORAGE_KEY, JSON.stringify(full));
    const user = userEvent.setup();
    renderProbe('9');
    await waitFor(() => expect(screen.getByTestId('count')).toHaveTextContent('1000'));
    await user.click(screen.getByRole('button', { name: 'add' }));
    expect(await screen.findByRole('status')).toHaveTextContent('최대 1,000개');
    expect(readLocal()).toHaveLength(1000);
    expect(readLocal()).not.toContain('9');
  });

  it('다른 탭이 병합 중이라 락을 못 얻으면 잠그지 않고 나중에 다시 시도합니다', async () => {
    window.localStorage.setItem(WISHLIST_STORAGE_KEY, JSON.stringify(['1']));
    let requestCount = 0;
    const locks = {
      request: async (_name: string, _options: unknown, callback: (lock: unknown) => unknown) => {
        requestCount += 1;
        return callback(requestCount === 1 ? null : {});
      },
    };
    Object.defineProperty(navigator, 'locks', { value: locks, configurable: true });
    try {
      renderProbe('9');
      await waitFor(() => expect(requestCount).toBeGreaterThanOrEqual(2), { timeout: 4000 });
      await waitFor(() => expect(readLocal()).toEqual([]), { timeout: 4000 });
      expect(mocks.api.add).toHaveBeenCalledWith('1', expect.anything());
    } finally {
      Reflect.deleteProperty(navigator, 'locks');
    }
  });

  it('병합이 중단돼도 서버 찜 쿼리를 다시 무효화합니다', async () => {
    window.localStorage.setItem(WISHLIST_STORAGE_KEY, JSON.stringify(['1', '2']));
    const gate = deferred();
    mocks.api.add.mockImplementation(async () => gate.promise);
    const { rerender, queryClient } = renderProbe('9');
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');
    await waitFor(() => expect(mocks.api.add).toHaveBeenCalled());
    invalidateSpy.mockClear();
    mocks.session.member = null;
    rerender(<Probe productId="9" />);
    await act(async () => gate.resolve());
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: ['wishlist', 'member', 'mem-1'],
    });
  });
});

describe('WishlistProvider 마지막 보강', () => {
  it('서버 응답 없이 클라이언트가 거부한 쓰레기 ID는 연속 실패에 세지 않고 정리합니다', async () => {
    const garbage = Array.from({ length: 25 }, (_, index) => `g${index}`);
    window.localStorage.setItem(WISHLIST_STORAGE_KEY, JSON.stringify([...garbage, '77']));
    mocks.api.add.mockImplementation(async (productId: string) => {
      if (productId.startsWith('g')) throw new ApiError('VALIDATION', '형식 오류');
    });
    renderProbe('99');
    await waitFor(() => expect(readLocal()).toEqual([]));
    expect(mocks.api.add).toHaveBeenCalledWith('77', expect.anything());
  });

  it('락 재시도 타이머는 언마운트 뒤에 다시 병합하지 않습니다', async () => {
    window.localStorage.setItem(WISHLIST_STORAGE_KEY, JSON.stringify(['1']));
    let requestCount = 0;
    const locks = {
      request: async (_name: string, _options: unknown, callback: (lock: unknown) => unknown) => {
        requestCount += 1;
        return callback(null);
      },
    };
    Object.defineProperty(navigator, 'locks', { value: locks, configurable: true });
    try {
      const { unmount } = renderProbe('9');
      await waitFor(() => expect(requestCount).toBe(1));
      unmount();
      await new Promise((resolve) => setTimeout(resolve, 1800));
      expect(requestCount).toBe(1);
    } finally {
      Reflect.deleteProperty(navigator, 'locks');
    }
  });

  it('같은 상품의 진행 중 쓰기 결과를 뒤따른 호출도 함께 받습니다', async () => {
    mocks.api.listProductIds.mockResolvedValue([]);
    const writeGate = deferred();
    mocks.api.add.mockImplementation(async () => {
      await writeGate.promise;
    });
    const holder: { current: ReturnType<typeof useWishlist> | null } = { current: null };
    function Capture() {
      const wishlist = useWishlist();
      useEffect(() => {
        holder.current = wishlist;
      });
      return null;
    }
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<Capture />, {
      wrapper: ({ children }) => <Wrapper queryClient={queryClient}>{children}</Wrapper>,
    });
    await waitFor(() => expect(holder.current?.isReady).toBe(true));
    let secondResult: boolean | null = null;
    await act(async () => {
      void holder.current!.add('9');
    });
    await waitFor(() => expect(mocks.api.add).toHaveBeenCalledTimes(1));
    await act(async () => {
      void holder.current!.remove('9').then((value) => {
        secondResult = value;
      });
    });
    expect(secondResult).toBeNull();
    mocks.api.remove.mockRejectedValue(new ApiError('NETWORK', '끊김'));
    await act(async () => writeGate.reject(new ApiError('NETWORK', '끊김')));
    await waitFor(() => expect(secondResult).toBe(false));
  });
});
