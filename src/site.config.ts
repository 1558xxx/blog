import type { Config, IntegrationUserConfig, ThemeUserConfig } from 'astro-pure/types'

export const theme: ThemeUserConfig = {
  // === 基础配置 ===
  /** 网站标题，会用于页面元数据与浏览器标签页标题 */
  title: '清欢的博客',
  /** 作者名称，会用于首页与版权声明 */
  author: '清欢',
  /** 网站简介，会用于页面元数据 */
  description: '记录从做题蛆到实践人',
  /** 网站默认图标，需填写位于 `public/` 目录下的图片路径 */
  favicon: '/favicon/favicon.ico',
  /** 网站默认语言与日期格式配置 */
  locale: {
    lang: 'zh-CN',
    attrs: 'zh_CN',
    // 日期本地化格式
    dateLocale: 'zh-CN',
    dateOptions: {
      day: 'numeric',
      month: 'short',
      year: 'numeric'
    }
  },
  /** 首页显示的头像/Logo 图片 */
  logo: {
    src: 'src/assets/avatar.png',
    alt: 'Avatar'
  },

  // === 全局配置 ===
  titleDelimiter: '•',
  prerender: true,
  npmCDN: 'https://cdn.jsdelivr.net/npm',

  // 实验性配置（仍在测试中）
  head: [
    /* Telegram 频道示例 */
    // {
    //   tag: 'meta',
    //   attrs: { name: 'telegram:channel', content: '@cworld0_cn' },
    //   content: ''
    // }
  ],
  customCss: [],

  /** 网站顶部导航栏配置 */
  header: {
    menu: [
      { title: 'Blog', link: '/blog' },
      { title: 'Notes', link: '/notes' },
      { title: 'Thoughts', link: '/thoughts' },
      { title: 'Lab', link: '/lab' },
      { title: 'Talks', link: '/talks' },
      { title: 'Projects', link: '/projects' },
      { title: 'Links', link: '/links' },
      { title: 'About', link: '/about' },
      { title: 'Contact', link: '/contact' }
    ]
  },

  /** 网站页脚配置 */
  footer: {
    links: [],
    /** 是否在页脚显示“Astro & Pure theme powered”版权驱动链接 */
    credits: true,
    /** 可选：网站关联的社交媒体账号 */
    social: {
      email: 'mailto:2223991894@qq.com'
      // github: 'https://github.com/你的用户名'
    }
  },

  content: {
    externalLinksContent: ' ↗',
    /** 博客列表每页显示的文章数量（可选） */
    blogPageSize: 8,
    externalLinkArrow: true, // 是否为外部链接显示箭头图标
    // 当前支持的分享渠道：weibo、x、bluesky
    share: ['weibo', 'x', 'bluesky']
  }
}

export const integ: IntegrationUserConfig = {
  // 友链管理
  // 参考文档：https://astro-pure.js.org/docs/integrations/links
  links: {
    // 友链日志
    logbook: [{ date: '2026-12-20', content: '友链页面就绪，欢迎交换友链。' }],
    // 申请友链时展示的本站信息（部署拿到正式域名后可改为你的域名）
    applyTip: [
      { name: 'Name', val: theme.title },
      { name: 'Desc', val: theme.description || 'Null' },
      { name: 'Link', val: 'https://qingfengblog.top/' },
      { name: 'Avatar', val: 'https://qingfengblog.top/favicon/favicon.ico' }
    ]
  },
  // 站内搜索改由 /api/search.json 驱动（见 SiteSearch.astro），已禁用 pagefind 构建钩子
  pagefind: false,
  // 在页脚添加随机名言（默认显示在首页页脚）
  // 参考文档：https://astro-pure.js.org/docs/integrations/advanced#web-content-render
  quote: {
    // https://developer.hitokoto.cn/sentence/#%E8%AF%B7%E6%B1%82%E5%9C%B0%E5%9D%80
    // server: 'https://v1.hitokoto.cn/?c=i',
    // target: (data) => (data as { hitokoto: string }).hitokoto || 'Error'
    // https://github.com/lukePeavey/quotable
    server: 'https://api.quotable.io/quotes/random?maxLength=60',
    target: `(data) => data[0].content || 'Error'`
  },
  // UnoCSS 排版样式配置
  // 参考文档：https://unocss.dev/presets/typography
  typography: {
    class: 'prose text-base text-muted-foreground'
  },
  // 图片点击放大灯箱库（medium-zoom）
  // 参考文档：https://astro-pure.js.org/docs/integrations/others#medium-zoom
  mediumZoom: {
    enable: true, // 设为 false 将不会加载整个灯箱库
    selector: '.prose .zoomable',
    options: {
      className: 'zoomable'
    }
  },
  waline: {
    // 已接入你自己的独立子域名 Waline 评论服务（Vercel 新加坡 sin1 + Neon 新加坡 PostgreSQL），支持免登录匿名留言
    enable: true,
    server: 'https://waline.qingfengblog.top',
    additionalConfigs: {
      pageview: false,
      comment: false
    }
  }
}

const config = { ...theme, integ } as Config
export default config
