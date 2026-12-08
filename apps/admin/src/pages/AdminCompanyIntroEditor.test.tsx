import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ApiError } from '@eum/api/errors';
import type { FixedContent } from '@eum/api/shop-api';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminCompanyIntroEditor } from './AdminCompanyIntroEditor';

const mocks = vi.hoisted(() => ({ getShopApi: vi.fn() }));
vi.mock('@/lib/shop-api', () => ({ getShopApi: mocks.getShopApi }));

const savedIntro: FixedContent = {
  code: 'company',
  title: '이음산업건설 소개',
  body: '안전용품을 공급합니다.',
  updatedAt: '2026-12-01T09:00:00+09:00',
};

const notRegistered = new ApiError('NOT_FOUND', '찾을 수 없음', {
  status: 404,
  serverCode: 'CONTENT_NOT_FOUND',
});

function renderEditor() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <AdminCompanyIntroEditor />
    </QueryClientProvider>,
  );
}

describe('회사 소개 편집', () => {
  const get = vi.fn<(code: string, options?: unknown) => Promise<FixedContent>>();
  const save =
    vi.fn<(code: string, input: { title: string; body: string }) => Promise<FixedContent>>();

  beforeEach(() => {
    get.mockReset();
    save.mockReset();
    get.mockImplementation(async () => structuredClone(savedIntro));
    save.mockImplementation(async (_code, input) => ({ ...savedIntro, ...input }));
    mocks.getShopApi.mockResolvedValue({ adminContents: { get, save } });
  });

  it('등록된 회사 소개의 제목·본문·수정 시각을 보여 주고 company 코드만 조회한다', async () => {
    renderEditor();

    expect(await screen.findByLabelText('회사 소개 제목')).toHaveValue('이음산업건설 소개');
    expect(screen.getByLabelText('회사 소개 본문')).toHaveValue('안전용품을 공급합니다.');
    expect(screen.getByText(/마지막 수정/)).toHaveTextContent('2026');
    expect(get).toHaveBeenCalledWith('company', expect.anything());
  });

  it('등록되지 않은 콘텐츠(404 CONTENT_NOT_FOUND)는 안내와 빈 편집기를 보여 준다', async () => {
    get.mockRejectedValue(notRegistered);
    renderEditor();

    expect(await screen.findByText('회사 소개가 아직 등록되지 않았습니다.')).toBeInTheDocument();
    expect(screen.getByLabelText('회사 소개 제목')).toHaveValue('');
    expect(screen.getByLabelText('회사 소개 본문')).toHaveValue('');
    expect(screen.queryByText(/마지막 수정/)).not.toBeInTheDocument();
  });

  it('404이지만 CONTENT_NOT_FOUND가 아닌 오류는 빈 편집기가 아니라 오류 화면으로 보여 준다', async () => {
    get.mockRejectedValue(
      new ApiError('NOT_FOUND', '경로를 찾을 수 없음', { status: 404, serverCode: 'NOT_FOUND' }),
    );
    renderEditor();

    expect(await screen.findByText('회사 소개를 불러오지 못했습니다')).toBeInTheDocument();
    expect(screen.queryByText('회사 소개가 아직 등록되지 않았습니다.')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('회사 소개 제목')).not.toBeInTheDocument();
  });

  it('조회가 404가 아닌 오류로 실패하면 재시도 안내를 보여 주고 빈 편집기로 바꾸지 않는다', async () => {
    get.mockRejectedValue(new ApiError('HTTP', '서버 오류', { status: 500 }));
    renderEditor();

    expect(await screen.findByText('회사 소개를 불러오지 못했습니다')).toBeInTheDocument();
    expect(screen.queryByLabelText('회사 소개 제목')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '다시 불러오기' })).toBeInTheDocument();
  });

  it('저장하면 앞뒤 공백을 뺀 제목과 본문을 company 코드로 보낸다', async () => {
    const user = userEvent.setup();
    renderEditor();

    const titleField = await screen.findByLabelText('회사 소개 제목');
    await user.clear(titleField);
    await user.type(titleField, '  새 소개 제목  ');
    await user.click(screen.getByRole('button', { name: '회사 소개 저장' }));

    await waitFor(() =>
      expect(save).toHaveBeenCalledWith('company', {
        title: '새 소개 제목',
        body: '안전용품을 공급합니다.',
      }),
    );
    expect(await screen.findByText('회사 소개를 저장했습니다.')).toBeInTheDocument();
  });

  it('제목이 비어 있거나 공백만 있으면 저장 요청을 보내지 않고 안내한다', async () => {
    const user = userEvent.setup();
    renderEditor();

    const titleField = await screen.findByLabelText('회사 소개 제목');
    await user.clear(titleField);
    await user.type(titleField, '   ');
    await user.click(screen.getByRole('button', { name: '회사 소개 저장' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('제목을 입력해 주세요.');
    expect(save).not.toHaveBeenCalled();
  });

  it('제목이 200자를 넘으면 저장 요청을 보내지 않고 안내한다', async () => {
    const user = userEvent.setup();
    renderEditor();

    const titleField = await screen.findByLabelText('회사 소개 제목');
    fireEvent.change(titleField, { target: { value: 'a'.repeat(201) } });
    await user.click(screen.getByRole('button', { name: '회사 소개 저장' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '제목은 200자 이하로 입력해 주세요.',
    );
    expect(save).not.toHaveBeenCalled();
  });

  it('본문에 HTML 태그가 있으면 저장 요청을 보내지 않고 평문 입력을 안내한다', async () => {
    const user = userEvent.setup();
    renderEditor();

    const bodyField = await screen.findByLabelText('회사 소개 본문');
    await user.clear(bodyField);
    await user.type(bodyField, '<p>소개</p>');
    await user.click(screen.getByRole('button', { name: '회사 소개 저장' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '본문에는 HTML 태그를 넣을 수 없습니다. 평문으로 입력해 주세요.',
    );
    expect(save).not.toHaveBeenCalled();
  });

  it('저장이 실패하면 서버 원문 대신 운영용 오류 문구를 보여 준다', async () => {
    const user = userEvent.setup();
    save.mockRejectedValueOnce(
      new ApiError('HTTP', 'INTERNAL_SQL_DETAIL', { status: 500, serverCode: 'INTERNAL' }),
    );
    renderEditor();

    await user.click(await screen.findByRole('button', { name: '회사 소개 저장' }));

    expect(await screen.findByRole('status')).toHaveTextContent(
      '회사 소개 저장에 실패했습니다. 잠시 후 목록을 새로고침하고 다시 시도해 주세요.',
    );
    expect(screen.queryByText(/INTERNAL_SQL_DETAIL/)).not.toBeInTheDocument();
  });

  it('저장 중에는 입력과 저장 버튼을 잠그고 중복 submit을 무시한다', async () => {
    const user = userEvent.setup();
    let finishSave!: () => void;
    save.mockImplementationOnce(
      () =>
        new Promise<FixedContent>((resolve) => {
          finishSave = () => resolve(savedIntro);
        }),
    );
    renderEditor();

    const titleField = await screen.findByLabelText('회사 소개 제목');
    await user.click(screen.getByRole('button', { name: '회사 소개 저장' }));

    expect(screen.getByRole('button', { name: '저장 중…' })).toBeDisabled();
    expect(titleField).toBeDisabled();
    fireEvent.submit(screen.getByRole('form', { name: '회사 소개 편집' }));
    expect(save).toHaveBeenCalledTimes(1);

    await act(async () => finishSave());
    await waitFor(() =>
      expect(screen.getByRole('button', { name: '회사 소개 저장' })).toBeEnabled(),
    );
    expect(titleField).toBeEnabled();
  });
});
