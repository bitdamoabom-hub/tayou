import type { CapacitorConfig } from '@capacitor/cli';

// The app is the live site in a WebView (Next.js needs its server: API routes, session cookie), so a web deploy updates the app.
// shortcut: Capacitor documents server.url as a live-reload feature; keep checking plugins on a device after each Capacitor major.
const config: CapacitorConfig = {
  appId: 'kr.co.tayou.app',
  appName: '타유',
  webDir: 'www',
  server: { url: 'https://tayou.co.kr', errorPath: 'offline.html' },
  android: { allowMixedContent: false },
  plugins: {
    FirebaseAuthentication: { skipNativeAuth: false, providers: ['google.com'] },
    PushNotifications: { presentationOptions: ['badge', 'sound', 'alert'] },
  },
};

export default config;
