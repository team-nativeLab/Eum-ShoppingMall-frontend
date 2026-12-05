import { AdminNotice, AdminPageHeader } from '@/components/AdminUI';

export function AdminPurchaseOrdersPage() {
  return (
    <section aria-label="발주 관리">
      <AdminPageHeader
        title="발주 관리"
        description="발주 현황과 처리 상태는 실제 서버 계약이 확인되면 연결합니다."
      />
      <AdminNotice tone="info">
        발주 현황 조회·발주 전송·배송 처리 API가 지원되지 않아 이 화면에서는 주문 상태를 변경할 수
        없습니다.
      </AdminNotice>
    </section>
  );
}
