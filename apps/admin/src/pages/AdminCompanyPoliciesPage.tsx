import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState, type FormEvent } from 'react';
import { Button } from '@eum/ui/components/Button';
import {
  AdminEmpty,
  AdminError,
  AdminLoading,
  AdminNotice,
  AdminPageHeader,
  adminPanelClassName,
  formatAdminDate,
} from '@/components/AdminUI';
import { cx } from '@eum/ui/lib/cx';
import { getShopApi } from '@/lib/shop-api';
import { getAdminMutationErrorMessage } from '@/lib/admin-api-message';
import { AdminCompanyIntroEditor } from './AdminCompanyIntroEditor';
import type { AdminLegalDocument, CompanyInfo, LegalDocumentId } from '@eum/api/types';

const DOCUMENT_OPTIONS: { id: LegalDocumentId; title: string; route: string }[] = [
  { id: 'terms', title: '이용약관', route: '/terms' },
  { id: 'privacy', title: '개인정보처리방침', route: '/privacy' },
  { id: 'guide', title: '이용안내', route: '/guide' },
  { id: 'shipping', title: '배송·교환·반품 정책', route: '/shipping-policy' },
];

const EMPTY_LEGAL: AdminLegalDocument = {
  id: 'terms',
  title: '이용약관',
  version: '',
  effectiveAt: '',
  body: '',
  isPublished: false,
};
const EMPTY_COMPANY: CompanyInfo = {
  companyName: '',
  representative: '',
  businessRegistrationNumber: '',
  mailOrderSalesNumber: '',
  address: '',
  email: '',
  quoteEmail: null,
  privacyOfficer: '',
  customerCenterPhone: '',
  customerCenterTel: null,
  customerCenterHours: '',
};

/** 공개 여부 배지의 클래스입니다. 문서 상단과 버전 표가 같은 시각을 씁니다. */
function getPublishBadgeClassName(isPublished: boolean): string {
  return cx(
    'rounded-6 px-8 py-4 text-caption',
    isPublished ? 'bg-success-tint text-success' : 'bg-surface text-text-3',
  );
}

