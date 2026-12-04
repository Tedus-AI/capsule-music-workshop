import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
export default defineConfig({
  base:'./',
  worker:{format:'es'},
  build:{
    rollupOptions:{input:{
      main:fileURLToPath(new URL('./index.html',import.meta.url)),
      editor:fileURLToPath(new URL('./editor.html',import.meta.url)),
      compare:fileURLToPath(new URL('./compare.html',import.meta.url)),
      mechanism:fileURLToPath(new URL('./mechanism.html',import.meta.url))
    }},
    chunkSizeWarningLimit:1850
  },
});
