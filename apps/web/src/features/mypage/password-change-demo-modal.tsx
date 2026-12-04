'use client';

import { Button } from '@eum/ui/components/Button';
import { Modal } from '@eum/ui/components/Modal';
import { TextField } from '@eum/ui/components/TextField';
import { ApiError } from '@eum/api/errors';
import { getMemberAuth } from '@/lib/member-auth';
import { useEffect, useRef, useState, type FormEvent } from 'react';

export function PasswordChangeDemoModal({
  isOpen,
  onClose,
  isRealMode,
}: {
  isOpen: boolean;
  onClose: () => void;
  isRealMode: boolean;
}) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [message, setMessage] = useState('');
  const [newPasswordError, setNewPasswordError] = useState('');
  const [currentPasswordError, setCurrentPasswordError] = useState('');
  const [confirmationError, setConfirmationError] = useState('');
  const [requestError, setRequestError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitLock = useRef(false);
  const requestRevision = useRef(0);

  useEffect(
    () => () => {
      requestRevision.current += 1;
    },
    [],
  );

  function closeModal() {
    setCurrentPassword('');
    setNewPassword('');
    setConfirmation('');
    setMessage('');
    setNewPasswordError('');
    setCurrentPasswordError('');
    setConfirmationError('');
    setRequestError('');
    setIsSubmitting(false);
    submitLock.current = false;
    requestRevision.current += 1;
    onClose();
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitLock.current) return;
    const nextNewPasswordError = isRealMode
      ? /^[\x21-\x7e]{8,64}$/.test(newPassword)
        ? ''
        : '새 비밀번호는 공백 없이 영문·숫자·기호로 8~64자 입력해 주세요.'
      : newPassword.length < 8
        ? '새 비밀번호는 8자 이상 입력해 주세요.'
        : '';
    const nextConfirmationError =
      newPassword !== confirmation ? '새 비밀번호와 확인 내용이 일치하지 않습니다.' : '';
    const nextCurrentPasswordError =
      isRealMode && currentPassword.length === 0 ? '현재 비밀번호를 입력해 주세요.' : '';
    setNewPasswordError(nextNewPasswordError);
    setCurrentPasswordError(nextCurrentPasswordError);
    setConfirmationError(nextConfirmationError);
    setRequestError('');
    if (nextNewPasswordError || nextConfirmationError || nextCurrentPasswordError) return;

    if (isRealMode) {
      submitLock.current = true;
      setIsSubmitting(true);
      const activeRequest = ++requestRevision.current;
      try {
        const auth = await getMemberAuth();
        if (!auth.changePassword) throw new Error('비밀번호 변경 API를 사용할 수 없습니다.');
        await auth.changePassword({ currentPassword, newPassword });
        if (activeRequest !== requestRevision.current) return;
        setCurrentPassword('');
        setNewPassword('');
        setConfirmation('');
        setMessage('비밀번호를 변경했습니다.');
      } catch (error: unknown) {
        if (activeRequest !== requestRevision.current) return;
        setRequestError(
          error instanceof ApiError && error.serverCode === 'CAPTCHA_REQUIRED'
            ? '추가 자동화 방지 확인이 필요합니다. 현재 화면에서는 확인을 진행할 수 없습니다.'
            : '비밀번호를 변경하지 못했습니다. 현재 비밀번호와 새 비밀번호를 확인해 주세요.',
        );
      } finally {
        if (activeRequest === requestRevision.current) {
          submitLock.current = false;
          setIsSubmitting(false);
        }
      }
      return;
    }

    setNewPassword('');
    setConfirmation('');
    setMessage('데모 입력을 확인했습니다. 실제 인증이나 비밀번호 변경은 진행되지 않았습니다.');
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={closeModal}
      title="비밀번호 변경"
      description={
        isRealMode
          ? '현재 비밀번호를 확인한 뒤 새 비밀번호로 변경합니다.'
          : '데모 화면입니다. 입력한 비밀번호는 저장하지 않으며 실제 변경은 진행되지 않습니다.'
      }
      actions={
        message ? (
          <Button onClick={closeModal}>확인</Button>
        ) : (
          <Button type="submit" form="password-change-demo-form" disabled={isSubmitting}>
            {isSubmitting ? '변경 중…' : isRealMode ? '비밀번호 변경' : '데모 확인'}
          </Button>
        )
      }
    >
      {message ? (
        <p role="status" className="mt-20 rounded-8 bg-info-tint p-12 text-body-s text-info">
          {message}
        </p>
      ) : (
        <form id="password-change-demo-form" onSubmit={handleSubmit} className="mt-20 space-y-12">
          {isRealMode ? (
            <TextField
              label="현재 비밀번호"
              type="password"
              autoComplete="current-password"
              value={currentPassword}
              onChange={(event) => {
                setCurrentPassword(event.target.value);
                setCurrentPasswordError('');
                setRequestError('');
              }}
              errorMessage={currentPasswordError || undefined}
              required
            />
          ) : null}
          <TextField
            label="새 비밀번호"
            type="password"
            autoComplete="new-password"
            value={newPassword}
            onChange={(event) => {
              setNewPassword(event.target.value);
              setNewPasswordError('');
              setConfirmationError('');
            }}
            errorMessage={newPasswordError || undefined}
            helperText={
              !newPasswordError
                ? isRealMode
                  ? '공백 없이 영문·숫자·기호로 8~64자 입력해 주세요.'
                  : '8자 이상 입력해 주세요.'
                : undefined
            }
            required
          />
          <TextField
            label="새 비밀번호 확인"
            type="password"
            autoComplete="new-password"
            value={confirmation}
            onChange={(event) => {
              setConfirmation(event.target.value);
              setConfirmationError('');
            }}
            errorMessage={confirmationError || undefined}
            required
          />
          {requestError ? (
            <p role="alert" className="text-body-s text-danger">
              {requestError}
            </p>
          ) : null}
        </form>
      )}
    </Modal>
  );
}
