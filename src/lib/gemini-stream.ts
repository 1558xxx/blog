import https from 'node:https'

export const GEMINI_OPENAI_BASE = 'https://generativelanguage.googleapis.com/v1beta/openai'

const MODEL_COOLDOWN_MS = 5 * 60 * 1000
const unhealthyModelUntil = new Map<string, number>()

export function getGeminiKey(): string {
  return (process.env.GEMINI_API_KEY ?? '').trim()
}

/** 优先使用免费层每日 500 次额度的 gemini-3.1-flash-lite-preview，再按需降级 */
export function getGeminiModels(): string[] {
  return [
    (process.env.GEMINI_MODEL ?? 'gemini-3.1-flash-lite-preview').trim(),
    'gemini-2.5-flash-lite',
    'gemini-2.5-flash'
  ].filter((v, i, arr) => Boolean(v) && arr.indexOf(v) === i)
}

function isModelCoolingDown(model: string): boolean {
  const until = unhealthyModelUntil.get(model)
  if (!until) return false
  if (Date.now() >= until) {
    unhealthyModelUntil.delete(model)
    return false
  }
  return true
}

function markModelUnhealthy(model: string): void {
  unhealthyModelUntil.set(model, Date.now() + MODEL_COOLDOWN_MS)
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

export interface StreamGeminiOptions {
  apiKey?: string
  models?: string[]
  messages: unknown[]
  temperature?: number
  timeoutMs?: number
  connectTimeoutMs?: number
  onDelta: (chunk: string) => void
  onStatus?: (status: string) => void
}

export interface StreamGeminiResult {
  ok: boolean
  model?: string
  error?: string
}

function singleHttpsStream(params: {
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

/** 纯 Gemini 海外直连流式调用（支持文本与看图 + 单模型冷却自动切换） */
export async function streamGeminiReliable(opts: StreamGeminiOptions): Promise<StreamGeminiResult> {
  const apiKey = (opts.apiKey ?? getGeminiKey()).trim()
  if (!apiKey) {
    return { ok: false, error: '尚未配置 GEMINI_API_KEY' }
  }

  const allModels = opts.models?.length ? opts.models : getGeminiModels()
  const activeModels = allModels.filter((m) => !isModelCoolingDown(m))
  const modelsToTry = activeModels.length > 0 ? activeModels : allModels

  const endpointUrl = `${GEMINI_OPENAI_BASE}/chat/completions`
  const timeoutMs = opts.timeoutMs ?? 25000
  const connectTimeoutMs = opts.connectTimeoutMs ?? 5000
  const deadline = Date.now() + Math.max(timeoutMs, 22000)
  let lastError = 'no model candidates'

  for (let i = 0; i < modelsToTry.length; i++) {
    const model = modelsToTry[i]
    const remaining = deadline - Date.now()
    if (remaining < 3000) break
    if (i > 0) {
      opts.onStatus?.('正在切换备用 Gemini 模型...')
    }
    const res = await singleHttpsStream({
      endpointUrl,
      apiKey,
      payload: {
        model,
        temperature: opts.temperature ?? 0.35,
        stream: true,
        messages: opts.messages
      },
      timeoutMs: Math.min(timeoutMs, remaining),
      connectTimeoutMs: Math.min(connectTimeoutMs, Math.max(2500, remaining - 1000)),
      onDelta: opts.onDelta
    })
    if (res.ok) {
      return { ok: true, model }
    }
    lastError = `${model}: ${res.error ?? 'unknown error'}`
    if (res.status === 404 || res.status === 429 || res.status === 400) {
      markModelUnhealthy(model)
    }
    if (res.status === 401 || res.status === 403) break
  }

  return { ok: false, error: lastError }
}

/** 非流式单次 Gemini 调用（用于每日学习复盘总结、结构化记忆抽取、非流式问答） */
export async function callGeminiOnce(params: {
  messages: unknown[]
  temperature?: number
  timeoutMs?: number
  jsonMode?: boolean
  apiKey?: string
}): Promise<{ text: string; model: string } | null> {
  const apiKey = (params.apiKey ?? getGeminiKey()).trim()
  if (!apiKey) return null

  const allModels = getGeminiModels()
  const activeModels = allModels.filter((m) => !isModelCoolingDown(m))
  const modelsToTry = activeModels.length > 0 ? activeModels : allModels
  const timeoutMs = params.timeoutMs ?? 15000

  for (const model of modelsToTry) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      const body: Record<string, unknown> = {
        model,
        temperature: params.temperature ?? 0.3,
        messages: params.messages
      }
      if (params.jsonMode) {
        body.response_format = { type: 'json_object' }
      }
      const res = await fetch(`${GEMINI_OPENAI_BASE}/chat/completions`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${apiKey}`
        },
        body: JSON.stringify(body),
        signal: controller.signal
      })
      if (!res.ok) {
        if (res.status === 404 || res.status === 429 || res.status === 400) {
          markModelUnhealthy(model)
        }
        if (res.status === 401 || res.status === 403) return null
        continue
      }
      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string | null } }>
      }
      const text = (data.choices?.[0]?.message?.content ?? '').trim()
      if (text) return { text, model }
    } catch {
      continue
    } finally {
      clearTimeout(timer)
    }
  }
  return null
}
