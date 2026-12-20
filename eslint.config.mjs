// @ts-check

import eslint from '@eslint/js'
import eslintPluginAstro from 'eslint-plugin-astro'
import tseslint from 'typescript-eslint'

export default [
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
  ...eslintPluginAstro.configs.recommended,
  // 由 astro.config.ts（vite.define）注入的构建期全局标志；详见 docs/jojo.md
  {
    languageOptions: { globals: { __JOJO__: 'readonly', __JOJO_REVIEW__: 'readonly' } }
  },
  // 忽略检查的文件与目录
  {
    ignores: ['public/scripts/*', 'scripts/*', '.astro/', 'src/env.d.ts']
  }
]
