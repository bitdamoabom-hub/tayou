// GA 핵심 이벤트: gtag('event', …) through the Google tag (app/layout.tsx). No tag (dev, previews) = nothing sent.
// Params are kinds and flags only, never names, places or ids of people.
export type TrackEvent =
  | 'login' | 'sign_up' | 'alert_create' | 'routine_create' | 'ride_start' | 'push_enable' | 'post_create' | 'report_create'
  | 'pass_show' | 'pass_click';

export function track(name: TrackEvent, params?: Record<string, string | number | boolean>) {
  try { (window as { gtag?: (...a: unknown[]) => void }).gtag?.('event', name, params ?? {}); } catch { /* analytics must never break the app */ }
}
