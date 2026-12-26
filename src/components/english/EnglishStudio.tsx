import { useEffect, useRef, useState, type FormEvent } from 'react'

interface ChatMsg {
  id: number
  role: 'user' | 'assistant'
  content: string
  study_date: string
}

interface MemoryItem {
  id: number
  category: string
  content: string
  updated_at: string
}

interface DigestItem {
  id: number
  study_date: string
  title: string
  summary_md: string
  msg_count: number
  updated_at: string
}

const QUICK_PROMPTS = [
  '帮我纠正这句英语：I very like play basketball.',
  '地道口语里“我有点累了”除了 I am tired 还能怎么说？',
  '帮我拆解一下定语从句怎么用才不晕',
  '用英文和我模拟一段点咖啡的日常对话'
]

function renderSimpleText(text: string) {
  return text.split('\n').map((line, idx) => {
    const trimmed = line.trim()
    if (!trimmed) return <div key={idx} className='h-1.5' />
    const tokens = trimmed.split(/(\*\*[^*]+\*\*|`[^`]+`)/g)
    return (
      <p key={idx} className='m-0 leading-relaxed'>
        {tokens.map((tok, i) => {
          const bold = tok.match(/^\*\*([^*]+)\*\*$/)
          if (bold) return <strong key={i}>{bold[1]}</strong>
          const code = tok.match(/^`([^`]+)`$/)
          if (code) {
            return (
              <code key={i} className='mx-0.5 rounded bg-muted px-1 py-0.5 font-mono text-[12px]'>
                {code[1]}
              </code>
            )
          }
          return <span key={i}>{tok}</span>
        })}
      </p>
    )
  })
}

