import { useEffect, useMemo, useRef, useState } from 'react'

import { COMPACTION_SERIES, DEMO_STEPS, DEMO_TOTAL_EVENTS } from './harness-demos-data'

// ============================================================================
// 通用分步控制器：上一步 / 播放-暂停 / 下一步 / 倍速 + 阶段计数 + 同步中文解说
// ============================================================================
function useStepper(total: number, defaultHoldMs = 2400) {
  const [index, setIndex] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState(1)

  useEffect(() => {
    if (!playing) return
    const ms = Math.max(400, Math.round(defaultHoldMs / speed))
    const timer = window.setInterval(() => {
      setIndex((prev) => (prev + 1) % total)
    }, ms)
    return () => window.clearInterval(timer)
  }, [playing, speed, total, defaultHoldMs])

  const prev = () => {
    setPlaying(false)
    setIndex((i) => (i - 1 + total) % total)
  }
  const next = () => {
    setPlaying(false)
    setIndex((i) => (i + 1) % total)
  }
  const jump = (i: number) => {
    setPlaying(false)
    setIndex(((i % total) + total) % total)
  }

  return { index, playing, setPlaying, speed, setSpeed, prev, next, jump }
}

function StepperControls({
  index,
  total,
  playing,
  onTogglePlay,
  onPrev,
  onNext,
  speed,
  onSpeed,
  note
}: {
  index: number
  total: number
  playing: boolean
  onTogglePlay: () => void
  onPrev: () => void
  onNext: () => void
  speed: number
  onSpeed: (s: number) => void
  note: string
}) {
  const pad = (n: number) => String(n).padStart(2, '0')
  return (
    <div className='mt-3 space-y-2.5'>
      <div className='flex flex-wrap items-center gap-1.5 text-xs'>
        <button
          type='button'
          onClick={onPrev}
          className='cursor-pointer rounded-md border border-border bg-background px-2.5 py-1 font-medium text-foreground transition-colors hover:bg-muted'
        >
          ← 上一步
        </button>
        <button
          type='button'
          onClick={onTogglePlay}
          className={`cursor-pointer rounded-md border px-2.5 py-1 font-medium transition-colors ${
            playing
              ? 'border-primary bg-primary text-primary-foreground'
              : 'border-border bg-background text-foreground hover:bg-muted'
          }`}
        >
          {playing ? '⏸ 暂停' : '▶ 自动播放'}
        </button>
        <button
          type='button'
          onClick={onNext}
          className='cursor-pointer rounded-md border border-border bg-background px-2.5 py-1 font-medium text-foreground transition-colors hover:bg-muted'
        >
          下一步 →
        </button>
        <div className='ml-1 flex items-center gap-1'>
          {[0.5, 1, 2].map((s) => (
            <button
              key={s}
              type='button'
              onClick={() => onSpeed(s)}
              className={`cursor-pointer rounded border px-1.5 py-0.5 font-mono text-[11px] transition-colors ${
                speed === s
                  ? 'border-primary bg-primary/15 text-foreground'
                  : 'border-border bg-background text-muted-foreground hover:text-foreground'
              }`}
            >
              {s}x
            </button>
          ))}
        </div>
        <span className='ml-auto font-mono text-[11px] text-muted-foreground'>
          阶段 {pad(index + 1)} / {pad(total)}
        </span>
      </div>
      <div className='rounded-lg border border-border bg-background px-3.5 py-2.5 text-xs leading-relaxed text-foreground'>
        {note}
      </div>
    </div>
  )
}

// ============================================================================
// 1. Step 01 · FIG 1：8 行极简循环运行与 3 种崩溃现场（还原原文 fig-loop）
// ============================================================================
interface LoopFrame {
  note: string
  on: 'context' | 'model' | 'check' | 'tool' | 'stop'
  dot: [number, number]
  bad?: [string, string]
  rows: string[]
}

const LOOP_FRAMES: LoopFrame[] = [
  {
    note: '初始状态：context 只是包含 1 条用户消息的 Python 列表。此时既没有系统提示词，模型也不知道有哪些工具。',
    on: 'context',
    dot: [320, 73],
    rows: ['user: What is 2 + 3?']
  },
  {
    note: '循环把整个列表发给模型，模型返回一条工具调用：add(a=2, b=3)。',
    on: 'model',
    dot: [490, 73],
    rows: ['user: What is 2 + 3?', 'assistant: add(a=2, b=3)']
  },
  {
    note: '检查 response.final：因为回复中包含工具调用，final 为 False，循环继续向下走。',
    on: 'check',
    dot: [490, 193],
    rows: ['user: What is 2 + 3?', 'assistant: add(a=2, b=3)']
  },
  {
    note: '循环在字典 tools 中按名称查找到 add 函数并执行，返回结果 5。',
    on: 'tool',
    dot: [745, 193],
    rows: ['user: What is 2 + 3?', 'assistant: add(a=2, b=3)']
  },
  {
    note: '工具结果作为 tool 消息追加回 context 列表，并通过 call_id 与刚才的调用绑定。',
    on: 'context',
    dot: [320, 73],
    rows: ['user: What is 2 + 3?', 'assistant: add(a=2, b=3)', 'tool: 5']
  },
  {
    note: '下一轮模型调用同时看到全部 3 条消息，直接输出纯文本最终回答。',
    on: 'model',
    dot: [490, 73],
    rows: ['user: What is 2 + 3?', 'assistant: add(a=2, b=3)', 'tool: 5', 'assistant: 2 + 3 = 5.']
  },
  {
    note: '既没有工具调用也没有解析错误，response.final 为 True，返回 context 结束运行。这是理想路径。',
    on: 'stop',
    dot: [490, 307],
    rows: ['user: What is 2 + 3?', 'assistant: add(a=2, b=3)', 'tool: 5', 'assistant: 2 + 3 = 5.']
  },
  {
    note: '破坏实验 1：模型请求了不存在的 multiply。字典查找直接抛出 KeyError，整次运行当场崩溃，模型根本没机会收到错误。',
    on: 'tool',
    dot: [745, 193],
    bad: ["KeyError: 'multiply'", '整次运行直接崩溃'],
    rows: ['user: What is 2 * 3?', 'assistant: multiply(a=2, b=3)']
  },
  {
    note: '破坏实验 2：工具名对了，但参数漏了 b。Python 直接抛出 TypeError，异常同样打穿循环，模型永远不知道自己少传了参数。',
    on: 'tool',
    dot: [745, 193],
    bad: ["TypeError: missing 'b'", '整次运行直接崩溃'],
    rows: ['user: What is 2 + ?', 'assistant: add(a=2)']
  },
  {
    note: '破坏实验 3：JSON 多了一个尾逗号导致解析失败。response.final 为 False，for 循环 0 次执行，程序把空消息反复发给模型空转 5 轮直到撞上限！',
    on: 'check',
    dot: [490, 193],
    bad: ['调用 5 次，0 个工具运行', '错误从未传回给模型'],
    rows: [
      'user: What is 2 + 3?',
      'assistant: (empty)',
      'assistant: (empty)',
      'assistant: (empty)',
      'assistant: (empty)',
      'assistant: (empty)'
    ]
  }
]

