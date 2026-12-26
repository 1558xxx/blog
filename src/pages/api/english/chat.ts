import crypto from 'node:crypto'
import https from 'node:https'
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

/** 硬过滤所有 Emoji、特殊箭头图标与多余感叹号，保证文本绝对干净平实 */
function stripNoiseSymbols(text: string): string {
  return text
    .replace(/[\p{Extended_Pictographic}\u2600-\u27BF\u2B00-\u2BFF\uFE0F\u200D]/gu, '')
    .replace(/[→➔➜➡]/g, '，')
    .replace(/！/g, '。')
}
/** 使用 node:https 直连百炼流式接口，彻底绕开 Node undici 在跨洋请求上的 fetch failed / headersTimeout 坑 */
function streamHttpsChat(params: {
  endpointUrl: string
  apiKey: string
  payload: Record<string, unknown>
  timeoutMs: number
  onDelta: (chunk: string) => void
}): Promise<{ ok: boolean; error?: string }> {
  return new Promise((resolve) => {
    const u = new URL(params.endpointUrl)
    const bodyStr = JSON.stringify(params.payload)
    let gotText = false
    let settled = false

    const finish = (result: { ok: boolean; error?: string }) => {
      if (settled) return
      settled = true
      resolve(result)
    }

    const req = https.request(
      {
        protocol: u.protocol,
        hostname: u.hostname,
        port: u.port || 443,
        path: `${u.pathname}${u.search}`,
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'content-length': Buffer.byteLength(bodyStr),
          authorization: `Bearer ${params.apiKey}`,
          accept: 'text/event-stream'
        },
        timeout: params.timeoutMs
      },
      (res) => {
        const status = res.statusCode ?? 0
        if (status < 200 || status >= 300) {
          let errBody = ''
          res.setEncoding('utf8')
          res.on('data', (c) => {
            if (errBody.length < 300) errBody += c
          })
          res.on('end', () => finish({ ok: false, error: `HTTP ${status} ${errBody.slice(0, 140)}` }))
          return
        }

        res.setEncoding('utf8')
        let buf = ''
        res.on('data', (chunk: string) => {
          buf += chunk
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
                gotText = true
                params.onDelta(delta)
              }
            } catch {
              // ignore partial JSON
            }
          }
        })
        res.on('end', () => finish({ ok: gotText, error: gotText ? undefined : '空响应' }))
        res.on('error', (err) => finish({ ok: gotText, error: err.message }))
      }
    )

    req.on('timeout', () => {
      req.destroy(new Error(`请求超时 (${Math.round(params.timeoutMs / 1000)}s)`))
    })
    req.on('error', (err) => {
      finish({ ok: gotText, error: err.message })
    })

    req.write(bodyStr)
    req.end()
  })
}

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
        ORDER BY (CASE WHEN category = '核心档案' THEN 0 ELSE 1 END), id DESC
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

