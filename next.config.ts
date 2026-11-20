import type { NextConfig } from 'next';

// 내 정보's version line: the build day (KST) and commit (Vercel sets VERCEL_GIT_COMMIT_SHA; local builds say "local").
const BUILD = `${new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10).replaceAll('-', '.')} · ${(process.env.VERCEL_GIT_COMMIT_SHA ?? 'local').slice(0, 7)}`;

const nextConfig: NextConfig = {
  env: { NEXT_PUBLIC_BUILD: BUILD },
  // Firebase Auth's redirect helper served from our own domain (authDomain = this site), so Google sign-in survives
  // Safari / iOS home-screen apps blocking third-party storage. https://firebase.google.com/docs/auth/web/redirect-best-practices
  async rewrites() {
    return [{ source: '/__/:path*', destination: 'https://tayou-60798.firebaseapp.com/__/:path*' }];
  },
};

export default nextConfig;
