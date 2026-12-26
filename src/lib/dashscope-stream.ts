import https from 'node:https'

export interface StreamChatOptions {
  baseUrl: string
  apiKey: string
  models: string[]
  messages: unknown[]
  temperature?: number
  timeoutMs?: number
  /** 是否开启阿里云百炼原生联网搜索（仅对非视觉模型生效，模型按需自动触发） */
  enableSearch?: boolean
  onDelta: (chunk: string) => void
}

export interface StreamChatResult {
  ok: boolean
  model?: string
  error?: string
}

function formatNetError(err: unknown): string {
  if (!err || typeof err !== 'object') return String(err ?? 'unknown error')
  const e = err as { code?: string; name?: string; message?: string; errors?: Array<{ code?: string; message?: string }> }
  if (e.message) return e.code ? `${e.code}: ${e.message}` : e.message
  if (Array.isArray(e.errors) && e.errors.length > 0) {
    const first = e.errors[0]
    return `${first.code ?? e.name ?? 'AggregateError'}: ${first.message ?? 'connection failed'}`
  }
  return e.code || e.name || 'network error'
}

function singleHttpsAttempt(params: {
  endpointUrl: string
  apiKey: string
  payload: Record<string, unknown>
  timeoutMs: number
  onDelta: (chunk: string) => void
}): Promise<{ ok: boolean; status?: number; retryable: boolean; error?: string }> {
  return new Promise((resolve) => {
    const u = new URL(params.endpointUrl)
    const bodyStr = JSON.stringify(params.payload)
    let gotText = false
    let settled = false

    const finish = (result: { ok: boolean; status?: number; retryable: boolean; error?: string }) => {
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
        // 强制 IPv4 + 每次新建连接，彻底规避 AWS 新加坡 IPv6 AggregateError 与跨境长连接重置
        family: 4,
        agent: false,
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
          res.on('end', () =>
            finish({
              ok: false,
              status,
              retryable: status === 429 || status >= 500,
              error: `HTTP ${status} ${errBody.slice(0, 140)}`
            })
          )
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
              // ignore partial SSE JSON
            }
          }
        })
        res.on('end', () =>
          finish({
            ok: gotText,
            status,
            retryable: !gotText,
            error: gotText ? undefined : 'empty stream response'
          })
        )
        res.on('error', (err) =>
          finish({ ok: gotText, status, retryable: !gotText, error: formatNetError(err) })
        )
      }
    )

    req.on('timeout', () => {
      req.destroy(new Error(`timeout after ${Math.round(params.timeoutMs / 1000)}s`))
    })
    req.on('error', (err) => {
      finish({ ok: gotText, retryable: !gotText, error: formatNetError(err) })
    })

    req.write(bodyStr)
    req.end()
  })
}

/** 稳态流式调用阿里云百炼：强制 IPv4 + 瞬态错误自动重试 + 主备模型自动降级 */
export async function streamDashScopeReliable(opts: StreamChatOptions): Promise<StreamChatResult> {
  const endpointUrl = `${opts.baseUrl.replace(/\/+$/, '')}/chat/completions`
  const timeoutMs = opts.timeoutMs ?? 25000
  let lastError = 'no model candidates'

  for (const model of opts.models) {
    const payload: Record<string, unknown> = {
      model,
      temperature: opts.temperature ?? 0.35,
      stream: true,
      messages: opts.messages
    }
    // 仅对 Qwen3 混合思考模型显式关闭深度思考，避免非 Qwen3 模型兼容性问题
    if (/^qwen3/i.test(model)) {
      payload.enable_thinking = false
    }
    // 仅对文本模型开启百炼原生联网搜索（turbo 策略延迟最低，且由模型自主判断是否需要搜索）
    if (opts.enableSearch && !/vl/i.test(model)) {
      payload.enable_search = true
      payload.search_options = { search_strategy: 'turbo' }
    }

    for (let attempt = 0; attempt < 2; attempt++) {
      const res = await singleHttpsAttempt({
        endpointUrl,
        apiKey: opts.apiKey,
        payload,
        timeoutMs,
        onDelta: opts.onDelta
      })
      if (res.ok) {
        return { ok: true, model }
      }
      lastError = `${model}: ${res.error ?? 'unknown error'}`
      if (!res.retryable) break
      await new Promise((r) => setTimeout(r, 300 * (attempt + 1)))
    }
  }

  return { ok: false, error: lastError }
}
