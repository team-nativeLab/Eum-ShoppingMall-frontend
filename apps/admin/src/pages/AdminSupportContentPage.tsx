import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@eum/ui/components/Button';
import { Checkbox } from '@eum/ui/components/Checkbox';
import { Modal } from '@eum/ui/components/Modal';
import { Pagination } from '@eum/ui/components/Pagination';
import {
  AdminEmpty,
  AdminError,
  AdminLoading,
  AdminNotice as AdminNoticeBanner,
  AdminPageHeader,
  AdminSelect,
  AdminTabs,
  formatAdminDateTime,
} from '@/components/AdminUI';
import { getShopApi } from '@/lib/shop-api';
import { getAdminMutationErrorMessage } from '@/lib/admin-api-message';
import type { AdminFaq, AdminNotice } from '@eum/api/types';
import type { AdminFaqInput, AdminNoticeInput } from '@eum/api/shop-api';

function isAdminNotice(item: AdminNotice | AdminFaq): item is AdminNotice {
  return 'body' in item;
}

type ContentMode = 'notice' | 'faq';
interface ContentDraft {
  id?: string;
  title: string;
  body: string;
  category: string;
  isPinned: boolean;
  isVisible: boolean;
  sortOrder: string;
  publishedAt: string;
}
function createEmptyDraft(): ContentDraft {
  return {
    title: '',
    body: '',
    category: '',
    isPinned: false,
    isVisible: true,
    sortOrder: '0',
    publishedAt: '',
  };
}

