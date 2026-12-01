import { describe, expect, it } from 'vitest';
import {
  buildPurchaseLineKey,
  getPurchaseStage,
  groupPurchaseLinesBySupplier,
  type PurchaseOrderSource,
} from './supplier-order-grouping';
import type { AdminSupplier, OrderStatus, PurchaseSupplierGroup } from './types';

const DAY_MS = 24 * 60 * 60 * 1000;
const ORDERED_AT = Date.parse('2026-11-01T00:00:00.000Z');

const suppliers: AdminSupplier[] = [
  {
    id: 'sup-a',
    companyName: 'A 발주처',
    contactName: '담당자',
    contactPhone: '02-0000-0001',
    contactEmail: 'a@example.test',
    orderChannel: 'email',
    orderEmail: 'a-orders@example.test',
    orderFax: null,
    address: '',
    memo: '',
    orderDeadlineDays: 2,
    autoOrderEnabled: false,
  },
  {
    id: 'sup-b',
    companyName: 'B 발주처',
    contactName: '담당자',
    contactPhone: '02-0000-0002',
    contactEmail: 'b@example.test',
    orderChannel: 'fax',
    orderEmail: null,
    orderFax: '02-0000-9999',
    address: '',
    memo: '',
    orderDeadlineDays: 1,
    autoOrderEnabled: true,
  },
  {
    id: 'sup-c',
    companyName: 'C 발주처',
    contactName: '담당자',
    contactPhone: '02-0000-0003',
    contactEmail: 'c@example.test',
    orderChannel: 'email',
    orderEmail: 'c-orders@example.test',
    orderFax: null,
    address: '',
    memo: '',
    orderDeadlineDays: 14,
    autoOrderEnabled: false,
  },
];

function buildOrder(
  id: string,
  orderedAtMs: number,
  status: OrderStatus,
  productNames: string[],
): PurchaseOrderSource {
  return {
    id,
    orderNumber: `ORDER-${id}`,
    orderedAt: new Date(orderedAtMs).toISOString(),
    status,
    lines: productNames.map((productName) => ({
      productId: `prd-${productName}`,
      productName,
      unitPrice: 1000,
      quantity: 1,
    })),
  };
}

function supplierMap(entries: [orderId: string, lineIndex: number, supplierId: string | null][]) {
  return new Map(
    entries.map(([orderId, lineIndex, supplierId]) => [
      buildPurchaseLineKey(orderId, lineIndex),
      supplierId,
    ]),
  );
}

function groupAt(
  orders: PurchaseOrderSource[],
  entries: [orderId: string, lineIndex: number, supplierId: string | null][],
  now: number,
  sentAtByLineKey = new Map<string, string>(),
  overrideSuppliers: AdminSupplier[] = suppliers,
): PurchaseSupplierGroup[] {
  return groupPurchaseLinesBySupplier({
    orders,
    lineSupplierIds: supplierMap(entries),
    suppliers: overrideSuppliers,
    sentAtByLineKey,
    now: new Date(now),
  });
}

function findGroup(groups: PurchaseSupplierGroup[], supplierId: string | null) {
  const group = groups.find((candidate) => candidate.supplierId === supplierId);
  if (!group) throw new Error(`발주처 묶음을 찾을 수 없습니다: ${String(supplierId)}`);
  return group;
}

