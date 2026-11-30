import { Button } from '@eum/ui/components/Button';
import { NoticeInline } from '@eum/ui/components/NoticeInline';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState, type SetStateAction } from 'react';
import {
  AdminEmpty,
  AdminError,
  AdminLoading,
  AdminPageHeader,
  AdminPanel,
  AdminSelect,
} from '@/components/AdminUI';
import { getShopApi } from '@/lib/shop-api';
import type { AdminHomeContentInput, AdminProduct } from '@eum/api/types';

const homeQueryKey = ['admin', 'home-content'];

function moveItem<T>(items: T[], index: number, offset: -1 | 1): T[] {
  const destination = index + offset;
  if (destination < 0 || destination >= items.length) return items;
  const reordered = [...items];
  [reordered[index], reordered[destination]] = [reordered[destination]!, reordered[index]!];
  return reordered;
}

export function AdminHomePage() {
  const isRealMode = import.meta.env.VITE_API_MODE === 'real';
  const queryClient = useQueryClient();
  const contentQuery = useQuery({
    queryKey: homeQueryKey,
    queryFn: async ({ signal }) => (await getShopApi()).home.getAdminContent({ signal }),
  });
  const productsQuery = useQuery({
    queryKey: ['admin', 'products'],
    queryFn: async ({ signal }) => (await getShopApi()).products.adminList({ signal }),
    enabled: !isRealMode,
  });
  const [draftState, setDraftState] = useState<AdminHomeContentInput | null>(null);
  const draft = draftState ?? contentQuery.data ?? null;
  const setDraft = (action: SetStateAction<AdminHomeContentInput | null>) => {
    if (savingRef.current) return;
    setDraftState((current) => {
      const base = current ?? contentQuery.data ?? null;
      return typeof action === 'function' ? action(base) : action;
    });
  };
  const [message, setMessage] = useState('');
  const [syncError, setSyncError] = useState(false);
  const [retryingSync, setRetryingSync] = useState(false);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [productSearch, setProductSearch] = useState('');
  if (contentQuery.isPending || (!isRealMode && productsQuery.isPending))
    return <AdminLoading label="홈 편성을 불러오는 중입니다." />;
  if ((contentQuery.isError && !draftState) || (!isRealMode && productsQuery.isError))
    return (
      <AdminError
        title="홈 편성을 불러오지 못했습니다"
        onRetry={() => {
          void contentQuery.refetch();
          if (!isRealMode) void productsQuery.refetch();
        }}
      />
    );
  if (!draft) return <AdminEmpty title="홈 편성 데이터를 사용할 수 없습니다" />;
  const products = productsQuery.data ?? [];
  const updateHero = (
    index: number,
    update: (
      value: AdminHomeContentInput['heroSlides'][number],
    ) => AdminHomeContentInput['heroSlides'][number],
  ) =>
    setDraft(
      (current) =>
        current && {
          ...current,
          heroSlides: current.heroSlides.map((item, itemIndex) =>
            itemIndex === index ? update(item) : item,
          ),
        },
    );
  const updatePromo = (
    index: number,
    update: (
      value: AdminHomeContentInput['promoBanners'][number],
    ) => AdminHomeContentInput['promoBanners'][number],
  ) =>
    setDraft(
      (current) =>
        current && {
          ...current,
          promoBanners: current.promoBanners.map((item, itemIndex) =>
            itemIndex === index ? update(item) : item,
          ),
        },
    );
  const updateBenefit = (
    index: number,
    update: (
      value: AdminHomeContentInput['serviceBenefits'][number],
    ) => AdminHomeContentInput['serviceBenefits'][number],
  ) =>
    setDraft(
      (current) =>
        current && {
          ...current,
          serviceBenefits: current.serviceBenefits.map((item, itemIndex) =>
            itemIndex === index ? update(item) : item,
          ),
        },
    );
  const save = async () => {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setMessage('');
    try {
      const saved = await (await getShopApi()).home.saveAdminContent(structuredClone(draft));
      setDraftState(saved);
      try {
        const refreshed = await contentQuery.refetch({ throwOnError: true });
        if (!refreshed.data) throw new Error('저장 후 서버 값을 다시 읽지 못했습니다.');
        setDraftState(refreshed.data);
        setSyncError(false);
        void queryClient.invalidateQueries({ queryKey: ['home', 'content'] });
        void queryClient.invalidateQueries({ queryKey: ['products'] });
        setMessage(
          isRealMode
            ? '홈 편성을 서버에 저장하고 최신 서버 값으로 동기화했습니다. 추천 상품 ID 편집은 현재 real API에서 지원하지 않습니다.'
            : '홈 편성은 목 API에, 배송·서비스 혜택은 Preview 브라우저 저장소에 저장하고 최신 값으로 동기화했습니다.',
        );
      } catch {
        setDraftState(saved);
        setSyncError(true);
        setMessage(
          '저장은 완료했지만 최신 서버 값을 다시 읽지 못했습니다. 저장 성공 응답을 표시합니다.',
        );
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '홈 편성을 저장하지 못했습니다.');
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };
  const retrySync = async () => {
    if (savingRef.current) return;
    savingRef.current = true;
    setRetryingSync(true);
    try {
      const refreshed = await contentQuery.refetch({ throwOnError: true });
      if (!refreshed.data) throw new Error('서버 값을 다시 읽지 못했습니다.');
      setDraftState(refreshed.data);
      setSyncError(false);
      setMessage('저장된 홈 편성을 서버의 최신 값으로 동기화했습니다.');
    } catch {
      setMessage('저장은 완료됐습니다. 최신 서버 값을 불러오지 못해 다시 시도해 주세요.');
    } finally {
      savingRef.current = false;
      setRetryingSync(false);
    }
  };
  const updateSelectedProduct = (product: AdminProduct, checked: boolean) => {
    setDraft(
      (current) =>
        current && {
          ...current,
          featuredProductIds: checked
            ? [...new Set([...current.featuredProductIds, product.id])]
            : current.featuredProductIds.filter((id) => id !== product.id),
        },
    );
  };
  const addHero = () =>
    setDraft(
      (current) =>
        current && {
          ...current,
          heroSlides: [
            ...current.heroSlides,
            {
              id: `hero-${Date.now()}`,
              eyebrow: '',
              title: [''],
              description: '',
              tagline: [],
              imageUrl: '',
              destination: '/',
              ctaLabel: '',
            },
          ],
        },
    );
  const addPromo = () =>
    setDraft(
      (current) =>
        current && {
          ...current,
          promoBanners: [
            ...current.promoBanners,
            {
              id: `promo-${Date.now()}`,
              title: [''],
              description: '',
              imageUrl: '',
              tone: 'dark',
              destination: '/',
            },
          ],
        },
    );
  const addBenefit = () =>
    setDraft(
      (current) =>
        current && {
          ...current,
          serviceBenefits: [
            ...current.serviceBenefits,
            { id: `benefit-${Date.now()}`, title: '', description: '', isVisible: true },
          ],
        },
    );

  return (
    <section aria-label="홈 편성 관리">
      <AdminPageHeader
        title="홈 편성"
        description="홈 배너, 추천 상품, 이벤트와 배송 혜택을 편집합니다."
        action={
          <Button type="button" disabled={saving || retryingSync} onClick={() => void save()}>
            {saving ? '저장 중…' : '변경 사항 저장'}
          </Button>
        }
      />
      {message ? (
        <div className="mb-12 flex items-center gap-8 text-body-s text-text-2">
          <p role="status">{message}</p>
          {syncError ? (
            <Button
              type="button"
              variant="secondary"
              size="s"
              disabled={retryingSync}
              onClick={() => void retrySync()}
            >
              {retryingSync ? '다시 불러오는 중…' : '서버 값 다시 불러오기'}
            </Button>
          ) : null}
        </div>
      ) : null}
      <nav
        aria-label="홈 편성 섹션 바로가기"
        className="mb-16 flex flex-wrap gap-8 rounded-8 border border-line bg-bg p-12"
      >
        {[
          ['home-hero', '히어로 슬라이드'],
          ['home-promotions', '프로모션 카드'],
          ['home-benefits', '배송·서비스 혜택'],
          ['home-products', '추천 상품'],
        ].map(([sectionId, label]) => (
          <a
            key={sectionId}
            href={`#${sectionId}`}
            className="rounded-6 border border-line-control px-10 py-6 text-caption text-text-2 focus-ring hover:bg-surface"
          >
            {label}
          </a>
        ))}
      </nav>
      <fieldset disabled={saving || retryingSync} className="grid min-w-0 gap-16 border-0 p-0">
        <legend className="sr-only">홈 편성 편집 항목</legend>
        <AdminPanel
          id="home-hero"
          title={`히어로 슬라이드 (${draft.heroSlides.length})`}
          action={
            <Button type="button" variant="secondary" size="s" onClick={addHero}>
              슬라이드 추가
            </Button>
          }
        >
          <div className="grid gap-12 p-16">
            {draft.heroSlides.map((slide, index) => (
              <fieldset key={slide.id} className="grid gap-10 rounded-8 border border-line p-12">
                <legend className="px-4 text-label-m">히어로 {index + 1}</legend>
                <div className="flex gap-6">
                  <Button
                    type="button"
                    variant="secondary"
                    size="s"
                    disabled={index === 0}
                    onClick={() =>
                      setDraft(
                        (current) =>
                          current && {
                            ...current,
                            heroSlides: moveItem(current.heroSlides, index, -1),
                          },
                      )
                    }
                  >
                    위로
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="s"
                    disabled={index === draft.heroSlides.length - 1}
                    onClick={() =>
                      setDraft(
                        (current) =>
                          current && {
                            ...current,
                            heroSlides: moveItem(current.heroSlides, index, 1),
                          },
                      )
                    }
                  >
                    아래로
                  </Button>
                </div>
                <label className="grid gap-4 text-label-s">
                  상단 문구
                  <input
                    value={slide.eyebrow}
                    onChange={(event) =>
                      updateHero(index, (value) => ({ ...value, eyebrow: event.target.value }))
                    }
                    className="h-36 rounded-6 border border-line-control px-8"
                  />
                </label>
                <label className="grid gap-4 text-label-s">
                  제목 (줄바꿈으로 분리)
                  <textarea
                    value={slide.title.join('\n')}
                    onChange={(event) =>
                      updateHero(index, (value) => ({
                        ...value,
                        title: event.target.value.split('\n'),
                      }))
                    }
                    rows={2}
                    className="rounded-6 border border-line-control p-8"
                  />
                </label>
                <label className="grid gap-4 text-label-s">
                  설명
                  <textarea
                    value={slide.description ?? ''}
                    onChange={(event) =>
                      updateHero(index, (value) => ({ ...value, description: event.target.value }))
                    }
                    rows={2}
                    className="rounded-6 border border-line-control p-8"
                  />
                </label>
                <label className="grid gap-4 text-label-s">
                  이미지 URL
                  <input
                    type="url"
                    value={slide.imageUrl}
                    onChange={(event) =>
                      updateHero(index, (value) => ({ ...value, imageUrl: event.target.value }))
                    }
                    className="h-36 rounded-6 border border-line-control px-8"
                  />
                </label>
                <div className="grid gap-8 sm:grid-cols-3">
                  <label className="grid gap-4 text-label-s">
                    이동 경로
                    <input
                      value={slide.destination}
                      onChange={(event) =>
                        updateHero(index, (value) => ({
                          ...value,
                          destination: event.target.value,
                        }))
                      }
                      className="h-36 rounded-6 border border-line-control px-8"
                    />
                  </label>
                  <label className="grid gap-4 text-label-s">
                    버튼 문구
                    <input
                      value={slide.ctaLabel}
                      onChange={(event) =>
                        updateHero(index, (value) => ({ ...value, ctaLabel: event.target.value }))
                      }
                      className="h-36 rounded-6 border border-line-control px-8"
                    />
                  </label>
                  <label className="grid gap-4 text-label-s">
                    세로 태그라인
                    <input
                      value={(slide.tagline ?? []).join(' / ')}
                      onChange={(event) =>
                        updateHero(index, (value) => ({
                          ...value,
                          tagline: event.target.value
                            .split('/')
                            .map((part) => part.trim())
                            .filter(Boolean),
                        }))
                      }
                      className="h-36 rounded-6 border border-line-control px-8"
                    />
                  </label>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="s"
                  onClick={() =>
                    setDraft(
                      (current) =>
                        current && {
                          ...current,
                          heroSlides: current.heroSlides.filter((item) => item.id !== slide.id),
                        },
                    )
                  }
                >
                  슬라이드 제거
                </Button>
              </fieldset>
            ))}
          </div>
        </AdminPanel>
        <AdminPanel
          id="home-promotions"
          title={`프로모션 카드 (${draft.promoBanners.length})`}
          action={
            <Button type="button" variant="secondary" size="s" onClick={addPromo}>
              카드 추가
            </Button>
          }
        >
          <div className="grid gap-12 p-16">
            {draft.promoBanners.map((banner, index) => (
              <fieldset key={banner.id} className="grid gap-8 rounded-8 border border-line p-12">
                <legend className="px-4 text-label-m">프로모션 {index + 1}</legend>
                <div className="flex gap-6">
                  <Button
                    type="button"
                    variant="secondary"
                    size="s"
                    disabled={index === 0}
                    onClick={() =>
                      setDraft(
                        (current) =>
                          current && {
                            ...current,
                            promoBanners: moveItem(current.promoBanners, index, -1),
                          },
                      )
                    }
                  >
                    위로
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="s"
                    disabled={index === draft.promoBanners.length - 1}
                    onClick={() =>
                      setDraft(
                        (current) =>
                          current && {
                            ...current,
                            promoBanners: moveItem(current.promoBanners, index, 1),
                          },
                      )
                    }
                  >
                    아래로
                  </Button>
                </div>
                <label className="grid gap-4 text-label-s">
                  제목 (줄바꿈으로 분리)
                  <textarea
                    value={banner.title.join('\n')}
                    onChange={(event) =>
                      updatePromo(index, (value) => ({
                        ...value,
                        title: event.target.value.split('\n'),
                      }))
                    }
                    rows={2}
                    className="rounded-6 border border-line-control p-8"
                  />
                </label>
                <label className="grid gap-4 text-label-s">
                  설명
                  <textarea
                    value={banner.description ?? ''}
                    onChange={(event) =>
                      updatePromo(index, (value) => ({ ...value, description: event.target.value }))
                    }
                    rows={2}
                    className="rounded-6 border border-line-control p-8"
                  />
                </label>
                <div className="grid gap-8 sm:grid-cols-3">
                  <label className="grid gap-4 text-label-s">
                    이미지 URL
                    <input
                      type="url"
                      value={banner.imageUrl}
                      onChange={(event) =>
                        updatePromo(index, (value) => ({ ...value, imageUrl: event.target.value }))
                      }
                      className="h-36 rounded-6 border border-line-control px-8"
                    />
                  </label>
                  <label className="grid gap-4 text-label-s">
                    이동 경로
                    <input
                      value={banner.destination}
                      onChange={(event) =>
                        updatePromo(index, (value) => ({
                          ...value,
                          destination: event.target.value,
                        }))
                      }
                      className="h-36 rounded-6 border border-line-control px-8"
                    />
                  </label>
                  <label className="grid gap-4 text-label-s">
                    톤
                    <AdminSelect
                      value={banner.tone}
                      onChange={(event) =>
                        updatePromo(index, (value) => ({
                          ...value,
                          tone: event.target.value as typeof value.tone,
                        }))
                      }
                      className="h-36 rounded-6 border border-line-control px-8"
                    >
                      <option value="dark">어두움</option>
                      <option value="light">밝음</option>
                    </AdminSelect>
                  </label>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="s"
                  onClick={() =>
                    setDraft(
                      (current) =>
                        current && {
                          ...current,
                          promoBanners: current.promoBanners.filter(
                            (item) => item.id !== banner.id,
                          ),
                        },
                    )
                  }
                >
                  카드 제거
                </Button>
              </fieldset>
            ))}
          </div>
        </AdminPanel>
        <AdminPanel
          id="home-benefits"
          title={`배송·서비스 혜택 (${draft.serviceBenefits.length})`}
          action={
            <Button type="button" variant="secondary" size="s" onClick={addBenefit}>
              혜택 추가
            </Button>
          }
        >
          <div className="grid gap-10 p-16">
            <NoticeInline tone="warning">
              {isRealMode
                ? '서비스 혜택은 관리자 홈 API에 저장됩니다. 관리자 인증 연결 전에는 실제 운영 API 요청이 인증 오류로 실패할 수 있습니다.'
                : '혜택은 Preview에서 Web과 Admin을 같은 주소로 열 때 공유되며 이 브라우저에 저장됩니다.'}
              {!isRealMode ? (
                <>
                  로컬 Web과 Admin은 포트가 달라 공유되지 않고, 실제 운영 서버에도 저장되지
                  않습니다. 자동 만료되지 않으며 브라우저의 사이트 데이터를 삭제하면 초기화됩니다.
                  테스트 문구만 사용하세요.
                </>
              ) : null}
            </NoticeInline>
            {draft.serviceBenefits.map((benefit, index) => (
              <div
                key={benefit.id}
                className="grid gap-8 sm:grid-cols-[1fr_1fr_auto_auto_auto_auto]"
              >
                <label className="grid gap-4 text-label-s">
                  혜택 제목
                  <input
                    value={benefit.title}
                    onChange={(event) =>
                      updateBenefit(index, (value) => ({ ...value, title: event.target.value }))
                    }
                    className="h-36 rounded-6 border border-line-control px-8"
                  />
                </label>
                <label className="grid gap-4 text-label-s">
                  혜택 설명
                  <input
                    value={benefit.description ?? ''}
                    onChange={(event) =>
                      updateBenefit(index, (value) => ({
                        ...value,
                        description: event.target.value,
                      }))
                    }
                    className="h-36 rounded-6 border border-line-control px-8"
                  />
                </label>
                <label className="flex items-center gap-6 text-label-s">
                  <input
                    type="checkbox"
                    checked={benefit.isVisible !== false}
                    onChange={(event) =>
                      updateBenefit(index, (value) => ({
                        ...value,
                        isVisible: event.target.checked,
                      }))
                    }
                  />
                  {benefit.title.trim() || `혜택 ${index + 1}`} 노출
                </label>
                <Button
                  type="button"
                  variant="secondary"
                  size="s"
                  disabled={index === 0}
                  onClick={() =>
                    setDraft(
                      (current) =>
                        current && {
                          ...current,
                          serviceBenefits: moveItem(current.serviceBenefits, index, -1),
                        },
                    )
                  }
                >
                  위로
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="s"
                  disabled={index === draft.serviceBenefits.length - 1}
                  onClick={() =>
                    setDraft(
                      (current) =>
                        current && {
                          ...current,
                          serviceBenefits: moveItem(current.serviceBenefits, index, 1),
                        },
                    )
                  }
                >
                  아래로
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="s"
                  onClick={() =>
                    setDraft(
                      (current) =>
                        current && {
                          ...current,
                          serviceBenefits: current.serviceBenefits.filter(
                            (item) => item.id !== benefit.id,
                          ),
                        },
                    )
                  }
                >
                  삭제
                </Button>
              </div>
            ))}
          </div>
        </AdminPanel>
        <AdminPanel
          id="home-products"
          title="홈 추천 상품"
          description="웹 홈의 베스트셀러 영역에서 표시할 상품을 선택합니다."
        >
          <div className="px-16 pt-16">
            {isRealMode ? (
              <NoticeInline tone="warning">
                추천 상품 목록 API는 아직 연결되지 않았습니다. 서버에서 받은 추천 상품 ID는 저장 시
                보존되며 이 영역은 편집할 수 없습니다.
              </NoticeInline>
            ) : null}
            <label className="grid gap-4 text-label-s">
              상품 검색
              <input
                type="search"
                disabled={isRealMode}
                value={productSearch}
                onChange={(event) => setProductSearch(event.target.value)}
                placeholder="상품명 또는 브랜드를 검색해 주세요"
                className="h-40 rounded-6 border border-line-control px-12"
              />
            </label>
          </div>
          <div className="grid gap-8 p-16 md:grid-cols-2">
            {!isRealMode
              ? products
                  .filter((product) => product.isVisible !== false)
                  .filter((product) =>
                    `${product.name} ${product.brand}`
                      .toLocaleLowerCase('ko-KR')
                      .includes(productSearch.trim().toLocaleLowerCase('ko-KR')),
                  )
                  .map((product) => (
                    <label
                      key={product.id}
                      className="flex items-center gap-8 rounded-8 border border-line px-12 py-10"
                    >
                      <input
                        type="checkbox"
                        checked={draft.featuredProductIds.includes(product.id)}
                        onChange={(event) => updateSelectedProduct(product, event.target.checked)}
                      />
                      <span>
                        {product.name}
                        <small className="ml-8 text-text-3">{product.brand}</small>
                      </span>
                    </label>
                  ))
              : null}
          </div>
        </AdminPanel>
      </fieldset>
      <div className="mt-16 flex justify-end">
        <Button type="button" disabled={saving || retryingSync} onClick={() => void save()}>
          {saving ? '저장 중…' : '변경 사항 저장'}
        </Button>
      </div>
    </section>
  );
}
