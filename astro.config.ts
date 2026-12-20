import { fileURLToPath } from 'node:url'
import type { AstroIntegration } from 'astro'
import { rehypeHeadingIds } from '@astrojs/markdown-remark'
import react from '@astrojs/react'
import sitemap from '@astrojs/sitemap'
import vercel from '@astrojs/vercel'
import AstroPureIntegration from 'astro-pure'
import { defineConfig } from 'astro/config'
import rehypeKatex from 'rehype-katex'
import remarkCjkFriendly from 'remark-cjk-friendly'
import remarkMath from 'remark-math'

import { VENDOR as JOJO_VENDOR, prepareJojoWeb } from './scripts/jojo/jojo-web.mjs'
import { buildSeo } from './scripts/seo/build.mjs'
import { devCommentsIntegration } from './src/lib/dev-comments/middleware'
import { sectionMetadata } from './src/lib/seo/metadata'
// 其他插件
// import { visualizer } from 'rollup-plugin-visualizer'

// 本地集成
// 本地 rehype 与 remark 插件
import rehypeAutolinkHeadings from './src/plugins/rehype-auto-link-headings.ts'
import remarkReadingTime from './src/plugins/remark-reading-time.ts'
// Shiki 代码高亮转换器
import {
  addCopyButton,
  addLanguage,
  addTitle,
  transformerNotationDiff,
  transformerNotationHighlight,
  updateStyle
} from './src/plugins/shiki-transformers.ts'
import config from './src/site.config.ts'

const excludedSitemapPathPatterns = [
  /^\/(?:en\/)?404\/?$/,
  /^\/(?:en\/)?search\/?$/,
  /^\/api(?:\/|$)/,
  /^\/\.well-known\/joye-manifest\.json$/
]

const shouldIncludeInSitemap = (page: string) => {
  const { pathname } = new URL(page)
  return !excludedSitemapPathPatterns.some((pattern) => pattern.test(pathname))
}

const exposeSingleSitemap = (): AstroIntegration => ({
  name: 'expose-single-sitemap',
  hooks: {
    'astro:build:done': async ({ dir }) => {
      const outputDir = fileURLToPath(dir)
      await buildSeo(
        outputDir,
        process.env,
        ['/about', '/en/about'].map((path) => ({
          path,
          ...sectionMetadata(path),
          noindex: false,
          alternates: [
            { lang: 'zh-CN', url: 'https://qinghuan-blog.vercel.app/about' },
            { lang: 'en', url: 'https://qinghuan-blog.vercel.app/en/about' },
            { lang: 'x-default', url: 'https://qinghuan-blog.vercel.app/about' }
          ],
          sources: [
            `src/pages${path}/index.astro`,
            'src/components/about/Substats.astro',
            'src/components/about/ToolSection.astro'
          ]
        }))
      )
    }
  }
})

const bilingualReadingTime = (): AstroIntegration => ({
  name: 'bilingual-reading-time',
  hooks: {
    'astro:config:setup': ({ updateConfig }) => {
      // 在 astro-pure 的阅读时长插件之后执行，让双语字数/时长估算生效
      updateConfig({
        markdown: {
          remarkPlugins: [remarkReadingTime]
        }
      })
    }
  }
})

// Jojo（私有角色交互包）。未安装该包或 PUBLIC_JOJO=0 时，站点会按旧版样式构建
// （旧版自我介绍 + ASCII 吉祥物）；详见 docs/jojo.md。
const jojoWeb = await prepareJojoWeb()
const JOJO = jojoWeb.available && process.env.PUBLIC_JOJO !== '0'
const JOJO_REVIEW = JOJO && process.env.PUBLIC_JOJO_REVIEW === '1'
console.log(
  `[jojo] ${JOJO ? `on (@joyehuang/jojo-web ${jojoWeb.version}, ${jojoWeb.source})` : `off (${jojoWeb.source})`}${JOJO_REVIEW ? ' + review tools' : ''}`
)
const jojoAlias = (entry: 'runtime' | 'static') =>
  JOJO
    ? `${JOJO_VENDOR}/${entry}.js`
    : fileURLToPath(
        new URL(
          `./src/lib/jojo/fallback/${entry === 'runtime' ? 'runtime.tsx' : 'static.ts'}`,
          import.meta.url
        )
      )

