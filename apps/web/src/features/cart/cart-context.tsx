'use client';

import {
  addProductToCart,
  calculateCartTotals,
  clampCartQuantity,
  groupCartItems,
  removeCartItems,
  resolveCartOption,
  updateCartItemQuantity,
  type CartGroups,
  type CartTotals,
} from '@eum/api/cart';
import { ApiError } from '@eum/api/errors';
import { queryKeys } from '@eum/api/query-keys';
import type {
  ApiProductDetail,
  CartItem,
  Product,
  ProductDetailItem,
  ProductSku,
  ServerCart,
} from '@eum/api/types';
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
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getShopApi } from '@/lib/shop-api';
import { getWebApiConfig } from '@/lib/api-config';
import { useMemberSession } from '@/features/auth/member-session';
import { useCheckout } from '@/features/checkout/checkout-context';
import {
  CART_STORAGE_KEY,
  LEGACY_CART_STORAGE_KEY,
  areCartLineSnapshotsEqual,
  areOrderedCartSnapshotsEqual,
  clearPendingOrderedCartCleanup,
  markPendingOrderedCartCleanupComplete,
  readPendingOrderedCartCleanup,
  readPendingOrderedCartCleanupIntent,
  readStoredCart,
  serializeCart,
  subtractOrderedCartLines,
  tryReadStoredCart,
  writePendingOrderedCartCleanup,
  writeStoredCart,
  type OrderedCartLine,
  type StoredCartLine,
} from './cart-storage';

type CartAction =
  | {
      type: 'add';
      product: Product;
      quantity: number;
      optionId: string | null;
      optionLabel: string | null;
    }
  | { type: 'updateQuantity'; cartItemId: string; quantity: number }
  | { type: 'remove'; cartItemIds: ReadonlySet<string> }
  | { type: 'restoreFailed' }
  | { type: 'storageRestoreStarted' }
  | { type: 'storageRestoreCancelled' }
  | { type: 'cleanupIntentLoaded'; orderedLines: OrderedCartLine[] }
  | { type: 'cleanupStarted'; orderedLines: OrderedCartLine[] }
  | { type: 'cleanupFailed'; orderedLines: OrderedCartLine[] }
  | { type: 'cleanupSucceeded' }
  | { type: 'reconcile' }
  | { type: 'replace'; cartItems: CartItem[]; isStorageEvent?: boolean };

interface CartState {
  cartItems: CartItem[];
  /** localStorage 복원이 끝나기 전에는 저장하지 않아 기존 값을 빈 배열로 덮지 않습니다. */
  hasRestored: boolean;
  /** 상품 조회에 실패해 기존 저장값을 보존하고 있는 상태입니다. */
  restoreError: boolean;
  /** 주문 완료 후 최신 저장 장바구니를 다시 불러오는 중입니다. */
  isReconciling: boolean;
  /** 세션에 저장된 주문 정리 의도를 읽었는지 여부입니다. */
  cleanupIntentLoaded: boolean;
  /** localStorage에 반영되지 않은 성공 주문 수량입니다. */
  pendingOrderedLines: OrderedCartLine[];
  /** 주문은 성공했지만 장바구니 정리를 저장하지 못했습니다. */
  orderCleanupError: boolean;
  /** storage-event 복원 중 같은 탭에서 cartItems가 변경되었는지 판별할 기준입니다. */
  storageRestoreBaseItems: CartItem[] | null;
}

function createCartItemId(productId: string, optionId: string | null): string {
  return `cart-${productId}-${optionId ?? 'default'}`;
}

function mapApiProductDetailToProduct(detail: ApiProductDetail): Product {
  return {
    id: detail.id,
    name: detail.name,
    brand: detail.brand ?? '',
    categoryId: detail.categoryId ?? '',
    price: detail.price,
    listPrice: detail.listPrice,
    priceVisible: detail.priceVisible,
    stockStatus: detail.stockStatus,
    thumbnailUrl: detail.thumbnailUrl,
    summary: detail.summary ?? '',
    detailDescription: detail.detailDescription,
    detailDescriptionFormat: detail.detailDescriptionFormat,
    modelName: detail.modelName,
    images: detail.images,
    options: [],
    skus: [],
    specifications: detail.specifications,
    certifications: detail.certifications,
    shipping: {
      method: '',
      estimate: detail.shippingEstimate ?? '',
      // 레거시 Product 타입이 숫자를 요구하지만 장바구니 화면은 배송비를 사용하지 않습니다.
      fee: 0,
      countryOfOrigin: detail.countryOfOrigin ?? '',
      policy: '',
    },
    purchaseNotices: [],
    rating: detail.rating,
    reviewCount: detail.reviewCount,
    createdAt: '',
    isFeatured: detail.isFeatured,
  };
}

function toCartProduct(detail: ProductDetailItem): Product {
  return 'kind' in detail ? mapApiProductDetailToProduct(detail) : detail;
}

function mapServerCartToItems(serverCart: ServerCart): CartItem[] {
  return serverCart.items.map((item) => {
    const productId = String(item.productId);
    return {
      id: `server-cart-${item.skuId}`,
      productId,
      quantity: item.quantity,
      optionId: null,
      optionLabel: item.optionName,
      product: {
        id: productId,
        name: item.productName,
        brand: '',
        categoryId: '',
        price: item.priceVisible ? item.price : null,
        listPrice: null,
        priceVisible: item.status !== 'PRICE_HIDDEN' && item.priceVisible && item.price !== null,
        stockStatus:
          item.status === 'PRICE_HIDDEN' ||
          (item.status === 'ORDERABLE' &&
            item.priceVisible &&
            item.price !== null &&
            item.amount !== null)
            ? 'inStock'
            : 'soldOut',
        thumbnailUrl: item.imageUrl,
        summary: '',
        modelName: null,
        images: [],
        options: [],
        skus: [],
        specifications: [],
        certifications: [],
        shipping: { method: '', estimate: '', fee: 0, countryOfOrigin: '', policy: '' },
        purchaseNotices: [],
        rating: null,
        reviewCount: 0,
        createdAt: '',
        isFeatured: false,
      },
    };
  });
}

function getServerSkuId(cartItemId: string): number | null {
  const match = /^server-cart-(\d+)$/.exec(cartItemId);
  if (!match) return null;
  const skuId = Number(match[1]);
  return Number.isSafeInteger(skuId) && skuId > 0 ? skuId : null;
}

function isCartMutationOutcomeUnknown(error: unknown): boolean {
  if (error instanceof ApiError) {
    if (error.code === 'NETWORK' || error.code === 'INVALID_RESPONSE') return true;
    if (error.status !== undefined && error.status >= 500) return true;
    return (
      error.status === undefined &&
      error.code !== 'INVALID_CREDENTIALS' &&
      error.code !== 'VALIDATION'
    );
  }
  return true;
}

