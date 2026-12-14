import { Badge } from '@eum/ui/components/Badge';
import { Icon } from '@eum/ui/components/Icon';
import { cx } from '@eum/ui/lib/cx';
import safetyMatjipLogoUrl from '@eum/ui/assets/safety-matjip-logo.png';
import {
  Bell,
  Building2,
  CalendarDays,
  ChevronDown,
  CircleDollarSign,
  CircleHelp,
  ClipboardList,
  Image,
  LayoutDashboard,
  Megaphone,
  MessageCircleQuestion,
  MessagesSquare,
  Package,
  PanelsTopLeft,
  Receipt,
  RotateCcw,
  ScrollText,
  Search,
  Star,
  Tags,
  TicketPercent,
  Truck,
  Users,
  Warehouse,
  type LucideIcon,
} from 'lucide-react';
import { NavLink, useLocation } from 'react-router';
import { useState } from 'react';

interface AdminMenuItem {
  label: string;
  to: string;
  icon: LucideIcon;
  children?: AdminMenuItem[];
}

interface AdminMenuSubgroup {
  id: string;
  label: string;
  items: AdminMenuItem[];
}

interface AdminMenuGroup {
  id: string;
  label?: string;
  items?: AdminMenuItem[];
  subgroups?: AdminMenuSubgroup[];
}

const DASHBOARD_MENU_ITEM: AdminMenuItem = {
  label: '대시보드',
  to: '/',
  icon: LayoutDashboard,
};

// Figma HF/Admin/Sidebar 메뉴 순서와 기능 분류
const ADMIN_MENU_GROUPS: AdminMenuGroup[] = [
  {
    id: 'products',
    label: '상품 관리',
    items: [
      { label: '상품 관리', to: '/products', icon: Package },
      { label: '브랜드 관리', to: '/brands', icon: Tags },
    ],
  },
  {
    id: 'orders',
    label: '주문 관리',
    items: [
      { label: '주문 관리', to: '/orders', icon: Receipt },
      { label: '발주 관리', to: '/purchase-orders', icon: ClipboardList },
      { label: '발주처 관리', to: '/suppliers', icon: Warehouse },
      { label: '취소·반품·교환', to: '/claims', icon: RotateCcw },
    ],
  },
  {
    id: 'members',
    label: '회원 관리',
    items: [{ label: '회원 관리', to: '/members', icon: Users }],
  },
  {
    id: 'content',
    subgroups: [
      {
        id: 'exposure',
        label: '노출 관리',
        items: [
          { label: '팝업 관리', to: '/content/popups', icon: Megaphone },
          {
            label: '홈 편성',
            to: '/home-content',
            icon: PanelsTopLeft,
            children: [
              { label: '히어로 슬라이드', to: '/home-content/hero', icon: PanelsTopLeft },
              { label: '프로모션', to: '/home-content/promotions', icon: Image },
              { label: '배송·서비스 혜택', to: '/home-content/benefits', icon: Truck },
              { label: '홈 추천 상품', to: '/home-content/products', icon: Package },
            ],
          },
          { label: '이벤트 관리', to: '/events', icon: CalendarDays },
        ],
      },
      {
        id: 'notice-info',
        label: '공지·정보',
        items: [
          { label: '공지사항', to: '/content/notices', icon: Bell },
          { label: 'FAQ 관리', to: '/content/faqs', icon: CircleHelp },
          { label: '회사·정책 정보', to: '/settings/company-policies', icon: Building2 },
        ],
      },
      {
        id: 'customer-inquiry',
        label: '고객 문의',
        items: [
          { label: '1:1 문의', to: '/content/inquiries', icon: MessagesSquare },
          { label: '상품 문의', to: '/content/product-questions', icon: MessageCircleQuestion },
          { label: '상품 리뷰', to: '/content/reviews', icon: Star },
        ],
      },
    ],
  },
  {
    id: 'operations',
    label: '운영 설정',
    items: [
      { label: '배송·할인 설정', to: '/settings/shipping-discount', icon: Truck },
      { label: '쿠폰 관리', to: '/coupons', icon: TicketPercent },
      { label: '적립금 관리', to: '/points', icon: CircleDollarSign },
      { label: '추천 검색어', to: '/settings/recommended-keywords', icon: Search },
      { label: '감사 로그', to: '/settings/audit-logs', icon: ScrollText },
    ],
  },
];

