import type { KeyValueStore } from './auth';
import type { MockApiConfig } from './config';
import type { UnifiedAuthClient } from './unified-auth';

/** 테스트에서 회원과 관리자 mock 인증을 통합해 사용합니다. */
export async function createMockUnifiedAuth(
  config: MockApiConfig,
  store: KeyValueStore,
): Promise<UnifiedAuthClient> {
  const { ADMIN_SESSION_KEY, MEMBER_SESSION_KEY, createAdminMockAuth, createMemberMockAuth } =
    await import('./mock-auth');
  const { mockAdminUsers } = await import('./mock/members');
  const adminAuth = createAdminMockAuth(config, store);
  const memberAuth = createMemberMockAuth(config, store);
  return {
    async login(input) {
      const matchingAdmin = mockAdminUsers.find(
        (admin) => admin.email?.toLowerCase() === input.email.trim().toLowerCase(),
      );
      if (matchingAdmin) {
        const user = await adminAuth.login({
          loginId: matchingAdmin.loginId,
          password: input.password,
        });
        store.removeItem(MEMBER_SESSION_KEY);
        return { role: 'admin', user };
      }
      const user = await memberAuth.login(input);
      store.removeItem(ADMIN_SESSION_KEY);
      return { role: 'member', user };
    },
    async logout() {
      await Promise.all([adminAuth.logout(), memberAuth.logout()]);
    },
  };
}
