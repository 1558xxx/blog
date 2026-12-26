import { useState, type FormEvent } from 'react'

interface BlogSource {
  collection: 'blog' | 'notes' | 'thoughts'
  title: string
  url: string
  date: string
  tags: string[]
  excerpt: string
}

interface MemorySource {
  kind: 'narrative' | 'semantic' | 'recap' | 'slot'
  title: string
  content: string
  date?: string
  tags?: string[]
}

interface AgentReply {
  query: string
  answer: string
  model: string | null
  sources: {
    blog: BlogSource[]
    memories: MemorySource[]
  }
  connected: {
    neon: boolean
    dashscope: boolean
  }
}

interface Props {
  lang?: 'zh' | 'en'
}

const SUGGESTIONS_ZH = [
  '检索我最近的对话记忆',
  '总结我最近写的 Agent 博客',
  'Agent Harness 里有哪些防坑护栏？',
  '我最近的学习重点和进展是什么？'
]

const SUGGESTIONS_EN = [
  'Recall my recent conversation memories',
  'Summarize my recent Agent blog posts',
  'What safety guards are in Agent Harness?',
  'What am I currently focusing on?'
]

const COLLECTION_BADGE: Record<BlogSource['collection'], string> = {
  blog: '博客',
  notes: '笔记',
  thoughts: '随笔'
}

const MEMORY_BADGE: Record<MemorySource['kind'], string> = {
  slot: 'L1 状态槽',
  narrative: 'L1 近期对话',
  semantic: 'L1 语义记忆',
  recap: 'L2 对话摘要'
}

/** Render simple markdown links [text](url), **bold**, `code`, and bullet lists cleanly */
function renderInlineTokens(text: string) {
  const tokens = text.split(/(\[[^\]]+\]\([^)]+\)|\*\*[^*]+\*\*|`[^`]+`)/g)
  return tokens.map((tok, i) => {
    const linkMatch = tok.match(/^\[([^\]]+)\]\(([^)]+)\)$/)
    if (linkMatch) {
      const href = linkMatch[2]
      const external = /^https?:\/\//i.test(href)
      return (
        <a
          key={i}
          href={href}
          target={external ? '_blank' : undefined}
          rel={external ? 'noreferrer' : undefined}
          className='font-medium text-primary underline decoration-primary/40 underline-offset-2 hover:decoration-primary'
        >
          {linkMatch[1]}
        </a>
      )
    }
    const boldMatch = tok.match(/^\*\*([^*]+)\*\*$/)
    if (boldMatch) {
      return (
        <strong key={i} className='font-semibold text-foreground'>
          {boldMatch[1]}
        </strong>
      )
    }
    const codeMatch = tok.match(/^`([^`]+)`$/)
    if (codeMatch) {
      return (
        <code
          key={i}
          className='mx-0.5 rounded border border-border/70 bg-muted/80 px-1.5 py-0.5 font-mono text-[12px] text-primary'
        >
          {codeMatch[1]}
        </code>
      )
    }
    return <span key={i}>{tok}</span>
  })
}

function renderAnswerLines(text: string) {
  return text.split('\n').map((line, idx) => {
    const trimmed = line.trim()
    if (!trimmed) return <div key={idx} className='h-2' />

    const bulletMatch = trimmed.match(/^[-*•]\s+(.*)$/)
    if (bulletMatch) {
      return (
        <div key={idx} className='flex items-start gap-2 pl-1 leading-relaxed'>
          <span className='mt-2 size-1.5 shrink-0 rounded-full bg-primary/70' />
          <div className='min-w-0 flex-1'>{renderInlineTokens(bulletMatch[1])}</div>
        </div>
      )
    }

    return (
      <p key={idx} className='m-0 leading-relaxed'>
        {renderInlineTokens(trimmed)}
      </p>
    )
  })
}

