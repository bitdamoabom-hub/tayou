import type { MetadataRoute } from 'next';

// Search engines: each public screen in four languages (Korean at the bare address, others under /en /zh /ja — proxy.ts).
// Screens behind login (alerts, me) and old addresses (route) are left out.
const SITE = 'https://tayou.co.kr';
const PAGES = ['', '/map', '/collections', '/kit', '/trip', '/subway', '/buses'];

const LANGS = { ko: '', en: '/en', 'zh-Hans': '/zh', 'zh-Hant': '/tw', ja: '/ja' };

// Every language's address is listed, each naming all four (Google wants the alternates on every version).
export default function sitemap(): MetadataRoute.Sitemap {
  return PAGES.flatMap(p => {
    const languages = { ...Object.fromEntries(Object.entries(LANGS).map(([l, pre]) => [l, SITE + pre + p])), 'x-default': SITE + p };
    return Object.values(LANGS).map(pre => ({ url: SITE + pre + p, changeFrequency: 'weekly' as const, priority: p ? 0.7 : 1, alternates: { languages } }));
  });
}
