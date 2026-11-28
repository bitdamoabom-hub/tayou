import type { MetadataRoute } from 'next';

// Crawl the screens, not the APIs or personal pages; the sitemap lists each screen in four languages.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: '*', allow: '/', disallow: ['/api/', '/admin', '/me', '/alerts', '/login'] },
    sitemap: 'https://tayou.co.kr/sitemap.xml',
  };
}
