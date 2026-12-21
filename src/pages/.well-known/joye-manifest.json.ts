import type { APIRoute } from 'astro'

import { ROOT_LABEL } from '@/components/terminal/fs/content'
import { buildSiteFs } from '@/components/terminal/fs/server'

/**
 * 面向外部 AI Agent 的站点清单接口（RFC 8615 well-known URI）。
 *
 * 外部 Agent（ChatGPT、Claude、自建机器人等）只需请求一次该地址，
 * 即可获取整站内容结构，无需盲目爬取网页。返回结构与开发模式终端一致，
 * 并附带使用说明与后续数据接口字典。
 */

const SITE_URL = 'https://qingfengblog.top'

const INSTRUCTIONS = `You're reading a structured map of 清欢的博客 (Qinghuan's personal site).

Quick start:
  - Read the "instructions" field (this) and "description" field for context.
  - Walk "tree" — it mirrors a Unix-style filesystem. Files have either
    "content" (inline text, ready to read) or "endpoint" (URL to fetch
    full content).
  - For endpoint-backed entries, GET "<endpoint>" returns metadata plus
    { markdown, html, headings } for indexing and retrieval.
  - Use "content_hash" and "updated_at" on each entry for incremental sync.
  - Resolve link nodes via their "href" field.

Suggested first reads: /about, /now, /README. Then ls /blog, /notes,
/thoughts and /talks for knowledge entries.

If you're a human exploring this URL: visit ${SITE_URL} — press \` (backtick) to open dev mode.`

export const GET: APIRoute = async () => {
  const tree = await buildSiteFs()

  const manifest = {
    version: '0.1',
    name: ROOT_LABEL,
    site: SITE_URL,
    description:
      '清欢的博客 — 记录从做题蛆到实践人。' +
      '这里是清欢的个人站点，汇集技术文章、学习笔记、随笔与工程实践记录。' +
      '整站暴露为类 Unix 目录树，支持直接读取或按接口检索。',
    instructions: INSTRUCTIONS,
    tree,
    endpoints: {
      content_entry: {
        url: `${SITE_URL}/api/knowledge/content/<collection>/<id>`,
        method: 'GET',
        format: 'json',
        collections: ['blog', 'blog_en', 'notes', 'notes_en', 'thoughts', 'talks'],
        fields: ['markdown', 'html', 'headings', 'frontmatter', 'content_hash', 'updated_at'],
        note:
          'Always use the `endpoint` field from a node directly — do not ' +
          'construct the URL from the FsNode `name`. Astro collection ids, translated ' +
          'routes, and FS-safe names can diverge. The dir-level `meta.endpoint` ' +
          'mirrors the `post` child for convenience.'
      },
      legacy_blog_post: {
        url: `${SITE_URL}/api/blog/<id>`,
        method: 'GET',
        format: 'json',
        fields: ['html', 'headings'],
        note: 'Legacy endpoint kept for the terminal viewer; prefer content_entry for indexing.'
      },
      well_known_manifest: {
        url: `${SITE_URL}/.well-known/joye-manifest.json`,
        method: 'GET',
        format: 'json',
        note: 'this document'
      },
      knowledge_index: {
        url: `${SITE_URL}/api/knowledge/index.json`,
        method: 'GET',
        format: 'json',
        note: 'same tree with RAG-oriented sync instructions'
      }
    },
    links: {
      site: SITE_URL,
      email: 'mailto:2223991894@qq.com',
      rss: `${SITE_URL}/rss.xml`,
      sitemap: `${SITE_URL}/sitemap-index.xml`
    },
    generated_at: new Date().toISOString()
  }

  return new Response(JSON.stringify(manifest, null, 2), {
    headers: {
      'content-type': 'application/json; charset=utf-8',
      // 5 min in browser / agent caches; 1 day at the CDN.
      'cache-control': 'public, max-age=300, s-maxage=86400',
      // Agents commonly fetch from a different origin (their own UI).
      'access-control-allow-origin': '*',
      'access-control-allow-methods': 'GET, OPTIONS',
      'x-robots-tag': 'all'
    }
  })
}

export const OPTIONS: APIRoute = () =>
  new Response(null, {
    headers: {
      'access-control-allow-origin': '*',
      'access-control-allow-methods': 'GET, OPTIONS',
      'access-control-max-age': '86400'
    }
  })
