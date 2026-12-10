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
    // Bar icon colors follow the chosen theme at runtime (src/ui/theme.ts); safe-area insets are exposed as --safe-area-inset-* CSS variables
    SystemBars: {
      insetsHandling: 'css',
      style: 'DEFAULT',
      initialViewportFitValueHint: 'cover'
    }
  }
};

export default config;
