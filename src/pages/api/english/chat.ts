import type { APIRoute } from 'astro'
import {
  autoSummarizePastDays,
  DEFAULT_DASHSCOPE_BASE,
  ensureEnglishSchema,
  extractAndSaveMemory,
  generateDailyDigest,
  getBeijingDate,
  getNeonSql,
  type EnglishDigestRow,
  type EnglishMemoryRow,
  type EnglishMessageRow
} from '@/lib/english-db'

export const prerender = false

/** GET：加载小陈的聊天记录、专属学习记忆与每日学习方法博客（并顺手触发隔天自动总结） */
export const GET: APIRoute = async () => {
  const sql = getNeonSql()
  if (!sql) {
    return json({
      connected: false,
      today: getBeijingDate(0),
      messages: [],
      memories: [],
      digests: []
    })
  }

  try {
    await ensureEnglishSchema(sql)
    // 隔天自动总结（如果有昨天或更早未总结的聊天记录，自动归档成学习方法博客）
    await autoSummarizePastDays(sql).catch(() => 0)

    const [messages, memories, digests] = await Promise.all([
      sql`
        SELECT id, role, content, study_date, created_at
        FROM xiaochen_english_messages
        ORDER BY id DESC
        LIMIT 30
      ` as Promise<EnglishMessageRow[]>,
      sql`
        SELECT id, category, content, updated_at
        FROM xiaochen_english_memories
        ORDER BY id DESC
        LIMIT 20
      ` as Promise<EnglishMemoryRow[]>,
      sql`
        SELECT id, study_date, title, summary_md, msg_count, updated_at
        FROM xiaochen_english_digests
        ORDER BY study_date DESC
        LIMIT 30
      ` as Promise<EnglishDigestRow[]>
    ])

    return json({
      connected: true,
      today: getBeijingDate(0),
      messages: messages.reverse(),
      memories,
      digests
    })
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    return json({ error: `加载小陈英语学习库失败：${msg.slice(0, 180)}` }, 500)
  }
}

/** POST：小陈提问（SSE 流式回复 + 自动持久化聊天记录与学习记忆 + 支持口头触发立即总结） */
export const POST: APIRoute = async ({ request }) => {
  const sql = getNeonSql()
  if (!sql) {
    return json({ error: '尚未配置 NEON_DATABASE_URL。' }, 500)
  }

  const body = (await request.json().catch(() => ({}))) as {
    message?: string
  }
  const userMessage = (body.message ?? '').trim()
  if (!userMessage) {
    return json({ error: '请输入要问的英语问题。' }, 400)
  }

  const apiKey = (process.env.DASHSCOPE_API_KEY ?? '').trim()
  if (!apiKey) {
    return json({ error: '尚未配置 DASHSCOPE_API_KEY。' }, 500)
  }

  const baseUrl = (process.env.DASHSCOPE_BASE_URL ?? DEFAULT_DASHSCOPE_BASE).replace(/\/+$/, '')
  const model = (process.env.DASHSCOPE_FAST_MODEL ?? 'qwen-flash').trim()
  const today = getBeijingDate(0)

  await ensureEnglishSchema(sql)

  // 并行：写入本条用户消息 + 读取最近对话 + 读取小陈专属记忆
  const [, recentMsgs, memories] = await Promise.all([
    sql`
      INSERT INTO xiaochen_english_messages (role, content, study_date)
      VALUES ('user', ${userMessage}, ${today})
    `,
    sql`
      SELECT id, role, content, study_date, created_at
      FROM xiaochen_english_messages
      ORDER BY id DESC
      LIMIT 12
    ` as Promise<EnglishMessageRow[]>,
    sql`
      SELECT id, category, content, updated_at
      FROM xiaochen_english_memories
      ORDER BY id DESC
      LIMIT 12
    ` as Promise<EnglishMemoryRow[]>
  ])

  const wantImmediateDigest = /(总结|归纳|生成).*(学习方法|今天学的|复盘|笔记|博客)/i.test(userMessage)

  const memContext = memories.length
    ? memories.map((m) => `- [${m.category}] ${m.content}`).join('\n')
    : '（刚开始学习，暂无历史记忆）'

  const systemPrompt = `你是小陈的专属英语学习私教（类似贴心耐心的聊天助教）。
你的核心职责：
1. 帮小陈解答一切英语问题：单词辨析、语法拆解、中翻英、句子纠错、口语地道表达、长难句分析。
2. 每次回答结构清晰、简洁好懂：先直接给结论或地道说法，再给 1-2 个实用例句，如果小陈写错了要温和指出原因并给出更自然的说法。
3. 结合小陈的历史学习记忆，顺手帮他巩固之前容易错的地方。
4. 像朋友聊天一样自然，不要堆砌花哨 Emoji。

=== 小陈的专属英语学习记忆 ===
${memContext}`

  const historyMsgs = recentMsgs
    .reverse()
    .slice(0, -1)
    .map((m) => ({ role: m.role, content: m.content.slice(0, 1000) }))

  const encoder = new TextEncoder()
  const sse = new ReadableStream({
    async start(controller) {
      const send = (event: string, data: unknown) => {
        controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`))
      }

      let fullAnswer = ''
      const abortCtrl = new AbortController()
      const timer = setTimeout(() => abortCtrl.abort(), 25000)

      try {
        const res = await fetch(`${baseUrl}/chat/completions`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${apiKey}`
          },
          body: JSON.stringify({
            model,
            temperature: 0.4,
            stream: true,
            messages: [
              { role: 'system', content: systemPrompt },
              ...historyMsgs,
              { role: 'user', content: userMessage }
            ]
          }),
          signal: abortCtrl.signal
        })

        if (res.ok && res.body) {
          const reader = res.body.getReader()
          const decoder = new TextDecoder()
          let buf = ''

          while (true) {
            const { value, done } = await reader.read()
            if (done) break
            buf += decoder.decode(value, { stream: true })
            const lines = buf.split('\n')
            buf = lines.pop() ?? ''
            for (const rawLine of lines) {
              const line = rawLine.trim()
              if (!line.startsWith('data:')) continue
              const payload = line.slice(5).trim()
              if (!payload || payload === '[DONE]') continue
              try {
                const parsed = JSON.parse(payload) as {
                  choices?: Array<{ delta?: { content?: string | null } }>
                }
                const delta = parsed.choices?.[0]?.delta?.content
                if (delta) {
                  fullAnswer += delta
                  send('delta', { text: delta })
                }
              } catch {
                // ignore
              }
            }
          }
        }
      } catch {
        // handled below
      } finally {
        clearTimeout(timer)
      }

      if (!fullAnswer) {
        fullAnswer = '刚才网络稍微卡了一下，没能连上模型，请再发一次试试。'
        send('delta', { text: fullAnswer })
      }

      // 持久化助教回复 + 提炼学习记忆（若小陈口头要求总结，也立刻生成今日博客）
      try {
        await sql`
          INSERT INTO xiaochen_english_messages (role, content, study_date)
          VALUES ('assistant', ${fullAnswer}, ${today})
        `
        await extractAndSaveMemory(sql, userMessage, fullAnswer)
        if (wantImmediateDigest) {
          const digest = await generateDailyDigest(sql, today)
          if (digest) {
            send('digest', { digest })
          }
        }
      } catch {
        // non-fatal
      }

      send('done', { ok: true })
      controller.close()
    }
  })

  return new Response(sse, {
    headers: {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive'
    }
  })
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
