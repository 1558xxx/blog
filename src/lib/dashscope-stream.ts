import https from 'node:https'

export interface StreamChatOptions {
  baseUrl: string
  apiKey: string
  models: string[]
  messages: unknown[]
  temperature?: number
  /** 单次请求总超时（含首字和完整生成） */
  timeoutMs?: number
  /** TCP + TLS 快速建连超时（默认 4.5s）：跨境丢包时快速熔断换新连接，绝不傻等 16s 内核 SYN 超时 */
  connectTimeoutMs?: number
  /** 是否开启阿里云百炼原生联网搜索（仅对非视觉模型生效，模型按需自动触发） */
  enableSearch?: boolean
  onDelta: (chunk: string) => void
  onStatus?: (status: string) => void
}

export interface StreamChatResult {
  ok: boolean
  model?: string
  error?: string
}

function formatNetError(err: unknown): string {
  if (!err || typeof err !== 'object') return String(err ?? 'unknown error')
  const e = err as {
    code?: string
    name?: string
    message?: string
    errors?: Array<{ code?: string; message?: string }>
  }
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
  connectTimeoutMs: number
  onDelta: (chunk: string) => void
}): Promise<{ ok: boolean; status?: number; retryable: boolean; error?: string }> {
  return new Promise((resolve) => {
    const u = new URL(params.endpointUrl)
    const bodyStr = JSON.stringify(params.payload)
    let gotText = false
    let settled = false
    let connected = false

    let connectTimer: ReturnType<typeof setTimeout> | null = null
    let totalTimer: ReturnType<typeof setTimeout> | null = null

    const clearTimers = () => {
      if (connectTimer) clearTimeout(connectTimer)
      if (totalTimer) clearTimeout(totalTimer)
      connectTimer = null
      totalTimer = null
    }

    const finish = (result: { ok: boolean; status?: number; retryable: boolean; error?: string }) => {
      if (settled) return
      settled = true
      clearTimers()
      resolve(result)
    }

    const req = https.request(
      {
        protocol: u.protocol,
        hostname: u.hostname,
        port: u.port || 443,
        path: `${u.pathname}${u.search}`,
        method: 'POST',
        // 强制 IPv4 + 每次新建连接，规避 IPv6 AggregateError 与失效长连接
        family: 4,
        agent: false,
        headers: {
          'content-type': 'application/json',
          'content-length': Buffer.byteLength(bodyStr),
          authorization: `Bearer ${params.apiKey}`,
          accept: 'text/event-stream'
        }
      },
      (res) => {
        connected = true
        if (connectTimer) {
          clearTimeout(connectTimer)
          connectTimer = null
        }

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

    // 快速建连看门狗：如果 TCP/TLS 超过 connectTimeoutMs 还没建立，立刻熔断换新端口重试
    connectTimer = setTimeout(() => {
      if (!connected) {
        req.destroy(new Error(`connect timeout (${Math.round(params.connectTimeoutMs / 1000)}s)`))
      }
    }, params.connectTimeoutMs)

    totalTimer = setTimeout(() => {
      req.destroy(new Error(`response timeout (${Math.round(params.timeoutMs / 1000)}s)`))
    }, params.timeoutMs)

    req.on('socket', (socket) => {
      socket.once('secureConnect', () => {
        connected = true
        if (connectTimer) {
          clearTimeout(connectTimer)
          connectTimer = null
        }
      })
    })

    req.on('error', (err) => {
      finish({ ok: gotText, retryable: !gotText, error: formatNetError(err) })
    })

    req.write(bodyStr)
    req.end()
  })
}

/** 稳态流式调用阿里云百炼：强制 IPv4 + 4.5s 快速建连熔断 + 瞬态重试 + 主备模型降级 */
export async function streamDashScopeReliable(opts: StreamChatOptions): Promise<StreamChatResult> {
  const endpointUrl = `${opts.baseUrl.replace(/\/+$/, '')}/chat/completions`
  const timeoutMs = opts.timeoutMs ?? 25000
  const connectTimeoutMs = opts.connectTimeoutMs ?? 4500
  const deadline = Date.now() + Math.max(timeoutMs, 22000)
  let lastError = 'no model candidates'

  for (let mIdx = 0; mIdx < opts.models.length; mIdx++) {
    const model = opts.models[mIdx]
    const payload: Record<string, unknown> = {
      model,
      temperature: opts.temperature ?? 0.35,
      stream: true,
      messages: opts.messages
    }
    if (/^qwen3/i.test(model)) {
      payload.enable_thinking = false
    }
    if (opts.enableSearch && !/vl/i.test(model)) {
      payload.enable_search = true
      payload.search_options = { search_strategy: 'turbo' }
    }

    for (let attempt = 0; attempt < 2; attempt++) {
      const remaining = deadline - Date.now()
      if (remaining < 3000) {
        return { ok: false, error: lastError }
      }
      if (attempt > 0 || mIdx > 0) {
        opts.onStatus?.('跨境线路波动，正在自动切换线路重试...')
      }
      const res = await singleHttpsAttempt({
        endpointUrl,
        apiKey: opts.apiKey,
        payload,
        timeoutMs: Math.min(timeoutMs, remaining),
        connectTimeoutMs: Math.min(connectTimeoutMs, Math.max(2500, remaining - 1000)),
        onDelta: opts.onDelta
      })
      if (res.ok) {
        return { ok: true, model }
      }
      lastError = `${model}: ${res.error ?? 'unknown error'}`
      if (!res.retryable) break
      await new Promise((r) => setTimeout(r, 250))
    }
  }

  return { ok: false, error: lastError }
}
