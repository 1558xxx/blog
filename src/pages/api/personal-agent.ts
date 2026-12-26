import type { APIRoute } from 'astro'
import { getCollection } from 'astro:content'
import { neon } from '@neondatabase/serverless'

export const prerender = false

interface BlogHit {
  collection: 'blog' | 'notes' | 'thoughts'
  title: string
  url: string
  date: string
  tags: string[]
  excerpt: string
  score: number
}

interface MemoryHit {
  kind: 'narrative' | 'semantic' | 'recap' | 'slot'
  title: string
  content: string
  date?: string
  tags?: string[]
}

const DEFAULT_DASHSCOPE_BASE = 'https://dashscope.aliyuncs.com/compatible-mode/v1'

export const POST: APIRoute = async ({ request }) => {
  try {
    const body = (await request.json().catch(() => ({}))) as {
      query?: string
      lang?: 'zh' | 'en'
      history?: Array<{ role: 'user' | 'assistant'; content: string }>
    }

    const query = (body.query ?? '').trim()
    const lang = body.lang === 'en' ? 'en' : 'zh'
    const history = Array.isArray(body.history) ? body.history.slice(-6) : []

    if (!query) {
      return json({ error: lang === 'en' ? 'Please enter a question.' : '请输入要检索或提问的内容。' }, 400)
    }

    const neonUrl = (process.env.NEON_DATABASE_URL ?? '').trim()
    const dashscopeKey = (process.env.DASHSCOPE_API_KEY ?? '').trim()
    const dashscopeBase = (process.env.DASHSCOPE_BASE_URL ?? DEFAULT_DASHSCOPE_BASE).replace(/\/+$/, '')
    const chatModel = (process.env.DASHSCOPE_CHAT_MODEL ?? 'qwen-plus').trim()
    const embedModel = (process.env.DASHSCOPE_EMBEDDING_MODEL ?? 'text-embedding-v3').trim()

    // 1. 并行检索站内博客 + 计算 1024 维向量（若已配置百炼 Key）
    const [blogHits, queryEmbedding] = await Promise.all([
      searchBlogContent(query, lang, 5),
      dashscopeKey ? fetchEmbedding1024(dashscopeBase, dashscopeKey, embedModel, query) : Promise.resolve(null)
    ])

    // 2. 直连 Personal Agent 的 Neon PostgreSQL + pgvector 记忆库
    let memories: MemoryHit[] = []
    let neonConnected = false
    if (neonUrl) {
      const neonRes = await queryNeonMemories(neonUrl, query, queryEmbedding)
      memories = neonRes.memories
      neonConnected = neonRes.connected
    }

    // 3. 调用百炼 Qwen 综合博客内容与 Personal Agent 记忆生成回答
    let answer = ''
    let usedModel: string | null = null
    let dashscopeConnected = false

    if (dashscopeKey) {
      const llmRes = await callDashScopeChat({
        baseUrl: dashscopeBase,
        apiKey: dashscopeKey,
        model: chatModel,
        query,
        lang,
        history,
        blogHits,
        memories
      })
      if (llmRes) {
        answer = llmRes.text
        usedModel = llmRes.model
        dashscopeConnected = true
      }
    }

    // 4. 若尚未配置百炼 Key 或模型调用超时，优雅降级为结构化检索结果
    if (!answer) {
      answer = buildFallbackAnswer(query, lang, blogHits, memories, {
        hasNeon: Boolean(neonUrl),
        hasDashScope: Boolean(dashscopeKey)
      })
    }

    return json({
      query,
      answer,
      model: usedModel,
      sources: {
        blog: blogHits.map(({ score: _s, ...rest }) => rest),
        memories
      },
      connected: {
        neon: neonConnected,
        dashscope: dashscopeConnected
      }
    })
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    return json({ error: `Personal Agent 请求处理失败：${msg.slice(0, 200)}` }, 500)
  }
}

function json(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'cache-control': 'no-store',
      'content-type': 'application/json; charset=utf-8'
    }
  })
}

async function fetchEmbedding1024(
  baseUrl: string,
  apiKey: string,
  model: string,
  text: string
): Promise<number[] | null> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 8000)
  try {
    const res = await fetch(`${baseUrl}/embeddings`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model,
        input: text.slice(0, 2000),
        dimensions: 1024
      }),
      signal: controller.signal
    })
    if (!res.ok) return null
    const data = (await res.json()) as { data?: Array<{ embedding?: number[] }> }
    const vec = data.data?.[0]?.embedding
    return Array.isArray(vec) && vec.length === 1024 ? vec : null
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

