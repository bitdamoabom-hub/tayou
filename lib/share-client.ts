'use client';
// Make a /s/<token> link and hand it to the phone's share sheet (or copy it). shortcut: the Android WebView has no Web Share
// API, so the app copies the link until @capacitor/share is added at launch (docs/launch-todo.md).
import { notify } from './fav-store.ts';

/** null = shared or copied; otherwise the error to show. */
export async function shareTrip(body: object, text: string): Promise<string | null> {
  const r = await fetch('/api/shares', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
  const d = await r?.json().catch(() => null);
  if (!r?.ok || !d?.token) return d?.error ?? '공유 링크를 만들지 못했어요.';
  const url = `${location.origin}/s/${d.token}`;
  if (navigator.share) {
    try { await navigator.share({ title: text, text, url }); return null; } catch (e) { if ((e as Error).name === 'AbortError') return null; }
  }
  try { await navigator.clipboard.writeText(url); notify('링크를 복사했어요 · 카톡에 붙여 넣어 보내세요'); return null; }
  catch { return `이 링크를 보내 주세요: ${url}`; }
}
