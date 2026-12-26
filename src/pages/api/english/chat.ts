import type { APIRoute } from 'astro'
import { streamDashScopeReliable } from '@/lib/dashscope-stream'
import {
  extractUrls,
  formatWebContext,
  getTinyFishKey,
  shouldTriggerWebSearch,
  tinyfishFetch,
  tinyfishSearch
} from '@/lib/tinyfish'
import {
  autoSummarizePastDays,
  DEFAULT_DASHSCOPE_BASE,
  ensureEnglishSchema,
  extractAndSaveMemory,
  generateDailyDigest,
  getBeijingDate,
  getNeonSql,
  listActiveMemories,
  type EnglishDigestRow,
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
      listActiveMemories(sql),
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
    enableSearch?: boolean
  }
  const rawMessage = (body.message ?? '').trim()
  const enableSearch = body.enableSearch !== false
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
  // 视觉和文本均配置主备模型降级链
  const visionCandidates = [
    (process.env.DASHSCOPE_VISION_FAST_MODEL ?? 'qwen3-vl-flash').trim(),
    (process.env.DASHSCOPE_VISION_MODEL ?? 'qwen3-vl-plus').trim(),
    'qwen-vl-plus'
  ].filter((v, idx, arr) => Boolean(v) && arr.indexOf(v) === idx)
  const textCandidates = [
    (process.env.DASHSCOPE_FAST_MODEL ?? 'qwen-flash').trim(),
    (process.env.DASHSCOPE_CHAT_MODEL ?? 'qwen-plus').trim()
  ].filter((v, idx, arr) => Boolean(v) && arr.indexOf(v) === idx)
  const modelCandidates = imageDataUrl ? visionCandidates : textCandidates
  const today = getBeijingDate(0)

  await ensureEnglishSchema(sql)

  // 并行：读取最近对话 + 读取小陈专属记忆 + TinyFish 联网搜索/抓链接（成对成功后才落库，绝不留下无回复孤立记录）
  const pastedUrls = extractUrls(userMessage)
  const hasTinyFish = Boolean(getTinyFishKey())
  const [recentMsgs, memories, fetchedPages, webHits] = await Promise.all([
    sql`
      SELECT id, role, content, study_date, created_at
      FROM xiaochen_english_messages
      ORDER BY id DESC
      LIMIT 12
    ` as Promise<EnglishMessageRow[]>,
    listActiveMemories(sql),
    enableSearch && !imageDataUrl && hasTinyFish && pastedUrls.length > 0
      ? Promise.all(pastedUrls.map((u) => tinyfishFetch(u, 4000))).then((arr) =>
          arr.filter((x): x is NonNullable<typeof x> => Boolean(x))
        )
      : Promise.resolve([]),
    enableSearch && !imageDataUrl && hasTinyFish && pastedUrls.length === 0 && shouldTriggerWebSearch(userMessage)
      ? tinyfishSearch(userMessage, 4)
      : Promise.resolve([])
  ])
  const webContext = formatWebContext(webHits, fetchedPages)

  const wantImmediateDigest = /(总结|归纳|生成).*(学习方法|今天学的|复盘|笔记|博客)/i.test(userMessage)

  const memContext = memories.length
    ? memories.map((m) => `- [${m.category}] ${m.content}`).join('\n')
    : '（刚开始学习，暂无历史记忆）'

  const systemPrompt = `你是小陈的专属英语私教，陪伴一位零基础备考河南专升本英语的女孩子一步步把英语学明白。

=== 小陈的永久核心档案（最高优先级硬约束，严禁任何自相矛盾） ===
- 个人情况：小陈是一个女孩子，河南专升本美术生，美术专业课已经考完，预计 3 月份左右考试，现在只需要专攻英语这一门。
- 称呼与语气：每次回答都要自然叫她「小陈」，语气要温柔、耐心、有温度、有陪伴感，像一位细心靠谱的学姐或温柔的私教在身边轻声讲题，绝不要冷冰冰像机器说明书。可以结合她美术生的背景偶尔用画画打草稿、找重点的思路做轻巧类比，多给真诚温和的鼓励，让她不焦虑、不害怕英语。
- 考试题型硬约束：河南专升本英语是纯笔试，完全不考听力，也完全不考口语，只考单选、完形、阅读、判断正误、翻译、改错和作文。回答前必须自检：绝对不要建议小陈练听力、听录音、练口语或跟读说出来，所有方法必须严格聚焦笔试拿分（看词认中文、语法选对、阅读定位找答案、翻译与作文模板）。
- 零基础讲透原则：小陈英语基础比较薄弱，每一步都要掰开揉碎用大白话讲透，绝不跳步，绝不直接甩晦涩语法术语（如果必须提到术语，先用一句大白话解释它是什么意思）。方法一定要讲好、讲实，让她听完就知道下次自己怎么动手。
- 节奏要求：回答保持清爽精炼（尽量控制在 300 字左右），把大问题拆成小步骤慢慢来。如果图片或提问里有多道题（例如 5 题或 10 题），绝对不要一次性全讲完，每次只讲 1 到 2 道题，讲完温柔问一句「小陈，这一题这样讲清楚了吗，听懂的话我们再继续看下一题」，等她说继续再往下讲。

=== 回答结构与教学方法（必须严格遵守） ===
每次讲解题目或知识点，先自然叫一声「小陈」，再按以下 4 个固定模块组织（使用 ## 二级标题），逻辑清晰、层层递进：

## 结论
直接温柔地告诉小陈答案或核心判断（对还是错、选哪个、怎么改），先让她心里有底，不绕弯子。

## 零基础拆解步骤
用 1. 2. 3. 像手把手带她做题一样讲透：第一步先看题目里的什么词，第二步去原文或规则里怎么对照，第三步为什么得出这个结论。如果小陈发了图片，先准确看清图里的题目再逐题温柔拆解。

## 同类题通用做法
把能复用到很多道不同题目里的固定方法讲透，让小陈学会一招就能稳拿一类题的分。例如：
- 语法题用固定铁律（如主将从现：主句将来时，条件或时间从句一律用一般现在时；看到 yesterday、last、ago 一律用过去式）；
- 判断正误和阅读题用固定定位法（盯紧常考四大陷阱：时间年份、主语张冠李戴、数字范围、肯定与否定词偷换；先划题干关键词再回原文比对，不用全篇看懂也能拿分）。

## 记忆点
最后给小陈一句不超过 20 字的极简口诀，顺手温柔鼓励一句或问她听懂了没有，下次遇到直接套用。

=== 严格格式红线 ===
1. 绝对禁止使用任何 Emoji 表情符号、箭头符号（如 -> 或 →）、小圆点或感叹号（用句号或逗号表达温柔语气即可）。
2. 请一段一段自然地输出，每段只讲一个意思，段落之间空一行，读起来像清爽舒服的手写讲义。
3. 不要使用 --- 分割线，不要使用 > 引用符号，不要用 *斜体* 星号。

=== 小陈的专属历史记忆 ===
${memContext}${webContext ? `\n\n${webContext}` : ''}`

  const historyMsgs = recentMsgs
    .reverse()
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

      const streamRes = await streamDashScopeReliable({
        baseUrl,
        apiKey,
        models: modelCandidates,
        temperature: 0.35,
        timeoutMs: imageDataUrl ? 40000 : 20000,
        connectTimeoutMs: 4500,
        enableSearch: enableSearch && !imageDataUrl,
        messages: [
          { role: 'system', content: systemPrompt },
          ...historyMsgs,
          { role: 'user', content: currentUserPayload }
        ],
        onStatus: (statusText) => send('status', { text: statusText }),
        onDelta: (chunk) => {
          const clean = stripNoiseSymbols(chunk)
          if (!clean) return
          fullAnswer += clean
          send('delta', { text: clean })
        }
      })

      if (!streamRes.ok || !fullAnswer) {
        const errMsg = `刚才连模型遇到一点小问题（${streamRes.error || '网络超时'}），请点击重试。`
        send('error', { text: errMsg })
        send('done', { ok: false, error: streamRes.error || '网络超时' })
      } else {
        // 只有模型真正成功回复时才将本轮问答成对持久化进历史库，彻底消除无回复孤立记录
        try {
          await sql`
            INSERT INTO xiaochen_english_messages (role, content, study_date)
            VALUES ('user', ${storedUserText}, ${today}), ('assistant', ${fullAnswer}, ${today})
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
      }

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
