import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig({
  root: 'src/renderer',
  base: './',
  plugins: [react()],
  worker: { format: 'es' },
  build: {
    outDir: '../../out/renderer',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        main: 'src/renderer/index.html',
        ribbon: 'src/renderer/workspace/index.html',
        overlay: 'src/renderer/workspace/overlay.html',
        notifications: 'src/renderer/workspace/notifications.html',
        commandPalette: 'src/renderer/command-palette/index.html',
        paletteBackdrop: 'src/renderer/command-palette/backdrop.html',
        gestureIndicator: 'src/renderer/gesture-indicator.html',
        spaceWindow: 'src/renderer/space-window.html',
        spaceImage: 'src/renderer/space-image.html',
        inputPalette: 'src/renderer/input-palette.html',
      },
    },
  },
});
