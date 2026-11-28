import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { createHash } from 'node:crypto';

export default defineConfig({
  plugins: [react(), {
    name: 'offline-shell',
    generateBundle(_, bundle) {
      const assets = Object.keys(bundle).filter(file => /\.(js|css|ttf)$/.test(file));
      const version = createHash('sha256').update(assets.join('|')).digest('hex').slice(0, 12);
      this.emitFile({ type: 'asset', fileName: 'offline-assets.js',
        source: 'self.SHELL_VERSION = ' + JSON.stringify(version) + '; self.SHELL_ASSETS = ' + JSON.stringify(assets) + ';' });
    }
  }],
  build: { target: 'safari15' }
});
