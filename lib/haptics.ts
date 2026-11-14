/** A short tap of vibration where supported (Android). iPhone has no Vibration API, so it's a no-op there. */
export const buzz = (ms = 10) => { try { navigator.vibrate?.(ms); } catch { /* not allowed */ } };