// Astro 配置文件参考：https://astro.build/config
export default defineConfig({
  // 顶层配置（部署后如绑定独立域名，请同步替换为你的正式域名）
  site: 'https://qinghuan-blog.vercel.app',
  // base: '/docs',
  trailingSlash: 'never',

  // 兼容旧路径重定向
  redirects: {
    '/archive': '/notes',
    '/archive/[...id]': '/notes/[...id]',
    '/en/archive': '/en/notes',
    '/en/archive/[...id]': '/en/notes/[...id]'
  },

  // 部署适配器
  // 参考文档：https://docs.astro.build/en/guides/deploy/
  // 1. Vercel（Serverless 服务端模式）
  adapter: vercel(),
  output: 'server',
  // 2. Vercel（纯静态模式）
  // adapter: vercelStatic(),
  // 3. 本地独立 Node 服务
  // adapter: node({ mode: 'standalone' }),
  // output: 'server',
  // ---

  image: {
    service: {
      entrypoint: 'astro/assets/services/sharp'
    }
  },

  integrations: [
    sitemap({
      filter: shouldIncludeInSitemap
    }),
    exposeSingleSitemap(),
    // astro-pure 会自动集成 sitemap、mdx 与 unocss
    AstroPureIntegration(config),
    bilingualReadingTime(),
    devCommentsIntegration(),
    react()
  ],
  // root: './my-project-directory',

  // 链接预取配置
  prefetch: true,
  // 开发服务器配置
  server: {
    host: true
  },
  // Markdown 渲染配置
  markdown: {
    // remark-cjk-friendly：修复 **加粗** 紧贴全角标点时不渲染的 CommonMark flanking 问题
    remarkPlugins: [remarkMath, remarkCjkFriendly],
    rehypePlugins: [
      [rehypeKatex, {}],
      rehypeHeadingIds,
      [
        rehypeAutolinkHeadings,
        {
          behavior: 'append',
          properties: { className: ['anchor'] },
          content: { type: 'text', value: '#' }
        }
      ]
    ],
    // https://docs.astro.build/en/guides/syntax-highlighting/
    shikiConfig: {
      themes: {
        light: 'github-light',
        dark: 'github-dark'
      },
      transformers: [
        transformerNotationDiff(),
        transformerNotationHighlight(),
        updateStyle(),
        addTitle(),
        addLanguage(),
        addCopyButton(2000)
      ]
    }
  },
  experimental: {
    contentIntellisense: true
  },
  vite: {
    define: {
      'import.meta.env.DRAFT_PREVIEW': JSON.stringify(process.env.VERCEL_ENV === 'preview'),
      __JOJO__: JSON.stringify(JOJO),
      __JOJO_REVIEW__: JSON.stringify(JOJO_REVIEW)
    },
    plugins: [
      //   visualizer({
      //     emitFile: true,
      //     filename: 'stats.html'
      //   })
    ],
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@jojo-web/runtime': jojoAlias('runtime'),
        '@jojo-web/static': jojoAlias('static')
      }
    },
    ssr: {
      external: ['@resvg/resvg-js'],
      noExternal: ['satori']
    },
    optimizeDeps: {
      include: [
        // Jojo 的 vendor 运行时与开场动画会引入以下依赖；提前预构建可避免开发模式下
        // 延迟发现依赖而重新优化出第二份 React 实例
        'react',
        'react/jsx-runtime',
        'react-dom/client',
        'satori',
        'linebreak',
        'base64-js',
        'unicode-trie',
        'unicode-properties',
        '@waline/client',
        'recaptcha-v3'
      ],
      esbuildOptions: {
        plugins: [
          {
            name: 'externalize-virtual-modules',
            setup(build) {
              build.onResolve({ filter: /^virtual:/ }, (args) => ({
                path: args.path,
                external: true
              }))
            }
          }
        ]
      }
    }
  }
})
