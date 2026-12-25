import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.smartsplitbills.app',
  appName: 'Smart Split Bills',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
};

export default config;
