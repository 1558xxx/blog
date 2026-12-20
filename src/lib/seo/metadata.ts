/** SEO-only copy. Visible headings and article metadata remain owned by their pages. */
const sections: Record<string, [string, string, string, string]> = {
  '/': [
    '首页',
    '清欢的博客：记录从做题蛆到实践人，汇集技术文章、学习笔记与实践项目。',
    'Home',
    'Qinghuan’s personal blog: documenting the journey from problem-solver to builder, with technical articles, notes, and projects.'
  ],
  '/about': [
    '关于我',
    '了解清欢：个人介绍、成长记录与日常使用的工具。',
    'About',
    'About Qinghuan: personal background, learning journey, and everyday tools.'
  ],
  '/contact': [
    '联系我',
    '通过邮箱 2223991894@qq.com 联系清欢，欢迎技术交流、学习讨论与合作。',
    'Contact',
    'Reach out to Qinghuan via email (2223991894@qq.com) for technical discussions, learning exchanges, or collaborations.'
  ],
  '/projects': [
    '项目',
    '清欢的实践项目、开源探索与学习记录。',
    'Projects',
    'Qinghuan’s hands-on projects, open-source explorations, and learning builds.'
  ],
  '/links': [
    '友情链接',
    '清欢的朋友与独立博客，发现不同作者的技术记录与生活分享。',
    'Links',
    'Friends and independent blogs in Qinghuan’s blogroll.'
  ],
  '/tags': [
    '博客标签',
    '按主题浏览博客文章，从标签进入相关技术实践、原理解析与学习记录。',
    'Blog tags',
    'Browse blog topics and find related engineering practice, technical explanations, and learning records through their tags.'
  ],
  '/notes/tags': [
    '笔记标签',
    '按标签查找学习笔记、代码片段、研究记录与尚在完善的想法。',
    'Note tags',
    'Find learning notes, code snippets, research records, and developing ideas by tag.'
  ],
  '/v2': [
    '清欢 · V2',
    '清欢的 V2 个人主页，展示实践项目与近期文章和笔记。',
    'Qinghuan · V2',
    'Qinghuan’s V2 portfolio with projects and recent articles and notes.'
  ],
  '/archives': [
    '文章归档',
    '按年份回顾清欢已发布的博客文章，查找不同阶段的技术探索与学习记录。',
    'Archives',
    'Browse Qinghuan’s published articles by year and revisit technical explorations and learning records.'
  ]
}

export function sectionMetadata(pathname: string) {
  const en = /^\/en(?:\/|$)/.test(pathname)
  const bare = (en ? pathname.slice(3) : pathname).replace(/\/$/, '') || '/'
  const copy = sections[bare]
  return copy ? { title: copy[en ? 2 : 0], description: copy[en ? 3 : 1] } : undefined
}

export function listingMetadata(
  kind: 'blog' | 'notes' | 'thoughts' | 'lab',
  en: boolean,
  page: number,
  titles: string[],
  tag?: string | number
) {
  const name = en
    ? { blog: 'Blog', notes: 'Notes', thoughts: 'Thoughts', lab: 'Lab' }[kind]
    : { blog: '博客', notes: '笔记', thoughts: '随笔', lab: '实验室' }[kind]
  const subject = tag ? (en ? `${name} tagged “${tag}”` : `${name} · ${tag} 标签`) : name
  const suffix = en ? `Page ${page}` : `第 ${page} 页`
  const examples = titles.slice(0, 3).join(en ? '; ' : '；')
  return {
    title: `${subject} · ${suffix}`,
    description: en
      ? `${subject}, page ${page}. ${examples ? `On this page: ${examples}.` : 'Browse published entries.'}`
      : `${subject}，第 ${page} 页。${examples ? `本页收录：${examples}。` : '浏览已发布的记录。'}`
  }
}
