import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react'

interface ChatMsg {
  id: number
  role: 'user' | 'assistant'
  content: string
  study_date: string
  imagePreview?: string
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
  '河南专升本英语零基础，我现在每天应该怎么学？',
  '帮我从零基础讲一下一般现在时和一般过去时的区别',
  '帮我纠正这句英语：I very like draw picture.',
  '河南专升本英语阅读看不懂长句子怎么办？'
]

/** 前端 Canvas 双向压缩（最长边 ≤ 1024px，自适应压到 ≤ 150KB），竖拍/横拍都秒传 */
function compressImageToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('读取图片失败'))
    reader.onload = () => {
      const img = new Image()
      img.onerror = () => reject(new Error('图片格式不支持'))
      img.onload = () => {
        const maxDim = 1024
        const longest = Math.max(img.width, img.height)
        const scale = longest > maxDim ? maxDim / longest : 1
        const w = Math.max(1, Math.round(img.width * scale))
        const h = Math.max(1, Math.round(img.height * scale))
        const canvas = document.createElement('canvas')
        canvas.width = w
        canvas.height = h
        const ctx = canvas.getContext('2d')
        if (!ctx) {
          resolve(String(reader.result ?? ''))
          return
        }
        ctx.drawImage(img, 0, 0, w, h)
        let out = canvas.toDataURL('image/jpeg', 0.72)
        if (out.length > 200_000) {
          out = canvas.toDataURL('image/jpeg', 0.55)
        }
        resolve(out)
      }
      img.src = String(reader.result ?? '')
    }
    reader.readAsDataURL(file)
  })
}

/** 将当前预览图顺时针旋转 90°（方便把横拍试卷转正，大幅提升看图识题准确率） */
function rotateDataUrl90(dataUrl: string): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image()
    img.onload = () => {
      const canvas = document.createElement('canvas')
      canvas.width = img.height
      canvas.height = img.width
      const ctx = canvas.getContext('2d')
      if (!ctx) return resolve(dataUrl)
      ctx.translate(canvas.width / 2, canvas.height / 2)
      ctx.rotate(Math.PI / 2)
      ctx.drawImage(img, -img.width / 2, -img.height / 2)
      resolve(canvas.toDataURL('image/jpeg', 0.72))
    }
    img.onerror = () => resolve(dataUrl)
    img.src = dataUrl
  })
}

/** 物理清除所有 Emoji，保证聊天界面干净无表情符号 */
function stripEmojis(text: string): string {
  return text.replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, '')
}

function renderInline(text: string) {
  const tokens = stripEmojis(text).split(/(\*\*[^*]+\*\*|`[^`]+`)/g)
  return tokens.map((tok, i) => {
    const bold = tok.match(/^\*\*([^*]+)\*\*$/)
    if (bold) {
      return (
        <strong key={i} className='font-semibold text-foreground'>
          {bold[1]}
        </strong>
      )
    }
    const code = tok.match(/^`([^`]+)`$/)
    if (code) {
      return (
        <code
          key={i}
          className='mx-0.5 rounded border border-border/70 bg-muted/80 px-1.5 py-0.5 font-mono text-[12px] text-primary'
        >
          {code[1]}
        </code>
      )
    }
    return <span key={i}>{tok}</span>
  })
}

