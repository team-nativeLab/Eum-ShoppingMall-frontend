import { Link } from 'react-router';
import { AdminNotice, AdminPageHeader } from '@/components/AdminUI';

/** 탈퇴 회원 상세 API가 없어 지원 불가 안내를 표시합니다. */
export function AdminWithdrawnMemberDetailPage() {
  return (
    <section aria-label="탈퇴 회원 상세">
      <AdminPageHeader
        title="탈퇴 회원 상세"
        action={
          <Link
            to="/members"
            className="rounded-8 border border-line-strong px-12 py-8 text-body-s focus-ring"
          >
            회원 목록
          </Link>
        }
      />
      <AdminNotice tone="warning">
        탈퇴 회원 상세 조회는 서버 API에서 지원하지 않습니다. 회원 상태를 임의로 분류하거나 표시하지
        않습니다.
      </AdminNotice>
    </section>
  );
}
