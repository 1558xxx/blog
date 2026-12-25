import { useMemo, useState } from 'react'

// ============================================================================
// 1. Step 06 交互演示：7 种模型编辑失误 × 4 种编辑格式实测对比（还原原文 Fig 4）
// ============================================================================
type Outcome = [number, number, number] // [ok, refused, corrupt]

const SLIP_DATA: Record<
  string,
  {
    label: string
    desc: string
    formats: Record<string, Outcome>
  }
> = {
  all: {
    label: '全部汇总（1,400 次）',
    desc: '7 种失误 × 各 200 次汇总。注意：只有 Whole file 产生了 600 次静默损坏，其余三种全部为 0。',
    formats: {
      'Whole file (整文件)': [800, 0, 600],
      'Search/replace (搜索替换)': [877, 523, 0],
      'Strict diff (严格 Diff)': [625, 775, 0],
      'Anchored diff (锚定 Diff)': [1036, 364, 0]
    }
  },
  stale: {
    label: '过时行号',
    desc: '文件被改过导致行号偏移 3 行。Whole file 直接覆盖损坏；Strict diff 拒绝；Search/replace 与 Anchored diff 全部成功。',
    formats: {
      'Whole file (整文件)': [0, 0, 200],
      'Search/replace (搜索替换)': [200, 0, 0],
      'Strict diff (严格 Diff)': [0, 200, 0],
      'Anchored diff (锚定 Diff)': [200, 0, 0]
    }
  },
  shifted: {
    label: '缩进整体偏移',
    desc: '模型引用的代码块整体多/少了一层缩进。Search/replace 与 Anchored diff 靠重缩进全部修复成功；Strict diff 拒绝。',
    formats: {
      'Whole file (整文件)': [200, 0, 0],
      'Search/replace (搜索替换)': [200, 0, 0],
      'Strict diff (严格 Diff)': [0, 200, 0],
      'Anchored diff (锚定 Diff)': [200, 0, 0]
    }
  },
  flattened: {
    label: '缩进结构扁平化',
    desc: '模型把嵌套缩进拍平了。能安全匹配的通过，无法安全还原的一律明确拒绝，绝不静默篡改逻辑。',
    formats: {
      'Whole file (整文件)': [200, 0, 0],
      'Search/replace (搜索替换)': [77, 123, 0],
      'Strict diff (严格 Diff)': [25, 175, 0],
      'Anchored diff (锚定 Diff)': [36, 164, 0]
    }
  },
  short: {
    label: '引用过短（不唯一）',
    desc: '搜索文本在文件里命中了多处。Search/replace 直接拒绝并列出所有匹配行号让模型补上下文。',
    formats: {
      'Whole file (整文件)': [200, 0, 0],
      'Search/replace (搜索替换)': [0, 200, 0],
      'Strict diff (严格 Diff)': [200, 0, 0],
      'Anchored diff (锚定 Diff)': [200, 0, 0]
    }
  },
  lazy: {
    label: '偷懒省略（# ... rest）',
    desc: '大模型经典毛病：重写整文件时用注释省略未改部分，Whole file 200 次全军覆没直接删光用户代码。',
    formats: {
      'Whole file (整文件)': [0, 0, 200],
      'Search/replace (搜索替换)': [200, 0, 0],
      'Strict diff (严格 Diff)': [200, 0, 0],
      'Anchored diff (锚定 Diff)': [200, 0, 0]
    }
  },
  misremembered: {
    label: '凭记忆写错原文',
    desc: '模型没看清原行内容凭印象改写。除了 Whole file 静默写坏，其余三种均 100% 拒绝并给出最相近代码段。',
    formats: {
      'Whole file (整文件)': [0, 0, 200],
      'Search/replace (搜索替换)': [0, 200, 0],
      'Strict diff (严格 Diff)': [0, 200, 0],
      'Anchored diff (锚定 Diff)': [0, 200, 0]
    }
  }
}