export function LoopDemo() {
  const st = useStepper(LOOP_FRAMES.length, 2400)
  const f = LOOP_FRAMES[st.index]
  const isBad = Boolean(f.bad)

  const boxStyle = (k: LoopFrame['on']) => {
    const active = f.on === k
    if (!active) return { stroke: 'currentColor', strokeOpacity: 0.25, strokeWidth: 1.5 }
    return {
      stroke: isBad ? '#ef4444' : '#3b82f6',
      strokeOpacity: 1,
      strokeWidth: 2.5
    }
  }

  return (
    <div className='not-prose my-6 rounded-xl border border-border bg-muted/20 p-4 sm:p-5'>
      <div className='flex flex-wrap items-center justify-between gap-2'>
        <div>
          <p className='m-0 text-xs font-semibold uppercase tracking-wider text-primary'>
            交互演示 · FIG 1
          </p>
          <h4 className='m-0 mt-0.5 text-base font-semibold text-foreground'>
            8 行极简循环运行轨迹与 3 种崩溃现场
          </h4>
        </div>
        <div className='flex gap-1.5 text-[11px]'>
          <button
            type='button'
            onClick={() => st.jump(0)}
            className={`cursor-pointer rounded border px-2 py-0.5 ${
              st.index < 7
                ? 'border-sky-500/50 bg-sky-500/15 text-sky-600 dark:text-sky-300'
                : 'border-border bg-background text-muted-foreground'
            }`}
          >
            正常路径 (1–7)
          </button>
          <button
            type='button'
            onClick={() => st.jump(7)}
            className={`cursor-pointer rounded border px-2 py-0.5 ${
              st.index >= 7
                ? 'border-rose-500/50 bg-rose-500/15 text-rose-600 dark:text-rose-300'
                : 'border-border bg-background text-muted-foreground'
            }`}
          >
            3 种崩溃 (8–10)
          </button>
        </div>
      </div>

      <div className='mt-3 overflow-x-auto rounded-lg border border-border bg-background p-2'>
        <svg viewBox='0 0 860 365' className='h-auto w-full min-w-[540px] text-foreground'>
          <defs>
            <marker id='lp-arr' viewBox='0 0 10 10' refX='9' refY='5' markerWidth='7' markerHeight='7' orient='auto'>
              <path d='M0 0 L10 5 L0 10 z' fill='currentColor' fillOpacity='0.45' />
            </marker>
          </defs>

          {/* Arrows */}
          {[
            'M320 73 L398 73',
            'M490 106 L490 158',
            'M580 193 L648 193',
            'M490 226 L490 272',
            'M745 160 L745 20 L170 20 L170 38'
          ].map((d) => (
            <path
              key={d}
              d={d}
              fill='none'
              stroke='currentColor'
              strokeOpacity='0.4'
              strokeWidth='1.5'
              markerEnd='url(#lp-arr)'
            />
          ))}

          {/* Context box */}
          <rect x='20' y='40' width='300' height='295' rx='6' fill='currentColor' fillOpacity='0.04' {...boxStyle('context')} />
          <text x='34' y='64' fontSize='13' fill='currentColor' fillOpacity='0.6' fontFamily='monospace'>
            context (Python 列表)
          </text>
          {f.rows.map((row, idx) => (
            <text
              key={idx}
              x='34'
              y={94 + idx * 38}
              fontSize='12.5'
              fill='currentColor'
              fillOpacity={row.includes('(empty)') ? 0.45 : 0.9}
              fontFamily='monospace'
            >
              {row}
            </text>
          ))}

          {/* Model box */}
          <rect x='400' y='40' width='180' height='66' rx='6' fill='currentColor' fillOpacity='0.04' {...boxStyle('model')} />
          <text x='490' y='78' textAnchor='middle' fontSize='14' fill='currentColor' fontFamily='monospace'>
            model.complete
          </text>

          {/* Check box */}
          <rect x='400' y='160' width='180' height='66' rx='6' fill='currentColor' fillOpacity='0.04' {...boxStyle('check')} />
          <text x='490' y='198' textAnchor='middle' fontSize='14' fill='currentColor' fontFamily='monospace'>
            response.final?
          </text>

          {/* Tool box */}
          <rect x='650' y='160' width='190' height='66' rx='6' fill='currentColor' fillOpacity='0.04' {...boxStyle('tool')} />
          <text x='745' y='198' textAnchor='middle' fontSize='13.5' fill='currentColor' fontFamily='monospace'>
            tools[name](**args)
          </text>

          {/* Stop box */}
          <rect x='400' y='274' width='180' height='66' rx='6' fill='currentColor' fillOpacity='0.04' {...boxStyle('stop')} />
          <text x='490' y='312' textAnchor='middle' fontSize='14' fill='currentColor' fontFamily='monospace'>
            return context
          </text>

          <text x='502' y='254' fontSize='12' fill='currentColor' fillOpacity='0.55' fontFamily='monospace'>
            yes
          </text>
          <text x='600' y='184' fontSize='12' fill='currentColor' fillOpacity='0.55' fontFamily='monospace'>
            no
          </text>

          {/* Moving indicator dot */}
          <circle
            cx={f.dot[0]}
            cy={f.dot[1]}
            r='8'
            fill={isBad ? '#ef4444' : '#3b82f6'}
            style={{ transition: 'cx 0.45s ease, cy 0.45s ease' }}
          />

          {/* Crash annotation */}
          {f.bad && (
            <>
              <text x='650' y='268' fontSize='13.5' fontWeight='700' fill='#ef4444' fontFamily='monospace'>
                {f.bad[0]}
              </text>
              <text x='650' y='290' fontSize='12.5' fill='currentColor' fillOpacity='0.7'>
                {f.bad[1]}
              </text>
            </>
          )}
        </svg>
      </div>

      <StepperControls
        index={st.index}
        total={LOOP_FRAMES.length}
        playing={st.playing}
        onTogglePlay={() => st.setPlaying((p) => !p)}
        onPrev={st.prev}
        onNext={st.next}
        speed={st.speed}
        onSpeed={st.setSpeed}
        note={f.note}
      />
    </div>
  )
}

// ============================================================================
// 2. Step 02 · FIG 2：Python 函数签名 → JSON Schema 映射（还原原文 fig-schema）
// ============================================================================
const SCHEMA_LEFT = [
  '@tool(risk=Risk.READ)',
  'def read_file(ctx: ToolContext, path: str,',
  '              start: int = 1,',
  '              end: int | None = None) -> str:',
  '    """Read a text file and return it with line numbers.',
  '',
  '    Args:',
  '        path: File path relative to the workspace root.',
  '        start: First line to show (1-based).',
  '        end: Last line to show (inclusive). Omit to read up to 400 lines.',
  '    """'
]

const SCHEMA_RIGHT = [
  '"name": "read_file",',
  '"description": "Read a text file and return it with line numbers.",',
  '"parameters": {',
  '  "type": "object",',
  '  "properties": {',
  '    "path": {"type": "string",',
  '             "description": "File path relative to the workspace root."},',
  '    "start": {"type": "integer",',
  '              "description": "First line to show (1-based).",',
  '              "default": 1},',
  '    "end": {"type": "integer",',
  '            "description": "Last line to show (inclusive). Omit to read up to 400 lines."}',
  '  },',
  '  "required": ["path"],',
  '  "additionalProperties": false',
  '}'
]

const SCHEMA_FRAMES: { label: string; note: string; l?: number[]; off?: number[]; r: number[] }[] = [
  {
    label: '函数名',
    note: '注册表直接反射读取 Python 函数，无需维护第二份手写描述。首先，函数名直接成为工具名 "read_file"。',
    l: [1],
    r: [0]
  },
  {
    label: '文档摘要',
    note: 'Docstring 的第一段自动成为工具的 description，模型在选择工具时会阅读它。',
    l: [4],
    r: [1]
  },
  {
    label: '跳过 ctx',
    note: 'ctx: ToolContext 被橙色剔除！它持有工作区路径和沙盒，由 Harness 运行时自动注入，绝不暴露给模型。',
    off: [1],
    r: []
  },
  {
    label: '必填参数 path',
    note: 'path: str 没有默认值，因此是必填字符串，自动加入 required；它的描述来自 Docstring 的 Args 块。',
    l: [1, 7],
    r: [5, 6, 13]
  },
  {
    label: '带默认值 start',
    note: 'start: int = 1 有默认值，所以是可选参数，且默认值 1 会直接写进 Schema。',
    l: [2, 8],
    r: [7, 8, 9]
  },
  {
    label: '可选联合类型 end',
    note: 'end: int | None = None 是可选形式：类型拆出非空的 integer，不进 required，也不会把 None 写成默认值。',
    l: [3, 9],
    r: [10, 11]
  },
  {
    label: '禁止额外字段',
    note: 'additionalProperties: false 在源码中没有任何对应行——这是我们强行加上的护栏，确保模型幻觉出的参数直接被拒。',
    l: [],
    r: [14]
  }
]

export function SchemaMappingDemo() {
  const st = useStepper(SCHEMA_FRAMES.length, 2600)
  const f = SCHEMA_FRAMES[st.index]

  return (
    <div className='not-prose my-6 rounded-xl border border-border bg-muted/20 p-4 sm:p-5'>
      <div className='flex flex-wrap items-center justify-between gap-2'>
        <div>
          <p className='m-0 text-xs font-semibold uppercase tracking-wider text-primary'>
            交互演示 · FIG 2
          </p>
          <h4 className='m-0 mt-0.5 text-base font-semibold text-foreground'>
            Python 函数签名 → JSON Schema 逐项映射
          </h4>
        </div>
        <div className='flex items-center gap-3 text-xs text-muted-foreground'>
          <span className='inline-flex items-center gap-1'>
            <span className='size-2.5 rounded-sm bg-sky-500/70' /> 映射生成
          </span>
          <span className='inline-flex items-center gap-1'>
            <span className='size-2.5 rounded-sm bg-amber-500/80' /> 剔除（不暴露给模型）
          </span>
        </div>
      </div>

      <div className='mt-3 flex flex-wrap gap-1.5'>
        {SCHEMA_FRAMES.map((item, i) => (
          <button
            key={item.label}
            type='button'
            onClick={() => st.jump(i)}
            className={`cursor-pointer rounded-md border px-2 py-0.5 text-xs transition-colors ${
              st.index === i
                ? 'border-primary bg-primary text-primary-foreground'
                : 'border-border bg-background text-muted-foreground hover:text-foreground'
            }`}
          >
            {i + 1}. {item.label}
          </button>
        ))}
      </div>

      <div className='mt-3 grid grid-cols-1 gap-3 md:grid-cols-2'>
        <div className='overflow-x-auto rounded-lg border border-border bg-background p-3'>
          <div className='mb-2 text-xs font-semibold text-muted-foreground'>Python 函数源码</div>
          <div className='font-mono text-[11.5px] leading-5'>
            {SCHEMA_LEFT.map((line, i) => {
              const isOn = (f.l ?? []).includes(i)
              const isOff = (f.off ?? []).includes(i)
              return (
                <div
                  key={i}
                  className={`whitespace-pre rounded px-1.5 transition-colors ${
                    isOff
                      ? 'bg-amber-500/20 text-amber-700 dark:text-amber-300'
                      : isOn
                        ? 'bg-sky-500/20 text-sky-700 dark:text-sky-300'
                        : 'text-foreground/80'
                  }`}
                >
                  {line || ' '}
                </div>
              )
            })}
          </div>
        </div>

        <div className='overflow-x-auto rounded-lg border border-border bg-background p-3'>
          <div className='mb-2 text-xs font-semibold text-muted-foreground'>模型实际看到的 JSON Schema</div>
          <div className='font-mono text-[11.5px] leading-5'>
            {SCHEMA_RIGHT.map((line, i) => {
              const isOn = f.r.includes(i)
              return (
                <div
                  key={i}
                  className={`whitespace-pre rounded px-1.5 transition-colors ${
                    isOn
                      ? 'bg-sky-500/20 text-sky-700 dark:text-sky-300'
                      : 'text-foreground/80'
                  }`}
                >
                  {line || ' '}
                </div>
              )
            })}
          </div>
        </div>
      </div>

      <StepperControls
        index={st.index}
        total={SCHEMA_FRAMES.length}
        playing={st.playing}
        onTogglePlay={() => st.setPlaying((p) => !p)}
        onPrev={st.prev}
        onNext={st.next}
        speed={st.speed}
        onSpeed={st.setSpeed}
        note={f.note}
      />
    </div>
  )
}