export type CartAddResult = { status: 'added' } | { status: 'rejected' } | { status: 'unknown' };

function getSelectedCartSku(product: Product, optionId: string | null): ProductSku | undefined {
  if (!product.skus?.length) return undefined;
  if (optionId === null && product.options.length === 0) {
    return product.skus.length === 1 ? product.skus[0] : undefined;
  }

  const selectedChoices = new Map<string, string>();
  for (const pair of optionId?.split('|') ?? []) {
    const separator = pair.indexOf(':');
    if (separator <= 0) return undefined;
    const optionIdPart = pair.slice(0, separator);
    if (selectedChoices.has(optionIdPart)) return undefined;
    selectedChoices.set(optionIdPart, pair.slice(separator + 1));
  }
  const selectedLabels: string[] = [];
  for (const selectedOptionId of selectedChoices.keys()) {
    if (!product.options.some((option) => option.id === selectedOptionId)) return undefined;
  }
  for (const option of product.options) {
    const choiceId = selectedChoices.get(option.id);
    const choice = choiceId ? option.choices.find((item) => item.id === choiceId) : undefined;
    if (!choice) {
      if (option.required) return undefined;
      continue;
    }
    selectedLabels.push(`${option.label}: ${choice.label}`);
  }
  const normalizedLabels = selectedLabels.sort();
  const matchingSkus = product.skus.filter((sku) => {
    const skuLabels = [...sku.optionLabels].sort();
    return (
      skuLabels.length === normalizedLabels.length &&
      skuLabels.every((label, index) => label === normalizedLabels[index])
    );
  });
  return matchingSkus.length === 1 ? matchingSkus[0] : undefined;
}

function serializeStoredCartSnapshot(storedLines: readonly StoredCartLine[]): string {
  return serializeCart([...storedLines]);
}

/**
 * 복원 결과(restoredItems)에 복원이 끝나기 전 메모리에서 담은 줄(pendingItems)을 합치는 함수.
 * 같은 상품·옵션 줄은 수량을 더하고, 상품 정보는 방금 조회한 복원 결과를 씁니다.
 */
function mergePendingCartItems(
  restoredItems: readonly CartItem[],
  pendingItems: readonly CartItem[],
): CartItem[] {
  const mergedItems = [...restoredItems];
  for (const pendingItem of pendingItems) {
    const matchedIndex = mergedItems.findIndex((mergedItem) => mergedItem.id === pendingItem.id);
    const matchedItem = matchedIndex >= 0 ? mergedItems[matchedIndex] : undefined;
    if (matchedItem) {
      mergedItems[matchedIndex] = {
        ...matchedItem,
        quantity: clampCartQuantity(matchedItem.quantity + pendingItem.quantity),
      };
    } else {
      mergedItems.push(pendingItem);
    }
  }
  return mergedItems;
}

/** Reducer에서도 복원·주문 정리 중 오래된 callback의 수정을 거부합니다. */
function isCartMutationLocked(state: CartState): boolean {
  return !state.cleanupIntentLoaded || state.isReconciling || state.pendingOrderedLines.length > 0;
}

/** 장바구니 상태 변경을 한곳에서 처리합니다. */
function cartReducer(state: CartState, action: CartAction): CartState {
  switch (action.type) {
    case 'add':
      if (isCartMutationLocked(state)) return state;
      return {
        ...state,
        cartItems: addProductToCart(
          state.cartItems,
          action.product,
          action.quantity,
          action.optionId,
          action.optionLabel,
          () => createCartItemId(action.product.id, action.optionId),
        ),
      };
    case 'updateQuantity':
      if (isCartMutationLocked(state)) return state;
      return {
        ...state,
        cartItems: updateCartItemQuantity(state.cartItems, action.cartItemId, action.quantity),
      };
    case 'remove':
      if (isCartMutationLocked(state)) return state;
      return { ...state, cartItems: removeCartItems(state.cartItems, action.cartItemIds) };
    case 'restoreFailed':
      return {
        ...state,
        restoreError: true,
        isReconciling: false,
        storageRestoreBaseItems: null,
      };
    case 'storageRestoreStarted':
      return {
        ...state,
        restoreError: false,
        isReconciling: true,
        storageRestoreBaseItems: state.cartItems,
      };
    case 'storageRestoreCancelled':
      return { ...state, isReconciling: false, storageRestoreBaseItems: null };
    case 'cleanupIntentLoaded':
      return {
        ...state,
        cleanupIntentLoaded: true,
        pendingOrderedLines: action.orderedLines,
        orderCleanupError: action.orderedLines.length > 0,
      };
    case 'cleanupStarted':
      return {
        ...state,
        cleanupIntentLoaded: true,
        pendingOrderedLines: action.orderedLines,
        orderCleanupError: false,
        restoreError: false,
        isReconciling: true,
        storageRestoreBaseItems: null,
      };
    case 'cleanupFailed':
      return {
        ...state,
        cleanupIntentLoaded: true,
        pendingOrderedLines: action.orderedLines,
        orderCleanupError: true,
        restoreError: false,
        isReconciling: false,
        storageRestoreBaseItems: null,
      };
    case 'cleanupSucceeded':
      return {
        ...state,
        pendingOrderedLines: [],
        orderCleanupError: false,
      };
    case 'reconcile':
      return {
        ...state,
        // Keep persistence paused until every surviving line has been hydrated from the snapshot.
        cartItems: [],
        hasRestored: false,
        restoreError: false,
        isReconciling: true,
        storageRestoreBaseItems: null,
      };
    case 'replace':
      if (
        action.isStorageEvent &&
        state.storageRestoreBaseItems !== null &&
        state.storageRestoreBaseItems !== state.cartItems
      ) {
        return {
          ...state,
          isReconciling: false,
          storageRestoreBaseItems: null,
        };
      }
      // 첫 복원(또는 복원 실패 뒤 재시도) 전에 담은 줄은 버리지 않고 합칩니다.
      // 복원이 끝난 뒤의 replace(다른 탭의 storage 이벤트)는 저장소가 기준이므로 그대로 바꿉니다.
      return {
        ...state,
        cartItems: state.hasRestored
          ? action.cartItems
          : mergePendingCartItems(action.cartItems, state.cartItems),
        hasRestored: true,
        restoreError: false,
        isReconciling: false,
        storageRestoreBaseItems: null,
      };
  }
}