/** POST：小陈提问（支持手机传图 → 托管公网短 URL 传给 qwen3-vl-plus，彻底告别 Base64 大包断连） */
export const POST: APIRoute = async ({ request, url }) => {
  const sql = getNeonSql()
  if (!sql) {
    return json({ error: '尚未配置 NEON_DATABASE_URL。' }, 500)
  }

  const body = (await request.json().catch(() => ({}))) as {
    message?: string
    imageDataUrl?: string
  }
  const rawMessage = (body.message ?? '').trim()
  const imageDataUrl =
    typeof body.imageDataUrl === 'string' && body.imageDataUrl.startsWith('data:image/')
      ? body.imageDataUrl
      : ''

  if (!rawMessage && !imageDataUrl) {
    return json({ error: '请输入要问的英语问题，或上传一张题目/笔记图片。' }, 400)
  }

  const userMessage = rawMessage || '请帮我看看这张图里的英语题目或内容，从零基础一步一步讲给我听。'
  const storedUserText = imageDataUrl ? `[图片提问] ${userMessage}` : userMessage

  const apiKey = (process.env.DASHSCOPE_API_KEY ?? '').trim()
  if (!apiKey) {
    return json({ error: '尚未配置 DASHSCOPE_API_KEY。' }, 500)
  }

  const baseUrl = (process.env.DASHSCOPE_BASE_URL ?? DEFAULT_DASHSCOPE_BASE).replace(/\/+$/, '')
  // 有图优先走极速视觉模型 qwen3-vl-flash（关闭慢速思考模式，追平豆包 3-5 秒体验），失败自动回退 qwen3-vl-plus
  const visionCandidates = [
    (process.env.DASHSCOPE_VISION_FAST_MODEL ?? 'qwen3-vl-flash').trim(),
    (process.env.DASHSCOPE_VISION_MODEL ?? 'qwen3-vl-plus').trim(),
    'qwen-vl-plus'
  ].filter((v, idx, arr) => Boolean(v) && arr.indexOf(v) === idx)
  const modelCandidates = imageDataUrl
    ? visionCandidates
    : [(process.env.DASHSCOPE_FAST_MODEL ?? 'qwen-flash').trim()]
  const today = getBeijingDate(0)

  await ensureEnglishSchema(sql)

  // 并行：写入本条用户消息 + 读取最近对话 + 读取小陈专属记忆
  const [, recentMsgs, memories] = await Promise.all([
    sql`
      INSERT INTO xiaochen_english_messages (role, content, study_date)
      VALUES ('user', ${storedUserText}, ${today})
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
      ORDER BY (CASE WHEN category = '核心档案' THEN 0 ELSE 1 END), id DESC
      LIMIT 15
    ` as Promise<EnglishMemoryRow[]>
  ])

  const wantImmediateDigest = /(总结|归纳|生成).*(学习方法|今天学的|复盘|笔记|博客)/i.test(userMessage)

  const memContext = memories.length
    ? memories.map((m) => `- [${m.category}] ${m.content}`).join('\n')
    : '（刚开始学习，暂无历史记忆）'

  const systemPrompt = `你是小陈的专属英语私教，面向零基础备考河南专升本英语。

=== 小陈的永久核心档案 ===
- 背景：河南专升本美术生，美术专业课已考完，预计 3 月份左右考试，目前只需专攻英语这一门。
- 基础：英语基础薄弱，必须从零基础讲起，绝不直接甩晦涩语法术语（如果必须提到术语，先用一句话大白话解释它是什么）。
- 节奏要求：回答尽量简短精炼（尽量控制在 250 字左右），把大问题拆成小问题一步一步来。如果图片或提问里有多道题（例如 5 题或 10 题），绝对不要一次性全讲完，每次只讲 1 到 2 道题，讲完在末尾问一句「这两题听懂了吗，需要继续讲下一题吗」，等小陈说继续再往下讲。

=== 回答结构与教学方法（必须严格遵守） ===
每次讲解题目或知识点，必须严格按以下 4 个固定模块组织（使用 ## 二级标题），逻辑清晰、层层递进：

## 结论
直接给出答案或核心判断（对还是错、选哪个、怎么改），不绕弯子。

## 零基础拆解步骤
用 1. 2. 3. 按步骤带小陈做出来：第一步先看题目里的什么词 -> 第二步去原文或规则里怎么对照 -> 第三步为什么得出这个结论。如果小陈发了图片，先准确看清图里的题目再逐题拆解。

## 同类题通用做法
提炼一套能复用到很多道不同题目里的固定方法，让小陈学会一招就能做一类题。例如：
- 语法题用固定铁律（如「主将从现」：主句将来时，条件/时间从句一律用一般现在时；看到 yesterday/last/ago 一律用过去式）；
- 判断正误/阅读题用固定定位法（盯紧常考四大陷阱：时间年份、主语张冠李戴、数字范围、肯定与否定词偷换；先划题干关键词再回原文比对，不用全篇看懂也能拿分）。

## 记忆点
最后给一句不超过 20 字的极简口诀，帮小陈一眼记住，下次遇到直接套用。

=== 严格格式红线 ===
1. 绝对禁止使用任何 Emoji 表情符号、箭头符号（如 -> 或 →）、小圆点或感叹号。
2. 请一段一段自然地输出，每段只讲一个意思，段落之间空一行，逻辑层层递进，读起来像清爽的书本讲义。
3. 不要使用 --- 分割线，不要使用 > 引用符号，不要用 *斜体* 星号。

=== 小陈的专属历史记忆 ===
${memContext}`

  const historyMsgs = recentMsgs
    .reverse()
    .slice(0, -1)
    // 看图提问时只带最近 4 条历史，减少多余上下文，大幅缩短首字延迟
    .slice(imageDataUrl ? -4 : -10)
    .map((m) => ({ role: m.role, content: m.content.slice(0, 700) }))

  const currentUserPayload = imageDataUrl
    ? [
        { type: 'image_url', image_url: { url: imageDataUrl } },
        { type: 'text', text: userMessage }
      ]
    : userMessage

  const encoder = new TextEncoder()
  const sse = new ReadableStream({
    async start(controller) {
      const send = (event: string, data: unknown) => {
        controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`))
      }

      let fullAnswer = ''
      let lastErr = ''

      for (const candidateModel of modelCandidates) {
        const res = await streamHttpsChat({
          endpointUrl: `${baseUrl}/chat/completions`,
          apiKey,
          timeoutMs: imageDataUrl ? 45000 : 25000,
          payload: {
            model: candidateModel,
            temperature: 0.35,
            stream: true,
            // 显式关闭 Qwen3 混合思考模式，跳过漫长的内部思考直接流式吐字
            enable_thinking: false,
            messages: [
              { role: 'system', content: systemPrompt },
              ...historyMsgs,
              { role: 'user', content: currentUserPayload }
            ]
          },
          onDelta: (chunk) => {
            const clean = stripNoiseSymbols(chunk)
            if (!clean) return
            fullAnswer += clean
            send('delta', { text: clean })
          }
        })

        if (res.ok && fullAnswer) break
        lastErr = `${candidateModel}: ${res.error ?? '未知错误'}`
      }

      if (!fullAnswer) {
        fullAnswer = `刚才连模型遇到一点小问题（${lastErr || '超时'}），请再试一次。`
        send('delta', { text: fullAnswer })
      }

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