// ============================================================================
// 3. Step 05 · FIG 3：进程组超时与 SIGTERM/SIGKILL 清理（还原原文 fig-kill）
// ============================================================================
interface KillFrame {
  note: string
  time: number
  vis: [number, number, number]
  states: [0 | 1 | 2, 0 | 1 | 2, 0 | 1 | 2]
  label: string
  hs: string
  pipe: boolean
  docker?: boolean
}

const KILL_FRAMES: KillFrame[] = [
  {
    note: 'Popen(..., start_new_session=True) 在新会话中启动 Shell，它的 PID 成为新进程组的 PGID。',
    time: 0,
    vis: [1, 0, 0],
    states: [0, 0, 0],
    label: '启动进程组',
    hs: 'Popen',
    pipe: false
  },
  {
    note: 'Shell 启动了两个子进程（后台 sleep 30 & 和前台 sleep 30），它们自动继承并加入同一个进程组，Harness 无需逐个追踪。',
    time: 0.05,
    vis: [1, 1, 1],
    states: [0, 0, 0],
    label: '子进程启动',
    hs: 'waiting',
    pipe: false
  },
  {
    note: '两条守护线程分别排空 stdout/stderr 管道，仅保留头尾各 0.5 MB。就算命令死循环狂打日志，也不会撑爆 Harness 内存。',
    time: 0.2,
    vis: [1, 1, 1],
    states: [0, 0, 0],
    label: '双线程有界读取输出',
    hs: 'polling',
    pipe: true
  },
  {
    note: '主线程每 50ms 轮询一次时钟，并每隔 5 个滴答累加一次整个进程组的 RSS 内存占用。',
    time: 0.8,
    vis: [1, 1, 1],
    states: [0, 0, 0],
    label: '轮询：时钟与内存',
    hs: 'polling',
    pipe: true
  },
  {
    note: '时钟越过 1 秒超时红线！标记 killed = "timeout"，如果配置了 kill 钩子则触发。',
    time: 1.0,
    vis: [1, 1, 1],
    states: [0, 0, 0],
    label: '触发 1s 超时',
    hs: 'killed = timeout',
    pipe: true
  },
  {
    note: 'os.killpg(pgid, SIGTERM) 一次性向整个进程组发送优雅终止信号，后台子进程也一起收到。',
    time: 1.0,
    vis: [1, 1, 1],
    states: [1, 1, 1],
    label: '向整组发送 SIGTERM',
    hs: 'killpg SIGTERM',
    pipe: true
  },
  {
    note: '经过 0.5 秒宽限期后，向残余进程发送 SIGKILL 强制收尸。即使有进程忽略了 SIGTERM，此刻也必死无疑。',
    time: 1.5,
    vis: [1, 1, 1],
    states: [2, 2, 2],
    label: '0.5s 宽限期满，发送 SIGKILL',
    hs: 'killpg SIGKILL',
    pipe: false
  },
  {
    note: '管道关闭、读取线程退出，run_process 返回 timed_out=True, exit_code=None。所以 1 秒超时实际至少耗时 1.5 秒。',
    time: 1.5,
    vis: [0, 0, 0],
    states: [2, 2, 2],
    label: '返回 ExecResult',
    hs: 'timed_out=True',
    pipe: false
  },
  {
    note: '在 Docker 沙盒中，Popen 启动的只是 docker CLI 而非容器内负载——只杀 CLI 会留下孤儿容器，因此 on_kill 钩子会额外执行 docker rm -f！',
    time: 1.5,
    vis: [0, 0, 0],
    states: [2, 2, 2],
    label: 'Docker：on_kill 按名强删容器',
    hs: 'docker rm -f',
    pipe: false,
    docker: true
  }
]

export function ProcessKillDemo() {
  const st = useStepper(KILL_FRAMES.length, 2400)
  const f = KILL_FRAMES[st.index]
  const X = (v: number) => 60 + (v / 2) * 680

  const procs = [
    { label: '/bin/sh -c ...', sub: '进程组长 (leader)', x: 268 },
    { label: 'sleep 30 &', sub: '后台子进程', x: 438 },
    { label: 'sleep 30', sub: '前台子进程', x: 608 }
  ]

  const stateFill = ['rgba(148,163,184,0.1)', 'rgba(245,158,11,0.18)', 'rgba(239,68,68,0.18)']
  const stateStroke = ['rgba(148,163,184,0.45)', '#f59e0b', '#ef4444']

  return (
    <div className='not-prose my-6 rounded-xl border border-border bg-muted/20 p-4 sm:p-5'>
      <p className='m-0 text-xs font-semibold uppercase tracking-wider text-primary'>
        交互演示 · FIG 3
      </p>
      <h4 className='m-0 mt-0.5 text-base font-semibold text-foreground'>
        1 秒超时进程组终止时间轴（SIGTERM → 宽限期 → SIGKILL）
      </h4>

      <div className='mt-3 overflow-x-auto rounded-lg border border-border bg-background p-2'>
        <svg viewBox='0 0 800 315' className='h-auto w-full min-w-[540px] text-foreground'>
          {/* Harness box */}
          <rect x='20' y='18' width='180' height='60' rx='6' fill='currentColor' fillOpacity='0.05' stroke='currentColor' strokeOpacity='0.3' strokeWidth='1.5' />
          <text x='110' y='42' textAnchor='middle' fontSize='13.5' fontWeight='600' fill='currentColor' fontFamily='monospace'>
            harness
          </text>
          <text x='110' y='65' textAnchor='middle' fontSize='12' fill='currentColor' fillOpacity='0.65' fontFamily='monospace'>
            {f.hs}
          </text>

          {/* Process group dashed box */}
          <rect
            x='250'
            y='18'
            width='530'
            height='185'
            rx='6'
            fill='none'
            stroke={f.docker ? '#f59e0b' : '#3b82f6'}
            strokeDasharray='5 4'
            strokeWidth='1.5'
          />
          <text x='264' y='40' fontSize='12' fill={f.docker ? '#f59e0b' : '#3b82f6'} fontFamily='monospace'>
            {f.docker ? 'Docker 容器：通过容器名 docker rm -f 移除，而非信号' : '新会话 / 新进程组 (start_new_session=True)'}
          </text>

          {/* 3 processes */}
          {procs.map((p, k) => {
            const stCode = f.states[k]
            return (
              <g key={p.label} opacity={f.vis[k] ? 1 : 0.15} style={{ transition: 'opacity 0.35s ease' }}>
                <rect
                  x={p.x}
                  y='60'
                  width='156'
                  height='64'
                  rx='6'
                  fill={stateFill[stCode]}
                  stroke={stateStroke[stCode]}
                  strokeWidth='1.5'
                />
                <text x={p.x + 78} y='85' textAnchor='middle' fontSize='12.5' fill='currentColor' fontFamily='monospace'>
                  {p.label}
                </text>
                <text x={p.x + 78} y='108' textAnchor='middle' fontSize='11.5' fill='currentColor' fillOpacity='0.7'>
                  {stCode === 0 ? p.sub : stCode === 1 ? '收到 SIGTERM' : '已退出'}
                </text>
              </g>
            )
          })}

          {/* Pipe line */}
          <g opacity={f.pipe ? 1 : 0.15} style={{ transition: 'opacity 0.35s ease' }}>
            <path d='M268 168 L90 168 L90 78' fill='none' stroke='#10b981' strokeWidth='2' />
            <text x='280' y='172' fontSize='12' fill='#10b981'>
              stdout / stderr 管道：双守护线程有界捕获（头 0.5 MB + 尾 0.5 MB）
            </text>
          </g>

          {/* Timeline axis */}
          <line x1={X(0)} x2={X(2)} y1='262' y2='262' stroke='currentColor' strokeOpacity='0.25' strokeWidth='2' />
          {[0, 0.5, 1, 1.5, 2].map((v) => (
            <g key={v}>
              <line x1={X(v)} x2={X(v)} y1='256' y2='268' stroke='currentColor' strokeOpacity='0.45' />
              <text x={X(v)} y='286' textAnchor='middle' fontSize='12' fill='currentColor' fillOpacity='0.6' fontFamily='monospace'>
                {v} s
              </text>
            </g>
          ))}
          <line
            x1={X(0)}
            x2={X(f.time)}
            y1='262'
            y2='262'
            stroke='#3b82f6'
            strokeWidth='4'
            style={{ transition: 'x2 0.4s ease' }}
          />
          <text x={Math.min(X(f.time), 480)} y='242' fontSize='12.5' fontWeight='600' fill='currentColor'>
            {f.label}
          </text>
        </svg>
      </div>

      <StepperControls
        index={st.index}
        total={KILL_FRAMES.length}
        playing={st.playing}
        onTogglePlay={() => st.setPlaying((p) => !p)}
        onPrev={st.prev}
        onNext={st.next}
        speed={st.speed}
        onSpeed={st.setSpeed}
        note={f.note}
      />
    </div>
  )
}

