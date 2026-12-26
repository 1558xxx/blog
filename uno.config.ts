import { defineConfig, presetMini, presetTypography, type Rule } from 'unocss'

const fg = 'hsl(var(--foreground) / var(--un-text-opacity, 1))'
const fgMuted = 'hsl(var(--muted-foreground) / var(--un-text-opacity, 1))'
const bgMuted = 'hsl(var(--muted) / var(--un-bg-opacity, 1))'

const typographyConfig = {
  cssExtend: {
    // 标题样式
    'h2,h3,h4,h5,h6': {
      'scroll-margin-top': '3rem',
      'font-weight': '500',
      color: fg
    },
    'h1>a,h2>a,h3>a,h4>a,h5>a,h6>a': {
      'margin-inline-start': '0.75rem',
      color: fgMuted,
      transition: 'opacity 0.2s ease',
      opacity: '0'
    },
    'h1>a:focus,h2>a:focus,h3>a:focus,h4>a:focus,h5>a:focus,h6>a:focus': {
      opacity: 1
    },
    'h1:hover>a,h2:hover>a,h3:hover>a,h4:hover>a,h5:hover>a,h6:hover>a': {
      opacity: 1
    },
    'h1:target>a,h2:target>a,h3:target>a,h4:target>a,h5:target>a,h6:target>a': {
      opacity: 1
    },
    // 引用块样式
    blockquote: {
      position: 'relative',
      overflow: 'hidden',
      color: fg,
      '--un-prose-quotes': fg,
      '--un-prose-quote-borders': 'hsl(var(--border) / 1)',
      'border-width': '1px',
      'border-left': 'inherit',
      'border-radius': 'var(--radius)',
      'padding-inline': '1.6rem',
      'box-shadow': '0 5px 0 ' + bgMuted
    },
    'blockquote p': {
      color: 'inherit'
    },
    'blockquote p::before,blockquote p::after': {
      color: 'inherit'
    },
    'blockquote::after': {
      color: fgMuted,
      position: 'absolute',
      content: '"”"',
      top: '2.6rem',
      right: '-1.4rem',
      'font-size': '10rem',
      'font-family':
        '"Trebuchet MS", "Lucida Sans Unicode", "Lucida Grande", "Lucida Sans", Arial, sans-serif',
      transform: 'rotate(-15deg)',
      opacity: '0.1'
    },
    // 表格样式
    table: {
      display: 'block',
      'font-size': '.875em'
    },
    'table tr': {
      'border-bottom-width': '1px'
    },
    'tbody tr:last-child': {
      'border-bottom-width': '0'
    },
    'thead th': {
      'font-weight': '500',
      color: fg
    },
    'td, th': {
      border: 'inherit',
      'text-align': 'start',
      padding: '0.57em'
    },
    'thead th:first-child,thead th:first-child,tbody td:first-child,tfoot td:first-child': {
      'padding-inline-start': '0'
    },
    // 列表样式
    'ol, ul': {
      'padding-left': '1.625em'
    },
    'ol>li, ul>li': {
      'padding-inline-start': '.375em'
    },
    'ul>li::marker': {
      color: fgMuted,
      '--un-text-opacity': '0.35'
    },
    li: {
      'margin-top': '.5em',
      'margin-bottom': '.5em'
    },
    // 其他元素样式
    img: {
      'border-radius': 'var(--radius)',
      margin: '0 auto'
    },
    hr: {
      '--un-prose-hr': 'hsl(var(--border) / 1)'
    },
    kbd: {
      color: fg,
      'border-color': 'hsl(var(--border) / 1)',
      'box-shadow':
        '0 0 0 1px hsl(var(--primary-foreground) / 1), 0 3px hsl(var(--primary-foreground) / 1)'
    },
    strong: {
      'font-weight': '600',
      color: fg
    },
    a: {
      'font-weight': '500',
      color: fg
    },
    'code::before, code::after': {
      content: 'none !important'
    },
    'code:not(pre code)': {
      'white-space': 'pre-wrap!important',
      'word-break': 'break-word!important',
      'font-size': '0.86em',
      'font-weight': '500',
      padding: '0.15em 0.42em',
      'margin-inline': '0.12em',
      'border-radius': '0.375rem',
      'background-color': 'hsl(var(--muted) / 0.85)',
      border: '1px solid hsl(var(--border) / 0.75)',
      color: 'hsl(var(--primary) / 1)'
    }
  }
}

const themeColors = {
  border: 'hsl(var(--border) / <alpha-value>)',
  input: 'hsl(var(--input) / <alpha-value>)',
  ring: 'hsl(var(--ring) / <alpha-value>)',
  background: 'hsl(var(--background) / <alpha-value>)',
  foreground: 'hsl(var(--foreground) / <alpha-value>)',
  primary: {
    DEFAULT: 'hsl(var(--primary) / <alpha-value>)',
    foreground: 'hsl(var(--primary-foreground) / <alpha-value>)'
  },
  secondary: {
    DEFAULT: 'hsl(var(--secondary) / <alpha-value>)',
    foreground: 'hsl(var(--secondary-foreground) / <alpha-value>)'
  },
  destructive: {
    DEFAULT: 'hsl(var(--destructive) / <alpha-value>)',
    foreground: 'hsl(var(--destructive-foreground) / <alpha-value>)'
  },
  muted: {
    DEFAULT: 'hsl(var(--muted) / <alpha-value>)',
    foreground: 'hsl(var(--muted-foreground) / <alpha-value>)'
  },
  accent: {
    DEFAULT: 'hsl(var(--accent) / <alpha-value>)',
    foreground: 'hsl(var(--accent-foreground) / <alpha-value>)'
  },
  popover: {
    DEFAULT: 'hsl(var(--popover) / <alpha-value>)',
    foreground: 'hsl(var(--popover-foreground) / <alpha-value>)'
  },
  card: {
    DEFAULT: 'hsl(var(--card) / <alpha-value>)',
    foreground: 'hsl(var(--card-foreground) / <alpha-value>)'
  }
}

const rules: Rule<object>[] = [
  // 修复 unocss presetMini 缺少 sr-only 类的问题
  [
    'sr-only',
    {
      position: 'absolute',
      width: '1px',
      height: '1px',
      padding: '0',
      margin: '-1px',
      overflow: 'hidden',
      clip: 'rect(0,0,0,0)',
      'white-space': 'nowrap',
      'border-width': '0'
    }
  ]
]

export default defineConfig({
  presets: [
    presetMini(), // 必需预设
    // presetWind3(), // 原始完整版预设
    presetTypography(typographyConfig)
  ],
  rules,
  theme: {
    colors: themeColors
  },
  // 安全列表参考：https://unocss.dev/guide/extracting#limitations
  safelist: [
    // 目录组件（TOC）
    'rounded-t-2xl',
    'rounded-b-2xl',
    // 正文排版
    'text-base',
    'prose'
  ]
})
