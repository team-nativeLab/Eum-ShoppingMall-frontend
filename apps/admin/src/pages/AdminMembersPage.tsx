import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { Button } from '@eum/ui/components/Button';
import { Pagination } from '@eum/ui/components/Pagination';
import {
  AdminEmpty,
  AdminError,
  AdminLoading,
  AdminNotice,
  AdminPageHeader,
  AdminSelect,
  formatAdminDate,
} from '@/components/AdminUI';
import { getShopApi } from '@/lib/shop-api';
import type { AdminMemberSummaryDto } from '@eum/api/types';

// 필터 값은 서버가 받는 실제 상태만 쓰고, null(응답에서 빠진 값)은 필터 대상이 아닙니다.
type MemberStatusFilter = 'ALL' | NonNullable<AdminMemberSummaryDto['status']>;

/** 응답에서 빠졌거나 null인 회원 필드를 표시하는 자리표시자입니다. */
const MISSING_MEMBER_FIELD = '—';

function RealAdminMembersPage() {
  const [input, setInput] = useState('');
  const [keyword, setKeyword] = useState('');
  const [memberStatus, setMemberStatus] = useState<MemberStatusFilter>('ALL');
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(20);
  const query = useQuery({
    queryKey: ['admin', 'members', 'contract-list', page, size, keyword, memberStatus],
    queryFn: ({ signal }) =>
      getShopApi().then((api) =>
        api.adminMembers.list(
          {
            page: page - 1,
            size,
            keyword: keyword || undefined,
            status: memberStatus === 'ALL' ? undefined : memberStatus,
          },
          { signal },
        ),
      ),
  });
  if (query.isPending) return <AdminLoading label="회원 목록을 불러오고 있습니다." />;
  if (query.isError)
    return (
      <AdminError
        title="회원 목록을 불러오지 못했습니다"
        description="회원 조회 권한과 API 연결을 확인해 주세요."
        onRetry={() => void query.refetch()}
      />
    );
  const result = query.data;
  return (
    <section aria-label="회원 관리">
      <AdminPageHeader
        title="회원 관리"
        description={`현재 조건 전체 ${result.totalElements.toLocaleString('ko-KR')}명`}
        descriptionPlacement="inline"
      />
      <AdminNotice tone="warning" className="mb-16">
        목록은 서버에서 받은 현재 페이지이며 전체 명단을 의미하지 않습니다.
      </AdminNotice>
      <form
        className="mb-16 flex flex-wrap items-end gap-8"
        onSubmit={(e) => {
          e.preventDefault();
          setKeyword(input.trim());
          setPage(1);
        }}
      >
        <label className="grid gap-4 text-label-s" htmlFor="admin-member-keyword">
          회원 이름 또는 이메일 검색
          <input
            id="admin-member-keyword"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="이름 또는 이메일 검색"
            className="h-48 w-240 rounded-8 border border-line-control bg-bg px-12 text-body-s"
          />
        </label>
        <Button type="submit">검색</Button>
        <label className="grid gap-4 text-label-s" htmlFor="admin-member-status">
          회원 상태
          <AdminSelect
            id="admin-member-status"
            wrapperClassName="w-132"
            className="h-48 rounded-8 border border-line-control bg-bg px-12 text-body-s"
            value={memberStatus}
            onChange={(event) => {
              setMemberStatus(event.target.value as MemberStatusFilter);
              setPage(1);
            }}
          >
            <option value="ALL">전체</option>
            <option value="ACTIVE">정상</option>
            <option value="SUSPENDED">정지</option>
            <option value="WITHDRAWN">탈퇴</option>
          </AdminSelect>
        </label>
        <label className="grid gap-4 text-label-s" htmlFor="admin-member-size">
          페이지 크기
          <AdminSelect
            id="admin-member-size"
            wrapperClassName="w-96"
            className="h-48 rounded-8 border border-line-control bg-bg px-12 text-body-s"
            value={size}
            onChange={(e) => {
              setSize(Number(e.target.value));
              setPage(1);
            }}
          >
            <option value={20}>20</option>
            <option value={50}>50</option>
            <option value={100}>100</option>
          </AdminSelect>
        </label>
      </form>
      {result.content.length === 0 ? (
        <AdminEmpty title="회원이 없습니다" />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-650 border-collapse text-left text-body-s">
            <thead>
              <tr>
                {['이름', '이메일', '권한', '상태', '가입일'].map((x) => (
                  <th key={x} className="px-12 py-10">
                    {x}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {result.content.map((m) => (
                <tr key={m.id} className="border-t border-line">
                  <td className="px-12 py-12">
                    <Link to={`/members/${m.id}`} className="text-primary underline">
                      {m.name ?? MISSING_MEMBER_FIELD}
                    </Link>
                  </td>
                  <td className="px-12 py-12">{m.email ?? MISSING_MEMBER_FIELD}</td>
                  <td className="px-12 py-12">{m.role ?? MISSING_MEMBER_FIELD}</td>
                  <td className="px-12 py-12">{m.status ?? MISSING_MEMBER_FIELD}</td>
                  <td className="px-12 py-12">{formatAdminDate(m.createdAt ?? null)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pagination
        currentPage={page}
        totalPages={Math.max(1, result.totalPages)}
        onPageChange={setPage}
        className="mt-20 flex justify-center"
      />
    </section>
  );
}
export function AdminMembersPage() {
  return <RealAdminMembersPage />;
}