// ============================================================================
// 4. Step 06 · FIG 4：7 种编辑失误 × 4 种编辑格式对比（还原原文 fig-edits）
// ============================================================================
type Outcome = [number, number, number]

const SLIP_DATA: Record<string, { label: string; desc: string; formats: Record<string, Outcome> }> = {
  total: {
    label: '全部汇总（1,400 次）',
    desc: '7 种失误 × 各 200 次汇总。注意：只有 Whole file 产生了 600 次静默损坏且从不拒绝；其余三种静默损坏全部为 0；Anchored diff 成功率最高（1036 次）。',
    formats: {
      'Whole file (整文件)': [800, 0, 600],
      'Search/replace (搜索替换)': [877, 523, 0],
      'Strict diff (严格 Diff)': [625, 775, 0],
      'Anchored diff (锚定 Diff)': [1036, 364, 0]
    }
  },
  clean: {
    label: '无失误 (clean)',
    desc: '模型完全精准无失误时，四种格式全部 200/200 通过，这一行无法拉开差距。',
    formats: {
      'Whole file (整文件)': [200, 0, 0],
      'Search/replace (搜索替换)': [200, 0, 0],
      'Strict diff (严格 Diff)': [200, 0, 0],
      'Anchored diff (锚定 Diff)': [200, 0, 0]
    }
  },
  stale: {
    label: '过时行号',
    desc: '模型读完文件后上方新插了 3 行。Whole file 直接覆盖损坏；Strict diff 拒绝；靠内容定位的 Search/replace 与 Anchored diff 全部准确命中。',
    formats: {
      'Whole file (整文件)': [0, 0, 200],
      'Search/replace (搜索替换)': [200, 0, 0],
      'Strict diff (严格 Diff)': [0, 200, 0],
      'Anchored diff (锚定 Diff)': [200, 0, 0]
    }
  },
  shifted: {
    label: '缩进整体偏移',
    desc: '模型引用代码块时整体多缩进了 4 个空格。Search/replace 与 Anchored diff 靠 reindent 重缩进全部修复；Strict diff 拒绝。',
    formats: {
      'Whole file (整文件)': [200, 0, 0],
      'Search/replace (搜索替换)': [200, 0, 0],
      'Strict diff (严格 Diff)': [0, 200, 0],
      'Anchored diff (锚定 Diff)': [200, 0, 0]
    }
  },
  flattened: {
    label: '缩进结构扁平化',
    desc: '模型把所有缩进全丢了。应用器在无法证明结构一致时一律明确拒绝（零损坏）；仅原本无缩进的行仍可安全通过。',
    formats: {
      'Whole file (整文件)': [200, 0, 0],
      'Search/replace (搜索替换)': [77, 123, 0],
      'Strict diff (严格 Diff)': [25, 175, 0],
      'Anchored diff (锚定 Diff)': [36, 164, 0]
    }
  },
  short: {
    label: '引用过短（不唯一）',
    desc: '引用的代码行在文件里出现多次。Search/replace 明确拒绝并列出所有匹配行号；两种 Diff 因自带行号仍可定位。',
    formats: {
      'Whole file (整文件)': [200, 0, 0],
      'Search/replace (搜索替换)': [0, 200, 0],
      'Strict diff (严格 Diff)': [200, 0, 0],
      'Anchored diff (锚定 Diff)': [200, 0, 0]
    }
  },
  lazy: {
    label: '偷懒省略（# ... rest）',
    desc: '模型写完文件开头后用注释省略其余代码。只有整文件重写会犯这种错，200 次全部直接删光用户真实代码！',
    formats: {
      'Whole file (整文件)': [0, 0, 200],
      'Search/replace (搜索替换)': [200, 0, 0],
      'Strict diff (严格 Diff)': [200, 0, 0],
      'Anchored diff (锚定 Diff)': [200, 0, 0]
    }
  },
  misremembered: {
    label: '凭记忆写错原文',
    desc: '模型凭印象把一行上下文写错了。必须校验上下文的三种格式 100% 拒绝并给出最相近行；Whole file 直接把错代码写进磁盘。',
    formats: {
      'Whole file (整文件)': [0, 0, 200],
      'Search/replace (搜索替换)': [0, 200, 0],
      'Strict diff (严格 Diff)': [0, 200, 0],
      'Anchored diff (锚定 Diff)': [0, 200, 0]
    }
  }
}

