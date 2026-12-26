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
  origin: 'user' | 'model'
  event_at: string | null
  updated_at: string
}

/** 借鉴 Joye facts.ts 的硬约束常量：防膨胀、防矛盾、防僵尸记忆 */
export const MEMORY_ACTIVE_MAX = 30
export const MEMORY_TEXT_MAX = 80
export const MEMORY_EVENT_STALE_DAYS = 30
export const MEMORY_MODEL_CATEGORIES = ['薄弱水平', '在学内容', '备考目标', '做题偏好'] as const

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
      category TEXT NOT NULL DEFAULT '在学内容',
      content TEXT NOT NULL,
      origin TEXT NOT NULL DEFAULT 'model',
      event_at TEXT,
      expired_at TIMESTAMPTZ,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `
  // 兼容旧表平滑迁移：补齐 Joye 风格的 origin / event_at / expired_at 字段
  await sql`ALTER TABLE xiaochen_english_memories ADD COLUMN IF NOT EXISTS origin TEXT NOT NULL DEFAULT 'model'`
  await sql`ALTER TABLE xiaochen_english_memories ADD COLUMN IF NOT EXISTS event_at TEXT`
  await sql`ALTER TABLE xiaochen_english_memories ADD COLUMN IF NOT EXISTS expired_at TIMESTAMPTZ`
  await sql`UPDATE xiaochen_english_memories SET origin = 'user' WHERE category = '核心档案' AND origin <> 'user'`
  // L0 一致性守门：自动软过期历史残留中与「纯笔试、无听力口语」冲突的旧 model 记忆
  await sql`
    UPDATE xiaochen_english_memories
    SET expired_at = NOW(), updated_at = NOW()
    WHERE origin <> 'user'
      AND expired_at IS NULL
      AND content ~ '(听力|听读|听/读|口语)'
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
  // 写入小陈的永久核心档案（L0 权威硬约束，幂等检查绝不重复写入）
  const permanentMemories: Array<[string, string]> = [
    [
      '核心档案',
      '小陈是一个女孩子，河南专升本美术生，美术专业课已考完，预计 3 月份左右考试，目前只需专攻英语这一门'
    ],
    [
      '核心档案',
      '河南专升本英语是纯笔试，完全不考听力和口语，只考单选、完形、阅读、判断正误、翻译、改错和作文；所有建议必须围绕笔试拿分，严禁建议练听力或练口语'
    ],
    [
      '核心档案',
      '英语基础比较薄弱，必须称呼她小陈，语气温柔有耐心多鼓励，从零基础把每一步和方法用大白话讲透，少用晦涩术语'
    ],
    [
      '核心档案',
      '回答尽量简短，把大问题拆成小步讲；遇到多道题时每次只讲 1 到 2 题，讲完温柔问小陈听懂了没、是否继续讲下一题'
    ]
  ]
  for (const [category, content] of permanentMemories) {
    await sql`
      INSERT INTO xiaochen_english_memories (category, content, origin, updated_at)
      SELECT ${category}, ${content}, 'user', NOW()
      WHERE NOT EXISTS (
        SELECT 1 FROM xiaochen_english_memories WHERE content = ${content} AND expired_at IS NULL
      )
    `
  }
  schemaReady = true
}

