import { CART_MAX_QUANTITY, resolveCartOption } from '@eum/api/cart';
import { canBuyNow } from '@eum/api/price';
import type { CartItem, CartItemInput, CreateOrderInput, Product } from '@eum/api/types';
import type { CheckoutSelectionSource, DirectCheckoutLine } from './checkout-selection-storage';

export type DirectCheckoutItemsResolution =
  | { isValid: true; items: CartItem[] }
  | { isValid: false; reason: 'productUnavailable' | 'optionUnavailable' };

/** 최신 상품 응답으로 직접 주문 줄을 다시 검증하고 표시용 CartItem을 만듭니다. */
export function resolveDirectCheckoutItems(
  directLines: readonly DirectCheckoutLine[],
  productsById: ReadonlyMap<string, Product>,
): DirectCheckoutItemsResolution {
  if (directLines.length === 0) {
    return { isValid: false, reason: 'productUnavailable' };
  }

  const items: CartItem[] = [];
  for (const [lineIndex, directLine] of directLines.entries()) {
    const product = productsById.get(directLine.productId);
    if (!product || product.id !== directLine.productId || !canBuyNow(product)) {
      return { isValid: false, reason: 'productUnavailable' };
    }
    if (
      !Number.isInteger(directLine.quantity) ||
      directLine.quantity < 1 ||
      directLine.quantity > CART_MAX_QUANTITY
    ) {
      return { isValid: false, reason: 'productUnavailable' };
    }

    if (directLine.skuId) {
      const selectedSku = product.skus?.find((sku) => sku.id === directLine.skuId);
      if (
        !selectedSku ||
        !selectedSku.isAvailable ||
        product.skus?.length !== 1 ||
        directLine.optionId !== null
      ) {
        return { isValid: false, reason: 'optionUnavailable' };
      }
    }

    const option = resolveCartOption(product, directLine.optionId);
    if (!option.isAvailable) {
      return { isValid: false, reason: 'optionUnavailable' };
    }
    items.push({
      id: `direct-line-${lineIndex}`,
      productId: product.id,
      quantity: directLine.quantity,
      optionId: directLine.optionId,
      optionLabel: option.optionLabel,
      product,
    });
  }

  return { isValid: true, items };
}

/** 성공한 cart checkout만 실제 장바구니 줄을 정리하도록 대상 ID를 고릅니다. */
export function getCartItemIdsToRemoveAfterCheckout(
  selectionSource: CheckoutSelectionSource,
  selectedItemIds: readonly string[],
): string[] {
  return selectionSource === 'cart' ? [...selectedItemIds] : [];
}

/** cart와 direct checkout 줄을 서버 주문 입력의 공통 상품 형태로 바꿉니다. */
export function buildCheckoutOrderLines(items: readonly CartItem[]): CreateOrderInput['lines'] {
  return items.map((item) => {
    const { product, productId, quantity, optionId } = item;
    const isServerSkuProduct = product.options.some((option) => option.id === 'server-sku');
    const onlySku = product.skus?.length === 1 ? product.skus[0] : undefined;
    const hasImplicitServerSku =
      product.options.length === 0 &&
      onlySku?.optionLabels.length === 0 &&
      onlySku !== undefined &&
      /^[1-9]\d*$/.test(onlySku.id) &&
      Number.isSafeInteger(Number(onlySku.id));

    if (!isServerSkuProduct && !hasImplicitServerSku) {
      return { productId, quantity, optionId };
    }

    const option = resolveCartOption(product, optionId);
    const skuId = option.isAvailable ? option.sku?.id : undefined;
    const hasValidSkuId =
      skuId !== undefined && /^[1-9]\d*$/.test(skuId) && Number.isSafeInteger(Number(skuId));

    return {
      productId,
      quantity,
      optionId,
      // Real API rejects a missing SKU ID before sending the order request; null keeps this fail-closed.
      skuId: hasValidSkuId ? skuId : null,
    };
  });
}

/** API cart IDs retain the selected SKU; direct checkout resolves the SKU from current product data. */
export function buildServerCheckoutItems(items: readonly CartItem[]): CartItemInput[] | null {
  const result: CartItemInput[] = [];
  for (const item of items) {
    const serverCartMatch = /^server-cart-(\d+)$/.exec(item.id);
    const option = resolveCartOption(item.product, item.optionId);
    const optionSkuId = option.isAvailable ? option.sku?.id : undefined;
    const skuIdText =
      serverCartMatch?.[1] ??
      optionSkuId ??
      (item.product.skus?.length === 1 ? item.product.skus[0]?.id : undefined);
    if (!skuIdText || !/^[1-9]\d*$/.test(skuIdText)) return null;
    const skuId = Number(skuIdText);
    if (!Number.isSafeInteger(skuId)) return null;
    result.push({ skuId, quantity: item.quantity });
  }
  return result;
}
