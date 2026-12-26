import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import MarkdownView from '@/components/common/MarkdownView'

interface ChatMsg {
  id: number
  role: 'user' | 'assistant'
  content: string
  study_date: string
  imagePreview?: string
  failed?: boolean
  retryPayload?: { text: string; image: string | null }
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

/** 从结构化 Markdown 讲义中提取分节大纲（标题 + 1 句核心要点），彻底告别把整篇总结拍扁成纯文本 */
function extractDigestOutline(md: string): Array<{ heading: string; snippet: string }> {
  const sections: Array<{ heading: string; snippet: string }> = []
  const lines = md.split('\n')
  let curHeading = ''
  let curSnippet = ''

  const pushCurrent = () => {
    if (!curHeading) return
    sections.push({
      heading: curHeading,
      snippet: curSnippet || '点击进入完整讲义查看详细拆解'
    })
  }

  for (const raw of lines) {
    const line = raw.trim()
    if (!line) continue
    if (line.startsWith('## ')) {
      pushCurrent()
      curHeading = line.slice(3).trim()
      curSnippet = ''
      continue
    }
    if (!curHeading || curSnippet) continue
    // 跳过 Markdown 表格表头和分隔线，取第一条有实际内容的要点
    if (/^\|[\s:-]+\|/.test(line)) continue
    if (line.startsWith('|')) {
      const cells = line
        .split('|')
        .map((c) => c.trim())
        .filter(Boolean)
      if (cells.length >= 2 && !/^(词句|词汇|表达)$/.test(cells[0])) {
        curSnippet = `${cells[0]}：${cells[1]}`.slice(0, 48)
      }
      continue
    }
    const clean = line
      .replace(/^[-*•\d.]+\s+/, '')
      .replace(/\*\*(.+?)\*\*/g, '$1')
      .replace(/[`>]/g, '')
      .trim()
    if (clean) {
      curSnippet = clean.length > 48 ? `${clean.slice(0, 48)}…` : clean
    }
  }
  pushCurrent()
  return sections.slice(0, 4)
}

// 已统一交由标准 GFM AST 组件 MarkdownView 渲染，不再手写正则解析 Markdown

export default function EnglishStudio() {
  const [messages, setMessages] = useState<ChatMsg[]>([])
  const [memories, setMemories] = useState<MemoryItem[]>([])
  const [digests, setDigests] = useState<DigestItem[]>([])
  const [today, setToday] = useState('')
  const [input, setInput] = useState('')
  const [pendingImage, setPendingImage] = useState<string | null>(null)
  const [enableSearch, setEnableSearch] = useState(true)
  const [loadingInit, setLoadingInit] = useState(true)
  const [sending, setSending] = useState(false)
  const [summarizing, setSummarizing] = useState(false)
  const [showMemories, setShowMemories] = useState(false)
  const [statusText, setStatusText] = useState('思考中...')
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
    setStatusText(imgToSend ? '正在识图分析...' : '思考中...')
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
          imageDataUrl: imgToSend ?? undefined,
          enableSearch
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
      let streamOk = true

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
            const payload = JSON.parse(dataStr) as {
              text?: string
              ok?: boolean
              digest?: DigestItem
            }
            if (evType === 'status' && payload.text) {
              setStatusText(payload.text)
            } else if (evType === 'delta' && payload.text) {
              acc += payload.text
              setMessages((prev) =>
                prev.map((m) => (m.id === botTempId ? { ...m, content: acc } : m))
              )
            } else if (evType === 'error' && payload.text) {
              streamOk = false
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === botTempId
                    ? {
                        ...m,
                        content: payload.text!,
                        failed: true,
                        retryPayload: { text, image: imgToSend ?? null }
                      }
                    : m
                )
              )
            } else if (evType === 'done' && payload.ok === false) {
              streamOk = false
            } else if (evType === 'digest' && payload.digest) {
              const d = payload.digest
              setDigests((prev) => [d, ...prev.filter((x) => x.study_date !== d.study_date)])
              setNotice(`已自动生成 ${d.study_date} 的学习方法总结博客，可在下方点击查看。`)
            }
          } catch {
            // ignore
          }
        }
      }

      // 只有本轮真正成功时才刷新数据库记录，避免把失败提示气泡冲掉
      if (streamOk && acc) {
        void loadAll()
      }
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
              <p className='m-0 text-sm font-medium text-foreground'>小陈你好，欢迎来到你的专属英语学习空间</p>
              <p className='mt-1.5 mb-0 text-xs leading-relaxed text-muted-foreground'>
                零基础慢慢来完全来得及，不管是背单词、看语法、拆长难句，还是直接拍试卷题目发过来，我都会一步一步讲透，并按日期帮你整理成每日学习方法笔记。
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
                      isUser ? (
                        <p className='m-0 whitespace-pre-wrap leading-relaxed'>{m.content}</p>
                      ) : (
                        <>
                          <MarkdownView content={m.content} cleanChat />
                          {m.failed && m.retryPayload && (
                            <div className='mt-2'>
                              <button
                                type='button'
                                disabled={sending}
                                onClick={() => {
                                  const rp = m.retryPayload!
                                  setMessages((prev) => prev.filter((x) => x.id !== m.id && x.id !== m.id - 1))
                                  void sendMessage(rp.text, rp.image)
                                }}
                                className='cursor-pointer rounded-lg border border-primary/40 bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary hover:bg-primary/20 disabled:opacity-50'
                              >
                                重新发送
                              </button>
                            </div>
                          )}
                        </>
                      )
                    ) : (
                      <span className='text-xs text-muted-foreground'>{statusText}</span>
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
              传图
            </button>
            <button
              type='button'
              disabled={sending}
              onClick={() => setEnableSearch((v) => !v)}
              title='开启后可自动联网查询最新河南专升本考试政策、时间与真题'
              className={`shrink-0 cursor-pointer rounded-xl border px-3 py-2.5 text-xs font-medium transition-colors disabled:opacity-50 ${
                enableSearch
                  ? 'border-primary/50 bg-primary/10 text-primary'
                  : 'border-border bg-muted/20 text-muted-foreground hover:text-foreground'
              }`}
            >
              {enableSearch ? '联网：开' : '联网：关'}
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
            {digests.map((d) => {
              const outline = extractDigestOutline(d.summary_md)
              return (
                <a
                  key={d.study_date}
                  href={`/english/${d.study_date}`}
                  className='group flex flex-col justify-between gap-3 rounded-2xl border border-border bg-background p-4 no-underline transition-all hover:border-primary/50 hover:shadow-sm'
                >
                  <div className='space-y-2.5'>
                    <div className='flex items-center justify-between text-xs text-muted-foreground'>
                      <span className='rounded-full bg-primary/10 px-2.5 py-0.5 font-mono font-semibold text-primary'>
                        {d.study_date}
                      </span>
                      <span>{d.msg_count} 条对话</span>
                    </div>
                    <h3 className='m-0 text-sm font-semibold text-foreground group-hover:text-primary'>
                      {d.title}
                    </h3>
                    {outline.length > 0 ? (
                      <ul className='m-0 list-none space-y-1.5 border-t border-border/60 pt-2.5 pl-0'>
                        {outline.map((sec, idx) => (
                          <li key={idx} className='flex items-start gap-2 text-xs leading-relaxed'>
                            <span className='mt-0.5 shrink-0 rounded bg-muted px-1.5 py-0.5 text-[11px] font-medium text-foreground'>
                              {sec.heading}
                            </span>
                            <span className='min-w-0 truncate text-muted-foreground'>
                              {sec.snippet}
                            </span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className='m-0 truncate text-xs text-muted-foreground'>
                        点击查看当天完整学习方法讲义
                      </p>
                    )}
                  </div>
                  <div className='border-t border-border/50 pt-2 text-xs font-medium text-primary'>
                    查看当天完整讲义 →
                  </div>
                </a>
              )
            })}
          </div>
        )}
      </section>
    </div>
  )
}
