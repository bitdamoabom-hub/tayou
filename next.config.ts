import type { NextConfig } from 'next';

// 내 정보's version line: the build day (KST) and commit (Vercel sets VERCEL_GIT_COMMIT_SHA; local builds say "local").
const BUILD = `${new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10).replaceAll('-', '.')} · ${(process.env.VERCEL_GIT_COMMIT_SHA ?? 'local').slice(0, 7)}`;

const nextConfig: NextConfig = {
  env: { NEXT_PUBLIC_BUILD: BUILD },
  // Firebase Auth's redirect helper served from our own domain (authDomain = this site), so Google sign-in survives
  // Safari / iOS home-screen apps blocking third-party storage. https://firebase.google.com/docs/auth/web/redirect-best-practices
  // Other sites can't frame our pages (clickjacking); same origin stays allowed for Firebase's /__/auth/iframe. The app's WebView
  // opens the site top-level (mobile/capacitor.config server.url), so it isn't framed either.
  async headers() {
    return [{ source: '/:path*', headers: [
      { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
      { key: 'Content-Security-Policy', value: "frame-ancestors 'self'" },
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
    ] }, {
      // Stop-name translations (scripts/export-stop-names.ts): the hash in the name changes with the content.
      source: '/stop-names/:file', headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }],
    }];
  },
  async rewrites() {
    return [{ source: '/__/:path*', destination: 'https://tayou-60798.firebaseapp.com/__/:path*' }];
  },
};

export default nextConfig;
