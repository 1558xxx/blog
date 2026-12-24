import { defineCollection, z, type SchemaContext } from 'astro:content'
import { glob } from 'astro/loaders'

function removeDupsAndLowerCase(array: string[]) {
  if (!array.length) return array
  const lowercaseItems = array.map((str) => str.toLowerCase())
  const distinctItems = new Set(lowercaseItems)
  return Array.from(distinctItems)
}

// 共用数据结构定义，确保中文集合与其英文镜像集合字段保持一致
const blogSchema = ({ image }: SchemaContext) =>
  z.object({
    // 必填字段
    title: z.string().max(60),
    description: z.string().max(160),
    publishDate: z.coerce.date(),
    // 可选字段
    updatedDate: z.coerce.date().optional(),
    heroImage: z
      .object({
        src: image(),
        alt: z.string().optional(),
        inferSize: z.boolean().optional(),
        width: z.number().optional(),
        height: z.number().optional(),

        color: z.string().optional()
      })
      .optional(),
    tags: z.array(z.string()).default([]).transform(removeDupsAndLowerCase),
    language: z.string().optional(),
    ogImage: z.string().optional(),
    // 仅英文镜像文章使用：对应中文文章在 `/blog/` 后的路径
    // （例如 `20251216---normalization/post`），用于驱动英文路由与 hreflang 关联
    translationKey: z.string().optional(),
    tocDepth: z.number().int().min(2).max(6).optional(),
    tocLabels: z.record(z.string(), z.string()).optional(),
    draft: z.boolean().default(false),
    pinned: z.boolean().default(false),
    comment: z.boolean().default(true)
  })

const notesSchema = z.object({
  // 必填字段
  title: z.string(),
  date: z.coerce.date(),
  // 可选字段
  description: z.string().optional(),
  updatedDate: z.coerce.date().optional(),
  tags: z.array(z.string()).default([]).transform(removeDupsAndLowerCase),
  // 笔记类型：note（笔记）、snippet（片段）、draft（草稿）、idea（想法）、research（调研）、reference（参考）
  type: z.enum(['note', 'snippet', 'draft', 'idea', 'research', 'reference']).default('note'),
  // 完成状态：in-progress（进行中）、incomplete（待完善）、ready（已完成）、archived（已归档）
  status: z.enum(['in-progress', 'incomplete', 'ready', 'archived']).default('in-progress'),
  draft: z.boolean().default(false),
  // 仅英文镜像笔记使用：对应中文笔记的 id（例如 `0326-foo`），用于驱动英文路由与 hreflang 关联
  language: z.string().optional(),
  translationKey: z.string().optional(),
  // 关联关系：将笔记链接到相关博客文章或其他笔记
  relatedBlog: z.array(z.string()).optional(),
  relatedNote: z.array(z.string()).optional(),
  // 外部来源或参考链接
  source: z.string().url().optional()
})

// 中文（默认）博客文章：匹配所有 `post.mdx`，排除英文镜像 `post.en.mdx`
const blog = defineCollection({
  loader: glob({ base: './src/content/blog', pattern: ['**/*.{md,mdx}', '!**/*.en.{md,mdx}'] }),
  schema: blogSchema
})

// 英文镜像博客文章：同目录下的 `post.en.mdx`，放在独立集合中以免混入中文列表、RSS 或 OG 图生成
const blogEn = defineCollection({
  loader: glob({ base: './src/content/blog', pattern: '**/*.en.{md,mdx}' }),
  schema: blogSchema
})

const notes = defineCollection({
  loader: glob({ base: './src/content/notes', pattern: ['**/*.{md,mdx}', '!**/*.en.{md,mdx}'] }),
  schema: notesSchema
})

const notesEn = defineCollection({
  loader: glob({ base: './src/content/notes', pattern: '**/*.en.{md,mdx}' }),
  schema: notesSchema
})

