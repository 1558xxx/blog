export interface TinyFishSearchHit {
  title: string
  url: string
  snippet: string
}

export interface TinyFishPage {
  url: string
  title: string
  text: string
}

export function getTinyFishKey(): string {
  return (process.env.TINYFISH_API_KEY ?? '').trim()
}

/** 从用户输入中提取 http(s) 链接（最多取前 2 条） */
export function extractUrls(text: string): string[] {
  const matches = text.match(/https?:\/\/[^\s<>()'"\u4e00-\u9fff]+/gi) ?? []
  return [...new Set(matches.map((u) => u.replace(/[.,;!?]+$/, '')))].slice(0, 2)
}

/** 判断提问是否需要主动触发公网搜索 */
export function shouldTriggerWebSearch(query: string): boolean {
  return /(搜索|搜一下|查一下|联网|最新|今年|2025|2026|2027|官网|报名|考试时间|政策|大纲|真题|新闻|趋势|是什么|对比|search|latest|news|docs)/i.test(
    query
  )
}

/** 调用 TinyFish Search API（免费 30 req/min） */
export async function tinyfishSearch(query: string, count = 5): Promise<TinyFishSearchHit[]> {
  const key = getTinyFishKey()
  if (!key || !query.trim()) return []
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 8000)
  try {
    const res = await fetch(`https://api.search.tinyfish.ai/?query=${encodeURIComponent(query.trim())}`, {
      headers: { 'X-API-Key': key },
      signal: controller.signal
    })
    if (!res.ok) return []
    const data = (await res.json()) as { results?: any[]; organic?: any[]; data?: any[] }
    const items = (data.results ?? data.organic ?? data.data ?? []).slice(0, count)
    return items.map((r) => ({
      title: String(r.title ?? r.name ?? ''),
      url: String(r.url ?? r.link ?? ''),
      snippet: String(r.snippet ?? r.description ?? r.content ?? '').slice(0, 350)
    }))
  } catch {
    return []
  } finally {
    clearTimeout(timer)
  }
}

/** 调用 TinyFish Fetch API 抓取单个网页正文（免费 1000 URLs/天） */
export async function tinyfishFetch(url: string, maxChars = 6000): Promise<TinyFishPage | null> {
  const key = getTinyFishKey()
  if (!key || !/^https?:\/\//i.test(url)) return null
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 12000)
  try {
    const res = await fetch('https://api.fetch.tinyfish.ai/', {
      method: 'POST',
      headers: {
        'X-API-Key': key,
        'content-type': 'application/json'
      },
      body: JSON.stringify({ urls: [url], ttl: 3600 }),
      signal: controller.signal
    })
    if (!res.ok) return null
    const data = (await res.json()) as {
      results?: Array<{ title?: string; text?: string; content?: string; description?: string }>
    }
    const item = data.results?.[0]
    const text = String(item?.text ?? item?.content ?? item?.description ?? '').trim()
    if (!text) return null
    return {
      url,
      title: String(item?.title ?? url),
      text: text.slice(0, maxChars)
    }
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

/** 把 TinyFish 搜索和抓网页结果格式化为可注入 Prompt 的上下文块 */
export function formatWebContext(hits: TinyFishSearchHit[], pages: TinyFishPage[]): string {
  const blocks: string[] = []
  if (pages.length > 0) {
    blocks.push(
      '=== 联网抓取的网页正文（TinyFish Fetch） ===\n' +
        pages.map((p) => `[网页] ${p.title} (${p.url})\n${p.text.slice(0, 3000)}`).join('\n\n')
    )
  }
  if (hits.length > 0) {
    blocks.push(
      '=== 联网搜索结果（TinyFish Search） ===\n' +
        hits.map((h, i) => `${i + 1}. ${h.title} (${h.url})\n   ${h.snippet}`).join('\n')
    )
  }
  return blocks.join('\n\n')
}
