import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Navigate, Route, Routes } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdminHomeContentInput, AdminProduct } from '@eum/api/types';
import { AdminHomePage } from './AdminHomePage';
import { confirmOriginalImageUpload, mockImageDecoding } from '../test-utils/mock-image-decoding';

const mocks = vi.hoisted(() => ({ getShopApi: vi.fn(), uploadImage: vi.fn() }));
vi.mock('@/lib/shop-api', () => ({ getShopApi: mocks.getShopApi }));

const product = {
  id: 'prd-test',
  name: '안전모',
  brand: '한결안전',
  categoryId: 'cat-safety',
  price: 10000,
  listPrice: null,
  priceVisible: true,
  stockStatus: 'inStock',
  thumbnailUrl: null,
  summary: '',
  modelName: null,
  images: [],
  options: [],
  specifications: [],
  certifications: [],
  shipping: { method: '', estimate: '', fee: 0, countryOfOrigin: '', policy: '' },
  purchaseNotices: [],
  rating: null,
  reviewCount: 0,
  createdAt: '2026-01-01',
  isFeatured: false,
} satisfies AdminProduct;

function renderAdmin(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/home-content" element={<AdminHomePage />}>
            <Route index element={<Navigate to="hero" replace />} />
            <Route path="hero" element={null} />
            <Route path="promotions" element={null} />
            <Route path="benefits" element={null} />
            <Route path="products" element={null} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('홈 편성 운영', () => {
  let home: AdminHomeContentInput;
  const getAdminContent = vi.fn(async () => structuredClone(home));
  const saveAdminContent = vi.fn(async (input: AdminHomeContentInput) => {
    home = structuredClone(input);
    return home;
  });

  beforeEach(() => {
    mockImageDecoding();
    vi.unstubAllEnvs();
    home = {
      heroSlides: [
        {
          id: 'hero-1',
          eyebrow: 'HERO',
          title: ['안전'],
          description: '설명',
          tagline: [],
          imageUrl: '/hero.webp',
          destination: '/',
          ctaLabel: '보기',
        },
      ],
      promoBanners: [],
      serviceBenefits: [],
      featuredProductIds: [],
    };
    mocks.getShopApi.mockResolvedValue({
      adminUploads: { uploadImage: mocks.uploadImage },
      home: { getAdminContent, saveAdminContent },
      products: { adminList: vi.fn(async () => [product]) },
    });
    getAdminContent.mockClear();
    saveAdminContent.mockClear();
  });

  it('히어로 변경 사항을 통합 홈 편성 payload로 저장한다', async () => {
    const user = userEvent.setup();
    renderAdmin('/home-content');
    await screen.findAllByLabelText('대표 문구 (줄바꿈으로 분리)');
    await user.clear(screen.getAllByLabelText('대표 문구 (줄바꿈으로 분리)')[0]!);
    await user.type(screen.getAllByLabelText('대표 문구 (줄바꿈으로 분리)')[0]!, 'NEW HERO');
    await user.click(screen.getAllByRole('button', { name: '변경 사항 저장' })[0]!);
    await waitFor(() =>
      expect(saveAdminContent).toHaveBeenCalledWith(
        expect.objectContaining({
          featuredProductIds: [],
          heroSlides: [expect.objectContaining({ title: ['NEW HERO'] })],
        }),
      ),
    );
  });

  it.each([0, 1, 2])(
    '프로모션이 %i개인 응답에서도 히어로 저장 payload를 고정 3개 슬롯으로 보낸다',
    async (slotCount) => {
      const user = userEvent.setup();
      home.promoBanners = Array.from({ length: slotCount }, (_, slot) => ({
        id: `existing-${slot + 1}`,
        title: [`기존 ${slot + 1}`],
        description: `설명 ${slot + 1}`,
        imageUrl: `/assets/promo-${slot + 1}.webp`,
      }));
      const originalBanners = structuredClone(home.promoBanners);
      renderAdmin('/home-content');
      const titleField = await screen.findAllByLabelText('대표 문구 (줄바꿈으로 분리)');
      await user.clear(titleField[0]!);
      await user.type(titleField[0]!, '변경된 히어로');
      await user.click(screen.getAllByRole('button', { name: '변경 사항 저장' })[0]!);

      await waitFor(() => expect(saveAdminContent).toHaveBeenCalledOnce());
      const [savedContent] = saveAdminContent.mock.calls[0]!;
      expect(savedContent.heroSlides[0]?.title).toEqual(['변경된 히어로']);
      expect(savedContent.promoBanners).toHaveLength(3);
      expect(savedContent.promoBanners.slice(0, slotCount)).toEqual(originalBanners);
      expect(savedContent.promoBanners.slice(slotCount)).toEqual(
        Array.from({ length: 3 - slotCount }, (_, index) => ({
          id: `promo-slot-${slotCount + index + 1}`,
          title: [],
          description: '',
          imageUrl: '',
        })),
      );
    },
  );

  it('프로모션 세 슬롯만 편집하고 경로·톤·순서 조작을 노출하지 않는다', async () => {
    home.promoBanners = [
      {
        id: 'promo-1',
        title: ['첫 카드'],
        description: '',
        imageUrl: '',
      },
    ];
    renderAdmin('/home-content/promotions');

    expect(await screen.findByText('프로모션 슬롯 1')).toBeInTheDocument();
    expect(screen.getByText('프로모션 슬롯 2')).toBeInTheDocument();
    expect(screen.getByText('프로모션 슬롯 3')).toBeInTheDocument();
    const promo = screen.getByRole('group', { name: '프로모션 슬롯 1' });
    expect(within(promo).queryByLabelText('이동 경로')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '카드 추가' })).not.toBeInTheDocument();
    expect(within(promo).queryByRole('button', { name: '위로' })).not.toBeInTheDocument();
  });

  it('히어로 편집은 지정 필드만 보여 주고 이미지를 서버에 업로드한다', async () => {
    const user = userEvent.setup();
    mocks.uploadImage.mockReset().mockResolvedValue('https://cdn.example.test/hero-new.webp');
    renderAdmin('/home-content');

    const hero = await screen.findByRole('group', { name: '히어로 1 이미지 업로드' });
    expect(screen.queryByLabelText('상단 문구')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('세로 태그라인')).not.toBeInTheDocument();
    expect(screen.getByLabelText('이동 경로')).toHaveValue('/');
    expect(screen.getByLabelText('버튼 문구')).toHaveValue('보기');

    const fileInput = within(hero).getByLabelText('이미지 파일 선택');
    await user.upload(fileInput, new File(['image'], 'hero.webp', { type: 'image/webp' }));
    await confirmOriginalImageUpload();

    await waitFor(() =>
      expect(mocks.uploadImage).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'hero.webp', type: 'image/webp' }),
      ),
    );
    expect(await screen.findByRole('img', { name: '히어로 1 미리보기' })).toHaveAttribute(
      'src',
      'https://cdn.example.test/hero-new.webp',
    );
  });

  it('프로모션 하위 경로로 직접 진입하면 프로모션 화면을 표시한다', async () => {
    renderAdmin('/home-content/promotions');

    expect(await screen.findByText('프로모션 슬롯 1')).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: '히어로 1 이미지 업로드' })).not.toBeInTheDocument();
  });

  it('saves only image, representative copy, and detail copy in the three promo slots', async () => {
    const user = userEvent.setup();
    home.promoBanners = [];
    mocks.uploadImage.mockReset().mockResolvedValue('https://cdn.example.test/promo-new.webp');
    renderAdmin('/home-content/promotions');

    const promo = await screen.findByRole('group', { name: '프로모션 슬롯 1' });
    await user.type(within(promo).getByLabelText('대표 문구 (줄바꿈으로 분리)'), '새 대표 문구');
    await user.type(within(promo).getByLabelText('상세 문구'), '상세 내용');
    await user.upload(
      within(promo).getByLabelText('이미지 파일 선택'),
      new File(['image'], 'promo.webp', { type: 'image/webp' }),
    );
    await confirmOriginalImageUpload();
    await waitFor(() => expect(mocks.uploadImage).toHaveBeenCalledOnce());
    await user.click(screen.getAllByRole('button', { name: '변경 사항 저장' })[0]!);

    await waitFor(() =>
      expect(saveAdminContent).toHaveBeenCalledWith(
        expect.objectContaining({
          promoBanners: expect.arrayContaining([
            expect.objectContaining({
              title: ['새 대표 문구'],
              description: '상세 내용',
              imageUrl: 'https://cdn.example.test/promo-new.webp',
            }),
          ]),
        }),
      ),
    );
    const [savedContent] = saveAdminContent.mock.calls[0]!;
    expect(savedContent.promoBanners[0]).not.toHaveProperty('destination');
    expect(savedContent.promoBanners[0]).not.toHaveProperty('tone');
    expect(savedContent.promoBanners).toHaveLength(3);
  });

  it('혜택 노출을 저장하고 다시 불러오며 순서를 유지한다', async () => {
    const user = userEvent.setup();
    home.serviceBenefits = [
      { id: 'benefit-1', title: '무료배송', description: '5만원 이상 주문 시' },
      { id: 'benefit-2', title: '당일 출고', description: '평일 오후 2시 이전 결제' },
    ];
    renderAdmin('/home-content/benefits');

    const firstToggle = await screen.findByRole('checkbox', { name: '무료배송 노출' });
    expect(firstToggle).toBeChecked();
    await user.click(firstToggle);
    await user.click(screen.getAllByRole('button', { name: '변경 사항 저장' })[0]!);

    await waitFor(() =>
      expect(saveAdminContent).toHaveBeenCalledWith(
        expect.objectContaining({
          serviceBenefits: [
            expect.objectContaining({ id: 'benefit-1', isVisible: false }),
            expect.objectContaining({ id: 'benefit-2' }),
          ],
        }),
      ),
    );
    await waitFor(() => expect(firstToggle).not.toBeChecked());
    expect(screen.getByRole('checkbox', { name: '당일 출고 노출' })).toBeChecked();
    await waitFor(() => expect(getAdminContent.mock.calls.length).toBeGreaterThanOrEqual(2));
  });

  it('저장 후 서버가 정규화한 실제 홈 응답을 다시 읽어 화면에 반영한다', async () => {
    const user = userEvent.setup();
    const normalized = {
      ...structuredClone(home),
      heroSlides: [{ ...home.heroSlides[0]!, title: ['서버 정규화 문구'] }],
    };
    saveAdminContent.mockImplementationOnce(async () => {
      home = structuredClone(normalized);
      return structuredClone(home);
    });
    renderAdmin('/home-content');

    await screen.findByRole('textbox', { name: '대표 문구 (줄바꿈으로 분리)' });
    await user.click(screen.getAllByRole('button', { name: '변경 사항 저장' })[0]!);

    await waitFor(() => expect(getAdminContent).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(screen.getAllByLabelText('대표 문구 (줄바꿈으로 분리)')[0]).toHaveValue(
        '서버 정규화 문구',
      ),
    );
  });

  it('저장은 성공하고 재조회가 실패해도 편집 화면을 유지하며 재시도 응답을 반영한다', async () => {
    const user = userEvent.setup();
    let resolveRetry!: (content: AdminHomeContentInput) => void;
    const normalized = {
      ...structuredClone(home),
      heroSlides: [{ ...home.heroSlides[0]!, title: ['재시도 서버 정규화 값'] }],
    };
    getAdminContent
      .mockResolvedValueOnce(structuredClone(home))
      .mockRejectedValueOnce(new Error('일시적인 재조회 실패'))
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveRetry = resolve;
          }),
      );
    saveAdminContent.mockImplementationOnce(async (input) => {
      home = structuredClone(input);
      return structuredClone(home);
    });
    renderAdmin('/home-content');

    await screen.findByRole('textbox', { name: '대표 문구 (줄바꿈으로 분리)' });
    await user.click(screen.getAllByRole('button', { name: '변경 사항 저장' })[0]!);

    const retryButton = await screen.findByRole('button', { name: '서버 값 다시 불러오기' });
    expect(
      screen.getByRole('textbox', { name: '대표 문구 (줄바꿈으로 분리)' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/저장은 완료했지만 최신 서버 값을 다시 읽지 못했습니다/),
    ).toHaveTextContent('저장은 완료했지만 최신 서버 값을 다시 읽지 못했습니다.');
    expect(saveAdminContent).toHaveBeenCalledTimes(1);

    await user.click(retryButton);

    const titleInput = screen.getAllByLabelText('대표 문구 (줄바꿈으로 분리)')[0]!;
    expect(titleInput).toBeDisabled();
    expect(screen.getAllByRole('button', { name: '변경 사항 저장' })[0]).toBeDisabled();
    resolveRetry(structuredClone(normalized));

    await waitFor(() => expect(titleInput).toHaveValue('재시도 서버 정규화 값'));
    expect(titleInput).toBeEnabled();
    expect(
      screen.getByText(/저장된 홈 편성을 서버의 최신 값으로 동기화했습니다/),
    ).toHaveTextContent('저장된 홈 편성을 서버의 최신 값으로 동기화했습니다.');
    expect(screen.queryByRole('button', { name: '서버 값 다시 불러오기' })).not.toBeInTheDocument();
  });

  it('추천 상품 선택 API가 없을 때 서버 상품 ID를 보존하고 저장한다', async () => {
    const user = userEvent.setup();
    vi.stubEnv('VITE_API_MODE', 'real');
    home.featuredProductIds = ['42', '87'];
    renderAdmin('/home-content/products');

    await screen.findByText(/추천 상품 목록 API가 연결되지 않아 추천 상품은 선택할 수 없습니다/);
    expect(
      screen.getByText(/추천 상품 목록 API가 연결되지 않아 추천 상품은 선택할 수 없습니다/),
    ).toBeInTheDocument();
    expect(screen.queryByRole('searchbox', { name: '상품 검색' })).not.toBeInTheDocument();
    await user.click(screen.getAllByRole('button', { name: '변경 사항 저장' })[0]!);

    await waitFor(() =>
      expect(saveAdminContent).toHaveBeenCalledWith(
        expect.objectContaining({ featuredProductIds: ['42', '87'] }),
      ),
    );
    expect(getAdminContent).toHaveBeenCalledTimes(2);
  });

  it('새 혜택은 기본 노출로 추가한다', async () => {
    const user = userEvent.setup();
    renderAdmin('/home-content/benefits');
    await screen.findByRole('button', { name: '혜택 추가' });

    await user.click(screen.getByRole('button', { name: '혜택 추가' }));

    expect(screen.getByRole('checkbox', { name: '혜택 1 노출' })).toBeChecked();
  });

  it('홈 편성 하위 경로별로 해당 편집 화면만 표시한다', async () => {
    renderAdmin('/home-content/benefits');

    expect(await screen.findByRole('button', { name: '혜택 추가' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '슬라이드 추가' })).not.toBeInTheDocument();
    expect(screen.queryByText('프로모션 슬롯 1')).not.toBeInTheDocument();
  });
});