// Thoughts（随笔）：非技术类文章，如职业、行业与个人思考
// 目前仅提供中文版（无英文镜像集合），因此 `/thoughts` 不会出现在英文版导航栏中
const thoughts = defineCollection({
  loader: glob({ base: './src/content/thoughts', pattern: ['**/*.{md,mdx}', '!**/*.en.{md,mdx}'] }),
  schema: ({ image }) =>
    z.object({
      // 必填字段
      title: z.string(),
      date: z.coerce.date(),
      // 可选字段
      description: z.string().max(200).optional(),
      updatedDate: z.coerce.date().optional(),
      tags: z.array(z.string()).default([]).transform(removeDupsAndLowerCase),
      heroImage: z
        .object({
          src: image(),
          alt: z.string().optional()
        })
        .optional(),
      // 首发出处链接（例如 X Article），会在文章元信息中显示
      source: z.string().url().optional(),
      sourceLabel: z.string().optional(),
      draft: z.boolean().default(false)
    })
})

// 每周分享会系列（Talks）。每条记录对应一期分享，
// 结构化字段用于驱动更新流、标签筛选以及单期详情页。
const talksSchema = z.object({
  // 必填字段
  episode: z.number(),
  title: z.string(),
  date: z.coerce.date(),
  // 可选元信息
  subtitle: z.string().optional(),
  durationMinutes: z.number().optional(),
  attendees: z.string().optional(),
  deckUrl: z.string().optional(),
  slideCount: z.number().optional(),
  video: z
    .object({
      bvid: z.string(),
      url: z.string().url().optional()
    })
    .optional(),
  // 结构化内容（topics 保留原始大小写，不做转小写处理）
  topics: z.array(z.string()).default([]),
  quotes: z.array(z.object({ text: z.string(), gloss: z.string().optional() })).default([]),
  takeaways: z.array(z.object({ title: z.string(), desc: z.string().optional() })).default([]),
  diagrams: z.array(z.object({ src: z.string(), caption: z.string().optional() })).default([]),
  // 预告封面样式：当某期分享处于即将开始（upcoming）状态时显示在 Talks 列表中，
  // 复刻幻灯片终端封面风格（一行命令提示符 + 一行加载提示）
  teaser: z
    .object({
      prompt: z.string(),
      loading: z.string().optional()
    })
    .optional(),
  // 发布状态
  status: z.enum(['published', 'upcoming']).default('published'),
  draft: z.boolean().default(false)
})

const talks = defineCollection({
  loader: glob({ base: './src/content/talks', pattern: ['**/*.{md,mdx}', '!**/*.en.{md,mdx}'] }),
  schema: talksSchema
})

// Lab（实验室）：小型前端交互示例与技巧画廊。每个条目同目录存放演示组件
// （`.tsx` 岛屿组件，md/mdx 加载器会自动忽略）和说明文档 `index.mdx`。
const lab = defineCollection({
  loader: glob({ base: './src/content/lab', pattern: ['**/*.{md,mdx}', '!**/*.en.{md,mdx}'] }),
  schema: ({ image }) =>
    z.object({
      // 必填字段
      title: z.string(),
      // 一句话观点/总结，展示在列表卡片与详情页头部
      blurb: z.string().max(200),
      date: z.coerce.date(),
      // 可选字段
      updatedDate: z.coerce.date().optional(),
      category: z
        .enum(['layout', 'typography', 'css', 'animation', 'interaction', 'component', 'other'])
        .default('other'),
      tags: z.array(z.string()).default([]).transform(removeDupsAndLowerCase),
      // 技巧或灵感来源链接（文章、推文、CodePen、仓库等）
      source: z.string().url().optional(),
      // 可选卡片缩略图；不填时卡片自动回退为纯文字样式
      cover: z
        .object({
          src: image(),
          alt: z.string().optional()
        })
        .optional(),
      draft: z.boolean().default(false)
    })
})

export const collections = { blog, blogEn, notes, notesEn, thoughts, talks, lab }
