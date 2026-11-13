import type { Metadata, Viewport } from 'next';
import TabBar from '@/components/TabBar.tsx';
import './globals.css';

export const metadata: Metadata = {
  title: '버스 알림',
  description: '정류장에 버스가 오기 전에 카카오톡으로 알려드려요',
  manifest: '/manifest.webmanifest',
  appleWebApp: { capable: true, title: '버스 알림', statusBarStyle: 'default' },
  icons: { icon: '/icon.svg', apple: '/icon.svg' },
};

export const viewport: Viewport = {
  width: 'device-width', initialScale: 1, maximumScale: 1, viewportFit: 'cover',
  themeColor: [{ media: '(prefers-color-scheme: dark)', color: '#0f1115' }, { color: '#f4f5f7' }],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko">
      <body>
        <main className="screen">{children}</main>
        <TabBar />
      </body>
    </html>
  );
}