describe('발주처별 수집 묶음', () => {
  it('splits lines from several orders into their own supplier groups', () => {
    const orders = [
      buildOrder('ord-1', ORDERED_AT, 'paid', ['안전모', '장갑']),
      buildOrder('ord-2', ORDERED_AT + 1000, 'preparing', ['안전화']),
    ];
    const groups = groupAt(
      orders,
      [
        ['ord-1', 0, 'sup-a'],
        ['ord-1', 1, 'sup-b'],
        ['ord-2', 0, 'sup-a'],
      ],
      ORDERED_AT + 1000,
    );

    expect(groups.map((group) => group.supplierId)).toEqual(['sup-a', 'sup-b', 'sup-c']);
    expect(findGroup(groups, 'sup-a').lines.map((line) => line.productName)).toEqual([
      '안전모',
      '안전화',
    ]);
    expect(findGroup(groups, 'sup-b').lines.map((line) => line.productName)).toEqual(['장갑']);
    expect(findGroup(groups, 'sup-c')).toMatchObject({ lines: [], windowState: 'empty' });
  });

  it('keeps lines whose supplier is unknown in a trailing unassigned bucket instead of dropping them', () => {
    const orders = [
      buildOrder('ord-1', ORDERED_AT, 'paid', ['삭제된 상품', '연결 없음', '목록 밖 발주처']),
    ];
    const groups = groupAt(
      orders,
      [
        ['ord-1', 0, null],
        ['ord-1', 2, 'sup-missing'],
      ],
      ORDERED_AT,
    );

    expect(groups.at(-1)).toMatchObject({
      supplierId: null,
      supplierName: '발주처 미지정',
      orderDeadlineDays: null,
      autoOrderEnabled: false,
      windowClosesAt: null,
      windowState: 'waiting',
    });
    expect(findGroup(groups, null).lines.map((line) => line.productName)).toEqual([
      '삭제된 상품',
      '연결 없음',
      '목록 밖 발주처',
    ]);
  });

  it('omits the unassigned bucket when every line has a known supplier', () => {
    const groups = groupAt(
      [buildOrder('ord-1', ORDERED_AT, 'paid', ['안전모'])],
      [['ord-1', 0, 'sup-a']],
      ORDERED_AT,
    );

    expect(groups.some((group) => group.supplierId === null)).toBe(false);
  });

  it('closes the window exactly at the deadline and keeps it open 1ms before', () => {
    const orders = [buildOrder('ord-1', ORDERED_AT, 'paid', ['안전모'])];
    const entries: [string, number, string][] = [['ord-1', 0, 'sup-a']];
    const deadline = ORDERED_AT + 2 * DAY_MS;

    const beforeDeadline = findGroup(groupAt(orders, entries, deadline - 1), 'sup-a');
    expect(beforeDeadline).toMatchObject({
      windowStartedAt: new Date(ORDERED_AT).toISOString(),
      windowClosesAt: new Date(deadline).toISOString(),
      windowState: 'waiting',
    });

    const atDeadline = findGroup(groupAt(orders, entries, deadline), 'sup-a');
    expect(atDeadline.windowState).toBe('closed');
  });

  it('uses the supplier deadline of 1 day and 14 days for the window end', () => {
    const orders = [buildOrder('ord-1', ORDERED_AT, 'paid', ['안전모', '장갑'])];
    const groups = groupAt(
      orders,
      [
        ['ord-1', 0, 'sup-b'],
        ['ord-1', 1, 'sup-c'],
      ],
      ORDERED_AT + 13 * DAY_MS,
    );

    expect(findGroup(groups, 'sup-b')).toMatchObject({
      orderDeadlineDays: 1,
      windowClosesAt: new Date(ORDERED_AT + DAY_MS).toISOString(),
      windowState: 'auto_target',
    });
    expect(findGroup(groups, 'sup-c')).toMatchObject({
      orderDeadlineDays: 14,
      windowClosesAt: new Date(ORDERED_AT + 14 * DAY_MS).toISOString(),
      windowState: 'waiting',
    });

    const afterFourteenDays = groupAt(orders, [['ord-1', 1, 'sup-c']], ORDERED_AT + 14 * DAY_MS);
    expect(findGroup(afterFourteenDays, 'sup-c').windowState).toBe('closed');
  });

  it('reports empty when no line is waiting for purchase', () => {
    const orders = [
      buildOrder('ord-1', ORDERED_AT, 'paid', ['안전모']),
      buildOrder('ord-2', ORDERED_AT, 'paymentPending', ['장갑']),
    ];
    const sentAt = new Map([
      [buildPurchaseLineKey('ord-1', 0), new Date(ORDERED_AT).toISOString()],
    ]);
    const groups = groupAt(
      orders,
      [
        ['ord-1', 0, 'sup-a'],
        ['ord-2', 0, 'sup-a'],
      ],
      ORDERED_AT + 10 * DAY_MS,
      sentAt,
    );

    expect(findGroup(groups, 'sup-a')).toMatchObject({
      windowStartedAt: null,
      windowClosesAt: null,
      windowState: 'empty',
    });
    expect(findGroup(groups, 'sup-a').lines).toHaveLength(1);
  });

  it('marks a closed window as auto_target only when the supplier enables automatic ordering', () => {
    const orders = [buildOrder('ord-1', ORDERED_AT, 'paid', ['안전모'])];
    const now = ORDERED_AT + 3 * DAY_MS;
    const groups = groupAt(orders, [['ord-1', 0, 'sup-a']], now);
    expect(findGroup(groups, 'sup-a').windowState).toBe('closed');

    const autoGroups = groupAt(orders, [['ord-1', 0, 'sup-b']], now);
    expect(findGroup(autoGroups, 'sup-b').windowState).toBe('auto_target');
  });

  it('excludes payment-pending and canceled orders from lines and from the window start', () => {
    const orders = [
      buildOrder('ord-pending', ORDERED_AT - 5 * DAY_MS, 'paymentPending', ['결제대기']),
      buildOrder('ord-canceled', ORDERED_AT - 4 * DAY_MS, 'canceled', ['취소']),
      buildOrder('ord-paid', ORDERED_AT, 'paid', ['결제완료']),
    ];
    const groups = groupAt(
      orders,
      [
        ['ord-pending', 0, 'sup-a'],
        ['ord-canceled', 0, 'sup-a'],
        ['ord-paid', 0, 'sup-a'],
      ],
      ORDERED_AT,
    );

    const group = findGroup(groups, 'sup-a');
    expect(group.lines.map((line) => line.productName)).toEqual(['결제완료']);
    expect(group.windowStartedAt).toBe(new Date(ORDERED_AT).toISOString());
  });

  it('derives sent, shipping and delivered stages without counting sent lines as waiting', () => {
    const sentAtIso = new Date(ORDERED_AT - DAY_MS).toISOString();
    const orders = [
      buildOrder('ord-sent', ORDERED_AT - 2 * DAY_MS, 'paid', ['전송됨']),
      buildOrder('ord-shipping', ORDERED_AT - DAY_MS, 'shipping', ['배송중']),
      buildOrder('ord-delivered', ORDERED_AT - DAY_MS, 'delivered', ['완료']),
      buildOrder('ord-waiting', ORDERED_AT, 'preparing', ['대기']),
    ];
    const sentAt = new Map([
      [buildPurchaseLineKey('ord-sent', 0), sentAtIso],
      [buildPurchaseLineKey('ord-shipping', 0), sentAtIso],
    ]);
    const groups = groupAt(
      orders,
      [
        ['ord-sent', 0, 'sup-a'],
        ['ord-shipping', 0, 'sup-a'],
        ['ord-delivered', 0, 'sup-a'],
        ['ord-waiting', 0, 'sup-a'],
      ],
      ORDERED_AT,
      sentAt,
    );

    const stages = Object.fromEntries(
      findGroup(groups, 'sup-a').lines.map((line) => [line.productName, line.purchaseStage]),
    );
    expect(stages).toEqual({
      전송됨: 'sent',
      배송중: 'shipping',
      완료: 'delivered',
      대기: 'waiting',
    });
    expect(findGroup(groups, 'sup-a').windowStartedAt).toBe(new Date(ORDERED_AT).toISOString());
  });

  it('sorts lines by order time so the earliest waiting line sets the window', () => {
    const orders = [
      buildOrder('ord-late', ORDERED_AT + DAY_MS, 'paid', ['늦은 주문']),
      buildOrder('ord-early', ORDERED_AT, 'paid', ['이른 주문']),
    ];
    const group = findGroup(
      groupAt(
        orders,
        [
          ['ord-late', 0, 'sup-a'],
          ['ord-early', 0, 'sup-a'],
        ],
        ORDERED_AT,
      ),
      'sup-a',
    );

    expect(group.lines.map((line) => line.productName)).toEqual(['이른 주문', '늦은 주문']);
    expect(group.windowStartedAt).toBe(new Date(ORDERED_AT).toISOString());
  });
});

describe('발주 단계 파생', () => {
  it('returns null for statuses outside the purchase collection', () => {
    expect(getPurchaseStage('paymentPending', null)).toBeNull();
    expect(getPurchaseStage('canceled', null)).toBeNull();
  });

  it('keeps shipping and delivered from the order status even when a sent time exists', () => {
    expect(getPurchaseStage('shipping', '2026-11-01T00:00:00.000Z')).toBe('shipping');
    expect(getPurchaseStage('delivered', null)).toBe('delivered');
    expect(getPurchaseStage('paid', undefined)).toBe('waiting');
    expect(getPurchaseStage('preparing', '2026-11-01T00:00:00.000Z')).toBe('sent');
  });
});
