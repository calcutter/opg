import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.opg.game',
  appName: 'OPG',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
  ios: {
    contentInset: 'never',
    backgroundColor: '#06080e',
  },
  android: {
    backgroundColor: '#06080e',
  },
};

export default config;