function toDateTimeLocal(value?: string | null): string {
  if (!value) return '';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

function toOffsetDateTime(value: string): string | undefined {
  if (!value) return undefined;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : undefined;
}

export function AdminNoticesPage() {
  return <AdminSupportContentPage mode="notice" />;
}
export function AdminFaqsPage() {
  return <AdminSupportContentPage mode="faq" />;
}

function AdminSupportContentPage({ mode }: { mode: ContentMode }) {
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [selectedFaqCategory, setSelectedFaqCategory] = useState<string | null>(null);
  const [visibilityFilter, setVisibilityFilter] = useState<'all' | 'visible' | 'hidden'>('all');
  const [noticeStatus, setNoticeStatus] = useState<'all' | 'published' | 'hidden'>('all');
  const [pinnedFilter, setPinnedFilter] = useState<'all' | 'pinned' | 'normal'>('all');
  const [draft, setDraft] = useState<ContentDraft>(() => createEmptyDraft());
  const [isOpen, setIsOpen] = useState(false);
  const saveInFlightRef = useRef(false);
  const [isSaving, setIsSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<AdminNotice | AdminFaq | null>(null);
  const [selectedNoticeIds, setSelectedNoticeIds] = useState<Set<string>>(() => new Set());
  const [isBulkUpdating, setIsBulkUpdating] = useState(false);
  const [bulkDeleteTargets, setBulkDeleteTargets] = useState<AdminNotice[] | null>(null);
  const [isBulkDeleting, setIsBulkDeleting] = useState(false);
  const [isBulkDeleteRefreshPending, setIsBulkDeleteRefreshPending] = useState(false);
  const bulkDeleteInFlightRef = useRef(false);
  const [message, setMessage] = useState('');
  const noticesQuery = useQuery({
    queryKey: ['admin', 'notices', page],
    queryFn: async ({ signal }) =>
      (await getShopApi()).notices.adminListPage({ page, pageSize: 20 }, { signal }),
    enabled: mode === 'notice',
  });
  const faqsQuery = useQuery({
    queryKey: ['admin', 'faqs'],
    queryFn: async ({ signal }) => (await getShopApi()).faqs.adminList({ signal }),
    enabled: mode === 'faq',
  });
  const data = useMemo(
    () => (mode === 'notice' ? (noticesQuery.data?.items ?? []) : (faqsQuery.data ?? [])),
    [faqsQuery.data, mode, noticesQuery.data],
  );
  const isPending = mode === 'notice' ? noticesQuery.isPending : faqsQuery.isPending;
  const isError = mode === 'notice' ? noticesQuery.isError : faqsQuery.isError;
  const refetch = () => {
    if (mode === 'notice') {
      void noticesQuery.refetch().then((result) => {
        if (!result.isError) setIsBulkDeleteRefreshPending(false);
      });
    } else void faqsQuery.refetch();
  };
  const filtered = useMemo(
    () =>
      data.filter((item) => {
        const text = isAdminNotice(item)
          ? `${item.title} ${item.body}`
          : `${item.category} ${item.question} ${item.answer}`;
        const matchesSearch = text
          .toLocaleLowerCase('ko-KR')
          .includes(search.trim().toLocaleLowerCase('ko-KR'));
        if (!matchesSearch) return false;
        if (visibilityFilter !== 'all' && item.isVisible !== (visibilityFilter === 'visible')) {
          return false;
        }
        if (!isAdminNotice(item)) {
          return selectedFaqCategory === null || item.category === selectedFaqCategory;
        }
        if (pinnedFilter !== 'all' && item.isPinned !== (pinnedFilter === 'pinned')) return false;
        if (noticeStatus === 'hidden')
          return item.status ? item.status === 'HIDDEN' : !item.isVisible;
        return noticeStatus === 'published'
          ? item.status
            ? item.status === 'PUBLISHED'
            : item.isVisible
          : true;
      }),
    [data, noticeStatus, pinnedFilter, search, selectedFaqCategory, visibilityFilter],
  );
  const faqCategories = useMemo(
    () =>
      [...new Set(data.flatMap((item) => ('category' in item ? [item.category] : [])))].toSorted(
        (left, right) => left.localeCompare(right, 'ko-KR'),
      ),
    [data],
  );
  const visibleNotices = useMemo(
    () => (mode === 'notice' ? filtered.filter(isAdminNotice) : []),
    [filtered, mode],
  );
  const selectableNotices = visibleNotices.filter((notice) => !notice.isPinned);
  const selectedVisibleNoticeIds = selectableNotices
    .filter((notice) => selectedNoticeIds.has(notice.id))
    .map((notice) => notice.id);
  const selectedVisibleNotices = selectableNotices.filter((notice) =>
    selectedNoticeIds.has(notice.id),
  );
  const totalPages = Math.max(
    1,
    Math.ceil((noticesQuery.data?.totalCount ?? 0) / (noticesQuery.data?.pageSize ?? 20)),
  );
  const totalCount = mode === 'notice' ? (noticesQuery.data?.totalCount ?? 0) : data.length;
  useEffect(() => {
    if (mode === 'notice' && page > totalPages) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setPage(totalPages);
    }
  }, [mode, page, totalPages]);
  const areAllVisibleNoticesSelected =
    selectableNotices.length > 0 && selectedVisibleNoticeIds.length === selectableNotices.length;
  const areSomeVisibleNoticesSelected =
    selectedVisibleNoticeIds.length > 0 && !areAllVisibleNoticesSelected;
  if (isPending)
    return (
      <AdminLoading
        label={mode === 'notice' ? '공지를 불러오고 있습니다.' : 'FAQ를 불러오고 있습니다.'}
      />
    );
  if (isError)
    return (
      <>
        <AdminError onRetry={refetch} />
        {message ? (
          <p role="status" className="mt-12 text-caption text-info">
            {message}
          </p>
        ) : null}
      </>
    );
  const close = () => {
    if (saveInFlightRef.current) return;
    setIsOpen(false);
    setDraft(createEmptyDraft());
  };
  const openEdit = (item: AdminNotice | AdminFaq) => {
    setDraft(
      'body' in item
        ? {
            id: item.id,
            title: item.title,
            body: item.body,
            category: '',
            isPinned: item.isPinned,
            isVisible: item.isVisible,
            sortOrder: String(item.sortOrder),
            publishedAt: toDateTimeLocal(item.publishedAt),
          }
        : {
            id: item.id,
            title: item.question,
            body: item.answer,
            category: item.category,
            isPinned: false,
            isVisible: item.isVisible,
            sortOrder: String(item.sortOrder),
            publishedAt: '',
          },
    );
    setIsOpen(true);
  };
  const save = async () => {
    if (saveInFlightRef.current) return;
    saveInFlightRef.current = true;
    setIsSaving(true);
    setMessage('');
    try {
      if (mode === 'notice') {
        const publishedAt = draft.publishedAt
          ? toOffsetDateTime(draft.publishedAt)
          : draft.id
            ? new Date().toISOString()
            : undefined;
        const input: AdminNoticeInput = {
          id: draft.id,
          title: draft.title.trim(),
          body: draft.body.trim(),
          isPinned: draft.isPinned,
          isVisible: draft.isVisible,
          sortOrder: Number(draft.sortOrder),
          ...(publishedAt ? { publishedAt } : {}),
        };
        await (await getShopApi()).notices.saveAdmin(input);
        await queryClient.invalidateQueries({ queryKey: ['admin', 'notices'] });
        await queryClient.invalidateQueries({ queryKey: ['notices'] });
      } else {
        const input: AdminFaqInput = {
          id: draft.id,
          category: draft.category.trim(),
          question: draft.title.trim(),
          answer: draft.body.trim(),
          isVisible: draft.isVisible,
          sortOrder: Number(draft.sortOrder),
        };
        await (await getShopApi()).faqs.saveAdmin(input);
        await queryClient.invalidateQueries({ queryKey: ['admin', 'faqs'] });
        await queryClient.invalidateQueries({ queryKey: ['faqs'] });
      }
      setMessage(`서버 API에 ${mode === 'notice' ? '공지' : 'FAQ'}를 저장했습니다.`);
      close();
    } catch (error) {
      setMessage(getAdminMutationErrorMessage(error, mode === 'notice' ? '공지' : 'FAQ', '저장'));
    } finally {
      saveInFlightRef.current = false;
      setIsSaving(false);
    }
  };
  const updateNoticeFilter = (update: () => void) => {
    setSelectedNoticeIds(new Set());
    setPage(1);
    update();
  };
  const remove = async () => {
    if (!deleteTarget) return;
    try {
      if (mode === 'notice') await (await getShopApi()).notices.deleteAdmin(deleteTarget.id);
      else await (await getShopApi()).faqs.deleteAdmin(deleteTarget.id);
      await queryClient.invalidateQueries({
        queryKey: mode === 'notice' ? ['admin', 'notices'] : ['admin', 'faqs'],
      });
      await queryClient.invalidateQueries({ queryKey: mode === 'notice' ? ['notices'] : ['faqs'] });
      setMessage(`${mode === 'notice' ? '공지' : 'FAQ'}를 삭제했습니다.`);
      setDeleteTarget(null);
    } catch (error) {
      setMessage(getAdminMutationErrorMessage(error, mode === 'notice' ? '공지' : 'FAQ', '삭제'));
    }
  };
  const confirmBulkDelete = async () => {
    const targets = bulkDeleteTargets;
    if (!targets?.length || bulkDeleteInFlightRef.current) return;

    bulkDeleteInFlightRef.current = true;
    setIsBulkDeleting(true);
    setMessage(`선택한 공지 ${targets.length}건 삭제 요청을 처리하고 있습니다.`);

    let succeededCount = 0;
    let failedCount = 0;
    let couldNotStart = false;
    const succeededNoticeIds = new Set<string>();
    try {
      const api = await getShopApi();
      for (const notice of targets) {
        try {
          await api.notices.deleteAdmin(notice.id);
          succeededCount += 1;
          succeededNoticeIds.add(notice.id);
        } catch {
          failedCount += 1;
        }
      }
    } catch {
      couldNotStart = true;
    }

    let refreshFailed: boolean;
    let remainingSelectedCount: number | null = null;
    try {
      await queryClient.invalidateQueries({
        queryKey: ['admin', 'notices'],
        refetchType: 'none',
      });
      const refreshedNotices = await noticesQuery.refetch();
      refreshFailed = refreshedNotices.isError;
      if (!refreshFailed) {
        const refreshedNoticeIds = new Set(
          (refreshedNotices.data?.items ?? []).map((notice) => notice.id),
        );
        remainingSelectedCount = targets.filter((notice) =>
          refreshedNoticeIds.has(notice.id),
        ).length;
        setSelectedNoticeIds((currentSelection) => {
          return new Set(
            [...currentSelection].filter((noticeId) => refreshedNoticeIds.has(noticeId)),
          );
        });
        setIsBulkDeleteRefreshPending(false);
      }
    } catch {
      refreshFailed = true;
    }

    if (refreshFailed && succeededNoticeIds.size > 0) {
      setSelectedNoticeIds((currentSelection) => {
        return new Set(
          [...currentSelection].filter((noticeId) => !succeededNoticeIds.has(noticeId)),
        );
      });
      setIsBulkDeleteRefreshPending(true);
    }

    try {
      await queryClient.invalidateQueries({ queryKey: ['notices'] });
    } catch {
      // Query invalidation is best effort; the admin list result remains the primary outcome.
    }

    const resultMessage = couldNotStart
      ? `선택한 공지 ${targets.length}건 삭제 요청을 시작하지 못했습니다.`
      : `삭제 요청 성공 응답 ${succeededCount}건, 실패 응답 ${failedCount}건.`;
    const refreshMessage = refreshFailed
      ? ' 관리자 공지 목록을 새로 불러오지 못했습니다.'
      : ` 관리자 공지 목록을 다시 불러왔습니다. 남아 있는 선택 공지 ${remainingSelectedCount ?? 0}건입니다.`;
    setMessage(`${resultMessage}${refreshMessage}`);
    setBulkDeleteTargets(null);
    setIsBulkDeleting(false);
    bulkDeleteInFlightRef.current = false;
  };
  const toggleNoticeSelection = (noticeId: string, isSelected: boolean) => {
    setSelectedNoticeIds((currentSelection) => {
      const nextSelection = new Set(currentSelection);
      if (isSelected) nextSelection.add(noticeId);
      else nextSelection.delete(noticeId);
      return nextSelection;
    });
  };
  const toggleAllVisibleNotices = (isSelected: boolean) => {
    setSelectedNoticeIds((currentSelection) => {
      const nextSelection = new Set(currentSelection);
      for (const notice of selectableNotices) {
        if (isSelected) nextSelection.add(notice.id);
        else nextSelection.delete(notice.id);
      }
      return nextSelection;
    });
  };
  const updateSelectedNoticeVisibility = async (isVisible: boolean) => {
    const selectedNotices = selectableNotices.filter((notice) => selectedNoticeIds.has(notice.id));
    if (selectedNotices.length === 0 || isBulkUpdating || isBulkDeleting) return;
    setIsBulkUpdating(true);
    setMessage(
      `선택한 공지 ${selectedNotices.length}건을 ${isVisible ? '게시' : '숨김'} 처리하고 있습니다.`,
    );
    const failedNoticeIds = new Set<string>();
    let succeededCount = 0;

    try {
      const api = await getShopApi();
      for (const notice of selectedNotices) {
        try {
          const input: AdminNoticeInput = { ...notice, isVisible };
          await api.notices.saveAdmin(input);
          succeededCount += 1;
        } catch {
          failedNoticeIds.add(notice.id);
        }
      }

      let refreshFailed = false;
      if (succeededCount > 0 || failedNoticeIds.size > 0) {
        try {
          await queryClient.invalidateQueries({
            queryKey: ['admin', 'notices'],
            refetchType: 'none',
          });
          const refreshedNotices = await noticesQuery.refetch();
          refreshFailed = refreshedNotices.isError;
          await queryClient.invalidateQueries({ queryKey: ['notices'] });
        } catch {
          refreshFailed = true;
        }
      }

      const failedCount = selectedNotices.length - succeededCount;
      const actionLabel = isVisible ? '게시' : '숨김';
      const outcomeMessage =
        failedCount === 0
          ? `선택한 공지 ${succeededCount}건을 ${actionLabel}했습니다.`
          : succeededCount === 0
            ? `선택한 공지 ${selectedNotices.length}건을 ${actionLabel}하지 못했습니다.`
            : `선택한 공지 ${succeededCount}건을 ${actionLabel}했고 ${failedCount}건은 실패했습니다.`;
      setMessage(
        `${outcomeMessage}${refreshFailed ? ' 목록을 새로 불러오지 못했습니다.' : ` 서버 목록을 다시 확인했습니다.`}`,
      );
    } catch {
      setMessage(
        `선택한 공지 ${selectedNotices.length}건을 ${isVisible ? '게시' : '숨김'}하지 못했습니다.`,
      );
    } finally {
      setSelectedNoticeIds(new Set());
      setIsBulkUpdating(false);
    }
  };
  return (
    <section aria-label={mode === 'notice' ? '공지 관리' : 'FAQ 관리'}>
      <AdminPageHeader
        title={mode === 'notice' ? '공지 관리' : 'FAQ 관리'}
        description={`총 ${totalCount.toLocaleString('ko-KR')}건`}
        descriptionPlacement="inline"
        action={
          <Button
            onClick={() => {
              setDraft(createEmptyDraft());
              setIsOpen(true);
            }}
          >
            새로 등록
          </Button>
        }
      />
      {mode === 'notice' ? (
        <AdminTabs
          label="공지 게시 상태"
          value={noticeStatus}
          onChange={setNoticeStatus}
          options={[
            { value: 'all', label: '전체', count: data.length },
            {
              value: 'published',
              label: '게시 중',
              count: data.filter(
                (notice) =>
                  isAdminNotice(notice) &&
                  (notice.status ? notice.status === 'PUBLISHED' : notice.isVisible),
              ).length,
            },
            {
              value: 'hidden',
              label: '숨김',
              count: data.filter(
                (notice) =>
                  isAdminNotice(notice) &&
                  (notice.status ? notice.status === 'HIDDEN' : !notice.isVisible),
              ).length,
            },
          ]}
        />
      ) : null}
      {mode === 'notice' && selectedVisibleNoticeIds.length > 0 ? (
        <div className="flex min-h-48 items-center justify-between gap-12 rounded-t-12 bg-text-1 px-16 text-inverse">
          <div className="flex items-center gap-12 text-body-s">
            <span aria-live="polite">{selectedVisibleNoticeIds.length}개 선택</span>
            <button
              type="button"
              onClick={() => setSelectedNoticeIds(new Set())}
              disabled={isBulkUpdating || isBulkDeleting}
              className="rounded-4 text-caption text-inverse focus-ring hover:opacity-80 disabled:cursor-not-allowed disabled:opacity-50"
            >
              선택 해제
            </button>
          </div>
          <div className="flex items-center gap-8">
            <Button
              size="s"
              variant="secondary"
              disabled={isBulkUpdating || isBulkDeleting}
              onClick={() => void updateSelectedNoticeVisibility(true)}
            >
              게시
            </Button>
            <Button
              size="s"
              variant="secondary"
              disabled={isBulkUpdating || isBulkDeleting}
              onClick={() => void updateSelectedNoticeVisibility(false)}
            >
              숨김
            </Button>
            <Button
              size="s"
              variant="secondary"
              aria-label="선택한 공지 삭제"
              disabled={isBulkUpdating || isBulkDeleting || isBulkDeleteRefreshPending}
              onClick={() => {
                setMessage('');
                setBulkDeleteTargets([...selectedVisibleNotices]);
              }}
            >
              삭제
            </Button>
          </div>
        </div>
      ) : null}
      {mode === 'faq' ? (
        <div className="grid grid-cols-[200px_minmax(0,1fr)] items-start gap-16">
          <aside className="rounded-12 border border-line bg-bg p-16" aria-label="FAQ 카테고리">
            <h2 className="mb-12 text-label-m">카테고리</h2>
            <ul className="grid gap-4">
              <li>
                <button
                  type="button"
                  aria-pressed={selectedFaqCategory === null}
                  onClick={() => setSelectedFaqCategory(null)}
                  className={`flex min-h-36 w-full items-center justify-between rounded-6 px-8 text-left text-body-s focus-ring ${selectedFaqCategory === null ? 'bg-surface text-text-1' : 'text-text-2 hover:bg-surface'}`}
                >
                  <span>전체</span>
                  <span className="text-caption text-text-3">{data.length}</span>
                </button>
              </li>
              {faqCategories.map((category) => (
                <li key={category}>
                  <button
                    type="button"
                    aria-label={
                      category.trim() === ''
                        ? category === ''
                          ? '빈 분류'
                          : '공백 분류'
                        : `${category}${data.filter((item) => 'category' in item && item.category === category).length}`
                    }
                    aria-pressed={selectedFaqCategory === category}
                    onClick={() => setSelectedFaqCategory(category)}
                    className={`flex min-h-36 w-full items-center justify-between rounded-6 px-8 text-left text-body-s focus-ring ${selectedFaqCategory === category ? 'bg-surface text-text-1' : 'text-text-2 hover:bg-surface'}`}
                  >
                    <span className="truncate">{category}</span>
                    <span className="text-caption text-text-3">
                      {
                        data.filter((item) => 'category' in item && item.category === category)
                          .length
                      }
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </aside>
          <div className="min-w-0">
            <div className="mb-16 flex items-center gap-12 rounded-12 border border-line bg-bg p-12">
              <label className="flex-1">
                <span className="sr-only">질문 검색</span>
                <input
                  type="search"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="질문 검색"
                  className="h-40 w-full rounded-8 border border-line-control bg-bg px-12"
                />
              </label>
              <Button type="button" variant="secondary" size="s" onClick={() => setSearch('')}>
                초기화
              </Button>
              <span role="status" className="text-caption text-info">
                {message}
              </span>
            </div>
            {filtered.length === 0 ? (
              <AdminEmpty title="FAQ가 없습니다" className="rounded-12 border border-line bg-bg" />
            ) : (
              <div className="overflow-x-auto rounded-12 border border-line bg-bg">
                <table className="w-full min-w-640 border-collapse text-left text-body-s">
                  <thead className="bg-surface text-label-s text-text-2">
                    <tr>
                      <th scope="col" className="px-16 py-12">
                        순서
                      </th>
                      <th scope="col" className="px-12 py-12">
                        카테고리
                      </th>
                      <th scope="col" className="px-12 py-12">
                        질문
                      </th>
                      <th scope="col" className="px-12 py-12">
                        노출
                      </th>
                      <th scope="col" className="px-12 py-12">
                        작업
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((item) => (
                      <tr key={item.id} className="border-t border-line">
                        <td className="px-16 py-12">{item.sortOrder}</td>
                        <td className="px-12 py-12">{'category' in item ? item.category : ''}</td>
                        <td className="px-12 py-12">{'question' in item ? item.question : ''}</td>
                        <td className="px-12 py-12">{item.isVisible ? '노출' : '숨김'}</td>
                        <td className="px-12 py-12">
                          <div className="flex gap-8">
                            <Button
                              size="s"
                              variant="secondary"
                              disabled={isBulkUpdating || isBulkDeleting}
                              onClick={() => openEdit(item)}
                            >
                              수정
                            </Button>
                            <Button
                              size="s"
                              variant="ghost"
                              disabled={isBulkUpdating || isBulkDeleting}
                              onClick={() => setDeleteTarget(item)}
                            >
                              삭제
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      ) : (
        <>
          <AdminNoticeBanner tone="info" className="mb-12">
            검색과 필터는 현재 서버 페이지에 표시된 항목에 적용됩니다. 서버 페이지 이동으로 다른
            항목을 확인할 수 있습니다. 고정 공지는 항상 게시되므로 일괄 선택에서 제외됩니다.
          </AdminNoticeBanner>
          <div className="mb-16 flex flex-wrap items-end gap-12">
            <label className="min-w-240 flex-1">
              <span className="sr-only">공지 검색</span>
              <input
                type="search"
                value={search}
                onChange={(event) => updateNoticeFilter(() => setSearch(event.target.value))}
                placeholder="공지 제목·내용 검색"
                className="h-40 w-full rounded-8 border border-line-control bg-bg px-12 text-body-s"
              />
            </label>
            <label className="grid min-w-128 gap-4 text-caption text-text-2">
              고정 여부
              <AdminSelect
                wrapperClassName="w-full"
                value={pinnedFilter}
                onChange={(event) =>
                  updateNoticeFilter(() =>
                    setPinnedFilter(event.target.value as typeof pinnedFilter),
                  )
                }
                className="h-40 rounded-8 border border-line-control bg-bg px-8 text-body-s"
              >
                <option value="all">전체</option>
                <option value="pinned">상단 고정</option>
                <option value="normal">일반</option>
              </AdminSelect>
            </label>
            <label className="grid min-w-128 gap-4 text-caption text-text-2">
              노출 상태
              <AdminSelect
                wrapperClassName="w-full"
                value={visibilityFilter}
                onChange={(event) =>
                  updateNoticeFilter(() =>
                    setVisibilityFilter(event.target.value as typeof visibilityFilter),
                  )
                }
                className="h-40 rounded-8 border border-line-control bg-bg px-8 text-body-s"
              >
                <option value="all">전체</option>
                <option value="visible">노출</option>
                <option value="hidden">숨김</option>
              </AdminSelect>
            </label>
            <span role="status" className="shrink-0 text-caption text-info">
              {message}
            </span>
          </div>
          {filtered.length === 0 ? (
            <AdminEmpty title="조건에 맞는 공지가 없습니다" />
          ) : (
            <div className="overflow-x-auto rounded-12 border border-line bg-bg">
              <table className="w-full min-w-720 border-collapse text-left text-body-s">
                <thead className="bg-surface text-label-s text-text-2">
                  <tr>
                    <th scope="col" className="w-48 px-12 py-12">
                      <Checkbox
                        checkedVariant="info"
                        aria-label="현재 목록 공지 전체 선택"
                        checked={areAllVisibleNoticesSelected}
                        isIndeterminate={areSomeVisibleNoticesSelected}
                        disabled={isBulkUpdating || isBulkDeleting || visibleNotices.length === 0}
                        onChange={(event) => toggleAllVisibleNotices(event.target.checked)}
                      />
                    </th>
                    <th scope="col" className="px-16 py-12">
                      번호
                    </th>
                    <th scope="col" className="px-12 py-12">
                      고정
                    </th>
                    <th scope="col" className="px-12 py-12">
                      제목
                    </th>
                    <th scope="col" className="px-12 py-12">
                      상태
                    </th>
                    <th scope="col" className="px-12 py-12">
                      조회
                    </th>
                    <th scope="col" className="px-12 py-12">
                      등록일
                    </th>
                    <th scope="col" className="px-12 py-12">
                      작업
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((item) => {
                    if (!('body' in item)) return null;
                    return (
                      <tr key={item.id} className="border-t border-line">
                        <td className="w-48 px-12 py-12">
                          {!item.isPinned ? (
                            <Checkbox
                              checkedVariant="info"
                              aria-label={`${item.title} 선택`}
                              checked={selectedNoticeIds.has(item.id)}
                              disabled={isBulkUpdating || isBulkDeleting}
                              onChange={(event) =>
                                toggleNoticeSelection(item.id, event.target.checked)
                              }
                            />
                          ) : null}
                        </td>
                        <td className="px-16 py-12">{item.sortOrder}</td>
                        <td className="px-12 py-12">{item.isPinned ? '고정' : '—'}</td>
                        <td className="px-12 py-12">{item.title}</td>
                        <td className="px-12 py-12">
                          {item.status === 'SCHEDULED'
                            ? '예약'
                            : item.status === 'PUBLISHED'
                              ? '게시 중'
                              : item.status === 'HIDDEN'
                                ? '숨김'
                                : item.isVisible
                                  ? '게시 중'
                                  : '숨김'}
                          {item.status === 'SCHEDULED' && item.publishedAt
                            ? ` · ${formatAdminDateTime(item.publishedAt)}`
                            : ''}
                        </td>
                        <td className="px-12 py-12">
                          {item.viewCount?.toLocaleString('ko-KR') ?? '미제공'}
                        </td>
                        <td className="px-12 py-12 whitespace-nowrap">
                          {item.createdAt ? formatAdminDateTime(item.createdAt) : '미제공'}
                        </td>
                        <td className="px-12 py-12">
                          <div className="flex gap-8">
                            <Button size="s" variant="secondary" onClick={() => openEdit(item)}>
                              수정
                            </Button>
                            <Button size="s" variant="ghost" onClick={() => setDeleteTarget(item)}>
                              삭제
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <Pagination
            currentPage={page}
            totalPages={totalPages}
            onPageChange={(nextPage) => {
              setSelectedNoticeIds(new Set());
              setPage(nextPage);
            }}
            className="mt-16 flex justify-center"
          />
        </>
      )}
      <Modal
        isOpen={isOpen}
        onClose={close}
        title={`${mode === 'notice' ? '공지' : 'FAQ'} ${draft.id ? '수정' : '등록'}`}
        actions={
          <>
            <Button variant="secondary" disabled={isSaving} onClick={close}>
              취소
            </Button>
            <Button disabled={isSaving} onClick={() => void save()}>
              {isSaving ? '저장 중…' : '저장'}
            </Button>
          </>
        }
      >
        <div className="mt-16 grid gap-12">
          {mode === 'faq' ? (
            <label className="grid gap-4">
              분류
              <input
                value={draft.category}
                onChange={(event) => setDraft({ ...draft, category: event.target.value })}
                className="h-40 rounded-8 border border-line-control px-12"
              />
            </label>
          ) : null}
          <label className="grid gap-4">
            {mode === 'notice' ? '제목' : '질문'}
            <input
              value={draft.title}
              onChange={(event) => setDraft({ ...draft, title: event.target.value })}
              maxLength={120}
              className="h-40 rounded-8 border border-line-control px-12"
            />
          </label>
          <label className="grid gap-4">
            {mode === 'notice' ? '본문' : '답변'}
            <textarea
              value={draft.body}
              onChange={(event) => setDraft({ ...draft, body: event.target.value })}
              maxLength={10000}
              className="min-h-160 rounded-8 border border-line-control p-12"
            />
          </label>
          {mode === 'notice' ? (
            <label className="flex gap-8">
              <input
                type="checkbox"
                checked={draft.isPinned}
                onChange={(event) => setDraft({ ...draft, isPinned: event.target.checked })}
              />
              상단 고정
            </label>
          ) : null}
          {mode === 'notice' ? (
            <label className="grid gap-4">
              게시 예약 시각 (선택)
              <input
                type="datetime-local"
                value={draft.publishedAt}
                onChange={(event) => setDraft({ ...draft, publishedAt: event.target.value })}
                className="h-40 rounded-8 border border-line-control px-12"
              />
              <span className="text-caption text-text-3">비워 두면 즉시 게시합니다.</span>
            </label>
          ) : null}
          <label className="grid gap-4">
            정렬 순서
            <input
              type="number"
              min="0"
              value={draft.sortOrder}
              onChange={(event) => setDraft({ ...draft, sortOrder: event.target.value })}
              className="h-40 rounded-8 border border-line-control px-12"
            />
          </label>
          <label className="flex gap-8">
            <input
              type="checkbox"
              checked={draft.isVisible}
              onChange={(event) => setDraft({ ...draft, isVisible: event.target.checked })}
            />
            웹에 노출
          </label>
        </div>
      </Modal>
      <Modal
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="콘텐츠를 삭제할까요?"
        actions={
          <>
            <Button variant="secondary" onClick={() => setDeleteTarget(null)}>
              취소
            </Button>
            <Button onClick={() => void remove()}>삭제</Button>
          </>
        }
      >
        <p className="mt-12">삭제한 콘텐츠는 웹 목록에서 사라집니다.</p>
      </Modal>
      <Modal
        isOpen={bulkDeleteTargets !== null}
        onClose={() => {
          if (!isBulkDeleting) setBulkDeleteTargets(null);
        }}
        title="공지를 삭제하시겠습니까?"
        description={
          bulkDeleteTargets
            ? `선택한 공지 ${bulkDeleteTargets.length}건을 삭제하면 사용자 화면에서 바로 사라지고 되돌릴 수 없습니다.`
            : undefined
        }
        tone="danger"
        actions={
          <>
            <Button
              variant="secondary"
              disabled={isBulkDeleting}
              onClick={() => setBulkDeleteTargets(null)}
            >
              취소
            </Button>
            <Button
              variant="danger"
              disabled={isBulkDeleting}
              onClick={() => void confirmBulkDelete()}
            >
              {isBulkDeleting ? '삭제 중' : '삭제'}
            </Button>
          </>
        }
      >
        {isBulkDeleting ? (
          <p role="status" aria-live="polite" className="mt-12 text-body-m text-text-2">
            선택한 공지의 삭제 요청을 순서대로 처리하고 있습니다.
          </p>
        ) : null}
      </Modal>
    </section>
  );
}
