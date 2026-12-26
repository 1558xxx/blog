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

export interface FallbackProvider {
  name: string
  baseUrl: string
  apiKey: string
  models: string[]
}

/**
 * 进程级共享熔断器（Circuit Breaker）：
 * - 当主通道（阿里云百炼国内节点）出现跨境建连超时/网络故障时，立刻进入 OPEN 状态 3 分钟；
 * - OPEN 期间所有上游调用（Embedding / Personal Agent / 英语助教）0ms 跳过主通道，直接走健康海外通道或快速降级；
 * - 3 分钟后自动进入 HALF-OPEN 放行 1 次探活，成功则自动恢复 CLOSED。
 */
const CIRCUIT_OPEN_MS = 3 * 60 * 1000
const MODEL_COOLDOWN_MS = 5 * 60 * 1000

let primaryCircuitOpenUntil = 0
const unhealthyModelUntil = new Map<string, number>()

export function isDashScopeCircuitOpen(): boolean {
  return Date.now() < primaryCircuitOpenUntil
}

export function recordDashScopeFailure(): void {
  primaryCircuitOpenUntil = Date.now() + CIRCUIT_OPEN_MS
}

export function recordDashScopeSuccess(): void {
  primaryCircuitOpenUntil = 0
}

function isModelCoolingDown(key: string): boolean {
  const until = unhealthyModelUntil.get(key)
  if (!until) return false
  if (Date.now() >= until) {
    unhealthyModelUntil.delete(key)
    return false
  }
  return true
}

function markModelUnhealthy(key: string): void {
  unhealthyModelUntil.set(key, Date.now() + MODEL_COOLDOWN_MS)
}

/** 自动检测环境变量中的海外直连备用通道（绕开晚高峰国内国际出口丢包） */
function getConfiguredFallbacks(): FallbackProvider[] {
  const list: FallbackProvider[] = []

  const customBase = (process.env.FALLBACK_LLM_BASE_URL ?? '').trim().replace(/\/+$/, '')
  const customKey = (process.env.FALLBACK_LLM_API_KEY ?? '').trim()
  const customModel = (process.env.FALLBACK_LLM_MODEL ?? '').trim()
  if (customBase && customKey && customModel) {
    list.push({
      name: '海外备用通道',
      baseUrl: customBase,
      apiKey: customKey,
      models: [customModel]
    })
  }

  const geminiKey = (process.env.GEMINI_API_KEY ?? '').trim()
  if (geminiKey) {
    // 优先使用免费层每日 500 次且已实测通过的 gemini-3.1-flash-lite-preview，避免每次先撞死模型浪费 RTT
    const geminiModels = [
      (process.env.GEMINI_MODEL ?? 'gemini-3.1-flash-lite-preview').trim(),
      'gemini-2.5-flash-lite',
      'gemini-2.5-flash'
    ].filter((v, i, arr) => Boolean(v) && arr.indexOf(v) === i)
    list.push({
      name: 'Gemini 海外直连通道',
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
      apiKey: geminiKey,
      models: geminiModels
    })
  }

  return list
}

/** 稳态流式调用：共享熔断器 + 百炼主通道（IPv4 快速建连）+ 自动切换海外直连备用通道 */
export async function streamDashScopeReliable(opts: StreamChatOptions): Promise<StreamChatResult> {
  const fallbacks = getConfiguredFallbacks()
  const hasFallback = fallbacks.length > 0
  const timeoutMs = opts.timeoutMs ?? 25000
  // 配有海外兜底通道时，主通道单次建连 2.5s 快速熔断，最多只试 1 次就立刻切海外
  const primaryConnectMs = hasFallback ? 2500 : (opts.connectTimeoutMs ?? 4500)
  const primaryModels = hasFallback ? opts.models.slice(0, 1) : opts.models
  const primaryAttempts = hasFallback ? 1 : 2
  const deadline = Date.now() + Math.max(timeoutMs, 24000)
  let lastError = 'no model candidates'

  const primaryEndpoint = `${opts.baseUrl.replace(/\/+$/, '')}/chat/completions`

  // 若主通道熔断器已打开且存在海外备用通道，0ms 直接跳过主通道，彻底消除每次请求的跨境等待税
  const skipPrimary = hasFallback && isDashScopeCircuitOpen()

  if (!skipPrimary) {
    for (let mIdx = 0; mIdx < primaryModels.length; mIdx++) {
      const model = primaryModels[mIdx]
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

      for (let attempt = 0; attempt < primaryAttempts; attempt++) {
        const remaining = deadline - Date.now()
        if (remaining < 3000) break
        if (attempt > 0 || mIdx > 0) {
          opts.onStatus?.('跨境线路波动，正在自动切换线路重试...')
        }
        const res = await singleHttpsAttempt({
          endpointUrl: primaryEndpoint,
          apiKey: opts.apiKey,
          payload,
          timeoutMs: Math.min(timeoutMs, remaining),
          connectTimeoutMs: Math.min(primaryConnectMs, Math.max(2000, remaining - 1000)),
          onDelta: opts.onDelta
        })
        if (res.ok) {
          recordDashScopeSuccess()
          return { ok: true, model }
        }
        lastError = `${model}: ${res.error ?? 'unknown error'}`
        // 仅在网络/超时/5xx 故障时触发熔断，避免单次业务参数错误误熔断
        if (!res.status || res.status >= 500 || res.status === 429) {
          recordDashScopeFailure()
        }
        if (!res.retryable) break
        await new Promise((r) => setTimeout(r, 150))
      }
    }
  }

  // 主通道熔断或失败后，立刻无缝切到海外直连备用通道（带单模型冷却，跳过已报错模型）
  for (const fb of fallbacks) {
    const fbEndpoint = `${fb.baseUrl}/chat/completions`
    const candidates = fb.models.filter((m) => !isModelCoolingDown(`${fb.baseUrl}:${m}`))
    const modelsToTry = candidates.length > 0 ? candidates : fb.models

    for (const model of modelsToTry) {
      const remaining = deadline - Date.now()
      if (remaining < 3000) {
        return { ok: false, error: lastError }
      }
      if (!skipPrimary) {
        opts.onStatus?.(`跨境线路拥堵，已自动切换 ${fb.name}...`)
      }
      const res = await singleHttpsAttempt({
        endpointUrl: fbEndpoint,
        apiKey: fb.apiKey,
        payload: {
          model,
          temperature: opts.temperature ?? 0.35,
          stream: true,
          messages: opts.messages
        },
        timeoutMs: Math.min(timeoutMs, remaining),
        connectTimeoutMs: Math.min(5000, Math.max(2500, remaining - 1000)),
        onDelta: opts.onDelta
      })
      if (res.ok) {
        return { ok: true, model }
      }
      lastError = `${model}: ${res.error ?? 'unknown error'}`
      if (res.status === 404 || res.status === 429 || res.status === 400) {
        markModelUnhealthy(`${fb.baseUrl}:${model}`)
      }
      // 401/403 密钥无效才终止当前通道，其他单模型问题继续尝试下一个模型
      if (res.status === 401 || res.status === 403) break
    }
  }

  return { ok: false, error: lastError }
}
