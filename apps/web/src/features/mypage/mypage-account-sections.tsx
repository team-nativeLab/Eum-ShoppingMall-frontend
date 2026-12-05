'use client';
import type { Address } from '@eum/api/types';
import { Badge } from '@eum/ui/components/Badge';
import { Button } from '@eum/ui/components/Button';
import { Checkbox } from '@eum/ui/components/Checkbox';
import { EmptyState } from '@eum/ui/components/EmptyState';
import { Modal } from '@eum/ui/components/Modal';
import { NoticeInline } from '@eum/ui/components/NoticeInline';
import { TextField } from '@eum/ui/components/TextField';
import { LockKeyhole, MapPin, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { getShopApi } from '@/lib/shop-api';
import { type MyPageData } from './mypage-data';
import { DividerTitle, NoticeResult, type LocalNotice } from './mypage-ui';
import { PasswordChangeDemoModal } from './password-change-demo-modal';
import { getMemberAuth } from '@/lib/member-auth';
import { SocialAccountsSection } from './social-accounts-section';

export function ProfileView({
  member,
  editable = false,
}: {
  member: NonNullable<MyPageData['member']>;
  editable?: boolean;
}) {
  const router = useRouter();
  const [name, setName] = useState(member.name);
  const [marketingAgreed, setMarketingAgreed] = useState(member.marketingAgreed ?? false);
  const [isConsentSaving, setIsConsentSaving] = useState(false);
  const [isProfileSaving, setIsProfileSaving] = useState(false);
  const [isPasswordModalOpen, setIsPasswordModalOpen] = useState(false);
  const [notice, setNotice] = useState<LocalNotice>(null);
  if (!editable)
    return (
      <div className="space-y-24">
        <div className="mx-auto max-w-480 rounded-12 border border-line p-20 lg:p-40">
          <div className="mx-auto flex size-48 items-center justify-center rounded-capsule bg-surface">
            <LockKeyhole size={24} aria-hidden="true" />
          </div>
          <h2 className="mt-12 text-center text-h3">프로필 수정 기능 준비 중</h2>
          <p className="mt-8 text-center text-body-s text-text-2">
            프로필 수정을 위한 서버 본인 확인 기능이 아직 연결되지 않았습니다.
          </p>
          <Button className="mt-24" isFullWidth disabled>
            프로필 수정
          </Button>
        </div>
        <SocialAccountsSection key={member.id} memberId={member.id} />
      </div>
    );
  return (
    <div className="space-y-24">
      <section>
        <DividerTitle>기본 정보</DividerTitle>
        <ProfileRow label="이메일">
          <TextField label="이메일" isLabelHidden type="email" value={member.email} disabled />
        </ProfileRow>
        {member.joinedAt ? (
          <ProfileRow label="가입일">
            <p className="py-10 text-body-s">
              {new Intl.DateTimeFormat('ko-KR').format(new Date(member.joinedAt))}
            </p>
          </ProfileRow>
        ) : null}
        <ProfileRow label="이름">
          <TextField
            label="이름"
            isLabelHidden
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </ProfileRow>
        <ProfileRow label="비밀번호">
          <Button variant="secondary" onClick={() => setIsPasswordModalOpen(true)}>
            비밀번호 변경
          </Button>
        </ProfileRow>
      </section>
      <section>
        <DividerTitle>수신 동의</DividerTitle>
        <div className="flex flex-wrap items-center gap-16 border-b border-line py-14">
          <span className="w-112 shrink-0 text-label-s">마케팅 정보</span>
          <Checkbox
            checked={marketingAgreed}
            disabled={isConsentSaving}
            onChange={async (event) => {
              const agreed = event.target.checked;
              if (agreed === marketingAgreed) return;
              setIsConsentSaving(true);
              try {
                const auth = await getMemberAuth();
                if (!auth.updateMarketingConsent)
                  throw new Error('마케팅 동의 API를 사용할 수 없습니다.');
                const result = await auth.updateMarketingConsent(agreed);
                setMarketingAgreed(result.agreed);
                setNotice({
                  tone: 'info',
                  message: `마케팅 수신 동의가 ${result.agreed ? '설정' : '철회'}되었습니다. (${new Intl.DateTimeFormat('ko-KR').format(new Date(result.changedAt))})`,
                });
              } catch {
                setNotice({
                  tone: 'warning',
                  message: '마케팅 동의 상태를 변경하지 못했습니다. 다시 시도해 주세요.',
                });
              } finally {
                setIsConsentSaving(false);
              }
            }}
          >
            마케팅 정보 수신 동의
          </Checkbox>
        </div>
        <p className="mt-4 text-caption text-text-3">
          주문·배송 알림은 수신 동의와 관계없이 발송됩니다.
        </p>
      </section>
      <div className="flex flex-wrap justify-center gap-8">
        <Button variant="secondary" size="l" onClick={() => router.push('/mypage/profile')}>
          취소
        </Button>
        <Button
          size="l"
          disabled={isProfileSaving}
          onClick={() =>
            void (async () => {
              setIsProfileSaving(true);
              try {
                const updateProfile = (await getShopApi()).members.updateCurrentProfile;
                if (!updateProfile) throw new Error('회원 정보 변경 API를 사용할 수 없습니다.');
                await updateProfile({ name: name.trim() });
                setNotice({ tone: 'info', message: '회원 정보를 서버에 저장했습니다.' });
              } catch {
                setNotice({
                  tone: 'warning',
                  message: '회원 정보를 저장하지 못했습니다. 다시 시도해 주세요.',
                });
              } finally {
                setIsProfileSaving(false);
              }
            })()
          }
        >
          {isProfileSaving ? '저장 중…' : '저장'}
        </Button>
      </div>
      <div className="flex justify-end">
        <Button variant="ghost" size="s" onClick={() => router.push('/mypage/withdrawal')}>
          회원 탈퇴
        </Button>
      </div>
      <NoticeResult notice={notice} />
      <PasswordChangeDemoModal
        isOpen={isPasswordModalOpen}
        onClose={() => setIsPasswordModalOpen(false)}
      />
    </div>
  );
}

function ProfileRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-8 border-b border-line-strong py-20 sm:grid-cols-[120px_minmax(0,1fr)] sm:items-center lg:grid-cols-[150px_minmax(0,1fr)]">
      <h3 className="text-label-m">{label}</h3>
      <div className="max-w-420 min-w-0">{children}</div>
    </div>
  );
}

