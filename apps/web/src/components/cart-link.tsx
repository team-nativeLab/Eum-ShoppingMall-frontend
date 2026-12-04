'use client';

import { CountBadge } from '@eum/ui/components/CountBadge';
import { Icon } from '@eum/ui/components/Icon';
import { ShoppingCart } from 'lucide-react';
import Link from 'next/link';
import { useCartContent, useCartStatus } from '@/features/cart/cart-context';

/** 장바구니 바로가기와 현재 메모리·저장 장바구니 수량 배지. 0개면 배지를 숨깁니다. */
export function CartLink() {
  const { totalQuantity } = useCartContent();
  const { isOrderPending, serverMutationError } = useCartStatus();
  const cartLinkContent = (
    <>
      <Icon icon={ShoppingCart} size={24} />
      <span className="sr-only">장바구니</span>
      <CountBadge
        count={totalQuantity}
        label={`상품 ${totalQuantity}개`}
        className="absolute top-6 right-2"
      />
    </>
  );
  const className =
    'relative inline-flex size-44 items-center justify-center rounded-8 focus-ring hover:bg-surface';

  const link = isOrderPending ? (
    <span aria-disabled="true" className={className}>
      {cartLinkContent}
    </span>
  ) : (
    <Link href="/cart" className={className}>
      {cartLinkContent}
    </Link>
  );
  return (
    <div className="relative">
      {link}
      {serverMutationError ? (
        <span
          role="alert"
          className="absolute top-full right-0 z-20 mt-4 w-240 rounded-8 bg-danger p-8 text-caption text-inverse shadow-2"
        >
          {serverMutationError}
        </span>
      ) : null}
    </div>
  );
}