function AdminMenuLink({ menuItem }: { menuItem: AdminMenuItem }) {
  const location = useLocation();
  if (menuItem.children) return <AdminHomeMenu menuItem={menuItem} />;
  const isProductSection = location.pathname.startsWith('/products');
  const isBrandSection = location.pathname.startsWith('/brands');
  const hasSubmenu = menuItem.to === '/products' || menuItem.to === '/brands';
  const isCurrentSection =
    (menuItem.to === '/products' && isProductSection) ||
    (menuItem.to === '/brands' && isBrandSection);

  return (
    <li>
      <NavLink
        to={menuItem.to}
        end={menuItem.to === '/'}
        className={({ isActive }) =>
          cx(
            'flex min-h-44 items-center gap-12 rounded-8 px-12 py-8 focus-ring transition-colors',
            isActive
              ? 'bg-text-1 text-label-l text-inverse'
              : 'text-body-m text-text-2 hover:bg-surface',
          )
        }
      >
        <Icon icon={menuItem.icon} size={20} className="shrink-0" />
        <span className="min-w-0 flex-1 break-words">{menuItem.label}</span>
      </NavLink>
      {hasSubmenu && isCurrentSection ? (
        <ul className="mt-4 ml-44 grid gap-2 border-l border-line pl-12">
          {menuItem.to === '/products' ? (
            <>
              <li>
                <NavLink
                  to="/products"
                  end
                  className={({ isActive }) =>
                    cx(
                      'flex min-h-36 items-center rounded-6 px-8 py-6 text-body-s focus-ring',
                      isActive ? 'font-medium text-text-1' : 'text-text-3 hover:text-text-1',
                    )
                  }
                >
                  상품 목록
                </NavLink>
              </li>
              <li>
                <NavLink
                  to="/products/new"
                  className={({ isActive }) =>
                    cx(
                      'flex min-h-36 items-center rounded-6 px-8 py-6 text-body-s focus-ring',
                      isActive ? 'font-medium text-text-1' : 'text-text-3 hover:text-text-1',
                    )
                  }
                >
                  상품 등록
                </NavLink>
              </li>
            </>
          ) : (
            <>
              <li>
                <NavLink
                  to="/brands"
                  end
                  className={({ isActive }) =>
                    cx(
                      'flex min-h-36 items-center rounded-6 px-8 py-6 text-body-s focus-ring',
                      isActive ? 'font-medium text-text-1' : 'text-text-3 hover:text-text-1',
                    )
                  }
                >
                  브랜드 목록
                </NavLink>
              </li>
              <li>
                <NavLink
                  to="/brands/new"
                  className={({ isActive }) =>
                    cx(
                      'flex min-h-36 items-center rounded-6 px-8 py-6 text-body-s focus-ring',
                      isActive ? 'font-medium text-text-1' : 'text-text-3 hover:text-text-1',
                    )
                  }
                >
                  브랜드 등록
                </NavLink>
              </li>
            </>
          )}
        </ul>
      ) : null}
    </li>
  );
}