/** 회사 정보와 Web 공개 문서를 관리합니다. */
export function AdminCompanyPoliciesPage() {
  const queryClient = useQueryClient();
  const [company, setCompany] = useState<CompanyInfo | null>(null);
  const [legalDraft, setLegalDraft] = useState<{
    documentId: LegalDocumentId;
    value: AdminLegalDocument;
  } | null>(null);
  const [documentId, setDocumentId] = useState<LegalDocumentId>('terms');
  const [message, setMessage] = useState('');
  const [isSavingCompany, setIsSavingCompany] = useState(false);
  const isSavingCompanyRef = useRef(false);
  const companyQuery = useQuery({
    queryKey: ['admin', 'company-info'],
    queryFn: async ({ signal }) => (await getShopApi()).company.getAdminInfo({ signal }),
  });
  const legalQuery = useQuery({
    queryKey: ['admin', 'legal-documents'],
    queryFn: async ({ signal }) => (await getShopApi()).legalDocuments.adminList({ signal }),
  });
  // 선택한 문서 종류별로 캐시하며, 이 목록은 읽기 전용입니다.
  const versionsQuery = useQuery({
    queryKey: ['admin', 'legal-document-versions', documentId],
    queryFn: async ({ signal }) =>
      (await getShopApi()).legalDocuments.adminListVersions(documentId, { signal }),
  });

  const companyValue = company ?? companyQuery.data ?? EMPTY_COMPANY;
  const savedLegal = legalQuery.data?.find((item) => item.id === documentId);
  const option = DOCUMENT_OPTIONS.find((item) => item.id === documentId);
  const legal =
    legalDraft?.documentId === documentId
      ? legalDraft.value
      : (savedLegal ?? { ...EMPTY_LEGAL, id: documentId, title: option?.title ?? '' });
  const updateLegal = (value: AdminLegalDocument) => setLegalDraft({ documentId, value });
  const isLegalLocked = legal.locked === true;

  if (companyQuery.isPending || legalQuery.isPending)
    return <AdminLoading label="회사·정책 정보를 불러오고 있습니다." />;
  if (companyQuery.isError || legalQuery.isError)
    return (
      <AdminError
        title="회사·정책 정보를 불러오지 못했습니다"
        onRetry={() => {
          void companyQuery.refetch();
          void legalQuery.refetch();
        }}
      />
    );

  const saveCompany = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSavingCompanyRef.current) return;
    isSavingCompanyRef.current = true;
    setIsSavingCompany(true);
    setMessage('');
    try {
      await (
        await getShopApi()
      ).company.saveAdminInfo({
        ...companyValue,
        customerCenterTel: companyValue.customerCenterTel?.trim() || null,
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin', 'company-info'] }),
        queryClient.invalidateQueries({ queryKey: ['company', 'info'] }),
      ]);
      setMessage('회사·고객센터 정보를 서버 API에 저장했습니다.');
    } catch (error) {
      setMessage(getAdminMutationErrorMessage(error, '회사 정보', '저장'));
    } finally {
      isSavingCompanyRef.current = false;
      setIsSavingCompany(false);
    }
  };
  const saveLegal = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isLegalLocked) {
      setMessage('시행 중이거나 공개된 정책 문서는 잠겨 있어 수정할 수 없습니다.');
      return;
    }
    setMessage('');
    try {
      const savedLegal = await (await getShopApi()).legalDocuments.saveAdmin(legal);
      setLegalDraft({ documentId, value: savedLegal });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin', 'legal-documents'] }),
        queryClient.invalidateQueries({ queryKey: ['legal-document', documentId] }),
        queryClient.invalidateQueries({ queryKey: ['admin', 'legal-document-versions'] }),
      ]);
      setMessage('정책 문서를 서버 API에 저장했습니다.');
    } catch (error) {
      if (
        error instanceof Error &&
        'serverCode' in error &&
        error.serverCode === 'LEGAL_DOCUMENT_LOCKED'
      ) {
        setMessage('시행 중이거나 공개된 정책 문서는 잠겨 있어 수정할 수 없습니다.');
        return;
      }
      setMessage(getAdminMutationErrorMessage(error, '정책 문서', '저장'));
    }
  };

  const companyFields: { key: keyof CompanyInfo; label: string; type?: string }[] = [
    { key: 'companyName', label: '상호' },
    { key: 'representative', label: '대표자' },
    { key: 'businessRegistrationNumber', label: '사업자등록번호' },
    { key: 'mailOrderSalesNumber', label: '통신판매업 신고번호' },
    { key: 'address', label: '사업장 주소' },
    { key: 'email', label: '대표 이메일', type: 'email' },
    { key: 'privacyOfficer', label: '개인정보 보호책임자' },
    { key: 'customerCenterPhone', label: '고객센터 표시 번호' },
    { key: 'customerCenterTel', label: '전화 링크 번호' },
    { key: 'customerCenterHours', label: '고객센터 운영 시간' },
  ];

  return (
    <section aria-label="회사 및 정책 관리">
      <AdminPageHeader
        title="회사·정책 정보"
        description="회사 연락처와 Web에 공개할 약관·정책 문서를 관리합니다."
      />
      <AdminNotice tone="warning" className="mb-16">
        정책 본문은 일반 텍스트로 표시하며 HTML로 해석하지 않습니다. 게시 전 법률 검토를 별도로
        진행해 주세요.
      </AdminNotice>
      {message ? (
        <p role="status" className="mb-16 text-body-s text-info">
          {message}
        </p>
      ) : null}
      <div className="grid items-start gap-16 xl:grid-cols-[240px_minmax(0,1fr)]">
        <form
          onSubmit={(event) => void saveCompany(event)}
          aria-busy={isSavingCompany}
          className="rounded-12 border border-line bg-bg p-20 xl:col-span-2"
        >
          <h2 className="text-h3">회사·고객센터 정보</h2>
          <div className="mt-16 grid gap-12 md:grid-cols-2">
            {companyFields.map(({ key, label, type }) => (
              <label key={key} className="grid gap-6 text-label-s">
                {label}
                <input
                  type={type ?? 'text'}
                  value={String(companyValue[key] ?? '')}
                  disabled={isSavingCompany}
                  onChange={(event) => setCompany({ ...companyValue, [key]: event.target.value })}
                  className="h-40 rounded-8 border border-line-control bg-bg px-12 text-body-s"
                />
              </label>
            ))}
          </div>
          <Button type="submit" className="mt-16" disabled={isSavingCompany}>
            {isSavingCompany ? '저장 중…' : '회사 정보 저장'}
          </Button>
        </form>
        <AdminCompanyIntroEditor />
        <aside className="rounded-12 border border-line bg-bg p-16" aria-label="정책 문서 목록">
          <h2 className="text-label-m">문서 목록</h2>
          <nav className="mt-12 grid gap-4">
            {DOCUMENT_OPTIONS.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-pressed={documentId === item.id}
                onClick={() => setDocumentId(item.id)}
                className={`rounded-8 px-12 py-10 text-left text-body-s ${documentId === item.id ? 'bg-surface text-text-1' : 'text-text-2 hover:bg-surface'}`}
              >
                {item.title}
              </button>
            ))}
          </nav>
        </aside>
        <form
          onSubmit={(event) => void saveLegal(event)}
          className="rounded-12 border border-line bg-bg p-20"
        >
          <div className="flex flex-wrap items-start justify-between gap-12">
            <div>
              <h2 className="text-h3">{option?.title}</h2>
              <p className="mt-4 text-caption text-text-3">{option?.route}</p>
            </div>
            <span className={getPublishBadgeClassName(legal.isPublished)}>
              {legal.isPublished ? '공개 중' : '비공개'}
            </span>
          </div>
          {isLegalLocked ? (
            <AdminNotice tone="warning" className="mt-12">
              이 문서는 시행 중이거나 공개된 버전이라 잠겨 있습니다. 버전 이력에서 새 버전을
              등록하는 흐름은 아직 연결되지 않았습니다.
            </AdminNotice>
          ) : null}
          <div className="mt-16 grid gap-12 md:grid-cols-2">
            <label className="grid gap-6 text-label-s">
              문서 제목
              <input
                value={legal.title}
                disabled={isLegalLocked}
                onChange={(event) => updateLegal({ ...legal, title: event.target.value })}
                required
                maxLength={200}
                className="h-40 rounded-8 border border-line-control bg-bg px-12 text-body-s"
              />
            </label>
            <label className="grid gap-6 text-label-s">
              버전
              <input
                value={legal.version}
                disabled={isLegalLocked}
                onChange={(event) => updateLegal({ ...legal, version: event.target.value })}
                required
                maxLength={30}
                placeholder="예: 1.0"
                className="h-40 rounded-8 border border-line-control bg-bg px-12 text-body-s"
              />
            </label>
            <label className="grid gap-6 text-label-s">
              시행일
              <input
                type="date"
                value={legal.effectiveAt.slice(0, 10)}
                disabled={isLegalLocked}
                onChange={(event) => updateLegal({ ...legal, effectiveAt: event.target.value })}
                required
                className="h-40 rounded-8 border border-line-control bg-bg px-12 text-body-s"
              />
            </label>
          </div>
          <label className="mt-12 grid gap-6 text-label-s">
            문서 본문
            <textarea
              value={legal.body}
              disabled={isLegalLocked}
              onChange={(event) => updateLegal({ ...legal, body: event.target.value })}
              required
              maxLength={100000}
              className="min-h-240 rounded-8 border border-line-control p-12 text-body-s"
            />
          </label>
          <label className="mt-12 flex items-center gap-8 text-body-s">
            <input
              type="checkbox"
              checked={legal.isPublished}
              disabled={isLegalLocked}
              onChange={(event) => updateLegal({ ...legal, isPublished: event.target.checked })}
            />
            Web에 공개
          </label>
          <Button type="submit" className="mt-16" disabled={isLegalLocked}>
            정책 문서 저장
          </Button>
        </form>
        <section aria-labelledby="legal-version-history-title" className="xl:col-span-2">
          <h2 id="legal-version-history-title" className="text-h3">
            {`${option?.title ?? ''} 버전 이력`}
          </h2>
          <p className="mt-4 text-caption text-text-3">
            버전 이력은 읽기 전용입니다. 여기서 버전을 만들거나 고치지 않습니다.
          </p>
          <div className="mt-12">
            {/* AdminLoading·AdminError는 자체 테두리를 가지므로 한 겹만 남기려고 래퍼로 감싸지 않습니다. 목록과 빈 상태만 테두리 래퍼를 씁니다. */}
            {versionsQuery.isPending ? (
              <AdminLoading label="버전 이력을 불러오고 있습니다." />
            ) : versionsQuery.isError ? (
              <AdminError
                title="버전 이력을 불러오지 못했습니다"
                onRetry={() => void versionsQuery.refetch()}
              />
            ) : versionsQuery.data.length ? (
              <div className={cx(adminPanelClassName, 'overflow-x-auto')}>
                <table
                  aria-label={`${option?.title ?? ''} 버전 목록`}
                  className="w-full text-left text-body-s"
                >
                  <thead>
                    <tr className="border-b border-line text-text-3">
                      <th scope="col" className="p-12">
                        버전
                      </th>
                      <th scope="col" className="p-12">
                        제목
                      </th>
                      <th scope="col" className="p-12">
                        시행일
                      </th>
                      <th scope="col" className="p-12">
                        공개 여부
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {versionsQuery.data.map((version) => (
                      <tr key={version.id} className="border-b border-line">
                        <td className="p-12">{version.version}</td>
                        <td className="p-12">{version.title}</td>
                        <td className="p-12">{formatAdminDate(version.effectiveAt)}</td>
                        <td className="p-12">
                          <span className={getPublishBadgeClassName(version.isPublished)}>
                            {version.isPublished ? '공개' : '비공개'}
                          </span>
                          {version.locked ? (
                            <small className="block pt-4 text-caption text-text-3">수정 잠김</small>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className={adminPanelClassName}>
                <AdminEmpty
                  title="등록된 버전이 없습니다"
                  description="이 문서 종류의 버전이 생성되면 여기에 표시됩니다."
                />
              </div>
            )}
          </div>
        </section>
      </div>
    </section>
  );
}
