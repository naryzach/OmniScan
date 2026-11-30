import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.omniscan.obdpro',
  appName: 'OmniScan',
  webDir: 'dist',
  backgroundColor: '#080c14',
  android: {
    allowMixedContent: true
  },
  server: {
    androidScheme: 'https'
  },
  plugins: {
    // The app is always dark: light status/navigation bar icons, and safe-area insets exposed as --safe-area-inset-* CSS variables
    SystemBars: {
      insetsHandling: 'css',
      style: 'DARK',
      initialViewportFitValueHint: 'cover'
    }
  }
};

export default config;