interface LocalAddress extends Address {
  deliveryNote: string;
}

interface AddressFormState {
  label: string;
  recipientName: string;
  phone: string;
  postalCode: string;
  address1: string;
  address2: string;
  deliveryNote: string;
  isDefault: boolean;
}

const EMPTY_ADDRESS_FORM: AddressFormState = {
  label: '',
  recipientName: '',
  phone: '',
  postalCode: '',
  address1: '',
  address2: '',
  deliveryNote: '',
  isDefault: false,
};

export function AddressesView({
  addresses: initialAddresses,
  addAddressActionRef,
}: {
  addresses: Address[];
  addAddressActionRef: { current: (() => void) | null };
}) {
  const [addresses, setAddresses] = useState<LocalAddress[]>(() =>
    initialAddresses.map((address) => ({ ...address, deliveryNote: '' })),
  );
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingAddressId, setEditingAddressId] = useState<string | null>(null);
  const [form, setForm] = useState<AddressFormState>(EMPTY_ADDRESS_FORM);
  const [pendingDelete, setPendingDelete] = useState<LocalAddress | null>(null);
  const [notice, setNotice] = useState<LocalNotice>(null);
  const [isSaving, setIsSaving] = useState(false);
  const openNew = useCallback(() => {
    if (addresses.length >= 7) {
      setNotice({ tone: 'warning', message: '배송지는 최대 7개까지 등록할 수 있습니다.' });
      return;
    }
    setEditingAddressId(null);
    setForm(EMPTY_ADDRESS_FORM);
    setIsModalOpen(true);
  }, [addresses.length]);
  useEffect(() => {
    addAddressActionRef.current = openNew;
    return () => {
      if (addAddressActionRef.current === openNew) addAddressActionRef.current = null;
    };
  }, [addAddressActionRef, openNew]);
  const openEdit = (address: LocalAddress) => {
    setEditingAddressId(address.id);
    setForm({ ...address, isDefault: address.isDefault });
    setIsModalOpen(true);
  };
  const save = async () => {
    if (
      !form.label.trim() ||
      !form.recipientName.trim() ||
      !form.phone.trim() ||
      !form.postalCode.trim() ||
      !form.address1.trim()
    )
      return;
    const addressInput = {
      label: form.label.trim(),
      recipientName: form.recipientName.trim(),
      phone: form.phone.trim(),
      postalCode: form.postalCode.trim(),
      address1: form.address1.trim(),
      address2: form.address2.trim(),
      isDefault: form.isDefault || addresses.length === 0,
    };
    setIsSaving(true);
    try {
      const addressApi = (await getShopApi()).addresses;
      const savedAddress = editingAddressId
        ? await addressApi.update?.(editingAddressId, addressInput)
        : await addressApi.create?.(addressInput);
      if (!savedAddress) throw new Error('배송지 API를 사용할 수 없습니다.');
      const saved: LocalAddress = { ...savedAddress, deliveryNote: '' };
      setAddresses((previous) => {
        const normalized = saved.isDefault
          ? previous.map((address) => ({ ...address, isDefault: false }))
          : previous;
        return editingAddressId
          ? normalized.map((address) => (address.id === editingAddressId ? saved : address))
          : [...normalized, saved];
      });
      setNotice({ tone: 'info', message: '배송지 정보를 서버에 저장했습니다.' });
      setIsModalOpen(false);
    } catch {
      setNotice({
        tone: 'warning',
        message: '배송지 정보를 저장하지 못했습니다. 다시 시도해 주세요.',
      });
    } finally {
      setIsSaving(false);
    }
  };
  const remove = async () => {
    if (!pendingDelete || pendingDelete.isDefault) return;
    setIsSaving(true);
    try {
      const deleteAddress = (await getShopApi()).addresses.delete;
      if (!deleteAddress) throw new Error('배송지 삭제 API를 사용할 수 없습니다.');
      await deleteAddress(pendingDelete.id);
      setAddresses((previous) => previous.filter((address) => address.id !== pendingDelete.id));
      setPendingDelete(null);
      setNotice({ tone: 'info', message: '배송지를 서버에서 삭제했습니다.' });
    } catch {
      setNotice({
        tone: 'warning',
        message: '배송지를 삭제하지 못했습니다. 다시 시도해 주세요.',
      });
    } finally {
      setIsSaving(false);
    }
  };
  const updateForm = (key: keyof AddressFormState, value: string | boolean) =>
    setForm((previous) => ({ ...previous, [key]: value }));
  const isFormReady = Boolean(
    form.label.trim() &&
    form.recipientName.trim() &&
    form.phone.trim() &&
    form.postalCode.trim() &&
    form.address1.trim(),
  );
  return (
    <div>
      {!addresses.length ? (
        <EmptyState
          icon={MapPin}
          title="등록된 배송지가 없습니다."
          description="배송지를 추가하면 주문 시 빠르게 선택할 수 있습니다."
        />
      ) : (
        <>
          <div className="hidden grid-cols-[minmax(120px,0.8fr)_minmax(120px,0.8fr)_minmax(220px,2fr)_minmax(120px,1fr)_112px] gap-12 border-y border-line bg-surface px-16 py-12 text-label-s text-text-2 lg:grid">
            <span>배송지명</span>
            <span>받는 분</span>
            <span>주소</span>
            <span>연락처</span>
            <span className="text-center">관리</span>
          </div>
          <ul className="divide-y divide-line">
            {addresses.map((address) => (
                <li
                  key={address.id}
                  className="grid gap-10 py-16 lg:grid-cols-[minmax(120px,0.8fr)_minmax(120px,0.8fr)_minmax(220px,2fr)_minmax(120px,1fr)_112px] lg:items-center lg:px-16"
                >
                  <div className="flex flex-wrap items-center gap-8">
                    <span className="text-label-m">{address.label}</span>
                    {address.isDefault ? <Badge tone="dark">기본 배송지</Badge> : null}
                  </div>
                  <p className="text-body-s">{address.recipientName}</p>
                  <p className="text-body-s">
                    {address.postalCode} {address.address1} {address.address2}
                  </p>
                  <p className="text-body-s">{address.phone}</p>
                  <div className="flex flex-wrap gap-8 lg:justify-center">
                    <Button size="s" variant="secondary" onClick={() => openEdit(address)}>
                      수정
                    </Button>
                    {!address.isDefault ? (
                      <Button
                        size="s"
                        variant="secondary"
                        disabled={isSaving}
                        onClick={() => setPendingDelete(address)}
                      >
                        삭제
                      </Button>
                    ) : null}
                  </div>
                </li>
              ))}
          </ul>
        </>
      )}
      <p className="mt-12 text-caption text-text-3">
        배송 요청사항은 서버 주소록 필드에 없어 저장하지 않습니다. 기본 배송지는 삭제할 수 없습니다.
      </p>
      {addresses.length >= 7 ? (
        <NoticeInline className="mt-8" tone="warning">
          새 배송지를 등록하려면 기존 배송지를 삭제해 주세요.
        </NoticeInline>
      ) : null}
      <NoticeResult notice={notice} />
      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={editingAddressId ? '배송지 수정' : '배송지 추가'}
        className="relative max-w-640"
        actions={
          <>
            <Button variant="secondary" onClick={() => setIsModalOpen(false)} disabled={isSaving}>
              취소
            </Button>
            <Button onClick={() => void save()} disabled={!isFormReady || isSaving}>
              {isSaving ? '저장 중…' : '저장'}
            </Button>
          </>
        }
      >
        <button
          type="button"
          aria-label="배송지 모달 닫기"
          onClick={() => setIsModalOpen(false)}
          className="absolute top-20 right-20 rounded-4 p-4 text-text-2 focus-ring hover:text-text-1"
        >
          <X size={20} aria-hidden="true" />
        </button>
        <div className="mt-20 grid gap-12 sm:grid-cols-2">
          <TextField
            label="배송지명"
            name="label"
            value={form.label}
            placeholder="예: 본사, 현장"
            onChange={(event) => updateForm('label', event.target.value)}
          />
          <TextField
            label="받는 분"
            name="recipientName"
            value={form.recipientName}
            onChange={(event) => updateForm('recipientName', event.target.value)}
          />
          <TextField
            label="휴대폰 번호"
            name="phone"
            value={form.phone}
            onChange={(event) => updateForm('phone', event.target.value)}
            className="sm:col-span-2"
          />
          <div className="flex items-end gap-8 sm:col-span-2">
            <TextField
              label="우편번호"
              name="postalCode"
              value={form.postalCode}
              onChange={(event) => updateForm('postalCode', event.target.value)}
            />
            <Button
              variant="secondary"
              className="shrink-0"
              onClick={() =>
                setNotice({
                  tone: 'info',
                  message: '주소 검색은 연결되어 있지 않습니다. 주소를 직접 입력해 주세요.',
                })
              }
            >
              주소 검색
            </Button>
          </div>
          <TextField
            label="주소"
            name="address1"
            value={form.address1}
            onChange={(event) => updateForm('address1', event.target.value)}
            className="sm:col-span-2"
          />
          <TextField
            label="상세 주소"
            name="address2"
            value={form.address2}
            onChange={(event) => updateForm('address2', event.target.value)}
            className="sm:col-span-2"
          />
          <Checkbox
            checked={form.isDefault}
            onChange={(event) => updateForm('isDefault', event.target.checked)}
            className="sm:col-span-2"
          >
            기본 배송지로 설정
          </Checkbox>
        </div>
      </Modal>
      <Modal
        isOpen={pendingDelete !== null}
        onClose={() => setPendingDelete(null)}
        title="배송지를 삭제하시겠습니까?"
        tone="danger"
        actions={
          <>
            <Button variant="secondary" onClick={() => setPendingDelete(null)} disabled={isSaving}>
              취소
            </Button>
            <Button variant="danger" onClick={() => void remove()} disabled={isSaving}>
              {isSaving ? '삭제 중…' : '삭제'}
            </Button>
          </>
        }
      >
        {pendingDelete ? (
          <p className="mt-12 text-body-s text-text-2">
            {pendingDelete.label} · {pendingDelete.address1}
          </p>
        ) : null}
      </Modal>
    </div>
  );
}