function renderSimpleText(text: string) {
  const cleanText = stripEmojis(text)
  return cleanText.split('\n').map((rawLine, idx) => {
    const trimmed = rawLine.trim()
    if (!trimmed) return <div key={idx} className='h-1.5' />

    // 过滤纯分割线 --- / ***
    if (/^[-*_]{3,}$/.test(trimmed)) {
      return <hr key={idx} className='my-2 border-border/60' />
    }

    // 二级 / 三级标题（去掉原始 # 符号，用清晰层次排版）
    const headingMatch = trimmed.match(/^#{1,4}\s+(.*)$/)
    if (headingMatch) {
      const isMain = trimmed.startsWith('## ') || trimmed.startsWith('# ')
      return (
        <div
          key={idx}
          className={`flex items-center gap-2 font-semibold text-foreground ${
            isMain ? 'mt-3 mb-1 text-[14px]' : 'mt-2 mb-0.5 text-[13px]'
          }`}
        >
          <span className='h-3.5 w-1 shrink-0 rounded-full bg-primary/80' />
          <span>{renderInline(headingMatch[1])}</span>
        </div>
      )
    }

    // 引用块（去掉原始 > 符号，渲染为柔和浅灰引用条）
    const quoteMatch = trimmed.match(/^>\s?(.*)$/)
    if (quoteMatch) {
      if (!quoteMatch[1].trim()) return null
      return (
        <div
          key={idx}
          className='my-1 rounded-r-lg border-l-2 border-primary/50 bg-muted/40 px-3 py-1.5 text-[13px] leading-relaxed text-foreground/90'
        >
          {renderInline(quoteMatch[1])}
        </div>
      )
    }

    // 有序列表（1. 2. 3.）
    const numMatch = trimmed.match(/^(\d+)\.\s+(.*)$/)
    if (numMatch) {
      return (
        <div key={idx} className='flex items-start gap-2 pl-0.5 leading-relaxed'>
          <span className='mt-0.5 inline-flex size-4 shrink-0 items-center justify-center rounded-full bg-primary/12 font-mono text-[11px] font-semibold text-primary'>
            {numMatch[1]}
          </span>
          <div className='min-w-0 flex-1'>{renderInline(numMatch[2])}</div>
        </div>
      )
    }

    // 无序列表（- / * / •）
    const bulletMatch = trimmed.match(/^[-*•]\s+(.*)$/)
    if (bulletMatch) {
      return (
        <div key={idx} className='flex items-start gap-2 pl-1 leading-relaxed'>
          <span className='mt-2 size-1.5 shrink-0 rounded-full bg-primary/70' />
          <div className='min-w-0 flex-1'>{renderInline(bulletMatch[1])}</div>
        </div>
      )
    }

    return (
      <p key={idx} className='m-0 leading-relaxed'>
        {renderInline(trimmed)}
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
  const [pendingImage, setPendingImage] = useState<string | null>(null)
  const [loadingInit, setLoadingInit] = useState(true)
  const [sending, setSending] = useState(false)
  const [summarizing, setSummarizing] = useState(false)
  const [showMemories, setShowMemories] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const chatEndRef = useRef<HTMLDivElement | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)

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

  async function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    if (!file.type.startsWith('image/')) {
      setNotice('请选择图片文件（支持手机相册照片或截屏）。')
      return
    }
    try {
      setNotice(null)
      const dataUrl = await compressImageToDataUrl(file)
      setPendingImage(dataUrl)
    } catch {
      setNotice('图片处理失败，请换一张重试。')
    }
  }

  async function sendMessage(raw: string, overrideImage?: string | null) {
    const text = raw.trim()
    const imgToSend = overrideImage !== undefined ? overrideImage : pendingImage
    if ((!text && !imgToSend) || sending) return
    setInput('')
    setPendingImage(null)
    setNotice(null)
    setSending(true)

    const displayText = text || '请帮我看看这张图里的英语题目，从零基础一步一步讲给我听。'
    const userMsg: ChatMsg = {
      id: Date.now(),
      role: 'user',
      content: displayText,
      study_date: today,
      imagePreview: imgToSend ?? undefined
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
        body: JSON.stringify({
          message: text,
          imageDataUrl: imgToSend ?? undefined
        })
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
                    {m.imagePreview && (
                      <img
                        src={m.imagePreview}
                        alt='上传的英语题目图片'
                        className='mb-2 max-h-52 w-auto rounded-xl border border-white/20 object-contain'
                      />
                    )}
                    {m.content ? (
                      <div className='space-y-1'>{renderSimpleText(m.content)}</div>
                    ) : (
                      <span className='text-xs text-muted-foreground'>正在看图思考中...</span>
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

          {pendingImage && (
            <div className='mb-2.5 flex items-center gap-3 rounded-xl border border-border bg-muted/20 p-2'>
              <img
                src={pendingImage}
                alt='待发送图片预览'
                className='h-14 w-14 rounded-lg border border-border object-cover'
              />
              <div className='min-w-0 flex-1 text-xs text-muted-foreground'>
                已选择题目图片（横拍可点「旋转」转正，识题更准）。
              </div>
              <button
                type='button'
                onClick={async () => {
                  const rotated = await rotateDataUrl90(pendingImage)
                  setPendingImage(rotated)
                }}
                className='cursor-pointer rounded-lg border border-border bg-background px-2 py-1 text-xs text-foreground hover:border-primary/50'
              >
                ↻ 旋转
              </button>
              <button
                type='button'
                onClick={() => setPendingImage(null)}
                className='cursor-pointer rounded-lg border border-border bg-background px-2 py-1 text-xs text-muted-foreground hover:text-foreground'
              >
                移除
              </button>
            </div>
          )}

          <form onSubmit={handleSubmit} className='flex items-center gap-2'>
            <input
              ref={fileInputRef}
              type='file'
              accept='image/*'
              onChange={(e) => void handleFileChange(e)}
              className='hidden'
            />
            <button
              type='button'
              disabled={sending}
              onClick={() => fileInputRef.current?.click()}
              title='从手机相册选择图片或拍照提问'
              className='shrink-0 cursor-pointer rounded-xl border border-border bg-muted/20 px-3 py-2.5 text-sm font-medium text-foreground transition-colors hover:border-primary/50 hover:bg-muted/40 disabled:opacity-50'
            >
              📷 传图
            </button>
            <input
              type='text'
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder='打字提问，或点左侧“传图”从手机相册拍题问我...'
              className='min-w-0 flex-1 rounded-xl border border-border bg-muted/20 px-3.5 py-2.5 text-sm text-foreground outline-none transition-colors focus:border-primary focus:bg-background'
            />
            <button
              type='submit'
              disabled={sending || (!input.trim() && !pendingImage)}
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
