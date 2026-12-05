// 루트 `npm run build`로 web과 admin을 실 API origin 설정과 함께 차례로 빌드합니다.
// API origin 누락·오류는 기본값을 보충하지 않고 실패 처리합니다.
// 크로스 플랫폼(Windows 포함)으로 환경변수를 넘기려고 셸 문법 대신 Node 스크립트를 씁니다.
import { spawnSync } from 'node:child_process';
import { cp, mkdir, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { APP_TARGETS, resolveBuildEnvironment } from './build-all-config.mjs';

const npmCommand = process.platform === 'win32' ? 'npm.cmd' : 'npm';

for (const appTarget of APP_TARGETS) {
  const resolvedEnvironment = resolveBuildEnvironment(appTarget, process.env);
  if (resolvedEnvironment.error) {
    console.error(`[build-all] ${appTarget.workspace}: ${resolvedEnvironment.error}`);
    process.exit(1);
  }

  const buildEnv = resolvedEnvironment.env;
  if (resolvedEnvironment.warning) {
    console.warn(`[build-all] ${appTarget.workspace}: ${resolvedEnvironment.warning}`);
  }

  const buildResult = spawnSync(npmCommand, ['run', 'build', '--workspace', appTarget.workspace], {
    stdio: 'inherit',
    env: buildEnv,
  });
  if (buildResult.status !== 0) process.exit(buildResult.status ?? 1);
  if (appTarget.workspace === '@eum/admin') {
    const adminOutput = resolve('apps/admin/dist');
    const webAdminPublicDir = resolve('apps/web/public/admin');
    await rm(webAdminPublicDir, { recursive: true, force: true });
    await mkdir(webAdminPublicDir, { recursive: true });
    await cp(adminOutput, webAdminPublicDir, { recursive: true });
  }
}