async function queryNeonMemories(
  databaseUrl: string,
  query: string,
  embedding1024: number[] | null
): Promise<{ memories: MemoryHit[]; connected: boolean }> {
  try {
    const sql = neon(databaseUrl)
    const memories: MemoryHit[] = []
    const vecLit = embedding1024 ? `[${embedding1024.join(',')}]` : null

    // L1.1 State Slots（最新权威状态，如近期博客输出、当前项目）
    const slots = (await sql`
      SELECT key, value, updated_at
      FROM l1_state_slots
      ORDER BY updated_at DESC
      LIMIT 6
    `) as Array<{ key: string; value: string; updated_at: string | Date }>

    for (const r of slots) {
      memories.push({
        kind: 'slot',
        title: `状态槽 · ${r.key}`,
        content: r.value,
        date: toIsoDate(r.updated_at)
      })
    }

    // L1.2 Narrative Stream（近期对话与事件记忆流：向量相似度 + 10 天半衰期衰减）
    const narratives = vecLit
      ? ((await sql`
          SELECT content, tags, created_at
          FROM l1_narrative_stream
          ORDER BY (
            POWER(0.5, GREATEST(0, EXTRACT(EPOCH FROM (NOW() - created_at))) / 864000.0) * 0.65 +
            COALESCE(GREATEST(0, 1 - (embedding <=> ${vecLit}::vector)), 0.3) * 0.35
          ) DESC
          LIMIT 6
        `) as Array<{ content: string; tags: string[]; created_at: string | Date }>)
      : ((await sql`
          SELECT content, tags, created_at
          FROM l1_narrative_stream
          ORDER BY created_at DESC
          LIMIT 6
        `) as Array<{ content: string; tags: string[]; created_at: string | Date }>)

    for (const r of narratives) {
      memories.push({
        kind: 'narrative',
        title: '近期对话 / 叙事记忆',
        content: r.content,
        date: toIsoDate(r.created_at),
        tags: Array.isArray(r.tags) ? r.tags : []
      })
    }

    // L1.3 Semantic Memory（长期语义偏好与知识）
    const semantics = vecLit
      ? ((await sql`
          SELECT topic, content, updated_at
          FROM l1_semantic_memory
          ORDER BY (embedding <=> ${vecLit}::vector) ASC
          LIMIT 4
        `) as Array<{ topic: string; content: string; updated_at: string | Date }>)
      : ((await sql`
          SELECT topic, content, updated_at
          FROM l1_semantic_memory
          WHERE topic ILIKE ${'%' + query.slice(0, 40) + '%'} OR content ILIKE ${'%' + query.slice(0, 40) + '%'}
          ORDER BY updated_at DESC
          LIMIT 4
        `) as Array<{ topic: string; content: string; updated_at: string | Date }>)

    for (const r of semantics) {
      memories.push({
        kind: 'semantic',
        title: `长期记忆 · ${r.topic}`,
        content: r.content,
        date: toIsoDate(r.updated_at)
      })
    }

    // L2 Rolling Recaps（最近对话的 6 维滚动摘要）
    const recaps = (await sql`
      SELECT session_id, goal, state, decisions, next_steps, created_at
      FROM l2_rolling_recaps
      ORDER BY created_at DESC
      LIMIT 4
    `) as Array<{
      session_id: string
      goal: string
      state: string
      decisions: unknown
      next_steps: unknown
      created_at: string | Date
    }>

    for (const r of recaps) {
      const decisions = Array.isArray(r.decisions) ? r.decisions.slice(0, 3).join('；') : ''
      const next = Array.isArray(r.next_steps) ? r.next_steps.slice(0, 2).join('；') : ''
      const summary = [
        `目标：${r.goal}`,
        `当前状态：${r.state}`,
        decisions ? `决策：${decisions}` : '',
        next ? `下一步：${next}` : ''
      ]
        .filter(Boolean)
        .join(' | ')
      memories.push({
        kind: 'recap',
        title: `近期对话摘要 · ${r.session_id.slice(0, 12)}`,
        content: summary,
        date: toIsoDate(r.created_at)
      })
    }

    return { memories, connected: true }
  } catch {
    return { memories: [], connected: false }
  }
}

