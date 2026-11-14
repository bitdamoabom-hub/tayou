/** Where to go after login: a path on this site only (blocks //host and /\host, which browsers treat as other sites). */
export const safeNext = (v: string | null): string => (v && v.startsWith('/') && !/^\/[/\\]/.test(v) ? v : '/me?welcome=1');