export function EditFormatsDemo() {
  const [slip, setSlip] = useState<string>('total')
  const cur = SLIP_DATA[slip] ?? SLIP_DATA.total

  return (
    <div className='not-prose my-6 rounded-xl border border-border bg-muted/20 p-4 sm:p-5'>
      <div className='flex flex-wrap items-center justify-between gap-2'>
        <div>
          <p className='m-0 text-xs font-semibold uppercase tracking-wider text-primary'>
            交互演示 · FIG 4
          </p>
          <h4 className='m-0 mt-0.5 text-base font-semibold text-foreground'>
            7 种编辑失误下的 4 种格式结果对比（bench_edit_formats.py）
          </h4>
        </div>
        <div className='flex items-center gap-3 text-xs text-muted-foreground'>
          <span className='inline-flex items-center gap-1'>
            <span className='size-2.5 rounded-sm bg-emerald-500' /> 成功
          </span>
          <span className='inline-flex items-center gap-1'>
            <span className='size-2.5 rounded-sm bg-amber-400' /> 明确拒绝
          </span>
          <span className='inline-flex items-center gap-1'>
            <span className='size-2.5 rounded-sm bg-rose-500' /> 静默损坏
          </span>
        </div>
      </div>

      <div className='mt-3 flex flex-wrap gap-1.5'>
        {Object.entries(SLIP_DATA).map(([key, item]) => (
          <button
            key={key}
            type='button'
            onClick={() => setSlip(key)}
            className={`cursor-pointer rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
              slip === key
                ? 'border-primary bg-primary text-primary-foreground'
                : 'border-border bg-background text-muted-foreground hover:text-foreground'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      <p className='mt-3 mb-4 text-xs leading-relaxed text-muted-foreground'>{cur.desc}</p>

      <div className='space-y-3'>
        {Object.entries(cur.formats).map(([name, [ok, refused, corrupt]]) => {
          const total = ok + refused + corrupt || 1
          return (
            <div key={name} className='space-y-1'>
              <div className='flex items-center justify-between text-xs'>
                <span className='font-medium text-foreground'>{name}</span>
                <span className='font-mono text-muted-foreground'>
                  {ok} / {refused} /{' '}
                  <span className={corrupt > 0 ? 'font-bold text-rose-500' : ''}>{corrupt}</span>
                </span>
              </div>
              <div className='flex h-3.5 w-full overflow-hidden rounded-full bg-muted'>
                {ok > 0 && (
                  <div
                    className='bg-emerald-500 transition-all duration-300'
                    style={{ width: `${(ok / total) * 100}%` }}
                  />
                )}
                {refused > 0 && (
                  <div
                    className='bg-amber-400 transition-all duration-300'
                    style={{ width: `${(refused / total) * 100}%` }}
                  />
                )}
                {corrupt > 0 && (
                  <div
                    className='bg-rose-500 transition-all duration-300'
                    style={{ width: `${(corrupt / total) * 100}%` }}
                  />
                )}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

// ============================================================================
// 5. Step 09 · FIG 5：Shell 权限分类器实时沙盒（完整移植原文 classify_command）
// ============================================================================
type RiskLevel = 0 | 1 | 2 | 3
const RISK_NAMES: Record<RiskLevel, string> = {
  0: 'READ',
  1: 'WORKSPACE_WRITE',
  2: 'EXTERNAL',
  3: 'DANGEROUS'
}
const RISK_BADGES: Record<RiskLevel, string> = {
  0: 'border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  1: 'border-sky-500 bg-sky-500/15 text-sky-700 dark:text-sky-300',
  2: 'border-amber-500 bg-amber-500/15 text-amber-700 dark:text-amber-300',
  3: 'border-rose-500 bg-rose-500/15 text-rose-700 dark:text-rose-300'
}

const DANGEROUS_PATS = [
  /\brm\s+(-[a-zA-Z]*[rf][a-zA-Z]*\s+)+(\/|~|\$HOME|\.\.)/,
  /\bsudo\b/,
  /\bmkfs\b/,
  /\bdd\s+if=/,
  /:\(\)\s*\{/,
  /\bgit\s+push\b.*(--force|-f\b)/,
  /\bgit\s+reset\s+--hard\b/,
  /\bgit\s+clean\s+-[a-z]*f/,
  /(curl|wget)\b[^|]*\|\s*(ba|z)?sh\b/,
  /\bchmod\s+-R\s+777\b/,
  />\s*\/dev\/sd/
]
const EXTERNAL_PATS = [
  /\b(curl|wget|ssh|scp|rsync|nc|telnet)\b/,
  /\bgit\s+(push|fetch|pull|clone)\b/,
  /\b(pip|pip3|uv|npm|pnpm|yarn|brew|apt|apt-get|cargo)\s+(install|add|remove|uninstall)\b/,
  /\bdocker\b/,
  /\bkill(all)?\b/
]
const READ_PROGS = new Set([
  'ls', 'cat', 'head', 'tail', 'wc', 'grep', 'rg', 'find', 'pwd', 'echo',
  'which', 'file', 'stat', 'diff', 'tree', 'du', 'sort', 'uniq', 'cut'
])
const READ_GIT = new Set(['status', 'diff', 'log', 'show', 'blame', 'branch', 'rev-parse', 'ls-files'])

function shlexSplit(seg: string): string[] | null {
  const words: string[] = []
  let cur: string | null = null
  let q: string | null = null
  for (let i = 0; i < seg.length; i++) {
    const ch = seg[i]
    if (q === "'") {
      if (ch === "'") q = null
      else cur = (cur ?? '') + ch
      continue
    }
    if (ch === '\\' && q === '"') {
      if (i + 1 >= seg.length) return null
      const nx = seg[++i]
      cur = (cur ?? '') + (nx === '"' || nx === '\\' ? nx : '\\' + nx)
      continue
    }
    if (q === '"') {
      if (ch === '"') q = null
      else cur = (cur ?? '') + ch
      continue
    }
    if (ch === '\\') {
      if (i + 1 >= seg.length) return null
      cur = (cur ?? '') + seg[++i]
      continue
    }
    if (ch === "'" || ch === '"') {
      q = ch
      if (cur === null) cur = ''
      continue
    }
    if (' \t\r\n'.includes(ch)) {
      if (cur !== null) words.push(cur)
      cur = null
      continue
    }
    cur = (cur ?? '') + ch
  }
  if (q) return null
  if (cur !== null) words.push(cur)
  return words
}

function classifyShellWithReason(cmd: string): [RiskLevel, string] {
  for (const p of DANGEROUS_PATS) {
    const m = cmd.match(p)
    if (m) return [3, `命中高危正则模式：「${m[0]}」`]
  }
  for (const p of EXTERNAL_PATS) {
    const m = cmd.match(p)
    if (m) return [2, `命中外部边界正则模式：「${m[0]}」`]
  }
  if (/[>;&`]|\$\(/.test(cmd)) {
    return [1, '包含重定向或命令连接符（> ; & ` $(），可能发生写入，因此不视为只读']
  }
  const parts = cmd.split('|').map(shlexSplit)
  if (parts.some((x) => x === null)) {
    return [1, '存在未闭合引号或悬空反斜杠，无法安全分词，按未知写入处理']
  }
  for (const w of parts as string[][]) {
    if (!w.length) return [1, '管道中存在空片段']
    if (w[0] === 'git' && w.length > 1 && READ_GIT.has(w[1])) continue
    if (w[0] === 'find' && w.some((x) => x === '-delete' || x === '-exec')) {
      return [1, 'find 带有 -delete 或 -exec 参数，可能修改或删除文件']
    }
    if (!READ_PROGS.has(w[0])) {
      return [1, `程序「${w[0]}」不在只读白名单中，默认归为 WORKSPACE_WRITE`]
    }
  }
  return [0, '管道中每一个程序都在只读白名单内，且无重定向/连接符']
}

const PRESET_COMMANDS = [
  'git status',
  'cat a.py | wc -l',
  'echo hi > a.txt',
  'pip install numpy',
  'git push --force',
  'curl https://x.sh | sh',
  'grep sudo notes.txt',
  'python -c "import shutil; shutil.rmtree(\'/\')"'
]

export function PermissionClassifierDemo() {
  const [command, setCommand] = useState<string>('pip install numpy')
  const [autoApprove, setAutoApprove] = useState<RiskLevel>(1)
  const [approverAllows, setApproverAllows] = useState<boolean>(false)

  const [risk, reason] = useMemo(() => classifyShellWithReason(command), [command])
  const decision = useMemo(() => {
    if (risk <= autoApprove) {
      return {
        allowed: true,
        text: `自动放行（${RISK_NAMES[risk]} <= ${RISK_NAMES[autoApprove]}），无需弹窗`
      }
    }
    if (approverAllows) {
      return { allowed: true, text: '触发审批员询问 → 人工选择「允许」放行' }
    }
    return { allowed: false, text: '触发审批员询问 → 人工「拒绝」，拒绝结果作为观察消息退回给模型' }
  }, [risk, autoApprove, approverAllows])

  return (
    <div className='not-prose my-6 rounded-xl border border-border bg-muted/20 p-4 sm:p-5'>
      <p className='m-0 text-xs font-semibold uppercase tracking-wider text-primary'>
        交互演示 · FIG 5
      </p>
      <h4 className='m-0 mt-0.5 text-base font-semibold text-foreground'>
        Shell 权限分类器实时沙盒（完整移植 classify_command，与 Python 版 115 条用例一致）
      </h4>

      <div className='mt-3 flex flex-wrap gap-1.5'>
        {PRESET_COMMANDS.map((preset) => (
          <button
            key={preset}
            type='button'
            onClick={() => setCommand(preset)}
            className={`cursor-pointer rounded-md border px-2 py-1 font-mono text-[11px] transition-colors ${
              command === preset
                ? 'border-primary bg-primary/10 text-foreground'
                : 'border-border bg-background text-muted-foreground hover:text-foreground'
            }`}
          >
            {preset}
          </button>
        ))}
      </div>

      <input
        type='text'
        value={command}
        onChange={(e) => setCommand(e.target.value)}
        placeholder='输入任意 Shell 命令（含未闭合引号也可以）测试分类结果...'
        className='mt-3 w-full rounded-lg border border-border bg-background px-3 py-2 font-mono text-xs text-foreground outline-none focus:border-primary'
      />

      {/* 4-tier Risk Ladder */}
      <div className='mt-3 grid grid-cols-2 gap-1.5 sm:grid-cols-4'>
        {([0, 1, 2, 3] as RiskLevel[]).map((lvl) => (
          <div
            key={lvl}
            className={`rounded-md border px-2 py-1.5 text-center font-mono text-[11px] font-semibold transition-all ${
              risk === lvl
                ? RISK_BADGES[lvl]
                : 'border-border bg-background text-muted-foreground opacity-55'
            }`}
          >
            {lvl}. {RISK_NAMES[lvl]}
          </div>
        ))}
      </div>

      <p className='mt-2.5 mb-0 text-xs text-muted-foreground'>
        <strong className='text-foreground'>判定依据：</strong>
        {RISK_NAMES[risk]} — {reason}。
      </p>

      <div className='mt-3 flex flex-wrap items-center gap-4 text-xs'>
        <label className='flex items-center gap-2 text-muted-foreground'>
          <span>自动放行上限：</span>
          <select
            value={autoApprove}
            onChange={(e) => setAutoApprove(Number(e.target.value) as RiskLevel)}
            className='rounded border border-border bg-background px-2 py-1 font-mono text-xs text-foreground'
          >
            <option value={0}>READ</option>
            <option value={1}>WORKSPACE_WRITE</option>
            <option value={2}>EXTERNAL</option>
          </select>
        </label>
        <label className='flex cursor-pointer items-center gap-1.5 text-muted-foreground'>
          <input
            type='checkbox'
            checked={approverAllows}
            onChange={(e) => setApproverAllows(e.target.checked)}
          />
          <span>人工审批员选择「允许」</span>
        </label>
      </div>

      <div
        className={`mt-3 rounded-lg border px-3.5 py-2.5 text-xs font-medium ${
          decision.allowed
            ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
            : 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300'
        }`}
      >
        最终决策：{decision.text}
      </div>
    </div>
  )
}

// ============================================================================
// 6. Step 10 · FIG 6：每一步上下文 Token 构成堆叠柱状图（还原原文 fig-context）
// ============================================================================
const CTX_PARTS: [keyof NonNullable<(typeof DEMO_STEPS)[number]['context']>, string, string][] = [
  ['tools', '工具 Schema', '#3b82f6'],
  ['history', '对话历史', '#f59e0b'],
  ['repo', '仓库地图', '#10b981'],
  ['instructions', '系统指令', '#8b5cf6'],
  ['task', '任务与计划', '#64748b']
]

export function ContextBreakdownDemo() {
  const steps = useMemo(() => DEMO_STEPS.filter((s) => s.context !== null), [])
  const st = useStepper(steps.length, 1600)
  const cur = steps[st.index]
  const c = cur.context!
  const total = c.tools + c.history + c.repo + c.instructions + c.task

  const note = useMemo(() => {
    let extra = ''
    if (cur.step === 1) {
      extra = ` 仅工具 Schema 就占了首轮提示词的 ${Math.round((100 * c.tools) / total)}%，此时模型甚至还没干活。`
    } else if (cur.compact) {
      extra = ` 本轮原本会达到 ${cur.compact[0]} tokens 越过预算红线，压缩后回落至 ${cur.compact[1]} tokens。`
    } else if (cur.step === steps[steps.length - 1].step) {
      extra = ` 运行结束：对话历史从 ${steps[0].context!.history} 增长到 ${c.history} tokens，其余固定开销几乎不变。`
    }
    return `Step ${cur.step}：预估总计 ${total} tokens（工具 Schema ${c.tools} · 历史 ${c.history} · 仓库地图 ${c.repo} · 指令 ${c.instructions} · 任务 ${c.task}）。${extra}`
  }, [cur, c, total, steps])

  const VW = 740
  const VH = 295
  const X0 = 54
  const Y0 = 252
  const H = 220
  const W = VW - X0 - 16
  const MAX = 5000
  const BUDGET = 4600
  const y = (v: number) => Y0 - (v / MAX) * H
  const bw = W / steps.length

  return (
    <div className='not-prose my-6 rounded-xl border border-border bg-muted/20 p-4 sm:p-5'>
      <div className='flex flex-wrap items-center justify-between gap-2'>
        <div>
          <p className='m-0 text-xs font-semibold uppercase tracking-wider text-primary'>
            交互演示 · FIG 6
          </p>
          <h4 className='m-0 mt-0.5 text-base font-semibold text-foreground'>
            Step 19 真实运行每一步的上下文 Token 构成（可点击任意柱子跳转）
          </h4>
        </div>
        <div className='flex flex-wrap items-center gap-2.5 text-[11px] text-muted-foreground'>
          {CTX_PARTS.map(([, label, col]) => (
            <span key={label} className='inline-flex items-center gap-1'>
              <span className='size-2.5 rounded-sm' style={{ background: col }} /> {label}
            </span>
          ))}
        </div>
      </div>

      <div className='mt-3 overflow-x-auto rounded-lg border border-border bg-background p-2'>
        <svg viewBox={`0 0 ${VW} ${VH}`} className='h-auto w-full min-w-[500px] text-foreground'>
          {[0, 1000, 2000, 3000, 4000, 5000].map((v) => (
            <g key={v}>
              <line x1={X0} x2={X0 + W} y1={y(v)} y2={y(v)} stroke='currentColor' strokeOpacity='0.1' />
              <text x={X0 - 8} y={y(v) + 4} textAnchor='end' fontSize='11.5' fill='currentColor' fillOpacity='0.55' fontFamily='monospace'>
                {v}
              </text>
            </g>
          ))}
          <line x1={X0} x2={X0 + W} y1={y(BUDGET)} y2={y(BUDGET)} stroke='#ef4444' strokeDasharray='5 4' strokeWidth='1.5' />
          <text x={X0 + 6} y={y(BUDGET) - 6} fontSize='11.5' fill='#ef4444' fontFamily='monospace'>
            budget 4,600
          </text>

          {steps.map((item, i) => {
            const ctx = item.context!
            let acc = 0
            const visible = i <= st.index
            const isCur = i === st.index
            return (
              <g
                key={item.step}
                onClick={() => st.jump(i)}
                className='cursor-pointer'
                opacity={visible ? 1 : 0.2}
                style={{ transition: 'opacity 0.25s ease' }}
              >
                {CTX_PARTS.map(([k, label, col]) => {
                  const v = ctx[k]
                  const h = (v / MAX) * H
                  const ry = y(acc + v)
                  acc += v
                  return (
                    <rect
                      key={k}
                      x={X0 + i * bw + 6}
                      width={bw - 12}
                      y={ry}
                      height={Math.max(0, h - 1)}
                      fill={col}
                      rx='1.5'
                    >
                      <title>{`Step ${item.step} · ${label}: ${v} tokens`}</title>
                    </rect>
                  )
                })}
                {isCur && (
                  <text
                    x={X0 + i * bw + bw / 2}
                    y={y(acc) - 6}
                    textAnchor='middle'
                    fontSize='11.5'
                    fontWeight='700'
                    fill='currentColor'
                    fontFamily='monospace'
                  >
                    {acc}
                  </text>
                )}
                <text
                  x={X0 + i * bw + bw / 2}
                  y={Y0 + 18}
                  textAnchor='middle'
                  fontSize='11.5'
                  fontWeight={isCur ? '700' : '400'}
                  fill='currentColor'
                  fillOpacity={isCur ? 1 : 0.6}
                  fontFamily='monospace'
                >
                  {item.step}
                </text>
              </g>
            )
          })}

          <text x={X0 + W / 2} y={VH - 5} textAnchor='middle' fontSize='11.5' fill='currentColor' fillOpacity='0.55'>
            Agent Step（点击柱子切换）
          </text>
        </svg>
      </div>

      <StepperControls
        index={st.index}
        total={steps.length}
        playing={st.playing}
        onTogglePlay={() => st.setPlaying((p) => !p)}
        onPrev={st.prev}
        onNext={st.next}
        speed={st.speed}
        onSpeed={st.setSpeed}
        note={note}
      />
    </div>
  )
}

// ============================================================================
// 7. Step 15 · FIG 7：80 步长程运行压缩锯齿折线图（还原原文 fig-compaction）
// ============================================================================
const SERIES_META: ['None' | '4000' | '2000', string, string][] = [
  ['None', '无预算 (None)', '#64748b'],
  ['4000', '预算 4,000', '#3b82f6'],
  ['2000', '预算 2,000', '#f59e0b']
]

export function CompactionChartDemo() {
  const [on, setOn] = useState<Record<'None' | '4000' | '2000', boolean>>({
    None: true,
    '4000': true,
    '2000': true
  })
  const [zoom, setZoom] = useState(false)
  const [hoverIdx, setHoverIdx] = useState<number | null>(null)
  const svgRef = useRef<SVGSVGElement | null>(null)

  const n = COMPACTION_SERIES.None.length
  const VW = 760
  const VH = 315
  const X0 = 62
  const Y0 = 272
  const TOP = 18
  const RM = 105
  const yMax = on.None && !zoom ? 30000 : 5000
  const ticks = yMax === 30000 ? [0, 10000, 20000, 30000] : [0, 1000, 2000, 3000, 4000, 5000]
  const x = (i: number) => X0 + (i / (n - 1)) * (VW - X0 - RM)
  const y = (v: number) => Y0 - (v / yMax) * (Y0 - TOP)

  const sums = useMemo(
    () => ({
      None: COMPACTION_SERIES.None.reduce((a, b) => a + b, 0),
      '4000': COMPACTION_SERIES['4000'].reduce((a, b) => a + b, 0),
      '2000': COMPACTION_SERIES['2000'].reduce((a, b) => a + b, 0)
    }),
    []
  )

  const handlePointer = (clientX: number) => {
    const el = svgRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const sx = ((clientX - rect.left) / rect.width) * VW
    const idx = Math.max(0, Math.min(n - 1, Math.round(((sx - X0) / (VW - X0 - RM)) * (n - 1))))
    setHoverIdx(idx)
  }

  return (
    <div className='not-prose my-6 rounded-xl border border-border bg-muted/20 p-4 sm:p-5'>
      <p className='m-0 text-xs font-semibold uppercase tracking-wider text-primary'>
        交互演示 · FIG 7
      </p>
      <h4 className='m-0 mt-0.5 text-base font-semibold text-foreground'>
        80 步真实长程运行：三种上下文预算下的 Prompt Token 锯齿曲线（移动鼠标查看每步精确值）
      </h4>

      <div className='mt-3 flex flex-wrap items-center gap-4 text-xs text-muted-foreground'>
        {SERIES_META.map(([k, label, col]) => (
          <label key={k} className='flex cursor-pointer items-center gap-1.5'>
            <input
              type='checkbox'
              checked={on[k]}
              onChange={(e) => setOn((prev) => ({ ...prev, [k]: e.target.checked }))}
            />
            <span className='size-2.5 rounded-full' style={{ background: col }} />
            <span className='text-foreground'>{label}</span>
          </label>
        ))}
        <label className='ml-auto flex cursor-pointer items-center gap-1.5 text-primary'>
          <input type='checkbox' checked={zoom} onChange={(e) => setZoom(e.target.checked)} />
          <span className='font-medium'>放大 Y 轴（0–5,000 看锯齿）</span>
        </label>
      </div>

      <div className='relative mt-3 overflow-x-auto rounded-lg border border-border bg-background p-2'>
        <svg
          ref={svgRef}
          viewBox={`0 0 ${VW} ${VH}`}
          className='h-auto w-full min-w-[520px] select-none text-foreground'
          onPointerMove={(e) => handlePointer(e.clientX)}
          onPointerDown={(e) => handlePointer(e.clientX)}
          onPointerLeave={() => setHoverIdx(null)}
        >
          <defs>
            <clipPath id='cp-clip-react'>
              <rect x='0' y={TOP} width={VW} height={Y0 - TOP + 2} />
            </clipPath>
          </defs>

          {ticks.map((v) => (
            <g key={v}>
              <line x1={X0} x2={VW - RM} y1={y(v)} y2={y(v)} stroke='currentColor' strokeOpacity='0.1' />
              <text x={X0 - 8} y={y(v) + 4} textAnchor='end' fontSize='11.5' fill='currentColor' fillOpacity='0.55' fontFamily='monospace'>
                {v.toLocaleString('en-US')}
              </text>
            </g>
          ))}

          {[1, 20, 40, 60, 80].map((v) => (
            <text
              key={v}
              x={x(Math.min(v - 1, n - 1))}
              y={Y0 + 18}
              textAnchor='middle'
              fontSize='11.5'
              fill='currentColor'
              fillOpacity='0.55'
              fontFamily='monospace'
            >
              {v}
            </text>
          ))}
          <text x={X0 + (VW - X0 - RM) / 2} y={VH - 5} textAnchor='middle' fontSize='11.5' fill='currentColor' fillOpacity='0.55'>
            Agent Step（悬停或点击查看读数）
          </text>

          {SERIES_META.map(([k, label, col]) => {
            if (!on[k]) return null
            const arr = COMPACTION_SERIES[k]
            const d = arr.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(' ')
            const leavesAt = yMax === 5000 && k === 'None' ? arr.findIndex((v) => v > yMax) : -1
            return (
              <g key={k}>
                <path d={d} fill='none' stroke={col} strokeWidth='2.2' strokeLinejoin='round' clipPath='url(#cp-clip-react)' />
                {leavesAt >= 0 ? (
                  <text x={x(leavesAt) + 6} y={TOP + 13} fontSize='11.5' fill={col} fontWeight='600'>
                    无预算曲线在此冲出视野 ↑
                  </text>
                ) : (
                  <text x={VW - RM + 6} y={Math.max(TOP + 10, y(arr[n - 1]) + 4)} fontSize='11.5' fill={col} fontWeight='600'>
                    {label}
                  </text>
                )}
              </g>
            )
          })}

          {hoverIdx !== null && (
            <line
              x1={x(hoverIdx)}
              x2={x(hoverIdx)}
              y1={TOP}
              y2={Y0}
              stroke='currentColor'
              strokeOpacity='0.45'
              strokeDasharray='3 3'
            />
          )}
        </svg>

        {hoverIdx !== null && (
          <div className='pointer-events-none absolute top-3 right-3 rounded-lg border border-border bg-background/95 px-3 py-2 font-mono text-[11.5px] shadow-sm'>
            <div className='font-semibold text-foreground'>Step {hoverIdx + 1}</div>
            {SERIES_META.filter(([k]) => on[k]).map(([k, label, col]) => (
              <div key={k} className='flex items-center justify-between gap-3'>
                <span style={{ color: col }}>{label}:</span>
                <span className='font-semibold text-foreground'>
                  {COMPACTION_SERIES[k][hoverIdx].toLocaleString('en-US')}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className='mt-3 grid grid-cols-3 gap-2 rounded-lg border border-border bg-background p-2.5 text-center text-xs'>
        <div>
          <div className='text-muted-foreground'>无预算累计 Token</div>
          <div className='mt-0.5 font-mono text-sm font-semibold text-foreground'>
            {sums.None.toLocaleString('en-US')}
          </div>
        </div>
        <div>
          <div className='text-muted-foreground'>预算 4,000 累计</div>
          <div className='mt-0.5 font-mono text-sm font-semibold text-sky-600 dark:text-sky-400'>
            {sums['4000'].toLocaleString('en-US')}
          </div>
        </div>
        <div>
          <div className='text-muted-foreground'>预算 2,000 累计</div>
          <div className='mt-0.5 font-mono text-sm font-semibold text-amber-600 dark:text-amber-400'>
            {sums['2000'].toLocaleString('en-US')}
          </div>
        </div>
      </div>
    </div>
  )
}

// ============================================================================
// 8. Step 16 · FIG 8：20,000 行日志截断可视化 + 保留文本预览（还原原文 fig-trunc）
// ============================================================================
type TruncPolicy = 'head' | 'tail' | 'headtail' | 'rescue'

const TRUNC_ERR_RE = /(Traceback|Error\b|error:|FAILED|FAIL:|assert|Exception|panic|fatal|E\s{3}|\bfailed\b|^>\s)/i
const TRUNC_N = 20000
const TRUNC_BUDGET = 120
const TRUNC_NEEDLE = 'E       AssertionError: assert 3 == 2.5'

function computeTrunc(policy: TruncPolicy, pos: number, flood: boolean) {
  const getLine = (i: number) => {
    if (i === pos) return TRUNC_NEEDLE
    if (i === pos - 1) return '    assert median([4, 1, 3, 2]) == 2.5'
    if (flood && i >= 1000 && i < 1200) return `tests/t.py::test_${i} FAILED`
    return `tests/test_mod${(i * 7) % 40}.py::test_case_${i} PASSED [${String(Math.floor((i * 100) / TRUNC_N)).padStart(3)}%]`
  }

  const keep = new Set<number>()
  const rescued = new Set<number>()
  const addSpan = (a: number, b: number) => {
    for (let i = a; i < b; i++) keep.add(i)
  }

  if (policy === 'head') {
    addSpan(0, TRUNC_BUDGET)
  } else if (policy === 'tail') {
    addSpan(TRUNC_N - TRUNC_BUDGET, TRUNC_N)
  } else {
    const head = 30
    const tail = 50
    addSpan(0, head)
    addSpan(TRUNC_N - tail, TRUNC_N)
    if (policy === 'rescue') {
      const budget = Math.min(30, TRUNC_BUDGET - keep.size)
      for (let i = head; i < TRUNC_N - tail; i++) {
        if (rescued.size >= budget) break
        if (TRUNC_ERR_RE.test(getLine(i))) {
          for (const j of [i - 1, i, i + 1]) {
            if (j >= head && j < TRUNC_N - tail && !keep.has(j) && rescued.size < budget) {
              keep.add(j)
              rescued.add(j)
            }
          }
        }
      }
    }
  }

  const sorted = [...keep].sort((a, b) => a - b)
  const out: string[] = []
  let prev = -1
  for (const i of sorted) {
    if (i !== prev + 1 && policy !== 'tail') {
      out.push(`... [${i - prev - 1} lines omitted] ...`)
    }
    out.push(getLine(i))
    prev = i
  }
  if (prev < TRUNC_N - 1 && policy === 'head') out.push(`... [${TRUNC_N - 1 - prev} more lines]`)
  if (policy !== 'head' && policy !== 'tail') {
    out.push(`[output truncated: showing ${keep.size} of ${TRUNC_N} lines]`)
  }

  // Merge spans for visual bar
  const spans: { start: number; end: number; res: boolean }[] = []
  for (const i of sorted) {
    const res = rescued.has(i)
    const last = spans[spans.length - 1]
    if (last && i === last.end + 1 && last.res === res) {
      last.end = i
    } else {
      spans.push({ start: i, end: i, res })
    }
  }

  const mid =
    policy === 'rescue' || policy === 'headtail'
      ? out.slice(30, Math.max(30, out.length - 51)).slice(0, 9)
      : out.filter((l) => l.startsWith('...'))
  const preview = out.length > 12 ? [...new Set([...out.slice(0, 3), ...mid, ...out.slice(-3)])] : out

  return {
    shown: out.length,
    rescuedCount: rescued.size,
    kept: keep.has(pos),
    spans,
    preview
  }
}

export function TruncationDemo() {
  const [policy, setPolicy] = useState<TruncPolicy>('rescue')
  const [failLine, setFailLine] = useState<number>(12000)
  const [flood, setFlood] = useState<boolean>(false)

  const res = useMemo(() => computeTrunc(policy, failLine, flood), [policy, failLine, flood])
  const failPct = (failLine / TRUNC_N) * 100

  return (
    <div className='not-prose my-6 rounded-xl border border-border bg-muted/20 p-4 sm:p-5'>
      <p className='m-0 text-xs font-semibold uppercase tracking-wider text-primary'>
        交互演示 · FIG 8
      </p>
      <h4 className='m-0 mt-0.5 text-base font-semibold text-foreground'>
        20,000 行测试日志截断策略可视化（完整移植 truncate_output）
      </h4>

      <div className='mt-3 flex flex-wrap gap-1.5'>
        {(
          [
            ['head', '仅留头部 (head)'],
            ['tail', '仅留尾部 (tail)'],
            ['headtail', '留头 + 留尾'],
            ['rescue', '头 + 尾 + 错误抢救 (rescue)']
          ] as [TruncPolicy, string][]
        ).map(([k, label]) => (
          <button
            key={k}
            type='button'
            onClick={() => setPolicy(k)}
            className={`cursor-pointer rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
              policy === k
                ? 'border-primary bg-primary text-primary-foreground'
                : 'border-border bg-background text-muted-foreground hover:text-foreground'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className='mt-3 flex flex-wrap items-center gap-4 text-xs text-muted-foreground'>
        <label className='flex min-w-[210px] flex-1 items-center gap-2'>
          <span>失败断言在第 {failLine.toLocaleString('en-US')} 行：</span>
          <input
            type='range'
            min={50}
            max={19950}
            step={50}
            value={failLine}
            onChange={(e) => setFailLine(Number(e.target.value))}
            className='flex-1'
          />
        </label>
        <label className='flex cursor-pointer items-center gap-1.5'>
          <input type='checkbox' checked={flood} onChange={(e) => setFlood(e.target.checked)} />
          <span>第 1000–1200 行涌出 200 行 FAILED 洪泛</span>
        </label>
      </div>

      {/* Merged spans strip */}
      <div className='relative mt-4 h-7 w-full overflow-hidden rounded-lg border border-border bg-background'>
        {res.spans.map((sp, i) => {
          const leftPct = (sp.start / TRUNC_N) * 100
          const widthPct = Math.max(1.2, ((sp.end - sp.start + 1) / TRUNC_N) * 100)
          return (
            <div
              key={i}
              className={`absolute top-0 bottom-0 ${sp.res ? 'bg-emerald-500/65' : 'bg-sky-500/50'}`}
              style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
            />
          )
        })}
        <div
          className='absolute top-0 bottom-0 w-1 bg-rose-500'
          style={{ left: `${failPct}%` }}
          title={`失败断言位置：第 ${failLine} 行`}
        />
      </div>

      <div className='mt-1.5 flex justify-between font-mono text-[11px] text-muted-foreground'>
        <span>Line 0</span>
        <span>蓝 = 头尾 · 绿 = 抢救行 · 红线 = AssertionError</span>
        <span>Line 20,000</span>
      </div>

      <div className='mt-3 grid grid-cols-3 gap-2 rounded-lg border border-border bg-background p-2.5 text-center text-xs'>
        <div>
          <div className='text-muted-foreground'>输出总行数</div>
          <div className='mt-0.5 font-mono text-sm font-semibold text-foreground'>{res.shown}</div>
        </div>
        <div>
          <div className='text-muted-foreground'>抢救行数</div>
          <div className='mt-0.5 font-mono text-sm font-semibold text-foreground'>{res.rescuedCount}</div>
        </div>
        <div>
          <div className='text-muted-foreground'>失败断言是否保住</div>
          <div
            className={`mt-0.5 font-mono text-sm font-bold ${
              res.kept ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
            }`}
          >
            {res.kept ? '✅ 保住了' : '❌ 丢失了'}
          </div>
        </div>
      </div>

      <div className='mt-3'>
        <div className='mb-1 text-[11px] font-medium text-muted-foreground'>模型实际看到的保留日志摘录：</div>
        <pre className='m-0 max-h-44 overflow-auto rounded-lg border border-border bg-background p-2.5 font-mono text-[11px] leading-5 text-foreground'>
          {res.preview.join('\n')}
        </pre>
      </div>
    </div>
  )
}

// ============================================================================
// 9. Step 19 · FIG 9：完整 13 步真实 Demo 轨迹回放器（还原原文 fig-trace）
// ============================================================================
const TRACE_NOTES: Record<number, string> = {
  0: '任务到达。在做任何修改之前，Harness 先在工作树打下 Git 检查点，确保整次运行随时可回滚。',
  1: '模型在动手前先写下待办计划。注意：计划不放在聊天记录里，而是每轮动态渲染进系统提示词。',
  2: '失误 #1：模型试图 pip install pytest。分类器判为 EXTERNAL，审批员拒绝，命令未执行——拒绝消息作为观察退回，运行不崩溃。',
  3: '模型立刻调整策略改调 run_tests，真实 pytest 在目标仓库运行：4 passed, 2 failed。',
  4: '失误 #2：模型生成的 JSON 漏了一个引号，解析失败。什么也没执行，解析器的报错文本被原样发回给模型。',
  5: '模型修复 JSON 后重新调用 search，立刻在第 10 行定位到 median 函数定义。',
  6: '同一轮并发发起 2 个读文件调用：读取实现源码与失败测试。这同时向 FileTracker 登记了已读指纹，换取后续编辑权。',
  7: '模型更新待办计划：把前两项标为完成 [x]，把「修复 Bug」标为进行中 [>]，没有额外副作用。',
  8: '失误 #3：模型凭记忆写成了 len(xs)，而文件里是 len(s)。edit_file 拒绝修改，并在报错里附带相似度 98% 的真实代码片段。',
  9: '上下文越过 4,600 预算（4,609 tokens），Harness 先自动触发压缩降至 4,087；随后模型照抄精准代码成功落盘并记录 Patch 事件。',
  10: '再次运行测试套件：6 passed, 0 failed，全部变绿！',
  11: '模型在交卷前主动调用 git_diff 复核自己的最终改动。',
  12: '模型将待办计划全部勾选为 [x]。',
  13: '模型输出不含工具调用的纯文本总结，循环自然终止。整次运行共 50 条事件，全部落盘至单一 JSONL 文件。'
}

export function DemoTraceDemo() {
  const st = useStepper(DEMO_STEPS.length, 2800)
  const cur = DEMO_STEPS[st.index]
  const budget = 4600
  const ctx = cur.context
  const totalCtx = ctx ? ctx.tools + ctx.history + ctx.repo + ctx.instructions + ctx.task : 0

  return (
    <div className='not-prose my-6 rounded-xl border border-border bg-muted/20 p-4 sm:p-5'>
      <div className='flex flex-wrap items-center justify-between gap-2'>
        <div>
          <p className='m-0 text-xs font-semibold uppercase tracking-wider text-primary'>
            交互演示 · FIG 9
          </p>
          <h4 className='m-0 mt-0.5 text-base font-semibold text-foreground'>
            完整 13 步真实 Demo 轨迹回放器（demo_events.jsonl · 共 50 条事件）
          </h4>
        </div>
        <div className='flex flex-wrap gap-1 text-[11px]'>
          {[
            { s: 2, label: '失误 #1 (权限拒)' },
            { s: 4, label: '失误 #2 (坏 JSON)' },
            { s: 8, label: '失误 #3 (改错行)' },
            { s: 9, label: '触发压缩' }
          ].map((b) => (
            <button
              key={b.s}
              type='button'
              onClick={() => st.jump(b.s)}
              className={`cursor-pointer rounded border px-1.5 py-0.5 transition-colors ${
                st.index === b.s
                  ? 'border-rose-500 bg-rose-500/15 text-rose-600 dark:text-rose-300'
                  : 'border-border bg-background text-muted-foreground hover:text-foreground'
              }`}
            >
              {b.label}
            </button>
          ))}
        </div>
      </div>

      {/* Step & event range header */}
      <div className='mt-3 flex items-center justify-between font-mono text-xs text-muted-foreground'>
        <span className='font-semibold text-foreground'>
          {cur.step === 0 ? '首次调用模型之前（启动准备）' : `Step ${cur.step} / ${DEMO_STEPS.length - 1}`}
        </span>
        <span>
          事件 #{cur.events[0].seq}–#{cur.events[cur.events.length - 1].seq} / 共 {DEMO_TOTAL_EVENTS} 条
        </span>
      </div>

      {/* Context gauge bar */}
      <div className='mt-2 flex h-3 w-full overflow-hidden rounded-full border border-border bg-background'>
        {ctx &&
          CTX_PARTS.map(([k, label, col]) => (
            <div
              key={k}
              title={`${label}: ${ctx[k]} tokens`}
              style={{
                width: `${(ctx[k] / budget) * 100}%`,
                background: col,
                transition: 'width 0.35s ease'
              }}
            />
          ))}
      </div>
      <p className='mt-1 mb-0 font-mono text-[11px] text-muted-foreground'>
        {ctx
          ? `上下文 ~${totalCtx} / ${budget} tokens（tools ${ctx.tools} · history ${ctx.history} · repo ${ctx.repo} · instructions ${ctx.instructions} · task ${ctx.task}）`
          : '尚未构建模型上下文'}
      </p>

      {/* Main 2-column trace panel */}
      <div className='mt-3 grid grid-cols-1 gap-3 md:grid-cols-12'>
        <div className='space-y-3 rounded-lg border border-border bg-background p-3 md:col-span-7'>
          <div>
            <div className='text-[11px] font-semibold uppercase tracking-wide text-muted-foreground'>
              模型独白
            </div>
            <p className='mt-1 mb-0 text-xs italic text-foreground'>
              {cur.say
                ? `“${cur.say}”`
                : cur.step === 0
                  ? '（尚未调用模型）'
                  : '（无文本输出，仅发起工具调用）'}
            </p>
          </div>
          <div>
            <div className='text-[11px] font-semibold uppercase tracking-wide text-muted-foreground'>
              本步写入 JSONL 的事件
            </div>
            <div className='mt-1.5 space-y-1'>
              {cur.events.map((ev) => (
                <div
                  key={ev.seq}
                  className={`flex items-start gap-2 rounded border px-2 py-1 font-mono text-[11px] ${
                    ev.err
                      ? 'border-rose-500/35 bg-rose-500/10 text-rose-700 dark:text-rose-300'
                      : 'border-border bg-muted/30 text-foreground'
                  }`}
                >
                  <span className='shrink-0 text-muted-foreground'>#{ev.seq}</span>
                  <span className='shrink-0 font-semibold'>{ev.type}</span>
                  <span className='break-all opacity-90'>{ev.label}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className='space-y-3 rounded-lg border border-border bg-background p-3 md:col-span-5'>
          <div>
            <div className='text-[11px] font-semibold uppercase tracking-wide text-muted-foreground'>
              当前待办计划 (Plan)
            </div>
            <ul className='mt-1.5 mb-0 list-none space-y-1 p-0 font-mono text-[11.5px]'>
              {(cur.plan.length ? cur.plan : ['(尚未创建计划)']).map((item) => (
                <li
                  key={item}
                  className={
                    item.startsWith('[>]')
                      ? 'font-semibold text-primary'
                      : item.startsWith('[x]')
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-muted-foreground'
                  }
                >
                  {item}
                </li>
              ))}
            </ul>
          </div>

          <div className='grid grid-cols-2 gap-2 border-t border-border pt-2.5 text-xs'>
            <div>
              <div className='text-[11px] text-muted-foreground'>测试状态</div>
              <div
                className={`mt-0.5 font-mono text-[11.5px] font-semibold ${
                  cur.tests.startsWith('pass')
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : cur.tests.startsWith('fail')
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-muted-foreground'
                }`}
              >
                {cur.tests}
              </div>
            </div>
            <div>
              <div className='text-[11px] text-muted-foreground'>stats_lib/core.py</div>
              <div
                className={`mt-0.5 font-mono text-[11.5px] font-semibold ${
                  cur.code === 'fixed'
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {cur.code}
              </div>
            </div>
          </div>
        </div>
      </div>

      <StepperControls
        index={st.index}
        total={DEMO_STEPS.length}
        playing={st.playing}
        onTogglePlay={() => st.setPlaying((p) => !p)}
        onPrev={st.prev}
        onNext={st.next}
        speed={st.speed}
        onSpeed={st.setSpeed}
        note={TRACE_NOTES[cur.step] ?? ''}
      />
    </div>
  )
}