async function callDashScopeChat(params: {
  baseUrl: string
  apiKey: string
  model: string
  query: string
  lang: 'zh' | 'en'
  history: Array<{ role: 'user' | 'assistant'; content: string }>
  blogHits: BlogHit[]
  memories: MemoryHit[]
}): Promise<{ text: string; model: string } | null> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 20000)

  const blogContext = params.blogHits.length
    ? params.blogHits
        .map(
          (b, i) =>
            `[博客 ${i + 1}] 《${b.title}》（${b.date}，路径：${b.url}，标签：${b.tags.join(', ') || '无'}）\n摘要片段：${b.excerpt}`
        )
        .join('\n\n')
    : '（当前关键词未直接命中站内文章，但可参考站内最新文章或记忆）'

  const memContext = params.memories.length
    ? params.memories
        .map((m, i) => `[记忆 ${i + 1} · ${m.title}${m.date ? ` · ${m.date}` : ''}] ${m.content}`)
        .join('\n')
    : '（暂未检索到对应的 Personal Agent Neon 记忆条目）'

  const systemPrompt =
    params.lang === 'en'
      ? `You are Qinghuan's Personal Agent embedded on 清欢的博客 (qingfengblog.top).
Answer concisely using the retrieved blog posts and Personal Agent memories (recent conversations, state slots, semantic memories, and recaps) below.
- Always cite matching blog posts using markdown links like [Title](/blog/...).
- When the user asks about recent conversations or progress, prioritize the retrieved Personal Agent memories.
- Never fabricate posts or memories that are not in the context.

=== Retrieved Blog Posts ===
${blogContext}

=== Retrieved Personal Agent Memories (Neon Track A) ===
${memContext}`
      : `你是接入在清欢的博客（qingfengblog.top）首页的 Personal Agent。
请结合下面检索到的【站内博客内容】与【Personal Agent 记忆库（含近期对话、状态槽、长期语义记忆与对话摘要）】简洁、准确地回答用户问题：
1. 提到站内博客文章时，使用 Markdown 链接标注出处，例如 [文章标题](/blog/...)。
2. 如果用户在问最近的对话、最近在做什么、博客记忆等，优先基于【Personal Agent 记忆库】如实归纳，并关联到相关博客文章。
3. 严禁编造上下文里不存在的文章或对话记录；如果记忆库为空，直接基于博客内容回答并如实说明。
4. 表达风格要求（必须严格遵守）：像真实工程师自然交流一样说话，不要滥用「」或“”引号去框普通名词，不要使用 ✅、🌟、📌 等 Emoji，不要用“简言之”“综上所述”“值得注意的是”等 AI 套话，直接讲重点。

=== 检索到的站内博客内容 ===
${blogContext}

=== 检索到的 Personal Agent 记忆（Neon Track A） ===
${memContext}`

  const messages = [
    { role: 'system', content: systemPrompt },
    ...params.history.map((h) => ({ role: h.role, content: h.content.slice(0, 1200) })),
    { role: 'user', content: params.query }
  ]

  try {
    const res = await fetch(`${params.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${params.apiKey}`
      },
      body: JSON.stringify({
        model: params.model,
        messages,
        temperature: 0.3
      }),
      signal: controller.signal
    })
    if (!res.ok) return null
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string | null } }>
    }
    const text = (data.choices?.[0]?.message?.content ?? '').trim()
    return text ? { text, model: params.model } : null
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

function buildFallbackAnswer(
  query: string,
  lang: 'zh' | 'en',
  blogHits: BlogHit[],
  memories: MemoryHit[],
  cfg: { hasNeon: boolean; hasDashScope: boolean }
): string {
  const lines: string[] = []
  if (lang === 'en') {
    lines.push(`Retrieved results for **"${query}"**:`)
  } else {
    lines.push(`已为你检索与 **「${query}」** 相关的站内博客与记忆：`)
  }

  if (blogHits.length > 0) {
    lines.push('')
    lines.push(lang === 'en' ? '**Related Blog Posts:**' : '**相关博客内容：**')
    for (const b of blogHits.slice(0, 4)) {
      lines.push(`- [${b.title}](${b.url})（${b.date}）— ${b.excerpt.slice(0, 110)}`)
    }
  }

  if (memories.length > 0) {
    lines.push('')
    lines.push(lang === 'en' ? '**Personal Agent Memories:**' : '**Personal Agent 近期记忆：**')
    for (const m of memories.slice(0, 4)) {
      lines.push(`- **${m.title}**${m.date ? `（${m.date}）` : ''}：${m.content.slice(0, 140)}`)
    }
  }

  if (!cfg.hasDashScope || !cfg.hasNeon) {
    lines.push('')
    lines.push(
      lang === 'en'
        ? '> Tip: Set `NEON_DATABASE_URL` and `DASHSCOPE_API_KEY` in Vercel Environment Variables to enable full Qwen synthesis and live Neon memory recall.'
        : '> 提示：当前为离线检索模式。在 Vercel 环境变量中配置 `NEON_DATABASE_URL` 与 `DASHSCOPE_API_KEY` 后，即可实时联动你的 Neon 记忆库与千问大模型进行对话总结。'
    )
  }

  return lines.join('\n')
}

