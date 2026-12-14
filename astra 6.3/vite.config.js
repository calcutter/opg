import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import { viteSingleFile } from 'vite-plugin-singlefile'

const notices = [
  'phaser/LICENSE.md',
  '@capacitor/core/LICENSE',
  '@fontsource/vt323/LICENSE',
  '@fontsource/press-start-2p/LICENSE',
]
  .map((path) => readFileSync('node_modules/' + path, 'utf8'))
  .join('\n\n')
export default defineConfig({
  plugins: [
    viteSingleFile(),
    {
      name: 'include-licenses',
      transformIndexHtml(html) {
        return html.replace(
          '</body>',
          '<script type="text/plain" id="licenses">' + notices + '</script></body>',
        )
      },
    },
  ],
  server: {
    fs: { allow: [process.cwd()] },
    watch: { ignored: ['**/.checks/**', '**/ios/**', '**/android/**'] },
  },
  build: { chunkSizeWarningLimit: 1450 },
})
