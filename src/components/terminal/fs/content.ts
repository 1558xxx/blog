/**
 * Static text content for the pseudo-FS. Inlined directly into the
 * manifest (small, ships once with the page). Long-form content like
 * blog posts is fetched lazily through `endpoint`.
 */

/**
 * Hostname-style label for the FS root. Surfaced in the prompt host
 * segment and as the prefix of `pwd` output (so the tree visibly
 * "lives" on this machine). Change here, propagates everywhere.
 */
export const ROOT_LABEL = 'qinghuan.blog'

export const SOCIAL_LINKS: { label: string; href: string }[] = [
  { label: 'mail', href: 'mailto:2223991894@qq.com' }
]

export const README_TEXT = `qinghuan.blog — 清欢的博客终端视图。

可以试试这些命令：
  ls               — 查看当前目录
  search <关键词>   — 搜索文章与笔记
  cat about        — 个人简介
  cat now          — 最近在做什么
  cd /blog         — 浏览博客文章
  mail             — 发送邮件联系我
`

export const ABOUT_TEXT = `清欢
记录从做题蛆到实践人

你好，我是清欢。这里是我的个人博客，用来记录学习笔记、工程实践与项目复盘。
联系邮箱：2223991894@qq.com
`

export const NOW_TEXT = `Now:

- 搭建并完善「清欢的博客」
- 记录从做题蛆到实践人的每一步
`

export const PERSONALITY_TEXT = `# personality.conf
# 启动序列展示信息

motto:     记录从做题蛆到实践人
languages: zh-CN, Python, TypeScript
email:     2223991894@qq.com
`

export const MOTD_TEXT = `Welcome to qinghuan.blog dev mode.

输入 \`help\` 查看可用命令，输入 \`exit\` 或按 Esc 退出。
`
