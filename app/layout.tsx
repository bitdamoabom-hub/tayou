import type { Metadata, Viewport } from 'next';
import TabBar from '@/components/TabBar.tsx';
import Splash from '@/components/Splash.tsx';
import Onboarding from '@/components/Onboarding.tsx';
import LoginNudge from '@/components/LoginNudge.tsx';
import NativeBridge from '@/components/NativeBridge.tsx';
import { themeScript } from '@/lib/theme.ts';
import './globals.css';

export const metadata: Metadata = {
  title: 'tayou · 버스 알림',
  description: '버스가 3정거장 전에 오면 먼저 알려드려요',
  manifest: '/manifest.webmanifest',
  appleWebApp: { capable: true, title: 'tayou', statusBarStyle: 'black' },
  icons: { icon: '/icon.svg', apple: '/apple-touch-icon.png' }, // iOS ignores SVG touch icons
};

export const viewport: Viewport = {
  width: 'device-width', initialScale: 1, maximumScale: 1, viewportFit: 'cover', colorScheme: 'light dark', // theme-color comes from themeScript
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: themeScript }} /></head>
      <body>
        <link rel="stylesheet" precedence="default"
          href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css" />
        <main className="screen">{children}</main>
        <TabBar />
        <Onboarding />
        <LoginNudge />
        <Splash />
        <NativeBridge />
      </body>
    </html>
  );
}