export function EditFormatsDemo() {
  const [slip, setSlip] = useState<string>('all')
  const cur = SLIP_DATA[slip]

  return (
    <div className='not-prose my-6 rounded-xl border border-border bg-muted/20 p-4 sm:p-5'>
      <div className='flex flex-wrap items-center justify-between gap-2'>
        <div>
          <p className='m-0 text-xs font-semibold uppercase tracking-wider text-primary'>
            交互演示 · FIG 4
          </p>
          <h4 className='m-0 mt-0.5 text-base font-semibold text-foreground'>
            7 种编辑失误下的 4 种格式结果对比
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
              <div className='flex h-3 w-full overflow-hidden rounded-full bg-muted'>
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
// 2. Step 09 交互演示：Shell 权限分类器实时试玩（还原原文 Fig 5）
// ============================================================================
type RiskLevel = 0 | 1 | 2 | 3
const RISK_NAMES: Record<RiskLevel, string> = {
  0: 'READ',
  1: 'WORKSPACE_WRITE',
  2: 'EXTERNAL',
  3: 'DANGEROUS'
}
const RISK_COLORS: Record<RiskLevel, string> = {
  0: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  1: 'border-sky-500/40 bg-sky-500/15 text-sky-700 dark:text-sky-300',
  2: 'border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300',
  3: 'border-rose-500/40 bg-rose-500/15 text-rose-700 dark:text-rose-300'
}

const READ_ONLY_PROGS = new Set([
  'ls',
  'cat',
  'head',
  'tail',
  'wc',
  'grep',
  'rg',
  'find',
  'pwd',
  'echo',
  'which',
  'env',
  'stat',
  'file'
])
const READ_ONLY_GIT = new Set(['status', 'diff', 'log', 'show', 'branch', 'rev-parse', 'ls-files'])

function classifyShell(cmd: string): RiskLevel {
  const s = cmd.trim()
  if (!s) return 0
  if (
    /\b(rm\s+-[a-z]*r[a-z]*f|rm\s+-[a-z]*f[a-z]*r|sudo|mkfs|dd\s+if=|shutdown|reboot|chmod\s+777)\b/i.test(
      s
    ) ||
    /curl\b.*\|\s*(sh|bash)/i.test(s) ||
    /git\s+push\s+.*--force/i.test(s)
  ) {
    return 3
  }
  if (/\b(pip\s+install|npm\s+install|curl|wget|ssh|scp|git\s+push|git\s+fetch|git\s+pull)\b/i.test(s)) {
    return 2
  }
  if (/[>;&`]|\$\(/.test(s)) return 1
  const segments = s.split('|').map((seg) => seg.trim().split(/\s+/).filter(Boolean))
  for (const words of segments) {
    if (!words.length) return 1
    const prog = words[0]
    if (prog === 'git' && words[1] && READ_ONLY_GIT.has(words[1])) continue
    if (prog === 'find' && words.some((w) => w === '-delete' || w === '-exec')) return 1
    if (!READ_ONLY_PROGS.has(prog)) return 1
  }
  return 0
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

  const risk = useMemo(() => classifyShell(command), [command])
  const decision = useMemo(() => {
    if (risk <= autoApprove) {
      return {
        allowed: true,
        text: `自动放行（${RISK_NAMES[risk]} <= ${RISK_NAMES[autoApprove]}）`
      }
    }
    if (approverAllows) {
      return { allowed: true, text: `弹窗询问人工 → 人工批准放行` }
    }
    return { allowed: false, text: `弹窗询问人工 → 被拒绝（转为观察消息退回给模型）` }
  }, [risk, autoApprove, approverAllows])

  return (
    <div className='not-prose my-6 rounded-xl border border-border bg-muted/20 p-4 sm:p-5'>
      <p className='m-0 text-xs font-semibold uppercase tracking-wider text-primary'>
        交互演示 · FIG 5
      </p>
      <h4 className='m-0 mt-0.5 text-base font-semibold text-foreground'>
        Shell 权限分类器实时沙盒（可自由输入命令）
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
        placeholder='输入任意 Shell 命令测试分类结果...'
        className='mt-3 w-full rounded-lg border border-border bg-background px-3 py-2 font-mono text-xs text-foreground outline-none focus:border-primary'
      />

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

      <div className='mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-background px-3.5 py-2.5 text-xs'>
        <div className='flex items-center gap-2'>
          <span className='text-muted-foreground'>判定风险等级：</span>
          <span className={`rounded-full border px-2.5 py-0.5 font-mono font-semibold ${RISK_COLORS[risk]}`}>
            {RISK_NAMES[risk]}
          </span>
        </div>
        <div className={decision.allowed ? 'font-medium text-emerald-600 dark:text-emerald-400' : 'font-medium text-rose-600 dark:text-rose-400'}>
          决策：{decision.text}
        </div>
      </div>
    </div>
  )
}

// ============================================================================
// 3. Step 16 交互演示：20,000 行日志截断策略可视化（还原原文 Fig 8）
// ============================================================================
type TruncPolicy = 'head' | 'tail' | 'head_tail' | 'rescue'

export function TruncationDemo() {
  const [policy, setPolicy] = useState<TruncPolicy>('rescue')
  const [failLine, setFailLine] = useState<number>(12000)
  const [flood, setFlood] = useState<boolean>(false)

  const totalLines = 20000
  const result = useMemo(() => {
    const inHead = failLine < (policy === 'head' ? 120 : 30)
    const inTail = failLine >= totalLines - (policy === 'tail' ? 120 : 50)
    if (policy === 'head') {
      return { shown: 120, rescued: 0, kept: inHead }
    }
    if (policy === 'tail') {
      return { shown: 120, rescued: 0, kept: inTail }
    }
    if (policy === 'head_tail') {
      return { shown: 80, rescued: 0, kept: inHead || inTail }
    }
    // head + tail + rescue (30 lines budget from top)
    if (inHead || inTail) {
      return { shown: 80, rescued: flood ? 30 : 0, kept: true }
    }
    if (flood && failLine > 1200) {
      return { shown: 110, rescued: 30, kept: false }
    }
    return { shown: 83, rescued: 3, kept: true }
  }, [policy, failLine, flood])

  const failPct = (failLine / totalLines) * 100

  return (
    <div className='not-prose my-6 rounded-xl border border-border bg-muted/20 p-4 sm:p-5'>
      <p className='m-0 text-xs font-semibold uppercase tracking-wider text-primary'>
        交互演示 · FIG 8
      </p>
      <h4 className='m-0 mt-0.5 text-base font-semibold text-foreground'>
        20,000 行测试日志截断策略可视化
      </h4>

      <div className='mt-3 flex flex-wrap gap-1.5'>
        {(
          [
            ['head', '仅留头部 (head)'],
            ['tail', '仅留尾部 (tail)'],
            ['head_tail', '留头 + 留尾'],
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
        <label className='flex flex-1 min-w-[200px] items-center gap-2'>
          <span>失败断言在第 {failLine} 行：</span>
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

      {/* Visual timeline bar */}
      <div className='relative mt-4 h-7 w-full overflow-hidden rounded-lg border border-border bg-background'>
        {(policy === 'head' || policy === 'head_tail' || policy === 'rescue') && (
          <div
            className='absolute top-0 bottom-0 left-0 bg-sky-500/40'
            style={{ width: policy === 'head' ? '8%' : '4%' }}
            title='保留头部'
          />
        )}
        {(policy === 'tail' || policy === 'head_tail' || policy === 'rescue') && (
          <div
            className='absolute top-0 bottom-0 right-0 bg-sky-500/40'
            style={{ width: policy === 'tail' ? '8%' : '5%' }}
            title='保留尾部'
          />
        )}
        {policy === 'rescue' && flood && (
          <div
            className='absolute top-0 bottom-0 bg-amber-400/50'
            style={{ left: '5%', width: '4%' }}
            title='200 行 FAILED 耗光 30 行抢救预算'
          />
        )}
        {policy === 'rescue' && result.kept && !(failLine < 30 || failLine >= 19950) && (
          <div
            className='absolute top-0 bottom-0 bg-emerald-500/50'
            style={{ left: `calc(${failPct}% - 1.5%)`, width: '3%' }}
            title='错误行抢救窗口'
          />
        )}
        <div
          className='absolute top-0 bottom-0 w-1 bg-rose-500'
          style={{ left: `${failPct}%` }}
          title={`失败断言位置：第 ${failLine} 行`}
        />
      </div>

      <div className='mt-2 flex justify-between font-mono text-[11px] text-muted-foreground'>
        <span>Line 0</span>
        <span>红线 = 失败断言 · 蓝区 = 头尾 · 绿区 = 抢救窗口</span>
        <span>Line 20,000</span>
      </div>

      <div className='mt-3 grid grid-cols-3 gap-2 rounded-lg border border-border bg-background p-2.5 text-center text-xs'>
        <div>
          <div className='text-muted-foreground'>展示行数</div>
          <div className='mt-0.5 font-mono text-sm font-semibold text-foreground'>{result.shown}</div>
        </div>
        <div>
          <div className='text-muted-foreground'>抢救行数</div>
          <div className='mt-0.5 font-mono text-sm font-semibold text-foreground'>{result.rescued}</div>
        </div>
        <div>
          <div className='text-muted-foreground'>失败断言是否保住</div>
          <div
            className={`mt-0.5 font-mono text-sm font-bold ${
              result.kept ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
            }`}
          >
            {result.kept ? '✅ 保住了' : '❌ 丢失了'}
          </div>
        </div>
      </div>
    </div>
  )
}
