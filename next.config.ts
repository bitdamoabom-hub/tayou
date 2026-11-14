import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // Firebase Auth's redirect helper served from our own domain (authDomain = this site), so Google sign-in survives
  // Safari / iOS home-screen apps blocking third-party storage. https://firebase.google.com/docs/auth/web/redirect-best-practices
  async rewrites() {
    return [{ source: '/__/:path*', destination: 'https://tayou-60798.firebaseapp.com/__/:path*' }];
  },
};

export default nextConfig;
