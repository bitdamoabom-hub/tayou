import type { Metadata, Viewport } from 'next';
import Script from 'next/script';
import TabBar from '@/components/TabBar.tsx';
import Splash from '@/components/Splash.tsx';
import Onboarding from '@/components/Onboarding.tsx';
import LoginNudge from '@/components/LoginNudge.tsx';
import NativeBridge from '@/components/NativeBridge.tsx';
import HandleSheet from '@/components/handle/HandleSheet.tsx';
import { themeScript } from '@/lib/theme.ts';
import { TAG_ID } from '@/lib/analytics.ts';
import './globals.css';

const SHARE_TITLE = 'TAYOU · 지금 나가면 탈 수 있을까?';
const SHARE_DESC = '검색 없이 내 근처 역·정류장 도착 시간이 바로 뜨고, 버스는 3정거장 전에, 지하철은 도착 전에 알려 드려요.';

// Link previews (KakaoTalk etc.): og tags here, the image is app/opengraph-image.png (built from docs/brand/tayou-og.svg).
// KakaoTalk caches previews: after changing them, clear tayou.co.kr at developers.kakao.com/tool/debugger/sharing.
export const metadata: Metadata = {
  metadataBase: new URL('https://tayou.co.kr'),
  title: 'TAYOU · 버스·지하철 도착 알림',
  description: SHARE_DESC,
  openGraph: { type: 'website', siteName: 'TAYOU', locale: 'ko_KR', url: '/', title: SHARE_TITLE, description: SHARE_DESC },
  twitter: { card: 'summary_large_image', title: SHARE_TITLE, description: SHARE_DESC },
  manifest: '/manifest.webmanifest',
  appleWebApp: { capable: true, title: 'tayou', statusBarStyle: 'black' },
  icons: { icon: '/icon.svg', apple: '/apple-touch-icon.png' }, // iOS ignores SVG touch icons
};

export const viewport: Viewport = {
  width: 'device-width', initialScale: 1, viewportFit: 'cover', colorScheme: 'light dark', // theme-color comes from themeScript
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
        <HandleSheet />
        <Splash />
        <NativeBridge />
        {TAG_ID && <>{/* Google's snippet for this tag; in-app page changes count as history events (GA4 enhanced measurement) */}
          <Script src={`https://www.googletagmanager.com/gtm.js?id=${TAG_ID}`} strategy="afterInteractive" />
          <Script id="gtag" strategy="afterInteractive">{"window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}gtag('js',new Date());"}</Script>
        </>}
      </body>
    </html>
  );
}
