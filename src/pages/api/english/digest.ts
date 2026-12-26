import type { APIRoute } from 'astro'
import { ensureEnglishSchema, generateDailyDigest, getBeijingDate, getNeonSql } from '@/lib/english-db'

export const prerender = false

/** POST：立即把指定日期（默认今天）的聊天记录总结为一篇学习方法博客 */
export const POST: APIRoute = async ({ request }) => {
  const sql = getNeonSql()
  if (!sql) {
    return json({ error: '尚未配置 NEON_DATABASE_URL。' }, 500)
  }

  try {
    const body = (await request.json().catch(() => ({}))) as { date?: string }
    const targetDate = (body.date ?? '').trim() || getBeijingDate(0)
    await ensureEnglishSchema(sql)

    const digest = await generateDailyDigest(sql, targetDate)
    if (!digest) {
      return json(
        { error: `${targetDate} 还没有聊天记录，先和英语助教聊几句再生成总结吧。` },
        400
      )
    }

    return json({ ok: true, digest })
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    return json({ error: `生成每日总结失败：${msg.slice(0, 180)}` }, 500)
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
