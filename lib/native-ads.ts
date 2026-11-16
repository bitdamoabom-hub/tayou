// AdMob bottom banner in the Android app, for free users only. The banner height goes to CSS --ad-h so the tab bar sits above it.

// shortcut: Google's sample test IDs (AndroidManifest has the matching test app ID); put the real banner unit here before release.
const BANNER_ID = 'ca-app-pub-3940256099942544/9214589741';
const TESTING = true; // set false with the real IDs for the release build

/** Ads only in the app, only for the free plan. Unknown plan (not loaded, logged out, /api/me failed) → no ad. */
export const shouldShowAd = (native: boolean, plan: 'free' | 'paid' | null): boolean => native && plan === 'free';

let ready: Promise<typeof import('@capacitor-community/admob')> | null = null;
function admob() {
  ready ??= import('@capacitor-community/admob').then(async m => {
    await m.AdMob.initialize();
    await m.AdMob.addListener(m.BannerAdPluginEvents.SizeChanged, info =>
      document.documentElement.style.setProperty('--ad-h', `${Math.round(info.height)}px`));
    return m;
  });
  return ready;
}

export async function showBanner(): Promise<void> {
  const m = await admob();
  await m.AdMob.showBanner({ adId: BANNER_ID, adSize: m.BannerAdSize.ADAPTIVE_BANNER, position: m.BannerAdPosition.BOTTOM_CENTER, margin: 0, isTesting: TESTING });
}

export async function hideBanner(): Promise<void> {
  if (!ready) return;
  const m = await ready;
  await m.AdMob.removeBanner().catch(() => {});
  document.documentElement.style.setProperty('--ad-h', '0px');
}
