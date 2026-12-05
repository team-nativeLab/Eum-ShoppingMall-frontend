import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OAuthCallbackHandler } from './oauth-callback-handler';

const routeMock = vi.hoisted(() => ({ pathname: '/' }));

vi.mock('next/navigation', () => ({ usePathname: () => routeMock.pathname }));

function setCallbackUrl(path: string) {
  const callbackUrl = new URL(path, window.location.origin);
  routeMock.pathname = callbackUrl.pathname;
  window.history.replaceState(null, '', callbackUrl.href);
}

function setOpener(opener: WindowProxy | null) {
  Object.defineProperty(window, 'opener', {
    configurable: true,
    value: opener,
  });
}

beforeEach(() => {
  routeMock.pathname = '/';
  window.history.replaceState(null, '', '/');
  setOpener(null);
});

describe('OAuthCallbackHandler', () => {
  it('does not render a callback placeholder on ordinary pages', () => {
    const { container } = render(<OAuthCallbackHandler />);

    expect(container).toBeEmptyDOMElement();
  });

  it('shows a login recovery link when the callback has no opener', async () => {
    setCallbackUrl('/auth/callback/google?state=private-state&code=private-code');
    const { container } = render(<OAuthCallbackHandler />);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '로그인 팝업과 연결되지 않았습니다.',
    );
    expect(screen.getByRole('link', { name: '로그인 화면으로 이동' })).toHaveAttribute(
      'href',
      '/login',
    );
    expect(window.location.search).toBe('');
    expect(container).not.toHaveTextContent('private-state');
    expect(container).not.toHaveTextContent('private-code');
  });

  it('shows the recovery UI when the callback URL is missing its response', async () => {
    setCallbackUrl('/auth/callback/kakao');

    render(<OAuthCallbackHandler />);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '로그인 팝업과 연결되지 않았습니다.',
    );
    expect(screen.getByRole('link', { name: '로그인 화면으로 이동' })).toHaveAttribute(
      'href',
      '/login',
    );
  });

  it('notifies the opener about a malformed callback without exposing authorization data', async () => {
    setCallbackUrl('/auth/callback/google');
    const opener = { postMessage: vi.fn() } as unknown as WindowProxy;
    setOpener(opener);
    const closeWindow = vi.spyOn(window, 'close').mockImplementation(() => undefined);

    render(<OAuthCallbackHandler />);

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    await waitFor(() => {
      expect(opener.postMessage).toHaveBeenCalledWith(
        {
          type: 'eum-social-oauth-callback',
          provider: 'google',
          state: null,
          error: 'invalid_callback',
        },
        window.location.origin,
      );
    });
    expect(closeWindow).toHaveBeenCalledOnce();
  });

  it('sends the callback response to its opener and closes the popup', async () => {
    setCallbackUrl('/auth/callback/google?state=valid-state&code=valid-code');
    const opener = { postMessage: vi.fn() } as unknown as WindowProxy;
    setOpener(opener);
    const closeWindow = vi.spyOn(window, 'close').mockImplementation(() => undefined);

    render(<OAuthCallbackHandler />);

    await waitFor(() => {
      expect(opener.postMessage).toHaveBeenCalledWith(
        {
          type: 'eum-social-oauth-callback',
          provider: 'google',
          state: 'valid-state',
          code: 'valid-code',
        },
        window.location.origin,
      );
    });
    expect(closeWindow).toHaveBeenCalledOnce();
    expect(window.location.search).toBe('');
  });

  it('shows the recovery UI when the opener rejects message delivery', async () => {
    setCallbackUrl('/auth/callback/kakao?state=valid-state&code=valid-code');
    const opener = {
      postMessage: vi.fn(() => {
        throw new Error('message delivery failed');
      }),
    } as unknown as WindowProxy;
    setOpener(opener);

    render(<OAuthCallbackHandler />);

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '로그인 화면으로 이동' })).toHaveAttribute(
      'href',
      '/login',
    );
  });
});
