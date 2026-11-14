'use client';
// Firebase Auth (Google) in the browser. The web config is public by design; the server checks the ID token itself.
import { initializeApp, getApps } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithRedirect, getRedirectResult, signOut } from 'firebase/auth';

export const FIREBASE_PROJECT = 'tayou-60798';

function auth() {
  // authDomain = this site: /__/auth/* is proxied to firebaseapp.com (next.config.ts), so the redirect sign-in works where
  // third-party storage is blocked (Safari, iOS home-screen apps). Local dev talks to firebaseapp.com directly.
  const authDomain = location.hostname === 'localhost' ? `${FIREBASE_PROJECT}.firebaseapp.com` : location.host;
  const app = getApps()[0] ?? initializeApp({
    apiKey: 'AIzaSyBwH2pMZvf2bctooFaFLLc2FvtAHdD-iuU', authDomain, projectId: FIREBASE_PROJECT,
    appId: '1:1044782778334:web:d265f9edf97c9fb085ff4f', messagingSenderId: '1044782778334',
  });
  return getAuth(app);
}

export const startGoogleLogin = () => signInWithRedirect(auth(), new GoogleAuthProvider());

/** After the redirect back: the Google user's ID token, or null when this page load isn't a sign-in return. */
export async function finishGoogleLogin(): Promise<string | null> {
  const r = await getRedirectResult(auth());
  return r ? r.user.getIdToken() : null;
}

/** Our session cookie is what the app uses; this just forgets the Google account on this device. */
export const firebaseSignOut = () => signOut(auth()).catch(() => {});
