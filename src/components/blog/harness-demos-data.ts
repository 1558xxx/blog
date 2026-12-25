// Real benchmark & demo trace datasets extracted from Anirudh Srinivasan's
// "Build an Agent Harness From Scratch in Python" (c10-agent-harness)

export interface DemoEventItem {
  seq: number
  type: string
  label: string
  err?: boolean
}

export interface DemoContextBreakdown {
  instructions: number
  repo: number
  task: number
  tools: number
  history: number
}

export interface DemoStepItem {
  step: number
  say: string
  events: DemoEventItem[]
  context: DemoContextBreakdown | null
  compact?: [number, number]
  plan: string[]
  tests: string
  code: string
}

export const DEMO_TOTAL_EVENTS = 50

export const DEMO_STEPS: DemoStepItem[] = [
  {
    step: 0,
    say: '',
    events: [
      {
        seq: 0,
        type: 'UserMessage',
        label:
          'task: The test suite fails on median for even-length lists. Fix the bug and make all tests pass.'
      },
      { seq: 1, type: 'Checkpoint', label: 'start of run' }
    ],
    context: null,
    plan: [],
    tests: 'not run yet',
    code: 'bug present'
  },
  {
    step: 1,
    say: "I'll write a plan before touching anything.",
    events: [
      { seq: 2, type: 'ModelResponse', label: 'update_plan', err: false },
      { seq: 3, type: 'ToolCall', label: 'update_plan(items=["[>] reproduce the failure" ...)' },
      { seq: 4, type: 'ToolResult', label: 'plan updated:', err: false }
    ],
    context: { instructions: 100, repo: 156, task: 36, tools: 3160, history: 25 },
    plan: [
      '[>] reproduce the failure',
      '[ ] find the median code',
      '[ ] fix it',
      '[ ] run the full suite'
    ],
    tests: 'not run yet',
    code: 'bug present'
  },
  {
    step: 2,
    say: 'Make sure pytest is installed.',
    events: [
      { seq: 5, type: 'ModelResponse', label: 'run_command', err: false },
      { seq: 6, type: 'ToolCall', label: 'run_command(command="pip install pytest")' },
      { seq: 7, type: 'Approval', label: 'EXTERNAL denied', err: true },
      {
        seq: 8,
        type: 'ToolResult',
        label:
          'Permission denied for run_command (EXTERNAL): denied by user. Choose a different approach.',
        err: true
      }
    ],
    context: { instructions: 100, repo: 156, task: 54, tools: 3160, history: 115 },
    plan: [
      '[>] reproduce the failure',
      '[ ] find the median code',
      '[ ] fix it',
      '[ ] run the full suite'
    ],
    tests: 'not run yet',
    code: 'bug present'
  },
  {
    step: 3,
    say: 'Installing was denied; run_tests should work without it.',
    events: [
      { seq: 9, type: 'ModelResponse', label: 'run_tests', err: false },
      { seq: 10, type: 'ToolCall', label: 'run_tests()' },
      { seq: 11, type: 'Approval', label: 'WORKSPACE_WRITE allowed', err: false },
      { seq: 12, type: 'ToolResult', label: 'tests: FAIL (4 passed, 2 failed) in 1.23s', err: true },
      { seq: 13, type: 'TestResult', label: 'fail: 4 passed, 2 failed', err: true }
    ],
    context: { instructions: 100, repo: 156, task: 54, tools: 3160, history: 165 },
    plan: [
      '[>] reproduce the failure',
      '[ ] find the median code',
      '[ ] fix it',
      '[ ] run the full suite'
    ],
    tests: 'fail: 4 passed, 2 failed',
    code: 'bug present'
  },
  {
    step: 4,
    say: 'Two failures, both about median. Find it.',
    events: [
      { seq: 14, type: 'ModelResponse', label: 'malformed call', err: true },
      { seq: 15, type: 'UserMessage', label: 'feedback: Your tool call could not be parsed:' }
    ],
    context: { instructions: 100, repo: 156, task: 54, tools: 3160, history: 437 },
    plan: [
      '[>] reproduce the failure',
      '[ ] find the median code',
      '[ ] fix it',
      '[ ] run the full suite'
    ],
    tests: 'fail: 4 passed, 2 failed',
    code: 'bug present'
  },
  {
    step: 5,
    say: 'Fix the JSON and search again.',
    events: [
      { seq: 16, type: 'ModelResponse', label: 'search', err: false },
      { seq: 17, type: 'ToolCall', label: 'search(pattern="def median")' },
      {
        seq: 18,
        type: 'ToolResult',
        label: 'stats_lib/core.py:10: def median(xs: list[float]) -> float:',
        err: false
      }
    ],
    context: { instructions: 100, repo: 156, task: 54, tools: 3160, history: 541 },
    plan: [
      '[>] reproduce the failure',
      '[ ] find the median code',
      '[ ] fix it',
      '[ ] run the full suite'
    ],
    tests: 'fail: 4 passed, 2 failed',
    code: 'bug present'
  },
  {
    step: 6,
    say: 'Read the implementation and the failing test together.',
    events: [
      { seq: 19, type: 'ModelResponse', label: 'read_file, read_file', err: false },
      { seq: 20, type: 'ToolCall', label: 'read_file(path="stats_lib/core.py")' },
      {
        seq: 21,
        type: 'ToolResult',
        label: '    1 | """Small descriptive statistics, written the way real code drifts: mostly right."""',
        err: false
      },
      { seq: 22, type: 'ToolCall', label: 'read_file(path="tests/test_stats.py", start=14, end=16)' },
      { seq: 23, type: 'ToolResult', label: '   14 | def test_median_even():', err: false }
    ],
    context: { instructions: 100, repo: 156, task: 54, tools: 3160, history: 590 },
    plan: [
      '[>] reproduce the failure',
      '[ ] find the median code',
      '[ ] fix it',
      '[ ] run the full suite'
    ],
    tests: 'fail: 4 passed, 2 failed',
    code: 'bug present'
  },
  {
    step: 7,
    say: 'For even n it returns the upper middle element. Update the plan, then fix.',
    events: [
      { seq: 24, type: 'ModelResponse', label: 'update_plan', err: false },
      { seq: 25, type: 'ToolCall', label: 'update_plan(items=["[x] reproduce the failure" ...)' },
      { seq: 26, type: 'ToolResult', label: 'plan updated:', err: false }
    ],
    context: { instructions: 100, repo: 156, task: 54, tools: 3160, history: 886 },
    plan: [
      '[x] reproduce the failure',
      '[x] find the median code',
      '[>] fix it',
      '[ ] run the full suite'
    ],
    tests: 'fail: 4 passed, 2 failed',
    code: 'bug present'
  },
  {
    step: 8,
    say: 'Average the two middle elements when n is even.',
    events: [
      { seq: 27, type: 'ModelResponse', label: 'edit_file', err: false },
      {
        seq: 28,
        type: 'ToolCall',
        label:
          'edit_file(path="stats_lib/core.py", search="    mid = len(xs) // 2\\n    r ..., replace="    mid = len(s) // 2\\n    if ...)'
      },
      { seq: 29, type: 'Approval', label: 'WORKSPACE_WRITE allowed', err: false },
      { seq: 30, type: 'ToolResult', label: 'Error: search text not found in file.', err: true }
    ],
    context: { instructions: 100, repo: 156, task: 56, tools: 3160, history: 985 },
    plan: [
      '[x] reproduce the failure',
      '[x] find the median code',
      '[>] fix it',
      '[ ] run the full suite'
    ],
    tests: 'fail: 4 passed, 2 failed',
    code: 'bug present'
  },
  {
    step: 9,
    say: 'The search text was stale. Use the exact lines shown.',
    events: [
      { seq: 31, type: 'Compaction', label: 'dropped 16 messages, 4609 to 4087 tokens' },
      { seq: 32, type: 'ModelResponse', label: 'edit_file', err: false },
      {
        seq: 33,
        type: 'ToolCall',
        label:
          'edit_file(path="stats_lib/core.py", search="    mid = len(s) // 2\\n    re ..., replace="    mid = len(s) // 2\\n    if ...)'
      },
      { seq: 34, type: 'Approval', label: 'WORKSPACE_WRITE allowed', err: false },
      { seq: 35, type: 'ToolResult', label: 'edited stats_lib/core.py (match: exact)', err: false },
      { seq: 36, type: 'Patch', label: 'stats_lib/core.py via search_replace' }
    ],
    context: { instructions: 100, repo: 156, task: 56, tools: 3160, history: 615 },
    compact: [4609, 4087],
    plan: [
      '[x] reproduce the failure',
      '[x] find the median code',
      '[>] fix it',
      '[ ] run the full suite'
    ],
    tests: 'fail: 4 passed, 2 failed',
    code: 'fixed'
  },
  {
    step: 10,
    say: 'Verify.',
    events: [
      { seq: 37, type: 'ModelResponse', label: 'run_tests', err: false },
      { seq: 38, type: 'ToolCall', label: 'run_tests()' },
      { seq: 39, type: 'Approval', label: 'WORKSPACE_WRITE allowed', err: false },
      { seq: 40, type: 'ToolResult', label: 'tests: PASS (6 passed) in 0.58s', err: false },
      { seq: 41, type: 'TestResult', label: 'pass: 6 passed, 0 failed', err: false }
    ],
    context: { instructions: 100, repo: 162, task: 56, tools: 3160, history: 834 },
    plan: [
      '[x] reproduce the failure',
      '[x] find the median code',
      '[>] fix it',
      '[ ] run the full suite'
    ],
    tests: 'pass: 6 passed, 0 failed',
    code: 'fixed'
  },
  {
    step: 11,
    say: 'All green. Review the final diff.',
    events: [
      { seq: 42, type: 'ModelResponse', label: 'git_diff', err: false },
      { seq: 43, type: 'ToolCall', label: 'git_diff()' },
      { seq: 44, type: 'ToolResult', label: 'diff --git a/stats_lib/core.py b/stats_lib/core.py', err: false }
    ],
    context: { instructions: 100, repo: 162, task: 56, tools: 3160, history: 859 },
    plan: [
      '[x] reproduce the failure',
      '[x] find the median code',
      '[>] fix it',
      '[ ] run the full suite'
    ],
    tests: 'pass: 6 passed, 0 failed',
    code: 'fixed'
  },
  {
    step: 12,
    say: '',
    events: [
      { seq: 45, type: 'ModelResponse', label: 'update_plan', err: false },
      { seq: 46, type: 'ToolCall', label: 'update_plan(items=["[x] reproduce the failure" ...)' },
      { seq: 47, type: 'ToolResult', label: 'plan updated:', err: false }
    ],
    context: { instructions: 100, repo: 162, task: 56, tools: 3160, history: 1013 },
    plan: [
      '[x] reproduce the failure',
      '[x] find the median code',
      '[x] fix it',
      '[x] run the full suite'
    ],
    tests: 'pass: 6 passed, 0 failed',
    code: 'fixed'
  },
  {
    step: 13,
    say: 'Fixed `median` in `stats_lib/core.py`: for an even number of values it now returns the mean of the two middle values instead of the upper one. All 6 tests pass.',
    events: [
      { seq: 48, type: 'ModelResponse', label: 'final answer', err: false },
      {
        seq: 49,
        type: 'Final',
        label: 'Fixed `median` in `stats_lib/core.py`: for an even number of values it now returns the mean of t'
      }
    ],
    context: { instructions: 100, repo: 162, task: 57, tools: 3160, history: 1097 },
    plan: [
      '[x] reproduce the failure',
      '[x] find the median code',
      '[x] fix it',
      '[x] run the full suite'
    ],
    tests: 'pass: 6 passed, 0 failed',
    code: 'fixed'
  }
]

