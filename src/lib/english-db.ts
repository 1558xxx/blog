import { neon } from '@neondatabase/serverless'

export interface EnglishMessageRow {
  id: number
  role: 'user' | 'assistant'
  content: string
  study_date: string
  created_at: string
}

export interface EnglishMemoryRow {
  id: number
  category: string
  content: string
  updated_at: string
}

export interface EnglishDigestRow {
  id: number
  study_date: string
  title: string
  summary_md: string
  msg_count: number
  updated_at: string
}

export const DEFAULT_DASHSCOPE_BASE = 'https://dashscope.aliyuncs.com/compatible-mode/v1'

let schemaReady = false

export function getNeonSql() {
  const url = (process.env.NEON_DATABASE_URL ?? '').trim()
  if (!url) return null
  return neon(url)
}

export type NeonSql = NonNullable<ReturnType<typeof getNeonSql>>

/** 获取北京时间（UTC+8）当天日期 YYYY-MM-DD */
export function getBeijingDate(offsetDays = 0): string {
  const now = new Date(Date.now() + 8 * 3600 * 1000 + offsetDays * 86400 * 1000)
  return now.toISOString().slice(0, 10)
}

/** 自动初始化小陈专属的 3 张隔离表（与站长个人记忆表完全隔离） */
export async function ensureEnglishSchema(sql: NeonSql): Promise<void> {
  if (schemaReady) return
  await sql`
    CREATE TABLE IF NOT EXISTS xiaochen_english_messages (
      id SERIAL PRIMARY KEY,
      role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
      content TEXT NOT NULL,
      study_date TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `
  await sql`
    CREATE INDEX IF NOT EXISTS idx_xc_eng_msg_date
    ON xiaochen_english_messages (study_date DESC, id ASC)
  `
  await sql`
    CREATE TABLE IF NOT EXISTS xiaochen_english_memories (
      id SERIAL PRIMARY KEY,
      category TEXT NOT NULL DEFAULT '学习偏好',
      content TEXT NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `
  await sql`
    CREATE TABLE IF NOT EXISTS xiaochen_english_digests (
      id SERIAL PRIMARY KEY,
      study_date TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      summary_md TEXT NOT NULL,
      msg_count INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `
  await sql`
    CREATE TABLE IF NOT EXISTS xiaochen_english_images (
      id TEXT PRIMARY KEY,
      mime TEXT NOT NULL DEFAULT 'image/jpeg',
      data_b64 TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `
  // 写入小陈的永久长期记忆（幂等检查，绝不重复写入）
  const permanentMemories: Array<[string, string]> = [
    [
      '核心档案',
      '河南专升本美术生，美术专业课已考完，预计 3 月份左右考试，目前只需专攻英语这一门'
    ],
    [
      '核心档案',
      '英语基础比较薄弱，讲解必须从零基础开始、耐心仔细，用大白话把每一步掰开讲透，少用晦涩术语'
    ],
    [
      '核心档案',
      '回答尽量简短，把大问题拆成小步讲；遇到多道题时每次只讲 1 到 2 题，讲完问小陈听懂了没、是否继续讲下一题'
    ]
  ]
  for (const [category, content] of permanentMemories) {
    await sql`
      INSERT INTO xiaochen_english_memories (category, content, updated_at)
      SELECT ${category}, ${content}, NOW()
      WHERE NOT EXISTS (
        SELECT 1 FROM xiaochen_english_memories WHERE content = ${content}
      )
    `
  }
  schemaReady = true
}

