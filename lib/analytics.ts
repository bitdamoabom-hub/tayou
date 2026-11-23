// Google 태그 (Google Analytics): tayou.co.kr production builds only, so dev and preview deploys send nothing.
// VERCEL_ENV is set by Vercel at build time; read it in server components only (app/layout.tsx, app/privacy/page.tsx).
export const TAG_ID = process.env.VERCEL_ENV === 'production' ? 'GTM-NHCQFVHX' : null;