export default function PersonalAgentSearch({ lang = 'zh' }: Props) {
  const isEn = lang === 'en'
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [streaming, setStreaming] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [reply, setReply] = useState<AgentReply | null>(null)
  const [history, setHistory] = useState<Array<{ role: 'user' | 'assistant'; content: string }>>([])
  const [activeTab, setActiveTab] = useState<'blog' | 'memory'>('blog')
  const [showSources, setShowSources] = useState(false)

  const suggestions = isEn ? SUGGESTIONS_EN : SUGGESTIONS_ZH

  async function ask(rawQuery: string) {
    const q = rawQuery.trim()
    if (!q || loading) return
    setInput(q)
    setLoading(true)
    setStreaming(false)
    setError(null)
    setShowSources(false)

    try {
      const res = await fetch('/api/personal-agent', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ query: q, lang, history, stream: true })
      })

      const contentType = res.headers.get('content-type') ?? ''
      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { error?: string }
        setError(errData.error ?? (isEn ? 'Request failed.' : '请求失败，请稍后重试。'))
        return
      }

      // 优先走 SSE 逐字流式渲染
      if (contentType.includes('text/event-stream') && res.body) {
        setStreaming(true)
        const reader = res.body.getReader()
        const decoder = new TextDecoder()
        let buffer = ''
        let accumulated = ''
        let currentReply: AgentReply = {
          query: q,
          answer: '',
          model: null,
          sources: { blog: [], memories: [] },
          connected: { neon: false, dashscope: false }
        }
        setReply(currentReply)

        while (true) {
          const { value, done } = await reader.read()
          if (done) break
          buffer += decoder.decode(value, { stream: true })
          const blocks = buffer.split('\n\n')
          buffer = blocks.pop() ?? ''

          for (const block of blocks) {
            let evType = 'message'
            let dataStr = ''
            for (const line of block.split('\n')) {
              if (line.startsWith('event:')) evType = line.slice(6).trim()
              else if (line.startsWith('data:')) dataStr += line.slice(5).trim()
            }
            if (!dataStr) continue
            try {
              const payload = JSON.parse(dataStr) as Record<string, unknown>
              if (evType === 'meta') {
                currentReply = {
                  ...currentReply,
                  model: (payload.model as string | null) ?? null,
                  sources: (payload.sources as AgentReply['sources']) ?? currentReply.sources,
                  connected: (payload.connected as AgentReply['connected']) ?? currentReply.connected
                }
                setReply({ ...currentReply })
                if (currentReply.sources.memories.length > 0 && /对话|记忆|最近|进展|memory|recent/i.test(q)) {
                  setActiveTab('memory')
                } else {
                  setActiveTab('blog')
                }
              } else if (evType === 'delta' && typeof payload.text === 'string') {
                accumulated += payload.text
                currentReply = { ...currentReply, answer: accumulated }
                setReply({ ...currentReply })
              }
            } catch {
              // ignore malformed SSE chunk
            }
          }
        }

        if (accumulated) {
          setHistory((prev) => [
            ...prev.slice(-4),
            { role: 'user', content: q },
            { role: 'assistant', content: accumulated }
          ])
        }
        return
      }

      // 兜底兼容普通 JSON 返回
      const data = (await res.json()) as AgentReply & { error?: string }
      if (data.error) {
        setError(data.error)
        return
      }
      setReply(data)
      setHistory((prev) => [...prev.slice(-4), { role: 'user', content: q }, { role: 'assistant', content: data.answer }])
      if (data.sources.memories.length > 0 && /对话|记忆|最近|进展|memory|recent/i.test(q)) {
        setActiveTab('memory')
      } else {
        setActiveTab('blog')
      }
    } catch {
      setError(isEn ? 'Network error while contacting Personal Agent.' : '网络异常，暂时无法连接 Personal Agent。')
    } finally {
      setLoading(false)
      setStreaming(false)
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault()
    void ask(input)
  }

  return (
    <section
      aria-label='Personal Agent Search'
      className='rounded-2xl border border-border bg-background/90 p-4 shadow-sm transition-shadow hover:shadow-md sm:p-5'
    >
      {/* Header */}
      <div className='flex items-center gap-2.5'>
        <span className='relative flex size-2.5 items-center justify-center'>
          <span className='absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-60' />
          <span className='relative inline-flex size-2 rounded-full bg-emerald-500' />
        </span>
        <h2 className='m-0 text-sm font-semibold text-foreground sm:text-base'>
          {isEn ? 'Personal Agent · Blog & Memory Search' : 'Personal Agent · 博客与记忆检索'}
        </h2>
      </div>

      {/* Search Form */}
      <form onSubmit={onSubmit} className='mt-3 flex flex-col gap-2 sm:flex-row'>
        <input
          type='text'
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={
            isEn
              ? 'Ask about my blog posts or recall recent Personal Agent conversations...'
              : '搜博客内容，或问我：帮我检索最近的对话记忆、总结某篇笔记...'
          }
          className='min-w-0 flex-1 rounded-xl border border-border bg-muted/20 px-3.5 py-2.5 text-sm text-foreground outline-none transition-colors placeholder:text-muted-foreground/70 focus:border-primary focus:bg-background'
        />
        <button
          type='submit'
          disabled={loading || !input.trim()}
          className='inline-flex shrink-0 cursor-pointer items-center justify-center rounded-xl bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50'
        >
          {loading ? (isEn ? 'Searching...' : '检索思考中...') : isEn ? 'Ask Agent' : '检索 / 提问'}
        </button>
      </form>

      {/* Quick Suggestions */}
      <div className='mt-2.5 flex flex-wrap gap-1.5'>
        {suggestions.map((s) => (
          <button
            key={s}
            type='button'
            disabled={loading}
            onClick={() => void ask(s)}
            className='cursor-pointer rounded-full border border-border bg-background px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:border-primary/50 hover:text-foreground disabled:opacity-50'
          >
            {s}
          </button>
        ))}
      </div>

      {/* Error */}
      {error && (
        <div className='mt-3 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-600 dark:text-rose-300'>
          {error}
        </div>
      )}

      {/* Answer + Sources */}
      {reply && (
        <div className='mt-4 space-y-3 border-t border-border pt-4'>
          <div className='space-y-1.5 rounded-xl border border-border bg-muted/20 px-4 py-3 text-sm text-foreground'>
            {reply.answer ? (
              renderAnswerLines(reply.answer)
            ) : (
              <p className='m-0 text-xs text-muted-foreground'>
                {isEn ? 'Retrieving blog & memory...' : '正在检索博客与记忆库...'}
              </p>
            )}
            {streaming && (
              <span className='inline-block h-3.5 w-1.5 animate-pulse rounded-sm bg-primary/70 align-middle' />
            )}
          </div>

          {/* Collapsible evidence drawer (collapsed by default) */}
          {(reply.sources.blog.length > 0 || reply.sources.memories.length > 0) && (
            <div className='space-y-2'>
              <div className='flex flex-wrap items-center gap-2 text-xs'>
                <button
                  type='button'
                  onClick={() => setShowSources((v) => !v)}
                  className='inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 py-1 font-medium text-muted-foreground transition-colors hover:border-primary/50 hover:text-foreground'
                >
                  <span>
                    {showSources
                      ? isEn
                        ? 'Hide details'
                        : '收起详细来源'
                      : isEn
                        ? `Show details (${reply.sources.blog.length} posts · ${reply.sources.memories.length} memories)`
                        : `展开详细来源（${reply.sources.blog.length} 篇博客 · ${reply.sources.memories.length} 条记忆）`}
                  </span>
                  <span className='text-[10px]'>{showSources ? '▴' : '▾'}</span>
                </button>
                {history.length > 0 && (
                  <button
                    type='button'
                    onClick={() => {
                      setReply(null)
                      setHistory([])
                      setShowSources(false)
                      setInput('')
                    }}
                    className='ml-auto cursor-pointer text-[11px] text-muted-foreground hover:text-foreground'
                  >
                    {isEn ? 'Clear' : '清空对话'}
                  </button>
                )}
              </div>

              {showSources && (
                <div className='space-y-2 pt-1'>
                  <div className='flex items-center gap-2 text-xs'>
                    <button
                      type='button'
                      onClick={() => setActiveTab('blog')}
                      className={`cursor-pointer rounded-lg border px-2.5 py-1 font-medium transition-colors ${
                        activeTab === 'blog'
                          ? 'border-primary bg-primary/10 text-primary'
                          : 'border-border bg-background text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {isEn ? `Related Blog (${reply.sources.blog.length})` : `相关博客文章 (${reply.sources.blog.length})`}
                    </button>
                    <button
                      type='button'
                      onClick={() => setActiveTab('memory')}
                      className={`cursor-pointer rounded-lg border px-2.5 py-1 font-medium transition-colors ${
                        activeTab === 'memory'
                          ? 'border-primary bg-primary/10 text-primary'
                          : 'border-border bg-background text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {isEn
                        ? `Agent Memories (${reply.sources.memories.length})`
                        : `近期对话与记忆 (${reply.sources.memories.length})`}
                    </button>
                  </div>

                  {activeTab === 'blog' ? (
                    <div className='grid grid-cols-1 gap-2 sm:grid-cols-2'>
                      {reply.sources.blog.map((b) => (
                        <a
                          key={b.url}
                          href={b.url}
                          className='group flex flex-col gap-1 rounded-xl border border-border bg-background p-3 no-underline transition-colors hover:border-primary/50 hover:bg-muted/20'
                        >
                          <div className='flex items-center justify-between gap-2 text-[11px] text-muted-foreground'>
                            <span className='rounded bg-muted px-1.5 py-0.5 font-medium'>
                              {COLLECTION_BADGE[b.collection]}
                            </span>
                            <span className='font-mono'>{b.date}</span>
                          </div>
                          <div className='line-clamp-1 text-xs font-semibold text-foreground group-hover:text-primary'>
                            {b.title}
                          </div>
                          <p className='m-0 line-clamp-2 text-[11.5px] leading-relaxed text-muted-foreground'>
                            {b.excerpt}
                          </p>
                        </a>
                      ))}
                    </div>
                  ) : reply.sources.memories.length > 0 ? (
                    <div className='max-h-80 space-y-1.5 overflow-y-auto pr-1'>
                      {reply.sources.memories.map((m, i) => {
                        const cleanTitle = m.title.replace(/^(状态槽|近期对话 \/ 叙事记忆|长期记忆|近期对话摘要)\s*·?\s*/, '')
                        const cleanContent = m.content
                          .replace(/<[^>]+>/g, ' ')
                          .replace(/import\s+[\s\S]*?['"][^'"]+['"]/g, ' ')
                          .replace(/\s+/g, ' ')
                          .trim()
                        return (
                          <div
                            key={`${m.title}-${i}`}
                            className='rounded-xl border border-border bg-background px-3 py-2 text-xs'
                          >
                            <div className='flex items-center justify-between gap-2 text-[11px] text-muted-foreground'>
                              <span className='font-medium text-primary'>
                                {MEMORY_BADGE[m.kind]}
                                {cleanTitle ? ` · ${cleanTitle}` : ''}
                              </span>
                              {m.date && <span className='font-mono'>{m.date}</span>}
                            </div>
                            <p className='mt-1 mb-0 line-clamp-3 leading-relaxed text-foreground/90'>
                              {cleanContent}
                            </p>
                          </div>
                        )
                      })}
                    </div>
                  ) : (
                    <div className='rounded-xl border border-dashed border-border px-3 py-2.5 text-xs text-muted-foreground'>
                      {isEn
                        ? 'No Neon memories returned yet.'
                        : '暂未召回 Neon 记忆条目。'}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  )
}
