import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'org.xlp.reader',
  appName: 'Xlp Reader',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
    iosScheme: 'capacitor',
  },
  plugins: {
    CapacitorHttp: {
      enabled: false, // Explicitly invoked via CapacitorHttp.request in native-http adapter so local blob/asset fetches remain unaffected
    },
    StatusBar: {
      overlaysWebView: true,
    },
  },
  ios: {
    contentInset: 'never',
    allowsLinkPreview: false,
    scrollEnabled: true,
  },
  android: {
    allowMixedContent: false,
    captureInput: true,
  },
};

export default config;
