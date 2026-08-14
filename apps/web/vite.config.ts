import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react, { reactCompilerPreset } from '@vitejs/plugin-react'
import babel from '@rolldown/plugin-babel'
import tailwindcss from '@tailwindcss/vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    babel({ presets: [reactCompilerPreset()] }),
    tailwindcss(),
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  build: {
    // Site multi-page : `index.html` (racine) est la landing page statique pour le
    // référencement ; l'app React (mêmes conventions Vite, mount point `#root` + `src/main.tsx`)
    // vit sous `app/index.html` -> servie en prod à `/app/`. Sans cette entrée explicite, Vite ne
    // construirait que la racine et `app/index.html` disparaîtrait du build de production.
    rollupOptions: {
      input: {
        landing: fileURLToPath(new URL('./index.html', import.meta.url)),
        app: fileURLToPath(new URL('./app/index.html', import.meta.url)),
      },
    },
  },
})
