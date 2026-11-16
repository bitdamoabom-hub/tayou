// The Android app (Capacitor) runs this same site in a WebView. Plugin code is imported only inside the app.

/** true only inside the Capacitor app; browsers (and the server) get false, so the web keeps working as before. */
export const isNativeApp = (): boolean =>
  typeof window !== 'undefined' && (window as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.() === true;

/** FCM notification data → the page to open in the app. again (놓쳤어요) becomes ?again=<alert id> for the bus screen's button. */
export function tapUrl(data: { url?: string; again?: string }, origin: string): string {
  if (!data.url) return '/alerts';
  let u: URL;
  try { u = new URL(data.url, origin); } catch { return '/'; }
  if (u.origin !== origin) return '/';
  try {
    const id = data.again ? (JSON.parse(data.again) as { id?: unknown }).id : null;
    if (typeof id === 'number') u.searchParams.set('again', String(id));
  } catch { /* no 놓쳤어요 */ }
  return u.pathname + u.search;
}

/** Native Google sign-in (Google blocks sign-in inside WebViews) → Firebase ID token for /api/auth/firebase. */
export async function nativeGoogleIdToken(): Promise<string> {
  const { FirebaseAuthentication } = await import('@capacitor-firebase/authentication');
  await FirebaseAuthentication.signInWithGoogle();
  return (await FirebaseAuthentication.getIdToken()).token;
}

export async function nativeSignOut(): Promise<void> {
  const { FirebaseAuthentication } = await import('@capacitor-firebase/authentication');
  await FirebaseAuthentication.signOut().catch(() => {});
}