function AdminHomeMenu({ menuItem }: { menuItem: AdminMenuItem }) {
  const location = useLocation();
  const normalizedPath = location.pathname.replace(/\/+$/, '') || '/';
  const isHomeRoute =
    normalizedPath === '/home-content' ||
    normalizedPath.startsWith('/home-content/') ||
    normalizedPath === '/content/banners';
  const [expansionOverride, setExpansionOverride] = useState<{
    locationKey: string;
    expanded: boolean;
  } | null>(null);
  const isExpanded =
    expansionOverride?.locationKey === location.key ? expansionOverride.expanded : isHomeRoute;

  return (
    <li>
      <button
        type="button"
        aria-expanded={isExpanded}
        aria-controls="admin-home-submenu"
        onClick={() =>
          setExpansionOverride({ locationKey: location.key, expanded: !isExpanded })
        }
        className={cx(
          'flex min-h-44 w-full items-center gap-12 rounded-8 px-12 py-8 text-left focus-ring transition-colors',
          isHomeRoute
            ? 'bg-text-1 text-label-l text-inverse'
            : 'text-body-m text-text-2 hover:bg-surface',
        )}
      >
        <Icon icon={menuItem.icon} size={20} className="shrink-0" />
        <span className="min-w-0 flex-1 break-words">{menuItem.label}</span>
        <Icon
          icon={ChevronDown}
          size={16}
          className={cx('shrink-0 transition-transform', isExpanded && 'rotate-180')}
        />
      </button>
      {isExpanded ? (
        <ul
          id="admin-home-submenu"
          aria-label="홈 편성 하위 메뉴"
          className="mt-4 ml-32 grid gap-2 border-l border-line pl-12"
        >
          {menuItem.children?.map((child) => {
            const isActive = normalizedPath === child.to;
            return (
              <li key={child.to}>
                <NavLink
                  to={child.to}
                  className={cx(
                    'flex min-h-36 items-center rounded-6 px-8 py-6 text-body-s focus-ring',
                    isActive ? 'font-medium text-text-1' : 'text-text-3 hover:text-text-1',
                  )}
                  aria-current={isActive ? 'page' : undefined}
                >
                  {child.label}
                </NavLink>
              </li>
            );
          })}
        </ul>
      ) : null}
    </li>
  );
}

/** 관리자 사이드바(Figma HF/Admin/Sidebar, w240). 활성 메뉴는 검정 채움입니다. */
export function AdminSidebar() {
  return (
    <aside className="sticky top-0 flex h-dvh w-240 shrink-0 flex-col overflow-y-auto border-r border-line bg-bg">
      <div className="flex h-64 shrink-0 items-center gap-8 px-20">
        <img
          src={safetyMatjipLogoUrl}
          alt="안전맛집"
          width={902}
          height={366}
          className="h-32 w-80 object-contain"
        />
        <Badge tone="outline">관리자</Badge>
      </div>
      <nav aria-label="관리자 메뉴" className="px-12 pt-8 pb-16">
        <section aria-labelledby="admin-menu-dashboard" className="mb-16">
          <h2 id="admin-menu-dashboard" className="sr-only">
            대시보드
          </h2>
          <ul className="flex flex-col gap-4">
            <AdminMenuLink menuItem={DASHBOARD_MENU_ITEM} />
          </ul>
        </section>
        <div className="flex flex-col gap-20">
          {ADMIN_MENU_GROUPS.map((group) => (
            <section
              key={group.id}
              aria-labelledby={group.label ? `admin-menu-${group.id}` : undefined}
            >
              {group.label ? (
                <h2 id={`admin-menu-${group.id}`} className="mb-4 px-12 text-label-s text-text-3">
                  {group.label}
                </h2>
              ) : null}
              {group.subgroups ? (
                <div className="flex flex-col gap-16">
                  {group.subgroups.map((subgroup) => (
                    <section key={subgroup.id} aria-labelledby={`admin-menu-${subgroup.id}`}>
                      <h2
                        id={`admin-menu-${subgroup.id}`}
                        className={
                          subgroup.id === 'customer-inquiry'
                            ? 'mb-4 px-12 text-label-s text-text-3'
                            : 'mb-4 px-12 text-body-s font-medium text-text-3'
                        }
                      >
                        {subgroup.label}
                      </h2>
                      <ul className="flex flex-col gap-4">
                        {subgroup.items.map((menuItem) => (
                          <AdminMenuLink key={menuItem.to} menuItem={menuItem} />
                        ))}
                      </ul>
                    </section>
                  ))}
                </div>
              ) : (
                <ul className="flex flex-col gap-4">
                  {(group.items ?? []).map((menuItem) => (
                    <AdminMenuLink key={menuItem.to} menuItem={menuItem} />
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>
      </nav>
    </aside>
  );
}