/** 统一读取活跃记忆（过滤已过期与超期 30 天的事件，origin='user' 置顶，严格 ≤ 30 条） */
export async function listActiveMemories(sql: NeonSql): Promise<EnglishMemoryRow[]> {
  await ensureEnglishSchema(sql)
  const cutoffDate = getBeijingDate(-MEMORY_EVENT_STALE_DAYS)
  return (await sql`
    SELECT id, category, content, origin, event_at, updated_at
    FROM xiaochen_english_memories
    WHERE expired_at IS NULL
      AND (event_at IS NULL OR event_at >= ${cutoffDate})
    ORDER BY (CASE WHEN origin = 'user' THEN 0 ELSE 1 END), updated_at DESC, id DESC
    LIMIT ${MEMORY_ACTIVE_MAX}
  `) as EnglishMemoryRow[]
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
              content: `你是小陈的专属英语私教。小陈是一个零基础备考河南专升本英语的女孩子（美术生）。请根据她在 ${studyDate} 的全部英语问答记录，为她写一篇温柔、清晰、实用的每日学习复盘博客（Markdown 格式）。
要求：
1. 第一行只输出文章标题（格式：# 一句话概括今天学了什么，不要带日期，不超过 22 字）；
2. 正文包含以下 4 个小节（用 ## 标题）：
   - ## 今日核心词句（列出今天聊到的重点单词、短语或地道替换，附中文释义与简单例句）
   - ## 语法与表达纠错（指出今天容易卡壳或写错的地方，用大白话讲透原因并给出正确写法）
   - ## 专属学习方法建议（针对今天的真实提问，给出 2 到 3 条明天就能直接照做的具体笔试提分方法）
   - ## 明日复习小测（出 2 道极简小练习帮助巩固）
3. 严格遵守硬约束：河南专升本英语是纯笔试（不考听力、不考口语），所有复习建议必须聚焦笔试拿分（看词认义、单选语法、阅读定位、翻译、作文），严禁出现练听力或练口语的建议。
4. 称呼她小陈，语气温柔有陪伴感，真诚鼓励她慢慢来，严禁使用 Emoji 和感叹号。`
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

/**
 * 借鉴 Joye (qqbot) profiles/extract.ts 的结构化记忆更新器：
 * - 固定 4 类模型标签（薄弱水平 / 在学内容 / 备考目标 / 做题偏好）+ 每条 <= 80 字
 * - 严格 skip / add / update / expire 四动作，禁止篡改 origin='user' 核心档案
 * - 活跃记忆硬上限 30 条，满额自动淘汰最老的 model 记忆，杜绝膨胀与矛盾
 */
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
    const existing = await listActiveMemories(sql)
    const existingList = existing
      .map(
        (m) =>
          `[id=${m.id} | ${m.origin === 'user' ? '核心不可改' : '可更新'}] (${m.category}) ${m.content}${m.event_at ? ` [日期:${m.event_at}]` : ''}`
      )
      .join('\n')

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
            content: `你是英语学习画像管理员（遵循严格的事实表协议，防止记忆膨胀和自相矛盾）。
硬规则：
1. 标有「核心不可改」的记忆是永久权威规则（例如河南专升本纯笔试、不考听力和口语），绝不能修改、过期或写出与之矛盾的事实。
2. 允许的模型标签只有 4 个：薄弱水平、在学内容、备考目标、做题偏好。每条内容必须 <= 80 字，简明客观。
3. 对照下方【当前活跃记忆（上限 30 条）】，只返回 1 个 JSON 动作：
   - 无需记录或已涵盖：{"action": "skip"}
   - 新增全新事实：{"action": "add", "category": "薄弱水平|在学内容|备考目标|做题偏好", "content": "<=80字", "eventAt": "YYYY-MM-DD或null"}
   - 合并/修正某条「可更新」旧记忆：{"action": "update", "targetId": 数字id, "category": "...", "content": "<=80字"}
   - 某条旧薄弱点已掌握或已过时：{"action": "expire", "targetId": 数字id}

=== 当前活跃记忆 ===
${existingList}`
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
    const parsed = JSON.parse(raw) as {
      action?: 'skip' | 'add' | 'update' | 'expire'
      targetId?: number
      category?: string
      content?: string
      eventAt?: string | null
    }
    if (!parsed.action || parsed.action === 'skip') return

    // 校验 targetId（严禁改动 origin='user' 核心档案）
    const target =
      typeof parsed.targetId === 'number' ? existing.find((m) => m.id === parsed.targetId) : undefined

    if (parsed.action === 'expire') {
      if (target && target.origin !== 'user') {
        await sql`
          UPDATE xiaochen_english_memories
          SET expired_at = NOW(), updated_at = NOW()
          WHERE id = ${target.id} AND origin <> 'user'
        `
      }
      return
    }

    const content = (parsed.content ?? '').trim().slice(0, MEMORY_TEXT_MAX)
    const rawCat = (parsed.category ?? '').trim()
    const category = (MEMORY_MODEL_CATEGORIES as readonly string[]).includes(rawCat)
      ? rawCat
      : '在学内容'
    const eventAt =
      typeof parsed.eventAt === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.eventAt.trim())
        ? parsed.eventAt.trim()
        : null
    if (content.length < 4) return

    if (parsed.action === 'update' && target && target.origin !== 'user') {
      await sql`
        UPDATE xiaochen_english_memories
        SET category = ${category}, content = ${content}, event_at = COALESCE(${eventAt}, event_at), updated_at = NOW()
        WHERE id = ${target.id} AND origin <> 'user'
      `
      return
    }

    if (parsed.action === 'add') {
      // 硬上限守门：若活跃数已达 30 条，先自动淘汰最老的一条 model 记忆
      if (existing.length >= MEMORY_ACTIVE_MAX) {
        const oldestModel = [...existing].reverse().find((m) => m.origin !== 'user')
        if (oldestModel) {
          await sql`
            UPDATE xiaochen_english_memories
            SET expired_at = NOW(), updated_at = NOW()
            WHERE id = ${oldestModel.id} AND origin <> 'user'
          `
        }
      }
      await sql`
        INSERT INTO xiaochen_english_memories (category, content, origin, event_at, updated_at)
        VALUES (${category}, ${content}, 'model', ${eventAt}, NOW())
      `
    }
  } catch {
    // non-fatal background memory extraction
  } finally {
    clearTimeout(timer)
  }
}
