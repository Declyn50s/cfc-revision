import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { viteSingleFile } from 'vite-plugin-singlefile'
import path from 'node:path'

// `vite build --mode single` produit un seul fichier HTML autonome (dist-single/index.html).
export default defineConfig(({ mode }) => ({
  base: './',
  plugins: [react(), ...(mode === 'single' ? [viteSingleFile()] : [])],
  // Le fichier autonome n'embarque pas les MP3 : il les lit sur la version en ligne (variable AUDIO_BASE pour un autre hébergement).
  publicDir: mode === 'single' ? false : 'public',
  define: { __AUDIO_BASE__: JSON.stringify(mode === 'single' ? (process.env.AUDIO_BASE ?? 'https://declyn50s.github.io/cfc-revision/') : '') },
  resolve: { alias: { '@': path.resolve(__dirname, 'src') } },
  build: {
    outDir: mode === 'single' ? 'dist-single' : 'dist',
    chunkSizeWarningLimit: 4000,
  },
}))