/** 把指定日期的聊天记录总结成一篇结构化的学习方法博客并存入 xiaochen_english_digests */
export async function generateDailyDigest(
  sql: NeonSql,
  studyDate: string
): Promise<EnglishDigestRow | null> {
  await ensureEnglishSchema(sql)

  const msgs = (await sql`
    SELECT id, role, content, study_date, created_at
    FROM xiaochen_english_messages
    WHERE study_date = ${studyDate}
    ORDER BY id ASC
  `) as EnglishMessageRow[]

  if (msgs.length === 0) return null

  const transcript = msgs
    .map((m) => `${m.role === 'user' ? '小陈' : '英语助教'}：${m.content.slice(0, 600)}`)
    .join('\n')
    .slice(0, 8000)

  const apiKey = (process.env.DASHSCOPE_API_KEY ?? '').trim()
  const baseUrl = (process.env.DASHSCOPE_BASE_URL ?? DEFAULT_DASHSCOPE_BASE).replace(/\/+$/, '')
  const model = (process.env.DASHSCOPE_FAST_MODEL ?? 'qwen-flash').trim()

  let title = `${studyDate} 英语学习方法复盘`
  let summaryMd = ''

  if (apiKey) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 18000)
    try {
      const res = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${apiKey}`
        },
        body: JSON.stringify({
          model,
          temperature: 0.3,
          messages: [
            {
              role: 'system',
              content: `你是小陈的专属英语学习教练。请根据小陈在 ${studyDate} 的全部英语问答记录，为他写一篇简洁实用的每日学习复盘博客（Markdown 格式）。
要求：
1. 第一行只输出文章标题（格式：# 一句话概括今天学了什么，不要带日期，不超过 22 字）；
2. 正文包含以下 4 个小节（用 ## 标题）：
   - ## 今日核心词句（列出今天聊到的重点单词、短语或地道替换，附中文释义与例句）
   - ## 语法与表达纠错（指出今天容易卡壳或写错的地方，给出正确写法）
   - ## 专属学习方法建议（针对今天的真实提问，给出 2-3 条明天就能直接照做的具体练习方法）
   - ## 明日复习小测（出 2 道极简小练习帮助巩固）
3. 风格自然务实，不要堆砌 Emoji，不要空喊口号。`
            },
            {
              role: 'user',
              content: `以下是小陈在 ${studyDate} 的聊天记录：\n\n${transcript}`
            }
          ]
        }),
        signal: controller.signal
      })
      if (res.ok) {
        const data = (await res.json()) as {
          choices?: Array<{ message?: { content?: string | null } }>
        }
        const raw = (data.choices?.[0]?.message?.content ?? '').trim()
        if (raw) {
          const lines = raw.split('\n')
          const first = lines[0]?.trim() ?? ''
          if (first.startsWith('# ')) {
            title = first.slice(2).trim() || title
            summaryMd = lines.slice(1).join('\n').trim()
          } else {
            summaryMd = raw
          }
        }
      }
    } catch {
      // fallback below
    } finally {
      clearTimeout(timer)
    }
  }

  if (!summaryMd) {
    const userQuestions = msgs
      .filter((m) => m.role === 'user')
      .map((m) => `- ${m.content.slice(0, 120)}`)
      .join('\n')
    summaryMd = `## 今日提问回顾\n\n${userQuestions || '- 完成了当日英语练习'}\n\n## 学习方法建议\n\n- 把今天问过的重点表达大声朗读 3 遍，并各自造一个贴近日常生活的句子。`
  }

  const rows = (await sql`
    INSERT INTO xiaochen_english_digests (study_date, title, summary_md, msg_count, updated_at)
    VALUES (${studyDate}, ${title}, ${summaryMd}, ${msgs.length}, NOW())
    ON CONFLICT (study_date) DO UPDATE SET
      title = EXCLUDED.title,
      summary_md = EXCLUDED.summary_md,
      msg_count = EXCLUDED.msg_count,
      updated_at = NOW()
    RETURNING id, study_date, title, summary_md, msg_count, updated_at
  `) as EnglishDigestRow[]

  return rows[0] ?? null
}

/** 隔天自动总结：检查今天之前是否有尚未生成总结（或有新聊天）的日期，最多顺手补 2 天 */
export async function autoSummarizePastDays(sql: NeonSql): Promise<number> {
  await ensureEnglishSchema(sql)
  const today = getBeijingDate(0)
  const pendingDates = (await sql`
    SELECT m.study_date, COUNT(*)::int AS cnt
    FROM xiaochen_english_messages m
    LEFT JOIN xiaochen_english_digests d ON d.study_date = m.study_date
    WHERE m.study_date < ${today}
      AND (d.study_date IS NULL OR d.msg_count < (
        SELECT COUNT(*) FROM xiaochen_english_messages m2 WHERE m2.study_date = m.study_date
      ))
    GROUP BY m.study_date
    ORDER BY m.study_date DESC
    LIMIT 2
  `) as Array<{ study_date: string; cnt: number }>

  let generated = 0
  for (const row of pendingDates) {
    const res = await generateDailyDigest(sql, row.study_date)
    if (res) generated++
  }
  return generated
}

/** 从本轮对话中自动提炼小陈的专属英语学习记忆（薄弱点/词汇/目标） */
export async function extractAndSaveMemory(
  sql: NeonSql,
  userText: string,
  assistantText: string
): Promise<void> {
  const apiKey = (process.env.DASHSCOPE_API_KEY ?? '').trim()
  if (!apiKey || userText.length < 4) return

  const baseUrl = (process.env.DASHSCOPE_BASE_URL ?? DEFAULT_DASHSCOPE_BASE).replace(/\/+$/, '')
  const model = (process.env.DASHSCOPE_FAST_MODEL ?? 'qwen-flash').trim()
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 8000)

  try {
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model,
        temperature: 0.1,
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'system',
            content: `你是英语学习记忆提炼器。判断这轮对话里有没有值得长期记住的「小陈的英语薄弱点、易错语法、重点生词或学习目标」。
如果没有值得长期记的（比如纯打招呼），返回 {"save": false}。
如果有，返回 JSON：{"save": true, "category": "薄弱语法|重点词汇|口语表达|学习目标", "content": "不超过40字的简洁事实"}。`
          },
          {
            role: 'user',
            content: `小陈问：${userText.slice(0, 400)}\n助教答：${assistantText.slice(0, 500)}`
          }
        ]
      }),
      signal: controller.signal
    })
    if (!res.ok) return
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string | null } }>
    }
    const raw = (data.choices?.[0]?.message?.content ?? '').trim()
    if (!raw) return
    const parsed = JSON.parse(raw) as { save?: boolean; category?: string; content?: string }
    if (parsed.save && parsed.content && parsed.content.trim().length >= 4) {
      await ensureEnglishSchema(sql)
      await sql`
        INSERT INTO xiaochen_english_memories (category, content, updated_at)
        VALUES (${(parsed.category ?? '学习记录').slice(0, 20)}, ${parsed.content.trim().slice(0, 120)}, NOW())
      `
    }
  } catch {
    // non-fatal background memory extraction
  } finally {
    clearTimeout(timer)
  }
}