/** 장바구니 컨텍스트 값 */
export interface CartContextValue {
  cartItems: CartItem[];
  hasRestored: boolean;
  restoreError: boolean;
  orderCleanupError: boolean;
  hasPendingOrderCleanup: boolean;
  cartGroups: CartGroups;
  cartTotals: CartTotals;
  totalQuantity: number;
  serverCart: ServerCart | null;
  serverMutationError: string | null;
  isCartSelectionPending: boolean;
  setServerCartSelection: (cartItemIds: readonly string[]) => void;
  retryServerCartSelection: () => void;
  isOrderPending: boolean;
  addToCart: (
    product: Product,
    quantity?: number,
    optionId?: string | null,
    optionLabel?: string | null,
  ) => Promise<CartAddResult>;
  changeQuantity: (cartItemId: string, quantity: number) => void;
  removeFromCart: (cartItemIds: ReadonlySet<string>) => void;
  retryRestore: () => void;
  consumeOrderedCartItems: (orderedLines: readonly OrderedCartLine[]) => void;
}

const CartContext = createContext<CartContextValue | null>(null);
type CartContentContextValue = Pick<
  CartContextValue,
  'cartItems' | 'cartGroups' | 'cartTotals' | 'totalQuantity' | 'serverCart'
>;
type CartStatusContextValue = Pick<
  CartContextValue,
  | 'hasRestored'
  | 'restoreError'
  | 'orderCleanupError'
  | 'hasPendingOrderCleanup'
  | 'isOrderPending'
  | 'isCartSelectionPending'
  | 'serverMutationError'
>;
type CartActionsContextValue = Pick<
  CartContextValue,
  | 'addToCart'
  | 'changeQuantity'
  | 'removeFromCart'
  | 'retryRestore'
  | 'consumeOrderedCartItems'
  | 'setServerCartSelection'
  | 'retryServerCartSelection'
>;

const CartContentContext = createContext<CartContentContextValue | null>(null);
const CartStatusContext = createContext<CartStatusContextValue | null>(null);
const CartActionsContext = createContext<CartActionsContextValue | null>(null);
const unknownAddSkusKey = (memberId: string) =>
  `eum.cart.unknown-add-skus.v1:${encodeURIComponent(memberId)}`;
interface UnknownCartAddMarker {
  skuId: number;
  baselineQuantity: number;
  expectedQuantity: number;
}
const unknownAddSkuMemory = new Map<string, Map<number, UnknownCartAddMarker>>();
const pendingUnknownAddSkuMemory = new Map<string, Set<number>>();

function readUnknownAddSkus(memberId: string): Map<number, UnknownCartAddMarker> {
  const markers = new Map(unknownAddSkuMemory.get(memberId) ?? []);
  try {
    const value: unknown = JSON.parse(
      window.localStorage.getItem(unknownAddSkusKey(memberId)) ?? '[]',
    );
    if (Array.isArray(value)) {
      value.forEach((candidate: unknown) => {
        if (!candidate || typeof candidate !== 'object') return;
        const marker = candidate as Partial<UnknownCartAddMarker>;
        if (
          Number.isSafeInteger(marker.skuId) &&
          Number.isSafeInteger(marker.baselineQuantity) &&
          Number.isSafeInteger(marker.expectedQuantity) &&
          (marker.skuId ?? 0) > 0 &&
          (marker.baselineQuantity ?? -1) >= 0 &&
          (marker.expectedQuantity ?? 0) > (marker.baselineQuantity ?? -1)
        ) {
          markers.set(marker.skuId!, marker as UnknownCartAddMarker);
        }
      });
    }
  } catch {
    return markers;
  }
  return markers;
}

function writeUnknownAddSku(
  memberId: string,
  skuId: number,
  baselineQuantity: number,
  quantity: number,
): void {
  const markers = readUnknownAddSkus(memberId);
  markers.set(skuId, {
    skuId,
    baselineQuantity,
    expectedQuantity: baselineQuantity + quantity,
  });
  unknownAddSkuMemory.set(memberId, markers);
  try {
    window.localStorage.setItem(unknownAddSkusKey(memberId), JSON.stringify([...markers.values()]));
  } catch {
    // The in-memory member/SKU guard remains active for this page session.
  }
}

function removeUnknownAddSku(memberId: string, skuId: number): void {
  const markers = readUnknownAddSkus(memberId);
  markers.delete(skuId);
  if (markers.size === 0) unknownAddSkuMemory.delete(memberId);
  else unknownAddSkuMemory.set(memberId, markers);
  try {
    if (markers.size === 0) window.localStorage.removeItem(unknownAddSkusKey(memberId));
    else
      window.localStorage.setItem(
        unknownAddSkusKey(memberId),
        JSON.stringify([...markers.values()]),
      );
  } catch {
    // The server cart remains authoritative if storage is unavailable.
  }
}

function markUnknownAddPending(memberId: string, skuId: number): void {
  const pendingSkuIds = pendingUnknownAddSkuMemory.get(memberId) ?? new Set<number>();
  pendingSkuIds.add(skuId);
  pendingUnknownAddSkuMemory.set(memberId, pendingSkuIds);
}

function unmarkUnknownAddPending(memberId: string, skuId: number): void {
  const pendingSkuIds = pendingUnknownAddSkuMemory.get(memberId);
  pendingSkuIds?.delete(skuId);
  if (pendingSkuIds?.size === 0) pendingUnknownAddSkuMemory.delete(memberId);
}

export function reconcileUnknownCartAddMarkers(memberId: string, serverCart: ServerCart): void {
  const markers = readUnknownAddSkus(memberId);
  for (const marker of markers.values()) {
    if (pendingUnknownAddSkuMemory.get(memberId)?.has(marker.skuId)) continue;
    const item = serverCart.items.find((candidate) => candidate.skuId === marker.skuId);
    if (item && item.quantity >= marker.expectedQuantity) {
      removeUnknownAddSku(memberId, marker.skuId);
    }
  }
}

function confirmsUnknownCartAdd(memberId: string, skuId: number, serverCart: ServerCart): boolean {
  const marker = readUnknownAddSkus(memberId).get(skuId);
  if (!marker) return false;
  const item = serverCart.items.find((candidate) => candidate.skuId === skuId);
  if (!item || item.quantity < marker.expectedQuantity) return false;
  removeUnknownAddSku(memberId, skuId);
  return true;
}

function isConfirmedCartAddRejection(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    (error.code === 'VALIDATION' ||
      error.code === 'INVALID_CREDENTIALS' ||
      error.code === 'NOT_FOUND' ||
      (error.status !== undefined &&
        error.status >= 400 &&
        error.status < 500 &&
        error.status !== 408 &&
        error.status !== 429))
  );
}