async function searchBlogContent(query: string, lang: 'zh' | 'en', limit: number): Promise<BlogHit[]> {
  const [blogPosts, notesEntries, thoughtsEntries] = await Promise.all([
    getCollection('blog', ({ data }) => !data.draft),
    getCollection('notes', ({ data }) => !data.draft),
    getCollection('thoughts', ({ data }) => !data.draft)
  ])

  const docs = [
    ...blogPosts.map((entry) => ({
      collection: 'blog' as const,
      title: entry.data.title,
      description: entry.data.description ?? '',
      url: `${lang === 'en' ? '/en' : ''}/blog/${encodeURI(entry.id)}`,
      date: formatDate(entry.data.publishDate),
      tags: entry.data.tags ?? [],
      body: normalizeBody((entry as { body?: string }).body ?? '')
    })),
    ...notesEntries.map((entry) => ({
      collection: 'notes' as const,
      title: entry.data.title,
      description: entry.data.description ?? '',
      url: `/notes/${encodeURI(entry.id)}`,
      date: formatDate(entry.data.date),
      tags: entry.data.tags ?? [],
      body: normalizeBody((entry as { body?: string }).body ?? '')
    })),
    ...thoughtsEntries.map((entry) => ({
      collection: 'thoughts' as const,
      title: entry.data.title,
      description: entry.data.description ?? '',
      url: `/thoughts/${encodeURI(entry.id)}`,
      date: formatDate(entry.data.date),
      tags: entry.data.tags ?? [],
      body: normalizeBody((entry as { body?: string }).body ?? '')
    }))
  ]

  const tokens = extractTokens(query)
  const scored: BlogHit[] = []

  for (const doc of docs) {
    const titleLower = doc.title.toLowerCase()
    const descLower = doc.description.toLowerCase()
    const tagsLower = doc.tags.join(' ').toLowerCase()
    const bodyLower = doc.body.toLowerCase()

    let score = 0
    for (const tk of tokens) {
      if (titleLower.includes(tk)) score += 12
      if (tagsLower.includes(tk)) score += 8
      if (descLower.includes(tk)) score += 6
      if (bodyLower.includes(tk)) score += 3
    }

    if (score > 0) {
      scored.push({
        collection: doc.collection,
        title: doc.title,
        url: doc.url,
        date: doc.date,
        tags: doc.tags,
        excerpt: buildExcerpt(doc.body, doc.description, tokens),
        score
      })
    }
  }

  // 如果提问比较泛（如“我最近写了什么”“检索最近对话”），兜底返回最新 4 篇博客文章供模型参考
  if (scored.length === 0) {
    return docs
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, Math.min(4, limit))
      .map((doc) => ({
        collection: doc.collection,
        title: doc.title,
        url: doc.url,
        date: doc.date,
        tags: doc.tags,
        excerpt: (doc.description || doc.body).slice(0, 220),
        score: 1
      }))
  }

  return scored
    .sort((a, b) => b.score - a.score || b.date.localeCompare(a.date))
    .slice(0, limit)
}

function extractTokens(query: string): string[] {
  const lower = query.toLowerCase().trim()
  const parts = lower.split(/[\s,，。？！?!、/|]+/).filter((s) => s.length >= 2)
  const cjkBigrams: string[] = []
  for (const seg of lower.match(/[\u4e00-\u9fff]{2,}/g) ?? []) {
    cjkBigrams.push(seg)
    if (seg.length > 2) {
      for (let i = 0; i < seg.length - 1; i++) {
        cjkBigrams.push(seg.slice(i, i + 2))
      }
    }
  }
  return [...new Set([lower, ...parts, ...cjkBigrams])].filter((s) => s.length >= 2).slice(0, 20)
}

function buildExcerpt(body: string, description: string, tokens: string[]): string {
  const lower = body.toLowerCase()
  for (const tk of tokens) {
    const idx = lower.indexOf(tk)
    if (idx >= 0) {
      const start = Math.max(0, idx - 60)
      const end = Math.min(body.length, idx + 180)
      return (start > 0 ? '…' : '') + body.slice(start, end).trim() + (end < body.length ? '…' : '')
    }
  }
  return (description || body).slice(0, 220)
}

function normalizeBody(raw: string): string {
  return raw
    .replace(/^---[\s\S]*?---/, ' ')
    .replace(/^import\s+.*$/gm, ' ')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[#>*`_\[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function formatDate(d: Date): string {
  return d instanceof Date && !Number.isNaN(d.getTime()) ? d.toISOString().slice(0, 10) : ''
}

function toIsoDate(val: string | Date | null | undefined): string {
  if (!val) return ''
  const d = val instanceof Date ? val : new Date(val)
  return Number.isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10)
}
