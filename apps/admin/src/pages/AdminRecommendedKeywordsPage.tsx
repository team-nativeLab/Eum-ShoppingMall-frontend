import { Button } from '@eum/ui/components/Button';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { AdminEmpty, AdminError, AdminLoading, AdminPageHeader } from '@/components/AdminUI';
import { getShopApi } from '@/lib/shop-api';
import { getAdminMutationErrorMessage } from '@/lib/admin-api-message';

const recommendedKeywordsQueryKey = ['admin', 'search', 'recommended-keywords'] as const;

/** Admin이 구매자 검색 화면의 추천 검색어 전체 목록을 편집합니다. */
export function AdminRecommendedKeywordsPage() {
  const client = useQueryClient();
  const [draftKeywords, setDraftKeywords] = useState<string[] | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const query = useQuery({
    queryKey: recommendedKeywordsQueryKey,
    queryFn: async () => (await getShopApi()).search.getAdminRecommendedKeywords(),
  });
  const keywords = draftKeywords ?? query.data ?? [];

  const updateKeyword = (index: number, value: string) => {
    setDraftKeywords((current) =>
      [...(current ?? query.data ?? [])].map((keyword, itemIndex) =>
        itemIndex === index ? value : keyword,
      ),
    );
  };

  const addKeyword = () => {
    if (keywords.length >= 10) return;
    setDraftKeywords([...keywords, '']);
  };

  const removeKeyword = (index: number) => {
    setDraftKeywords(keywords.filter((_, itemIndex) => itemIndex !== index));
  };

  const save = async () => {
    if (isSaving) return;
    if (keywords.length > 10 || keywords.some((keyword) => keyword.length > 30)) {
      setError('추천 검색어는 최대 10개, 각 항목은 30자 이내로 입력해 주세요.');
      return;
    }
    setIsSaving(true);
    setError('');
    setMessage('');
    try {
      const savedKeywords = await (
        await getShopApi()
      ).search.saveAdminRecommendedKeywords(keywords);
      setDraftKeywords(savedKeywords);
      client.setQueryData(recommendedKeywordsQueryKey, savedKeywords);
      setMessage('서버가 정리한 추천 검색어 목록을 반영했습니다.');
    } catch (saveError) {
      setError(getAdminMutationErrorMessage(saveError, '추천 검색어', '저장'));
    } finally {
      setIsSaving(false);
    }
  };

  if (query.isPending) return <AdminLoading label="추천 검색어를 불러오고 있습니다." />;
  if (query.isError) {
    return (
      <AdminError title="추천 검색어를 불러오지 못했습니다" onRetry={() => void query.refetch()} />
    );
  }

  return (
    <section aria-label="추천 검색어 관리">
      <AdminPageHeader
        title="추천 검색어 관리"
        description="검색 결과가 없을 때 고객에게 보여 줄 검색어를 순서대로 관리합니다."
        action={
          <Button variant="secondary" onClick={addKeyword} disabled={keywords.length >= 10}>
            항목 추가
          </Button>
        }
      />
      {message ? (
        <p role="status" className="mb-12 text-body-s text-info">
          {message}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="mb-12 text-body-s text-danger">
          {error}
        </p>
      ) : null}
      <div className="rounded-12 border border-line bg-bg p-20">
        <p className="mb-16 text-caption text-text-3">
          최대 10개 · 항목당 30자 이내 · 저장 시 앞뒤 공백을 제거하고 중복 항목은 첫 항목만
          남깁니다.
        </p>
        {keywords.length === 0 ? (
          <AdminEmpty title="등록된 추천 검색어가 없습니다" description="항목을 추가해 주세요." />
        ) : (
          <ol className="grid gap-8">
            {keywords.map((keyword, index) => (
              <li key={`keyword-${index}`} className="flex items-center gap-8">
                <label className="min-w-0 flex-1" htmlFor={`recommended-keyword-${index}`}>
                  <span className="sr-only">추천 검색어 {index + 1}</span>
                  <input
                    id={`recommended-keyword-${index}`}
                    value={keyword}
                    maxLength={30}
                    onChange={(event) => updateKeyword(index, event.target.value)}
                    disabled={isSaving}
                    className="h-40 w-full rounded-8 border border-line-control px-10"
                  />
                </label>
                <span className="w-48 text-right text-caption text-text-3">
                  {keyword.length}/30
                </span>
                <Button
                  size="s"
                  variant="secondary"
                  disabled={isSaving}
                  onClick={() => removeKeyword(index)}
                >
                  삭제
                </Button>
              </li>
            ))}
          </ol>
        )}
        <div className="mt-20 flex justify-end">
          <Button disabled={isSaving} onClick={() => void save()}>
            {isSaving ? '저장 중…' : '저장'}
          </Button>
        </div>
      </div>
    </section>
  );
}
