import { useMemo } from 'react'
import rehypeStringify from 'rehype-stringify'
import remarkCjkFriendly from 'remark-cjk-friendly'
import remarkGfm from 'remark-gfm'
import remarkParse from 'remark-parse'
import remarkRehype from 'remark-rehype'
import { unified } from 'unified'

// 复用单一标准 GFM AST 编译器（默认 allowDangerousHtml=false，天然防 XSS）
const markdownProcessor = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(remarkCjkFriendly)
  .use(remarkRehype)
  .use(rehypeStringify)

/** 清理 LLM 流式/非流式输出中的噪声符号，并在流式未闭合时做安全补全 */
function preprocessMarkdown(raw: string, cleanChat: boolean): string {
  let text = raw
  if (cleanChat) {
    text = text
      // 去除全部 Emoji 与箭头图标
      .replace(/[\p{Extended_Pictographic}\u2600-\u27BF\u2B00-\u2BFF\uFE0F\u200D]/gu, '')
      .replace(/[→➔➜➡]/g, '，')
      .replace(/！/g, '。')
      // 修复模型偶尔把标题套进加粗里的畸形语法，如 **## 结论** -> ## 结论
      .replace(/^\s*\*\*\s*(#{1,6}\s+[^*]+?)\s*\*\*\s*$/gm, '$1')
      // 将短词引号（“Champions” / 「主将从现」）转为标准行内代码高亮块，消除多余引号
      .replace(/“([^”\n`]{1,28})”/g, '`$1`')
      .replace(/「([^」\n`]{1,28})」/g, '`$1`')
  }

  // 流式渲染防闪烁：如果末尾有未闭合的 ``` 代码块，临时补齐闭合围栏
  const fenceCount = (text.match(/^```/gm) ?? []).length
  if (fenceCount % 2 === 1) {
    text += '\n```'
  }
  return text
}

interface MarkdownViewProps {
  content: string
  /** 开启后启用聊天净化模式：去 Emoji、去感叹号、短词引号转浅色高亮块 */
  cleanChat?: boolean
  className?: string
}

export default function MarkdownView({
  content,
  cleanChat = false,
  className = ''
}: MarkdownViewProps) {
  const html = useMemo(() => {
    if (!content.trim()) return ''
    try {
      const prepared = preprocessMarkdown(content, cleanChat)
      return String(markdownProcessor.processSync(prepared))
    } catch {
      return ''
    }
  }, [content, cleanChat])

  if (!html) return null

  return (
    <div
      className={`prose prose-sm max-w-none break-words text-foreground prose-headings:mt-3 prose-headings:mb-1.5 prose-headings:text-[14.5px] prose-headings:font-semibold prose-p:my-1.5 prose-p:leading-7 prose-ul:my-1.5 prose-ol:my-1.5 prose-li:my-0.5 prose-table:my-2 prose-table:w-full prose-table:text-xs prose-blockquote:my-2 prose-blockquote:py-1 prose-hr:my-2 ${className}`}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  )
}
