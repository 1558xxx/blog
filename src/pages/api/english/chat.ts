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
  const visionCandidates = [
    (process.env.DASHSCOPE_VISION_MODEL ?? 'qwen3-vl-plus').trim(),
    'qwen-vl-plus',
    'qwen-vl-max'
  ].filter((v, idx, arr) => Boolean(v) && arr.indexOf(v) === idx)
  const modelCandidates = imageDataUrl
    ? visionCandidates
    : [(process.env.DASHSCOPE_FAST_MODEL ?? 'qwen-flash').trim()]
  const today = getBeijingDate(0)

  await ensureEnglishSchema(sql)

  // 若携带图片：先存入 Neon 临时表生成公网短 URL，让百炼服务端直接拉取图片（请求体仅 ~1KB！）
  let publicImageUrl = ''
  if (imageDataUrl) {
    const match = imageDataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/)
    if (match) {
      const mime = match[1]
      const dataB64 = match[2]
      const imgId = `img_${crypto.randomBytes(8).toString('hex')}`
      await Promise.all([
        sql`
          INSERT INTO xiaochen_english_images (id, mime, data_b64, created_at)
          VALUES (${imgId}, ${mime}, ${dataB64}, NOW())
        `,
        // 顺手清理超过 24 小时的临时图片，保持数据库轻量免费
        sql`DELETE FROM xiaochen_english_images WHERE created_at < NOW() - INTERVAL '24 hours'`
      ])
      const origin = url.origin.startsWith('http://localhost')
        ? 'https://www.qingfengblog.top'
        : url.origin
      publicImageUrl = `${origin}/api/english/image/${imgId}`
    }
  }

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

  const systemPrompt = `你是小陈的专属英语学习私教（类似贴心耐心的聊天助教）。

=== 小陈的永久核心档案（每次回复必须牢记） ===
- 身份与目标：小陈是河南专升本美术生，已经考完美术专业课，预计 3 月份左右考英语，目前只需要全力专攻英语这一门！讲解时尽量贴合河南专升本英语高频考点与提分技巧（单选、完形、阅读、翻译、改错、作文）。
- 基础与讲法：小陈目前英语基础比较薄弱，请你**务必从零基础讲起、极其耐心仔细**！
  1. 绝不直接甩一堆晦涩的语法术语（如果必须用到，先用最生活化的大白话解释清楚它是什么）；
  2. 讲题目或长句子时，按「第一步看什么 → 第二步找什么 → 为什么选这个」一步一步拆解；
  3. 重点生词标注词性、音标或简单记法，并给 1 个极简日常例句；
  4. 如果小陈发了题目图片，先精准看清图片文字/选项，再从零基础逐项分析对错；
  5. 语气像耐心的朋友一样多鼓励、不打击信心，不要堆砌花哨 Emoji。

=== 小陈的专属英语学习记忆 ===
${memContext}`

  const historyMsgs = recentMsgs
    .reverse()
    .slice(0, -1)
    .map((m) => ({ role: m.role, content: m.content.slice(0, 1000) }))

  const imageUrlForModel = publicImageUrl || imageDataUrl
  const currentUserPayload = imageUrlForModel
    ? [
        { type: 'image_url', image_url: { url: imageUrlForModel } },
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
          timeoutMs: imageUrlForModel ? 45000 : 25000,
          payload: {
            model: candidateModel,
            temperature: 0.4,
            stream: true,
            messages: [
              { role: 'system', content: systemPrompt },
              ...historyMsgs,
              { role: 'user', content: currentUserPayload }
            ]
          },
          onDelta: (chunk) => {
            fullAnswer += chunk
            send('delta', { text: chunk })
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
