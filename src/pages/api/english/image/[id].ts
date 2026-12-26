import type { APIRoute } from 'astro'
import { ensureEnglishSchema, getNeonSql } from '@/lib/english-db'

export const prerender = false

/** GET /api/english/image/:id —— 为视觉模型提供轻量公网图片 URL（替代大体积 Base64） */
export const GET: APIRoute = async ({ params }) => {
  const id = (params.id ?? '').trim()
  if (!/^[a-zA-Z0-9_-]{8,40}$/.test(id)) {
    return new Response('Invalid image id', { status: 400 })
  }

  const sql = getNeonSql()
  if (!sql) {
    return new Response('DB not configured', { status: 500 })
  }

  try {
    await ensureEnglishSchema(sql)
    const rows = (await sql`
      SELECT mime, data_b64
      FROM xiaochen_english_images
      WHERE id = ${id}
      LIMIT 1
    `) as Array<{ mime: string; data_b64: string }>

    const row = rows[0]
    if (!row) {
      return new Response('Not found', { status: 404 })
    }

    const buf = Buffer.from(row.data_b64, 'base64')
    return new Response(buf, {
      status: 200,
      headers: {
        'content-type': row.mime || 'image/jpeg',
        'content-length': String(buf.byteLength),
        'cache-control': 'public, max-age=86400'
      }
    })
  } catch {
    return new Response('Image read error', { status: 500 })
  }
}