/** 저장된 상품 ID와 옵션으로 최신 상품을 병렬 조회해 장바구니를 복원합니다. */
export function CartProvider({ children }: { children: ReactNode }) {
  const {
    isOrderPending: isCheckoutOrderPending,
    isOrderRequestPending,
    setCartSelection,
  } = useCheckout();
  const { member, status: memberStatus } = useMemberSession();
  const currentMemberIdRef = useRef<string | null>(member?.id ?? null);
  useLayoutEffect(() => {
    currentMemberIdRef.current = member?.id ?? null;
  }, [member?.id]);
  const isRealMode = getWebApiConfig().mode === 'real';
  const [cartState, dispatch] = useReducer(cartReducer, {
    cartItems: [],
    hasRestored: false,
    restoreError: false,
    isReconciling: false,
    cleanupIntentLoaded: false,
    pendingOrderedLines: [],
    orderCleanupError: false,
    storageRestoreBaseItems: null,
  });
  const queryClient = useQueryClient();
  const serverCartQuery = useQuery({
    queryKey: queryKeys.cart.byMember(member?.id ?? 'anonymous'),
    enabled: isRealMode && memberStatus === 'ready' && Boolean(member),
    queryFn: async ({ signal }) => (await getShopApi()).cart.get({ signal }),
    staleTime: 0,
  });
  const [serverMutationError, setServerMutationError] = useState<string | null>(null);
  const [isCartSelectionPending, setIsCartSelectionPending] = useState(false);
  const inFlightAddRequests = useRef(new Map<string, Promise<CartAddResult>>());
  const activeCartMutationControllers = useRef(new Set<AbortController>());
  const pendingQuantitySkuIds = useRef(new Set<number>());
  const pendingDeleteSkuIds = useRef(new Set<number>());
  const pendingSelectionSkuIds = useRef(new Set<number>());
  const previousMemberIdRef = useRef<string | null>(member?.id ?? null);
  const serverCart = isRealMode ? (serverCartQuery.data ?? null) : null;
  useEffect(() => {
    if (memberStatus === 'loading') return;
    const previousMemberId = previousMemberIdRef.current;
    const nextMemberId = member?.id ?? null;
    if (previousMemberId && previousMemberId !== nextMemberId) {
      setIsCartSelectionPending(false);
      pendingSelectionSkuIds.current.clear();
      activeCartMutationControllers.current.forEach((controller) => controller.abort());
      activeCartMutationControllers.current.clear();
      const previousCartKey = queryKeys.cart.byMember(previousMemberId);
      void queryClient.cancelQueries({ queryKey: previousCartKey }).finally(() => {
        queryClient.removeQueries({ queryKey: previousCartKey });
      });
    }
    previousMemberIdRef.current = nextMemberId;
  }, [member?.id, memberStatus, queryClient]);
  const restoreSequence = useRef(0);
  const lastObservedStorageSnapshot = useRef<string | null>(null);
  const isStorageRestorePendingRef = useRef(false);

  const restoreCart = useCallback(
    async (storedLines: StoredCartLine[], isStorageEvent = false) => {
      const sequence = ++restoreSequence.current;
      const requestedSnapshot = serializeStoredCartSnapshot(storedLines);
      // TODO(real API): 상품 수만큼 단건 조회하지 않도록 ID 목록 일괄 조회 엔드포인트가 생기면 한 번에 가져옵니다.
      const restoredResults = await Promise.all(
        storedLines.map(async (storedLine) => {
          try {
            const productDetail = await queryClient.fetchQuery({
              queryKey: queryKeys.products.detail(storedLine.productId),
              queryFn: async ({ signal }) =>
                (await getShopApi()).products.getDetailById(storedLine.productId, { signal }),
              // 복원 시 캐시가 신선해도 최신 옵션 가용성을 확인하려고 다시 조회합니다.
              staleTime: 0,
            });
            if ('kind' in productDetail && productDetail.skus.length === 0) {
              return { status: 'failed' as const };
            }
            const product = toCartProduct(productDetail);
            // 옵션 문구는 최신 상품 기준으로 갱신합니다. 옵션이 사라졌으면 저장 문구를 남기고,
            // groupCartItems가 '주문할 수 없는 상품'(optionUnavailable)으로 분리합니다.
            const optionResolution = resolveCartOption(product, storedLine.optionId);
            return {
              status: 'restored' as const,
              cartItem: {
                ...storedLine,
                optionLabel: optionResolution.isAvailable
                  ? optionResolution.optionLabel
                  : storedLine.optionLabel,
                id: createCartItemId(storedLine.productId, storedLine.optionId),
                product,
              } satisfies CartItem,
            };
          } catch (restoreFailure: unknown) {
            if (restoreFailure instanceof ApiError && restoreFailure.code === 'NOT_FOUND') {
              return { status: 'missing' as const };
            }
            return { status: 'failed' as const };
          }
        }),
      );
      if (sequence !== restoreSequence.current) return;
      // Provider-local sequence numbers cannot invalidate work started in another tab.
      // Reject this result if shared storage changed while product details were loading.
      const currentStorageRead = tryReadStoredCart();
      if (!currentStorageRead.ok) {
        if (isStorageEvent) isStorageRestorePendingRef.current = false;
        dispatch({ type: 'restoreFailed' });
        return;
      }
      if (serializeStoredCartSnapshot(currentStorageRead.cartLines) !== requestedSnapshot) {
        if (isStorageEvent) {
          isStorageRestorePendingRef.current = false;
          dispatch({ type: 'storageRestoreCancelled' });
        }
        return;
      }
      if (restoredResults.some((result) => result.status === 'failed')) {
        if (isStorageEvent) isStorageRestorePendingRef.current = false;
        dispatch({ type: 'restoreFailed' });
        return;
      }
      lastObservedStorageSnapshot.current = requestedSnapshot;
      if (isStorageEvent) isStorageRestorePendingRef.current = false;
      dispatch({
        type: 'replace',
        isStorageEvent,
        cartItems: restoredResults.flatMap((result) =>
          result.status === 'restored' ? [result.cartItem] : [],
        ),
      });
    },
    [queryClient],
  );

  const restoreCurrentStoredCart = useCallback(
    (isStorageEvent = false) => {
      if (isRealMode) return;
      isStorageRestorePendingRef.current = isStorageEvent;
      if (isStorageEvent) dispatch({ type: 'storageRestoreStarted' });
      const storageRead = tryReadStoredCart();
      if (!storageRead.ok) {
        isStorageRestorePendingRef.current = false;
        dispatch({ type: 'restoreFailed' });
        return;
      }
      void restoreCart(storageRead.cartLines, isStorageEvent);
    },
    [isRealMode, restoreCart],
  );

  const retryPendingOrderCleanup = useCallback(
    (orderedLines: readonly OrderedCartLine[]) => {
      const cleanupLines = orderedLines.map(({ productId, optionId, quantity }) => ({
        productId,
        optionId,
        quantity,
      }));
      if (cleanupLines.length === 0) return;

      // Invalidate reads started before order completion so an older snapshot cannot return later.
      restoreSequence.current += 1;
      isStorageRestorePendingRef.current = false;
      dispatch({ type: 'cleanupStarted', orderedLines: cleanupLines });

      const existingIntent = readPendingOrderedCartCleanupIntent();
      const sameOrderedLines =
        existingIntent !== null &&
        areCartLineSnapshotsEqual(existingIntent.orderedLines, cleanupLines);
      const initialStorageRead = tryReadStoredCart();
      if (!initialStorageRead.ok) {
        if (!sameOrderedLines && !writePendingOrderedCartCleanup(cleanupLines, null, null)) {
          dispatch({ type: 'cleanupFailed', orderedLines: cleanupLines });
          return;
        }
        dispatch({ type: 'cleanupFailed', orderedLines: cleanupLines });
        return;
      }

      const storedLines = initialStorageRead.cartLines;
      const cleanupIntent =
        sameOrderedLines &&
        existingIntent.beforeLines !== null &&
        existingIntent.afterLines !== null
          ? existingIntent
          : {
              orderedLines: cleanupLines,
              beforeLines: storedLines.map(({ productId, optionId, quantity }) => ({
                productId,
                optionId,
                quantity,
              })),
              afterLines: subtractOrderedCartLines(storedLines, cleanupLines).map(
                ({ productId, optionId, quantity }) => ({ productId, optionId, quantity }),
              ),
              phase: 'prepared' as const,
            };
      const sameIntent = cleanupIntent === existingIntent;
      if (cleanupIntent.beforeLines === null || cleanupIntent.afterLines === null) {
        dispatch({ type: 'cleanupFailed', orderedLines: cleanupLines });
        return;
      }
      if (
        !sameIntent &&
        !writePendingOrderedCartCleanup(
          cleanupIntent.orderedLines,
          storedLines,
          subtractOrderedCartLines(storedLines, cleanupLines),
        )
      ) {
        dispatch({ type: 'cleanupFailed', orderedLines: cleanupLines });
        void restoreCart(readStoredCart());
        return;
      }

      const latestStorageRead = tryReadStoredCart();
      if (!latestStorageRead.ok) {
        dispatch({ type: 'cleanupFailed', orderedLines: cleanupLines });
        return;
      }
      const latestStoredLines = latestStorageRead.cartLines;
      if (areOrderedCartSnapshotsEqual(latestStoredLines, cleanupIntent.afterLines, cleanupLines)) {
        lastObservedStorageSnapshot.current = serializeStoredCartSnapshot(latestStoredLines);
        markPendingOrderedCartCleanupComplete();
        clearPendingOrderedCartCleanup();
        dispatch({ type: 'cleanupSucceeded' });
        dispatch({ type: 'reconcile' });
        void restoreCart(latestStoredLines);
        return;
      }
      if (
        !areOrderedCartSnapshotsEqual(latestStoredLines, cleanupIntent.beforeLines, cleanupLines)
      ) {
        dispatch({ type: 'cleanupFailed', orderedLines: cleanupLines });
        void restoreCart(latestStoredLines);
        return;
      }

      if (cleanupIntent.phase !== 'prepared') {
        dispatch({ type: 'cleanupFailed', orderedLines: cleanupLines });
        void restoreCart(latestStoredLines);
        return;
      }

      if (
        !writePendingOrderedCartCleanup(
          cleanupIntent.orderedLines,
          cleanupIntent.beforeLines,
          cleanupIntent.afterLines,
          'applying',
        )
      ) {
        dispatch({ type: 'cleanupFailed', orderedLines: cleanupLines });
        void restoreCart(latestStoredLines);
        return;
      }

      const beforeWriteStorageRead = tryReadStoredCart();
      if (!beforeWriteStorageRead.ok) {
        dispatch({ type: 'cleanupFailed', orderedLines: cleanupLines });
        return;
      }
      const beforeWriteLines = beforeWriteStorageRead.cartLines;
      if (areOrderedCartSnapshotsEqual(beforeWriteLines, cleanupIntent.afterLines, cleanupLines)) {
        lastObservedStorageSnapshot.current = serializeStoredCartSnapshot(beforeWriteLines);
        writePendingOrderedCartCleanup(
          cleanupIntent.orderedLines,
          cleanupIntent.beforeLines,
          cleanupIntent.afterLines,
          'applied',
        );
        markPendingOrderedCartCleanupComplete();
        clearPendingOrderedCartCleanup();
        dispatch({ type: 'cleanupSucceeded' });
        dispatch({ type: 'reconcile' });
        void restoreCart(beforeWriteLines);
        return;
      }
      if (
        !areOrderedCartSnapshotsEqual(beforeWriteLines, cleanupIntent.beforeLines, cleanupLines)
      ) {
        dispatch({ type: 'cleanupFailed', orderedLines: cleanupLines });
        void restoreCart(beforeWriteLines);
        return;
      }

      const remainingLines = subtractOrderedCartLines(beforeWriteLines, cleanupLines);
      if (!writeStoredCart(remainingLines)) {
        const failedWriteStorageRead = tryReadStoredCart();
        if (
          failedWriteStorageRead.ok &&
          areOrderedCartSnapshotsEqual(
            failedWriteStorageRead.cartLines,
            cleanupIntent.beforeLines,
            cleanupLines,
          )
        ) {
          writePendingOrderedCartCleanup(
            cleanupIntent.orderedLines,
            cleanupIntent.beforeLines,
            cleanupIntent.afterLines,
            'prepared',
          );
        }
        dispatch({ type: 'cleanupFailed', orderedLines: cleanupLines });
        void restoreCart(
          failedWriteStorageRead.ok ? failedWriteStorageRead.cartLines : beforeWriteLines,
        );
        return;
      }

      lastObservedStorageSnapshot.current = serializeStoredCartSnapshot(remainingLines);
      writePendingOrderedCartCleanup(
        cleanupIntent.orderedLines,
        cleanupIntent.beforeLines,
        cleanupIntent.afterLines,
        'applied',
      );
      markPendingOrderedCartCleanupComplete();
      clearPendingOrderedCartCleanup();
      dispatch({ type: 'cleanupSucceeded' });
      dispatch({ type: 'reconcile' });
      void restoreCart(remainingLines);
    },
    [restoreCart],
  );

  const retryRestore = useCallback(() => {
    const pendingLines =
      cartState.pendingOrderedLines.length > 0
        ? cartState.pendingOrderedLines
        : readPendingOrderedCartCleanup();
    if (pendingLines.length > 0) {
      retryPendingOrderCleanup(pendingLines);
      return;
    }
    restoreCurrentStoredCart();
  }, [cartState.pendingOrderedLines, restoreCurrentStoredCart, retryPendingOrderCleanup]);

  const consumeOrderedCartItems = useCallback(
    (orderedLines: readonly OrderedCartLine[]) => {
      if (cartState.pendingOrderedLines.length > 0) return;
      retryPendingOrderCleanup(orderedLines);
    },
    [cartState.pendingOrderedLines, retryPendingOrderCleanup],
  );

  useEffect(() => {
    if (isRealMode) return;
    const pendingOrderedLines = readPendingOrderedCartCleanup();
    dispatch({ type: 'cleanupIntentLoaded', orderedLines: pendingOrderedLines });
    if (pendingOrderedLines.length > 0) {
      retryPendingOrderCleanup(pendingOrderedLines);
    } else {
      restoreCurrentStoredCart();
    }
    const handleStorage = (storageEvent: StorageEvent) => {
      if (
        storageEvent.key !== null &&
        storageEvent.key !== CART_STORAGE_KEY &&
        storageEvent.key !== LEGACY_CART_STORAGE_KEY
      ) {
        return;
      }
      // A queued storage event may describe an older write than the value currently stored.
      restoreCurrentStoredCart(true);
    };
    window.addEventListener('storage', handleStorage);
    return () => {
      restoreSequence.current += 1;
      window.removeEventListener('storage', handleStorage);
    };
  }, [isRealMode, restoreCurrentStoredCart, retryPendingOrderCleanup]);

  useEffect(() => {
    if (isRealMode) return;
    if (
      !cartState.hasRestored ||
      cartState.restoreError ||
      cartState.isReconciling ||
      cartState.pendingOrderedLines.length > 0
    ) {
      return;
    }
    const currentStorageRead = tryReadStoredCart();
    if (!currentStorageRead.ok) return;
    const currentStorageSnapshot = serializeStoredCartSnapshot(currentStorageRead.cartLines);
    if (
      lastObservedStorageSnapshot.current !== null &&
      currentStorageSnapshot !== lastObservedStorageSnapshot.current
    ) {
      // Do not let a hydration effect clobber a write that another tab made after our read.
      return;
    }
    const cartLines = cartState.cartItems.map(({ productId, quantity, optionId, optionLabel }) => ({
      productId,
      quantity,
      optionId,
      optionLabel,
    }));
    if (writeStoredCart(cartLines)) {
      lastObservedStorageSnapshot.current = serializeStoredCartSnapshot(cartLines);
    }
  }, [
    isRealMode,
    cartState.cartItems,
    cartState.hasRestored,
    cartState.isReconciling,
    cartState.pendingOrderedLines,
    cartState.restoreError,
  ]);

  const hasPendingOrderCleanup = !isRealMode && cartState.pendingOrderedLines.length > 0;
  const hasRestored = isRealMode
    ? memberStatus !== 'loading' &&
      (!member || serverCartQuery.isSuccess || serverCartQuery.isError)
    : cartState.hasRestored;
  const restoreError = isRealMode ? serverCartQuery.isError : cartState.restoreError;
  const cartItems =
    isRealMode && serverCart ? mapServerCartToItems(serverCart) : cartState.cartItems;
  const isCartOperationPending =
    isCheckoutOrderPending ||
    cartState.isReconciling ||
    hasPendingOrderCleanup ||
    (!isRealMode && !cartState.cleanupIntentLoaded) ||
    (isRealMode && (serverCartQuery.isFetching || memberStatus === 'loading'));

  const cartContentValue = useMemo<CartContentContextValue>(() => {
    return {
      cartItems,
      cartGroups: groupCartItems(cartItems),
      cartTotals: calculateCartTotals(cartItems),
      serverCart,
      totalQuantity: cartItems.reduce(
        (quantitySum, cartItem) => quantitySum + cartItem.quantity,
        0,
      ),
    };
  }, [cartItems, serverCart]);

  const cartStatusValue = useMemo<CartStatusContextValue>(
    () => ({
      hasRestored,
      restoreError,
      orderCleanupError: isRealMode ? false : cartState.orderCleanupError,
      hasPendingOrderCleanup,
      isOrderPending: isCartOperationPending,
      isCartSelectionPending,
      serverMutationError,
    }),
    [
      hasRestored,
      restoreError,
      isRealMode,
      cartState.orderCleanupError,
      hasPendingOrderCleanup,
      isCartOperationPending,
      isCartSelectionPending,
      serverMutationError,
    ],
  );

  const addToCart = useCallback<CartContextValue['addToCart']>(
    async (product, quantity = 1, optionId = null, optionLabel = null) => {
      if (isStorageRestorePendingRef.current || isOrderRequestPending() || isCartOperationPending) {
        return { status: 'rejected' };
      }
      if (isRealMode) {
        if (!member || memberStatus !== 'ready') {
          setServerMutationError('장바구니를 사용하려면 로그인해 주세요.');
          return { status: 'rejected' };
        }
        setServerMutationError(null);
        const requestKey = `${member.id}:${product.id}:${optionId ?? 'default'}`;
        const existingRequest = inFlightAddRequests.current.get(requestKey);
        if (existingRequest) return existingRequest;
        const request = (async (): Promise<CartAddResult> => {
          const controller = new AbortController();
          activeCartMutationControllers.current.add(controller);
          let attemptedSkuId: number | null = null;
          let didStartSkuRequest = false;
          try {
            const api = await getShopApi();
            if (currentMemberIdRef.current !== member.id) return { status: 'unknown' };
            let sku: ProductSku | undefined;
            if (product.skus?.length) {
              sku = getSelectedCartSku(product, optionId);
            } else {
              const detail = await api.products.getDetailById(product.id, {
                signal: controller.signal,
              });
              if ('kind' in detail && detail.kind === 'api-detail') {
                sku =
                  !optionId && detail.skus.length === 1
                    ? {
                        id: detail.skus[0]?.id ?? '',
                        optionLabels: [],
                        priceDelta: 0,
                        isAvailable: true,
                        imageUrl: null,
                      }
                    : undefined;
              } else {
                sku = getSelectedCartSku(toCartProduct(detail), optionId);
              }
            }
            const skuId = sku && /^[1-9]\d*$/.test(sku.id) ? Number(sku.id) : NaN;
            if (!Number.isSafeInteger(skuId) || skuId < 1) {
              setServerMutationError('상품 옵션을 확인할 수 없어 장바구니에 추가하지 못했습니다.');
              return { status: 'rejected' };
            }
            attemptedSkuId = skuId;
            if (readUnknownAddSkus(member.id).has(skuId)) {
              setServerMutationError(
                '장바구니 반영 여부를 확인할 수 없습니다. 장바구니를 열어 확인해 주세요.',
              );
              return { status: 'unknown' };
            }
            if (currentMemberIdRef.current !== member.id) return { status: 'unknown' };
            const baselineQuantity =
              serverCart?.items.find((item) => item.skuId === skuId)?.quantity ?? 0;
            attemptedSkuId = skuId;
            writeUnknownAddSku(member.id, skuId, baselineQuantity, quantity);
            markUnknownAddPending(member.id, skuId);
            didStartSkuRequest = true;
            const addedCart = await api.cart.add(
              { skuId, quantity },
              { signal: controller.signal },
            );
            unmarkUnknownAddPending(member.id, skuId);
            didStartSkuRequest = false;
            if (currentMemberIdRef.current !== member.id) return { status: 'unknown' };
            let addConfirmed =
              addedCart && Array.isArray(addedCart.items)
                ? confirmsUnknownCartAdd(member.id, skuId, addedCart)
                : false;
            if (!addConfirmed) {
              try {
                const confirmedCart = await queryClient.fetchQuery({
                  queryKey: queryKeys.cart.byMember(member.id),
                  queryFn: async ({ signal }) => (await getShopApi()).cart.get({ signal }),
                  staleTime: 0,
                });
                addConfirmed = confirmsUnknownCartAdd(member.id, skuId, confirmedCart);
              } catch {
                // Keep the marker until a cart response confirms the expected quantity.
              }
            }
            if (!addConfirmed) {
              setServerMutationError(
                '장바구니 반영 여부를 확인하지 못했습니다. 장바구니를 다시 불러와 확인해 주세요.',
              );
              return { status: 'unknown' };
            }
            return { status: 'added' };
          } catch (error: unknown) {
            if (attemptedSkuId !== null && isConfirmedCartAddRejection(error)) {
              removeUnknownAddSku(member.id, attemptedSkuId);
            }
            if (didStartSkuRequest && attemptedSkuId !== null) {
              unmarkUnknownAddPending(member.id, attemptedSkuId);
              didStartSkuRequest = false;
            }
            if (currentMemberIdRef.current !== member.id) return { status: 'unknown' };
            const isAuthenticationRejection =
              error instanceof ApiError &&
              (error.code === 'INVALID_CREDENTIALS' || error.status === 401);
            let isCartConfirmed = false;
            if (attemptedSkuId !== null && !isConfirmedCartAddRejection(error)) {
              try {
                const confirmedCart = await queryClient.fetchQuery({
                  queryKey: queryKeys.cart.byMember(member.id),
                  queryFn: async ({ signal }) => (await getShopApi()).cart.get({ signal }),
                  staleTime: 0,
                });
                isCartConfirmed = confirmsUnknownCartAdd(member.id, attemptedSkuId, confirmedCart);
              } catch {
                // Keep the member/SKU marker when the cart state cannot be read.
              }
            }
            const outcomeUnknown =
              !isConfirmedCartAddRejection(error) &&
              (isCartMutationOutcomeUnknown(error) || !isCartConfirmed);
            setServerMutationError(
              isAuthenticationRejection
                ? '로그인이 만료되었습니다. 다시 로그인해 주세요.'
                : outcomeUnknown
                  ? '장바구니 반영 여부를 확인하지 못했습니다. 장바구니를 다시 불러와 확인해 주세요.'
                  : '장바구니에 추가하지 못했습니다. 다시 시도해 주세요.',
            );
            return outcomeUnknown ? { status: 'unknown' } : { status: 'rejected' };
          } finally {
            if (didStartSkuRequest && attemptedSkuId !== null) {
              unmarkUnknownAddPending(member.id, attemptedSkuId);
            }
            activeCartMutationControllers.current.delete(controller);
          }
        })();
        inFlightAddRequests.current.set(requestKey, request);
        try {
          return await request;
        } finally {
          if (inFlightAddRequests.current.get(requestKey) === request) {
            inFlightAddRequests.current.delete(requestKey);
          }
        }
      }
      dispatch({ type: 'add', product, quantity, optionId, optionLabel });
      return { status: 'added' };
    },
    [
      isCartOperationPending,
      isOrderRequestPending,
      isRealMode,
      member,
      memberStatus,
      queryClient,
      serverCart,
    ],
  );
  const changeQuantity = useCallback<CartContextValue['changeQuantity']>(
    (cartItemId, quantity) => {
      if (isRealMode) {
        const skuId = getServerSkuId(cartItemId);
        if (
          !skuId ||
          !member ||
          currentMemberIdRef.current !== member.id ||
          pendingQuantitySkuIds.current.has(skuId)
        )
          return;
        pendingQuantitySkuIds.current.add(skuId);
        setServerMutationError(null);
        const controller = new AbortController();
        activeCartMutationControllers.current.add(controller);
        void getShopApi()
          .then((api) => {
            if (currentMemberIdRef.current !== member.id) return null;
            return api.cart.update(skuId, { quantity }, { signal: controller.signal });
          })
          .then(() =>
            currentMemberIdRef.current === member.id
              ? queryClient.invalidateQueries({ queryKey: queryKeys.cart.byMember(member.id) })
              : undefined,
          )
          .catch(async (error: unknown) => {
            if (currentMemberIdRef.current !== member.id) return;
            await queryClient.invalidateQueries({ queryKey: queryKeys.cart.byMember(member.id) });
            setServerMutationError(
              isCartMutationOutcomeUnknown(error)
                ? '수량 변경 여부를 확인하지 못했습니다. 장바구니를 다시 확인해 주세요.'
                : '수량을 변경하지 못했습니다. 다시 시도해 주세요.',
            );
          })
          .finally(() => {
            activeCartMutationControllers.current.delete(controller);
            pendingQuantitySkuIds.current.delete(skuId);
          });
        return;
      }
      if (!isStorageRestorePendingRef.current && !isCartOperationPending) {
        dispatch({ type: 'updateQuantity', cartItemId, quantity });
      }
    },
    [isCartOperationPending, isRealMode, member, queryClient],
  );
  const removeFromCart = useCallback<CartContextValue['removeFromCart']>(
    (cartItemIds) => {
      if (isRealMode) {
        const skuIds = [...cartItemIds]
          .map(getServerSkuId)
          .filter((skuId): skuId is number => skuId !== null)
          .filter((skuId) => !pendingDeleteSkuIds.current.has(skuId));
        if (!member || skuIds.length === 0) return;
        if (currentMemberIdRef.current !== member.id) return;
        setServerMutationError(null);
        const controller = new AbortController();
        activeCartMutationControllers.current.add(controller);
        skuIds.forEach((skuId) => pendingDeleteSkuIds.current.add(skuId));
        void (async () => {
          try {
            const api = await getShopApi();
            for (const skuId of skuIds) {
              if (currentMemberIdRef.current !== member.id) return;
              await api.cart.delete(skuId, { signal: controller.signal });
            }
            if (currentMemberIdRef.current !== member.id) return;
            await queryClient.invalidateQueries({ queryKey: queryKeys.cart.byMember(member.id) });
          } catch {
            if (currentMemberIdRef.current !== member.id) return;
            await queryClient.invalidateQueries({ queryKey: queryKeys.cart.byMember(member.id) });
            setServerMutationError(
              '선택한 상품 변경 여부를 확인하지 못했습니다. 장바구니를 다시 확인해 주세요.',
            );
          } finally {
            activeCartMutationControllers.current.delete(controller);
            skuIds.forEach((skuId) => pendingDeleteSkuIds.current.delete(skuId));
          }
        })();
        return;
      }
      if (!isStorageRestorePendingRef.current && !isCartOperationPending) {
        dispatch({ type: 'remove', cartItemIds });
      }
    },
    [isCartOperationPending, isRealMode, member, queryClient],
  );
  const refreshServerCartSelection = useCallback(
    async (desiredCartItemIds?: readonly string[]) => {
      if (!member || currentMemberIdRef.current !== member.id) return false;
      setIsCartSelectionPending(true);
      try {
        const cartKey = queryKeys.cart.byMember(member.id);
        const latestCart = await queryClient.fetchQuery({
          queryKey: cartKey,
          queryFn: async ({ signal }) => (await getShopApi()).cart.get({ signal }),
          staleTime: 0,
        });
        if (currentMemberIdRef.current !== member.id) return false;
        const latestSelectedIds = latestCart.items
          .filter((item) => item.selected && item.status === 'ORDERABLE')
          .map((item) => `server-cart-${item.skuId}`);
        setCartSelection(latestSelectedIds);
        if (
          desiredCartItemIds &&
          latestSelectedIds.length === desiredCartItemIds.length &&
          latestSelectedIds.every((itemId) => desiredCartItemIds.includes(itemId))
        ) {
          setServerMutationError(null);
        } else if (!desiredCartItemIds) {
          setServerMutationError(null);
        } else if (desiredCartItemIds) {
          setServerMutationError('장바구니 선택을 저장하지 못했습니다. 다시 시도해 주세요.');
        }
        setIsCartSelectionPending(false);
        return true;
      } catch {
        if (currentMemberIdRef.current === member.id) {
          setServerMutationError('장바구니 선택 상태를 확인하지 못했습니다. 다시 불러와 주세요.');
        }
        return false;
      }
    },
    [member, queryClient, setCartSelection],
  );
  const setServerCartSelection = useCallback<CartContextValue['setServerCartSelection']>(
    (cartItemIds) => {
      if (!isRealMode || !member || !serverCart) return;
      if (currentMemberIdRef.current !== member.id) return;
      const selectedIds = new Set(cartItemIds);
      const changes = serverCart.items.filter(
        (item) =>
          !pendingSelectionSkuIds.current.has(item.skuId) &&
          item.selected !== selectedIds.has(`server-cart-${item.skuId}`),
      );
      if (changes.length === 0) return;
      changes.forEach((item) => pendingSelectionSkuIds.current.add(item.skuId));
      setIsCartSelectionPending(true);
      setServerMutationError(null);
      const controller = new AbortController();
      activeCartMutationControllers.current.add(controller);
      void (async () => {
        try {
          const api = await getShopApi();
          if (currentMemberIdRef.current !== member.id) return;
          const results = await Promise.allSettled(
            changes.map((item) =>
              api.cart.update(
                item.skuId,
                { selected: selectedIds.has(`server-cart-${item.skuId}`) },
                { signal: controller.signal },
              ),
            ),
          );
          if (currentMemberIdRef.current !== member.id) return;
          setServerMutationError(
            results.some((result) => result.status === 'rejected')
              ? '장바구니 선택을 저장하지 못했습니다. 다시 시도해 주세요.'
              : null,
          );
        } catch {
          if (currentMemberIdRef.current !== member.id) return;
        } finally {
          activeCartMutationControllers.current.delete(controller);
          changes.forEach((item) => pendingSelectionSkuIds.current.delete(item.skuId));
          if (currentMemberIdRef.current === member.id) {
            await refreshServerCartSelection(cartItemIds);
          }
        }
      })();
    },
    [isRealMode, member, refreshServerCartSelection, serverCart],
  );
  const retryServerCartSelection = useCallback(() => {
    void refreshServerCartSelection();
  }, [refreshServerCartSelection]);
  const cartActionsValue = useMemo<CartActionsContextValue>(
    () => ({
      addToCart,
      changeQuantity,
      removeFromCart,
      retryRestore,
      consumeOrderedCartItems,
      setServerCartSelection,
      retryServerCartSelection,
    }),
    [
      addToCart,
      changeQuantity,
      removeFromCart,
      retryRestore,
      consumeOrderedCartItems,
      setServerCartSelection,
      retryServerCartSelection,
    ],
  );

  const contextValue = useMemo<CartContextValue>(
    () => ({ ...cartContentValue, ...cartStatusValue, ...cartActionsValue }),
    [cartContentValue, cartStatusValue, cartActionsValue],
  );

  return (
    <CartContext value={contextValue}>
      <CartActionsContext value={cartActionsValue}>
        <CartStatusContext value={cartStatusValue}>
          <CartContentContext value={cartContentValue}>{children}</CartContentContext>
        </CartStatusContext>
      </CartActionsContext>
    </CartContext>
  );
}

/** CartProvider 안에서 현재 장바구니 값과 변경 함수를 가져옵니다. */
export function useCart(): CartContextValue {
  const cartContext = use(CartContext);
  if (!cartContext) throw new Error('useCart는 CartProvider 안에서만 쓸 수 있습니다.');
  return cartContext;
}

/** 장바구니 상품과 계산된 합계를 구독합니다. */
export function useCartContent(): CartContentContextValue {
  const cartContent = use(CartContentContext);
  if (!cartContent) throw new Error('useCartContent는 CartProvider 안에서만 쓸 수 있습니다.');
  return cartContent;
}

/** 복원·주문 정리 상태를 구독합니다. */
export function useCartStatus(): CartStatusContextValue {
  const cartStatus = use(CartStatusContext);
  if (!cartStatus) throw new Error('useCartStatus는 CartProvider 안에서만 쓸 수 있습니다.');
  return cartStatus;
}

/** 장바구니 변경 작업을 구독합니다. */
export function useCartActions(): CartActionsContextValue {
  const cartActions = use(CartActionsContext);
  if (!cartActions) throw new Error('useCartActions는 CartProvider 안에서만 쓸 수 있습니다.');
  return cartActions;
}