export const COMPACTION_SERIES: Record<'None' | '4000' | '2000', number[]> = {
  None: [
    241, 590, 939, 1288, 1637, 1986, 2335, 2684, 3033, 3382, 3731, 4080, 4429, 4778, 5127, 5476,
    5825, 6174, 6523, 6872, 7221, 7570, 7919, 8268, 8617, 8966, 9315, 9664, 10013, 10362, 10711,
    11060, 11409, 11758, 12107, 12456, 12805, 13154, 13503, 13852, 14201, 14550, 14899, 15248,
    15597, 15946, 16295, 16644, 16993, 17342, 17691, 18040, 18389, 18738, 19087, 19436, 19785,
    20134, 20483, 20832, 21181, 21530, 21879, 22228, 22577, 22926, 23275, 23624, 23973, 24322,
    24671, 25020, 25369, 25718, 26067, 26416, 26765, 27114, 27463, 27812, 28161
  ],
  '4000': [
    241, 590, 939, 1288, 1637, 1986, 2335, 2684, 3033, 3382, 3731, 1736, 2085, 2434, 2783, 3132,
    3481, 3830, 1820, 2169, 2518, 2867, 3216, 3565, 3914, 1904, 2253, 2602, 2951, 3300, 3649, 3998,
    1988, 2337, 2686, 3035, 3384, 3733, 2060, 2409, 2758, 3107, 3456, 3805, 2132, 2481, 2830, 3179,
    3528, 3877, 2204, 2553, 2902, 3251, 3600, 3949, 2276, 2625, 2974, 3323, 3672, 2336, 2685, 3034,
    3383, 3732, 2396, 2745, 3094, 3443, 3792, 2456, 2805, 3154, 3503, 3852, 2516, 2865, 3214, 3563,
    3912
  ],
  '2000': [
    241, 590, 939, 1288, 1637, 1986, 1339, 1688, 1363, 1712, 1387, 1736, 1074, 1423, 1772, 1110,
    1459, 1808, 1146, 1495, 1844, 1182, 1531, 1880, 1218, 1567, 1916, 1254, 1603, 1952, 1290, 1639,
    1988, 1326, 1675, 1350, 1699, 1374, 1723, 1398, 1747, 1085, 1434, 1783, 1121, 1470, 1819, 1157,
    1506, 1855, 1193, 1542, 1891, 1229, 1578, 1927, 1265, 1614, 1963, 1301, 1650, 1999, 1337, 1686,
    1361, 1710, 1385, 1734, 1409, 1758, 1433, 1782, 1457, 1806, 1481, 1830, 1505, 1854, 1529, 1878,
    1553
  ]
}
