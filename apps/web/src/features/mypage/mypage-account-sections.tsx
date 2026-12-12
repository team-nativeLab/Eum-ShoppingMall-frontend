'use client';
import type { Address } from '@eum/api/types';
import { Badge } from '@eum/ui/components/Badge';
import { Button } from '@eum/ui/components/Button';
import { Checkbox } from '@eum/ui/components/Checkbox';
import { EmptyState } from '@eum/ui/components/EmptyState';
import { Modal } from '@eum/ui/components/Modal';
import { NoticeInline } from '@eum/ui/components/NoticeInline';
import { TextField } from '@eum/ui/components/TextField';
import { MapPin, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import { useMemberSession } from '@/features/auth/member-session';
import { getShopApi } from '@/lib/shop-api';
import { type MyPageData } from './mypage-data';
import { DividerTitle, NoticeResult, type LocalNotice } from './mypage-ui';
import { PasswordChangeDemoModal } from './password-change-demo-modal';
import { getMemberAuth } from '@/lib/member-auth';
import { SocialAccountsSection } from './social-accounts-section';
import {
  ADDRESS_LABEL_MAX_LENGTH,
  ADDRESS_LINE_MAX_LENGTH,
  ADDRESS_PHONE_MAX_LENGTH,
  ADDRESS_POSTAL_CODE_LENGTH,
  ADDRESS_RECIPIENT_MAX_LENGTH,
  formatAddressPhoneNumber,
  getAddressSaveErrorMessage,
  validateAddressForm,
  type AddressFormErrors,
} from './address-form-validation';

/** 회원 이름 최대 길이. 서버 계약(50자 이하, 공백만 입력 불가)과 같습니다. */
const PROFILE_NAME_MAX_LENGTH = 50;

/** 이름 입력값을 검사해 화면에 보일 오류 문구를 돌려줍니다. 통과하면 빈 문자열입니다. */
function getProfileNameError(value: string): string {
  const trimmedName = value.trim();
  if (!trimmedName) return '이름을 입력해 주세요.';
  if (trimmedName.length > PROFILE_NAME_MAX_LENGTH) {
    return `이름은 ${PROFILE_NAME_MAX_LENGTH}자 이하로 입력해 주세요.`;
  }
  return '';
}

/**
 * 내 정보 화면이자 편집 폼입니다(/mypage/profile, /mypage/profile/edit 공용).
 * 이름만 서버(PATCH /api/v1/me)에 저장하고, 수신 동의·비밀번호·소셜 계정은 기존 기능을 그대로 씁니다.
 */
export function ProfileView({ member }: { member: NonNullable<MyPageData['member']> }) {
  const router = useRouter();
  const { refreshMember } = useMemberSession();
  const [name, setName] = useState(member.name);
  // 마지막으로 서버에 저장된 이름. 취소는 이 값으로 되돌립니다.
  const [savedName, setSavedName] = useState(member.name);
  const [nameError, setNameError] = useState('');
  const [marketingAgreed, setMarketingAgreed] = useState(member.marketingAgreed ?? false);
  const [isConsentSaving, setIsConsentSaving] = useState(false);
  const [isProfileSaving, setIsProfileSaving] = useState(false);
  const [isPasswordModalOpen, setIsPasswordModalOpen] = useState(false);
  const [notice, setNotice] = useState<LocalNotice>(null);
  const [consentNotice, setConsentNotice] = useState<LocalNotice>(null);

  async function handleProfileSave() {
    const validationError = getProfileNameError(name);
    setNameError(validationError);
    if (validationError) return;
    setIsProfileSaving(true);
    try {
      const updateProfile = (await getShopApi()).members.updateCurrentProfile;
      if (!updateProfile) throw new Error('회원 정보 변경 API를 사용할 수 없습니다.');
      await updateProfile({ name: name.trim() });
      setSavedName(name.trim());
      setNotice({ tone: 'info', message: '회원 정보를 서버에 저장했습니다.' });
    } catch {
      setNotice({
        tone: 'warning',
        message: '회원 정보를 저장하지 못했습니다. 다시 시도해 주세요.',
      });
      return;
    } finally {
      setIsProfileSaving(false);
    }
    // 저장은 끝났으므로 상단 회원 표시 등 세션 값도 새로 받습니다. 갱신 실패는 저장 결과를 바꾸지 않습니다.
    try {
      await refreshMember();
    } catch {
      // 다음 화면 진입 때 세션을 다시 받으므로 여기서는 무시합니다.
    }
  }

  return (
    <div className="max-w-960 space-y-24">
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
            showRequiredIndicator
            value={name}
            errorMessage={nameError || undefined}
            onChange={(event) => {
              setName(event.target.value);
              setNameError('');
            }}
          />
        </ProfileRow>
        <ProfileRow label="비밀번호">
          <Button variant="secondary" onClick={() => setIsPasswordModalOpen(true)}>
            비밀번호 변경
          </Button>
        </ProfileRow>
      </section>
      <div className="space-y-8">
        <p className="text-center text-body-s text-text-2">
          저장 버튼은 이름 변경 사항에만 적용됩니다.
        </p>
        <div className="flex flex-wrap justify-center gap-8">
          <Button
            variant="secondary"
            size="l"
            onClick={() => {
              // 취소는 저장하지 않은 입력과 오류를 마지막 저장값으로 되돌립니다.
              setName(savedName);
              setNameError('');
            }}
          >
            취소
          </Button>
          <Button size="l" disabled={isProfileSaving} onClick={() => void handleProfileSave()}>
            {isProfileSaving ? '저장 중…' : '저장'}
          </Button>
        </div>
        <NoticeResult notice={notice} />
      </div>
      <section>
        <DividerTitle>수신 동의</DividerTitle>
        <div className="flex flex-wrap items-center gap-16 border-b border-line py-14">
          <span className="shrink-0 text-body-s-medium">마케팅 정보</span>
          <Checkbox
            checked={marketingAgreed}
            disabled={isConsentSaving}
            onChange={async (event) => {
              const agreed = event.target.checked;
              if (agreed === marketingAgreed) return;
              setConsentNotice(null);
              setIsConsentSaving(true);
              try {
                const auth = await getMemberAuth();
                if (!auth.updateMarketingConsent)
                  throw new Error('마케팅 동의 API를 사용할 수 없습니다.');
                const result = await auth.updateMarketingConsent(agreed);
                setMarketingAgreed(result.agreed);
                setConsentNotice({
                  tone: 'info',
                  message: `마케팅 수신 동의가 ${result.agreed ? '설정' : '철회'}되었습니다. (${new Intl.DateTimeFormat('ko-KR').format(new Date(result.changedAt))})`,
                });
              } catch {
                setConsentNotice({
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
        <p className="mt-8 text-body-s text-text-2">
          수신 동의 설정은 변경 즉시 반영됩니다. 주문·배송 알림은 수신 동의와 관계없이 발송됩니다.
        </p>
      </section>
      <NoticeResult notice={consentNotice} />
      <SocialAccountsSection key={member.id} memberId={member.id} />
      <section className="rounded-8 border border-danger-tint bg-danger-tint p-16 sm:p-20">
        <DividerTitle>계정 관리</DividerTitle>
        <div className="flex flex-col gap-12 border-t border-danger-tint pt-16 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <h3 className="text-label-m text-text-1">회원 탈퇴</h3>
            <p className="mt-4 text-body-s text-text-2">
              탈퇴 안내와 유의사항을 확인할 수 있습니다.
            </p>
          </div>
          <Button
            variant="ghost"
            size="s"
            className="self-start text-danger sm:self-auto"
            onClick={() => router.push('/mypage/withdrawal')}
          >
            회원 탈퇴
          </Button>
        </div>
      </section>
      <PasswordChangeDemoModal
        isOpen={isPasswordModalOpen}
        onClose={() => setIsPasswordModalOpen(false)}
      />
    </div>
  );
}

function ProfileRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid min-w-0 gap-8 border-b border-line-strong py-20 sm:grid-cols-[128px_minmax(0,1fr)] sm:items-center lg:grid-cols-[160px_minmax(0,1fr)]">
      <h3 className="text-label-m">{label}</h3>
      <div className="w-full min-w-0">{children}</div>
    </div>
  );
}

interface LocalAddress extends Address {
  deliveryNote: string;
}

interface KakaoPostcodeResult {
  zonecode: string;
  userSelectedType: 'R' | 'J';
  roadAddress: string;
  jibunAddress: string;
}

interface KakaoPostcodeWidgetOptions {
  oncomplete: (result: KakaoPostcodeResult) => void;
  onclose: () => void;
  width: string;
  height: string;
  maxSuggestItems: number;
}

interface KakaoPostcodeWidgetInstance {
  embed(container: HTMLElement): void;
}

interface KakaoPostcodeWidgetConstructor {
  new (options: KakaoPostcodeWidgetOptions): KakaoPostcodeWidgetInstance;
}

declare global {
  interface Window {
    kakao?: { Postcode?: KakaoPostcodeWidgetConstructor };
  }
}

const KAKAO_POSTCODE_SCRIPT_URL =
  'https://t1.kakaocdn.net/mapjsapi/bundle/postcode/prod/postcode.v2.js';
let kakaoPostcodeScriptPromise: Promise<void> | null = null;

function loadKakaoPostcodeScript(): Promise<void> {
  if (window.kakao?.Postcode) return Promise.resolve();
  if (kakaoPostcodeScriptPromise) return kakaoPostcodeScriptPromise;

  const scriptPromise = new Promise<void>((resolve, reject) => {
    const existingScript = document.querySelector<HTMLScriptElement>(
      'script[data-kakao-postcode="true"]',
    );
    const scriptElement = existingScript ?? document.createElement('script');
    const handleLoad = () => {
      if (window.kakao?.Postcode) resolve();
      else reject(new Error('Kakao Postcode API is unavailable.'));
    };
    const handleError = () => {
      scriptElement.remove();
      reject(new Error('Kakao Postcode API failed to load.'));
    };

    scriptElement.addEventListener('load', handleLoad, { once: true });
    scriptElement.addEventListener('error', handleError, { once: true });
    if (!existingScript) {
      scriptElement.src = KAKAO_POSTCODE_SCRIPT_URL;
      scriptElement.async = true;
      scriptElement.dataset.kakaoPostcode = 'true';
      scriptElement.referrerPolicy = 'no-referrer';
      document.head.append(scriptElement);
    }
  }).catch((error: unknown) => {
    kakaoPostcodeScriptPromise = null;
    throw error;
  });
  kakaoPostcodeScriptPromise = scriptPromise;

  return scriptPromise;
}

function KakaoPostcodeSearch({
  onSelect,
  onClose,
}: {
  onSelect: (address: { postalCode: string; address1: string }) => void;
  onClose: () => void;
}) {
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [retryCount, setRetryCount] = useState(0);
  const [selectionError, setSelectionError] = useState(false);
  const postcodeContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let isMounted = true;
    void loadKakaoPostcodeScript()
      .then(() => {
        if (isMounted) setLoadState('ready');
      })
      .catch(() => {
        if (isMounted) setLoadState('error');
      });
    return () => {
      isMounted = false;
    };
  }, [retryCount]);

  useEffect(() => {
    const postcodeContainer = postcodeContainerRef.current;
    const Postcode = window.kakao?.Postcode;
    if (loadState !== 'ready' || !postcodeContainer || !Postcode) return;

    let isActive = true;
    const postcodeWidget = new Postcode({
      oncomplete: (result) => {
        if (!isActive) return;
        const postalCode = result.zonecode.trim();
        const address1 =
          result.userSelectedType === 'R' ? result.roadAddress.trim() : result.jibunAddress.trim();
        if (!/^\d{5}$/.test(postalCode) || !address1) {
          setSelectionError(true);
          return;
        }
        onSelect({ postalCode, address1 });
      },
      onclose: () => {
        if (isActive) onClose();
      },
      width: '100%',
      height: '100%',
      maxSuggestItems: 5,
    });
    postcodeWidget.embed(postcodeContainer);

    return () => {
      isActive = false;
      postcodeContainer.replaceChildren();
    };
  }, [loadState, onClose, onSelect]);

  return (
    <section aria-label="주소 검색" aria-busy={loadState === 'loading'} className="sm:col-span-2">
      <div className="mb-8 flex items-center justify-between gap-8">
        <p className="text-label-m">주소를 검색해 선택해 주세요.</p>
        <Button size="s" variant="secondary" onClick={onClose}>
          검색 닫기
        </Button>
      </div>
      {loadState === 'loading' ? (
        <p role="status" className="mb-8 text-body-s text-text-3">
          주소 검색을 불러오는 중입니다.
        </p>
      ) : null}
      {loadState === 'error' ? (
        <NoticeInline tone="danger" role="alert" className="mb-8">
          <div className="flex flex-wrap items-center justify-between gap-8">
            <span>주소 검색을 불러오지 못했습니다.</span>
            <Button
              size="s"
              variant="secondary"
              onClick={() => {
                setLoadState('loading');
                setRetryCount((count) => count + 1);
              }}
            >
              다시 시도
            </Button>
          </div>
        </NoticeInline>
      ) : null}
      {selectionError ? (
        <NoticeInline tone="danger" role="alert" className="mb-8">
          선택한 주소 정보를 확인할 수 없습니다. 다시 검색해 주세요.
        </NoticeInline>
      ) : null}
      <div
        ref={postcodeContainerRef}
        className="h-400 w-full overflow-hidden rounded-8 border border-line"
      />
      <p className="mt-8 text-caption text-text-3">Powered by Kakao</p>
    </section>
  );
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
    initialAddresses.map((address) => ({
      ...address,
      phone: formatAddressPhoneNumber(address.phone),
      deliveryNote: '',
    })),
  );
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingAddressId, setEditingAddressId] = useState<string | null>(null);
  const [form, setForm] = useState<AddressFormState>(EMPTY_ADDRESS_FORM);
  const [pendingDelete, setPendingDelete] = useState<LocalAddress | null>(null);
  const [isAddressSearchOpen, setIsAddressSearchOpen] = useState(false);
  const [notice, setNotice] = useState<LocalNotice>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [formErrors, setFormErrors] = useState<AddressFormErrors>({});
  const saveGuardRef = useRef(false);
  const openNew = useCallback(() => {
    if (addresses.length >= 7) {
      setNotice({ tone: 'warning', message: '배송지는 최대 7개까지 등록할 수 있습니다.' });
      return;
    }
    setEditingAddressId(null);
    setForm(EMPTY_ADDRESS_FORM);
    setFormErrors({});
    setIsAddressSearchOpen(false);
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
    setIsAddressSearchOpen(false);
    setForm({
      ...address,
      phone: formatAddressPhoneNumber(address.phone),
      isDefault: address.isDefault,
    });
    setFormErrors({});
    setIsModalOpen(true);
  };
  const save = async () => {
    // 연타로 같은 저장이 두 번 나가지 않도록 state 갱신 전에 재진입을 막습니다.
    if (saveGuardRef.current) return;
    const validationErrors = validateAddressForm(form);
    setFormErrors(validationErrors);
    if (Object.keys(validationErrors).length > 0) return;
    saveGuardRef.current = true;
    const addressInput = {
      label: form.label.trim(),
      recipientName: form.recipientName.trim(),
      phone: formatAddressPhoneNumber(form.phone),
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
      const saved: LocalAddress = {
        ...savedAddress,
        phone: formatAddressPhoneNumber(savedAddress.phone),
        deliveryNote: '',
      };
      setAddresses((previous) => {
        const normalized = saved.isDefault
          ? previous.map((address) => ({ ...address, isDefault: false }))
          : previous;
        return editingAddressId
          ? normalized.map((address) => (address.id === editingAddressId ? saved : address))
          : [...normalized, saved];
      });
      setNotice({ tone: 'info', message: '배송지 정보를 서버에 저장했습니다.' });
      setIsAddressSearchOpen(false);
      setIsModalOpen(false);
    } catch (error) {
      setNotice({ tone: 'warning', message: getAddressSaveErrorMessage(error) });
    } finally {
      saveGuardRef.current = false;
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
  const updateForm = (key: keyof AddressFormState, value: string | boolean) => {
    setForm((previous) => ({ ...previous, [key]: value }));
    // 고친 항목의 이전 오류 문구만 지웁니다. 나머지 항목은 다음 저장 시 다시 검사합니다.
    setFormErrors((previous) => ({ ...previous, [key]: undefined }));
  };
  const closeAddressSearch = useCallback(() => setIsAddressSearchOpen(false), []);
  const closeAddressModal = useCallback(() => {
    setIsAddressSearchOpen(false);
    setIsModalOpen(false);
  }, []);
  const selectAddress = useCallback((selectedAddress: { postalCode: string; address1: string }) => {
    setForm((previous) => {
      const addressChanged =
        previous.postalCode !== selectedAddress.postalCode ||
        previous.address1 !== selectedAddress.address1;
      return {
        ...previous,
        postalCode: selectedAddress.postalCode,
        address1: selectedAddress.address1,
        address2: addressChanged ? '' : previous.address2,
      };
    });
    setFormErrors((previous) => ({ ...previous, postalCode: undefined, address1: undefined }));
    setIsAddressSearchOpen(false);
  }, []);
  const handlePhoneChange = (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const cursor = input.selectionStart ?? input.value.length;
    const digitsBeforeCursor = input.value.slice(0, cursor).replace(/\D/g, '').length;
    const formattedPhone = formatAddressPhoneNumber(input.value);
    updateForm('phone', formattedPhone);
    requestAnimationFrame(() => {
      let nextCursor = 0;
      let digitsSeen = 0;
      while (nextCursor < formattedPhone.length && digitsSeen < digitsBeforeCursor) {
        if (/\d/.test(formattedPhone[nextCursor] ?? '')) digitsSeen += 1;
        nextCursor += 1;
      }
      input.setSelectionRange(nextCursor, nextCursor);
    });
  };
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
        다른 배송지를 수정하면서 &apos;기본 배송지로 설정&apos;을 선택하면 기본 배송지가 바뀌고,
        이전 기본 배송지는 삭제할 수 있습니다.
      </p>
      {addresses.length >= 7 ? (
        <NoticeInline className="mt-8" tone="warning">
          새 배송지를 등록하려면 기존 배송지를 삭제해 주세요.
        </NoticeInline>
      ) : null}
      <NoticeResult notice={notice} />
      <Modal
        isOpen={isModalOpen}
        onClose={closeAddressModal}
        title={editingAddressId ? '배송지 수정' : '배송지 추가'}
        className="relative max-w-640"
        actions={
          <>
            <Button variant="secondary" onClick={closeAddressModal} disabled={isSaving}>
              취소
            </Button>
            {!isAddressSearchOpen ? (
              <Button onClick={() => void save()} disabled={isSaving}>
                {isSaving ? '저장 중…' : '저장'}
              </Button>
            ) : null}
          </>
        }
      >
        <button
          type="button"
          aria-label="배송지 모달 닫기"
          onClick={closeAddressModal}
          className="absolute top-20 right-20 rounded-4 p-4 text-text-2 focus-ring hover:text-text-1"
        >
          <X size={20} aria-hidden="true" />
        </button>
        {isAddressSearchOpen ? (
          <div className="mt-20">
            <KakaoPostcodeSearch onSelect={selectAddress} onClose={closeAddressSearch} />
          </div>
        ) : (
          <div className="mt-20 grid gap-12 sm:grid-cols-2">
            <TextField
              label="배송지명"
              name="label"
              value={form.label}
              placeholder="예: 본사, 현장"
              maxLength={ADDRESS_LABEL_MAX_LENGTH}
              errorMessage={formErrors.label}
              onChange={(event) => updateForm('label', event.target.value)}
            />
            <TextField
              label="받는 분"
              name="recipientName"
              value={form.recipientName}
              maxLength={ADDRESS_RECIPIENT_MAX_LENGTH}
              errorMessage={formErrors.recipientName}
              onChange={(event) => updateForm('recipientName', event.target.value)}
            />
            <TextField
              label="휴대폰 번호"
              name="phone"
              value={form.phone}
              inputMode="tel"
              maxLength={ADDRESS_PHONE_MAX_LENGTH}
              errorMessage={formErrors.phone}
              onChange={handlePhoneChange}
              className="sm:col-span-2"
            />
            <div className="flex min-w-0 flex-col items-stretch gap-8 sm:col-span-2 sm:flex-row sm:items-end">
              <TextField
                label="주소"
                name="address1"
                value={form.address1}
                readOnly
                placeholder="주소 검색으로 선택해 주세요"
                helperText="주소 검색으로 선택되는 정보입니다."
                maxLength={ADDRESS_LINE_MAX_LENGTH}
                errorMessage={formErrors.address1}
                inputClassName="cursor-default bg-surface text-text-2"
                className="min-w-0 flex-1"
              />
              <Button
                variant="secondary"
                className="w-full shrink-0 sm:w-auto"
                onClick={() => setIsAddressSearchOpen(true)}
              >
                주소 검색
              </Button>
            </div>
            <TextField
              label="우편번호"
              name="postalCode"
              value={form.postalCode}
              readOnly
              placeholder="주소 검색 후 자동 입력"
              helperText="주소 검색으로 자동 입력됩니다."
              inputMode="numeric"
              maxLength={ADDRESS_POSTAL_CODE_LENGTH}
              errorMessage={formErrors.postalCode}
              inputClassName="cursor-default bg-surface text-text-2"
            />
            <TextField
              label="상세 주소"
              name="address2"
              value={form.address2}
              maxLength={ADDRESS_LINE_MAX_LENGTH}
              errorMessage={formErrors.address2}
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
        )}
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