export default function EnglishStudio() {
  const [messages, setMessages] = useState<ChatMsg[]>([])
  const [memories, setMemories] = useState<MemoryItem[]>([])
  const [digests, setDigests] = useState<DigestItem[]>([])
  const [today, setToday] = useState('')
  const [input, setInput] = useState('')
  const [loadingInit, setLoadingInit] = useState(true)
  const [sending, setSending] = useState(false)
  const [summarizing, setSummarizing] = useState(false)
  const [showMemories, setShowMemories] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const chatEndRef = useRef<HTMLDivElement | null>(null)

  async function loadAll() {
    try {
      const res = await fetch('/api/english/chat')
      const data = (await res.json()) as {
        today?: string
        messages?: ChatMsg[]
        memories?: MemoryItem[]
        digests?: DigestItem[]
        error?: string
      }
      if (data.error) {
        setNotice(data.error)
      } else {
        setToday(data.today ?? '')
        setMessages(data.messages ?? [])
        setMemories(data.memories ?? [])
        setDigests(data.digests ?? [])
      }
    } catch {
      setNotice('加载学习数据失败，请刷新重试。')
    } finally {
      setLoadingInit(false)
    }
  }

  useEffect(() => {
    void loadAll()
  }, [])

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }, [messages.length, sending])

  async function sendMessage(raw: string) {
    const text = raw.trim()
    if (!text || sending) return
    setInput('')
    setNotice(null)
    setSending(true)

    const userMsg: ChatMsg = {
      id: Date.now(),
      role: 'user',
      content: text,
      study_date: today
    }
    const botTempId = Date.now() + 1
    const botMsg: ChatMsg = {
      id: botTempId,
      role: 'assistant',
      content: '',
      study_date: today
    }
    setMessages((prev) => [...prev, userMsg, botMsg])

    try {
      const res = await fetch('/api/english/chat', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ message: text })
      })

      if (!res.ok || !res.body) {
        const err = (await res.json().catch(() => ({}))) as { error?: string }
        setNotice(err.error ?? '发送失败，请稍后重试。')
        setMessages((prev) => prev.filter((m) => m.id !== botTempId))
        return
      }

      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''
      let acc = ''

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
            const payload = JSON.parse(dataStr) as { text?: string; digest?: DigestItem }
            if (evType === 'delta' && payload.text) {
              acc += payload.text
              setMessages((prev) =>
                prev.map((m) => (m.id === botTempId ? { ...m, content: acc } : m))
              )
            } else if (evType === 'digest' && payload.digest) {
              const d = payload.digest
              setDigests((prev) => [d, ...prev.filter((x) => x.study_date !== d.study_date)])
              setNotice(`已自动生成 ${d.study_date} 的学习方法总结博客，可在下方点击查看！`)
            }
          } catch {
            // ignore
          }
        }
      }

      // 刷新最新记忆条数
      void loadAll()
    } catch {
      setNotice('网络异常，请稍后再试。')
    } finally {
      setSending(false)
    }
  }

  async function triggerDigestNow() {
    if (summarizing) return
    setSummarizing(true)
    setNotice(null)
    try {
      const res = await fetch('/api/english/digest', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ date: today })
      })
      const data = (await res.json()) as { digest?: DigestItem; error?: string }
      if (!res.ok || data.error || !data.digest) {
        setNotice(data.error ?? '生成总结失败。')
        return
      }
      const d = data.digest
      setDigests((prev) => [d, ...prev.filter((x) => x.study_date !== d.study_date)])
      setNotice(`已把 ${d.study_date} 的聊天记录总结成学习博客《${d.title}》，点击下方日期即可阅读！`)
    } catch {
      setNotice('网络异常，生成总结失败。')
    } finally {
      setSummarizing(false)
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault()
    void sendMessage(input)
  }

  return (
    <div className='space-y-8'>
      {/* 1. 类似 QQ Bot 的专属英语聊天窗口 */}
      <section className='overflow-hidden rounded-2xl border border-border bg-background shadow-sm'>
        <div className='flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/30 px-4 py-3'>
          <div className='flex items-center gap-2.5'>
            <span className='relative flex size-2.5 items-center justify-center'>
              <span className='absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-60' />
              <span className='relative inline-flex size-2 rounded-full bg-emerald-500' />
            </span>
            <div>
              <h2 className='m-0 text-sm font-semibold text-foreground'>小陈的专属英语助教</h2>
              <p className='m-0 text-[11px] text-muted-foreground'>
                独立记忆库 · 有不懂随时问 · 默认隔天自动总结，也可随时点击右侧立即总结
              </p>
            </div>
          </div>
          <div className='flex items-center gap-2'>
            <button
              type='button'
              onClick={() => setShowMemories((v) => !v)}
              className='cursor-pointer rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:border-primary/50 hover:text-foreground'
            >
              学习记忆 ({memories.length}) {showMemories ? '▴' : '▾'}
            </button>
            <button
              type='button'
              disabled={summarizing}
              onClick={() => void triggerDigestNow()}
              className='cursor-pointer rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50'
            >
              {summarizing ? '正在总结...' : '立即总结今天的方法'}
            </button>
          </div>
        </div>

        {/* 可折叠的专属学习记忆抽屉 */}
        {showMemories && (
          <div className='border-b border-border bg-muted/15 px-4 py-3'>
            {memories.length === 0 ? (
              <p className='m-0 text-xs text-muted-foreground'>
                还没有记录到专属学习记忆。多和助教聊几句英语问题，它会自动记住你的薄弱语法和重点词汇。
              </p>
            ) : (
              <div className='flex flex-wrap gap-1.5'>
                {memories.map((m) => (
                  <span
                    key={m.id}
                    className='inline-flex items-center gap-1 rounded-full border border-border bg-background px-2.5 py-1 text-xs text-foreground'
                  >
                    <span className='font-semibold text-primary'>{m.category}</span>
                    <span className='text-muted-foreground'>·</span>
                    <span>{m.content}</span>
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        {/* 聊天消息流 */}
        <div className='h-[400px] space-y-3 overflow-y-auto bg-muted/10 px-4 py-4'>
          {loadingInit ? (
            <p className='text-center text-xs text-muted-foreground'>正在加载聊天记录...</p>
          ) : messages.length === 0 ? (
            <div className='mx-auto max-w-md rounded-2xl border border-dashed border-border bg-background p-5 text-center'>
              <p className='m-0 text-sm font-medium text-foreground'>你好小陈，欢迎来到你的专属英语学习空间</p>
              <p className='mt-1.5 mb-0 text-xs leading-relaxed text-muted-foreground'>
                不管是背单词、改句子、拆长难句还是练口语，都可以直接在这里发消息问我。我会记住你的薄弱点，并按日期帮你沉淀成每日学习方法博客。
              </p>
            </div>
          ) : (
            messages.map((m) => {
              const isUser = m.role === 'user'
              return (
                <div key={m.id} className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}>
                  <div
                    className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm shadow-xs ${
                      isUser
                        ? 'rounded-br-sm bg-primary text-primary-foreground'
                        : 'rounded-bl-sm border border-border bg-background text-foreground'
                    }`}
                  >
                    {m.content ? (
                      <div className='space-y-1'>{renderSimpleText(m.content)}</div>
                    ) : (
                      <span className='text-xs text-muted-foreground'>思考中...</span>
                    )}
                    <div
                      className={`mt-1 text-right font-mono text-[10px] ${
                        isUser ? 'text-primary-foreground/75' : 'text-muted-foreground'
                      }`}
                    >
                      {m.study_date}
                    </div>
                  </div>
                </div>
              )
            })
          )}
          <div ref={chatEndRef} />
        </div>

        {/* 快捷提问 + 输入框 */}
        <div className='border-t border-border bg-background p-3 sm:p-4'>
          <div className='mb-2.5 flex flex-wrap gap-1.5'>
            {QUICK_PROMPTS.map((p) => (
              <button
                key={p}
                type='button'
                disabled={sending}
                onClick={() => void sendMessage(p)}
                className='cursor-pointer rounded-full border border-border bg-muted/30 px-2.5 py-1 text-[11.5px] text-muted-foreground transition-colors hover:border-primary/50 hover:text-foreground disabled:opacity-50'
              >
                {p}
              </button>
            ))}
          </div>

          {notice && (
            <div className='mb-2.5 rounded-xl border border-primary/30 bg-primary/5 px-3 py-2 text-xs text-foreground'>
              {notice}
            </div>
          )}

          <form onSubmit={handleSubmit} className='flex gap-2'>
            <input
              type='text'
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder='输入你的英语问题、想翻译的句子，或说“帮我总结今天的学习方法”...'
              className='min-w-0 flex-1 rounded-xl border border-border bg-muted/20 px-3.5 py-2.5 text-sm text-foreground outline-none transition-colors focus:border-primary focus:bg-background'
            />
            <button
              type='submit'
              disabled={sending || !input.trim()}
              className='shrink-0 cursor-pointer rounded-xl bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50'
            >
              {sending ? '回复中...' : '发送'}
            </button>
          </form>
        </div>
      </section>

      {/* 2. 二级学习博客：按日期归档的每日学习方法总结 */}
      <section className='space-y-3'>
        <div className='flex flex-wrap items-baseline justify-between gap-2'>
          <div>
            <h2 className='m-0 text-lg font-semibold text-foreground'>每日英语学习方法归档</h2>
            <p className='mt-0.5 mb-0 text-xs text-muted-foreground'>
              按日期沉淀每天的聊天记录，点击任意一天即可查看当天的核心词句、纠错与学习方法
            </p>
          </div>
          <span className='font-mono text-xs text-muted-foreground'>共 {digests.length} 篇</span>
        </div>

        {digests.length === 0 ? (
          <div className='rounded-2xl border border-dashed border-border bg-background p-6 text-center text-xs text-muted-foreground'>
            暂无每日学习博客。先在上方和助教聊几句英语，隔天会自动生成，或直接点击右上角「立即总结今天的方法」立刻生成第一篇！
          </div>
        ) : (
          <div className='grid grid-cols-1 gap-3 sm:grid-cols-2'>
            {digests.map((d) => (
              <a
                key={d.study_date}
                href={`/english/${d.study_date}`}
                className='group flex flex-col justify-between gap-2 rounded-2xl border border-border bg-background p-4 no-underline transition-all hover:border-primary/50 hover:shadow-sm'
              >
                <div className='space-y-1.5'>
                  <div className='flex items-center justify-between text-xs text-muted-foreground'>
                    <span className='rounded-full bg-primary/10 px-2.5 py-0.5 font-mono font-semibold text-primary'>
                      {d.study_date}
                    </span>
                    <span>{d.msg_count} 条对话</span>
                  </div>
                  <h3 className='m-0 text-sm font-semibold text-foreground group-hover:text-primary'>
                    {d.title}
                  </h3>
                  <p className='m-0 line-clamp-2 text-xs leading-relaxed text-muted-foreground'>
                    {d.summary_md.replace(/[#>*`-]/g, ' ').replace(/\s+/g, ' ').trim()}
                  </p>
                </div>
                <div className='text-xs font-medium text-primary'>查看当天学习方法 →</div>
              </a>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
