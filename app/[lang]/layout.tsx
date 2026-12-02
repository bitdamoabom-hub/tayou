import type { Metadata, Viewport } from 'next';
import Script from 'next/script';
import { notFound } from 'next/navigation';
import { lang as rootLang } from 'next/root-params';
import TabBar from '@/components/TabBar.tsx';
import Splash from '@/components/Splash.tsx';
import Onboarding from '@/components/Onboarding.tsx';
import LoginNudge from '@/components/LoginNudge.tsx';
import NativeBridge from '@/components/NativeBridge.tsx';
import InstallPrompt from '@/components/InstallPrompt.tsx';
import HandleSheet from '@/components/handle/HandleSheet.tsx';
import { themeScript } from '@/lib/theme.ts';
import { TAG_ID } from '@/lib/analytics.ts';
import { dictFor, isLang, LANGS, t, type Lang } from '@/lib/i18n/index.ts';
import { I18nProvider } from '@/lib/i18n/client.tsx';
import '../globals.css';

// Every page is built once per language; proxy.ts serves /alerts from /en/alerts etc. by the lang cookie or the browser's languages,
// so addresses (push links, shares, the app's start URL) never change. Plan: docs/superpowers/plans/2026-11-24-i18n.md Task 2.
export const generateStaticParams = () => LANGS.map(lang => ({ lang }));
export const dynamicParams = false;

const OG_LOCALE: Record<Lang, string> = { ko: 'ko_KR', en: 'en_US', zh: 'zh_CN', ja: 'ja_JP' };

async function pageLang(): Promise<Lang> {
  const l = await rootLang();
  if (!isLang(l)) notFound();
  return l;
}

// Link previews (KakaoTalk etc.): the image is public/og.png (rendered from docs/brand/tayou-og.html, see its header).
// KakaoTalk caches previews: after changing them, clear tayou.co.kr at developers.kakao.com/tool/debugger/sharing.
export async function generateMetadata(): Promise<Metadata> {
  const l = await pageLang();
  const shareTitle = t(l, 'meta.shareTitle'), desc = t(l, 'meta.desc');
  const images = [{ url: '/og.png', width: 1200, height: 630, alt: shareTitle }];
  return {
    metadataBase: new URL('https://tayou.co.kr'),
    title: t(l, 'meta.title'),
    description: desc,
    openGraph: { type: 'website', siteName: 'TAYOU', locale: OG_LOCALE[l], url: '/', title: shareTitle, description: desc, images },
    twitter: { card: 'summary_large_image', title: shareTitle, description: desc, images },
    manifest: '/manifest.webmanifest',
    appleWebApp: { capable: true, title: 'tayou', statusBarStyle: 'black' },
    icons: { icon: '/icon.svg', apple: '/apple-touch-icon.png' }, // iOS ignores SVG touch icons
  };
}

export const viewport: Viewport = {
  width: 'device-width', initialScale: 1, viewportFit: 'cover', colorScheme: 'light dark', // theme-color comes from themeScript
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const l = await pageLang();
  return (
    <html lang={l === 'zh' ? 'zh-Hans' : l} suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: themeScript }} /></head>
      <body>
        <link rel="stylesheet" precedence="default"
          href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css" />
        {/* 시안 A·B·D 글꼴: 본문 IBM Plex Sans KR, 비밀 지도 손글씨 Gaegu, 판정 카드 제목 Black Han Sans */}
        <link rel="stylesheet" precedence="default"
          href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+KR:wght@400;500;700&family=Gaegu:wght@400;700&family=Black+Han+Sans&display=swap" />
        <I18nProvider lang={l} dict={dictFor(l)}>
          <main className="screen">{children}</main>
          <TabBar />
          <Onboarding />
          <LoginNudge />
          <HandleSheet />
          <Splash />
          <NativeBridge />
          <InstallPrompt />
        </I18nProvider>
        {TAG_ID && <>{/* Google's snippet for this tag; in-app page changes count as history events (GA4 enhanced measurement) */}
          <Script src={`https://www.googletagmanager.com/gtm.js?id=${TAG_ID}`} strategy="afterInteractive" />
          <Script id="gtag" strategy="afterInteractive">{"window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}gtag('js',new Date());"}</Script>
        </>}
      </body>
    </html>
  );
}
