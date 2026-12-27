import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { demos } from '../src/bridge/demo.ts'
import { replay, type ReplayInput, type ReplayResult } from '../src/core/replay.ts'
import { sampleWork, saveWork } from '../src/workspace.ts'

const script = fileURLToPath(new URL('../examples/check_replay.py', import.meta.url))
const commands = process.platform === 'win32' ? ['python', 'py'] : ['python3', 'python']
const python = commands.find(
  (command) =>
    spawnSync(command, ['-c', 'import sys; sys.exit(sys.version_info < (3, 8))']).status === 0,
)
const skip = python ? false : '复算脚本需要 Python 3.8 或以上版本'

function check(input: string) {
  return spawnSync(python!, [script, '-'], { input, encoding: 'utf8', timeout: 15000 })
}

test('Python 以 DC 能量独立复算所有内置场景的完整存档与重排存档', { skip }, () => {
  for (const demo of demos)
    for (const revised of [false, true]) {
      const exported = saveWork(sampleWork(demo, revised))
      const run = check(exported)
      assert.equal(run.status, 0, run.stderr)
      assert.match(run.stdout, /PASS PackReplay v1/)
      if (revised) assert.match(run.stdout, /First limit none/)
      else if (demo.id === 'studio') {
        assert.match(run.stdout, /01:10:39 charge G17/)
        assert.match(run.stdout, /9\.107360 kWh.*8\.196624 kWh/)
      }
    }
})

test('Python 复算不同组初态和容量均值对照，也能识别被改动的逐时记录', { skip }, () => {
  const work = sampleWork(demos[0])
  work.groups[5].initialSoc = 0.73
  work.groups[17].initialSoc = 0.61
  const exported = saveWork(work)
  const valid = check(exported)
  assert.equal(valid.status, 0, valid.stderr)
  const saved = JSON.parse(exported) as { input: ReplayInput; result: ReplayResult }
  saved.result.hours[1].missedCharge += 0.01
  const wrong = check(JSON.stringify(saved))
  assert.equal(wrong.status, 1)
  assert.match(wrong.stderr, /result\.hours\[1\]\.missedCharge/)
  saved.input.hours[0].discharge = 1
  const contradictory = check(JSON.stringify(saved))
  assert.equal(contradictory.status, 1)
  assert.match(contradictory.stderr, /input\.hours\[0\]/)
})

test('Python 核对贴边微小指令、并列限制组和取整后的调度上限', { skip }, () => {
  const input: ReplayInput = {
    series: 2,
    parallel: 1,
    capacityKWh: 0.0216,
    efficiency: 1,
    minSoc: 0.3 - 0.2,
    maxSoc: 0.9,
    groups: [
      { capacityAh: 3, initialSoc: 0.9 },
      { capacityAh: 2.7, initialSoc: 0.9 },
    ],
    hours: Array.from({ length: 24 }, (_, hour) => ({
      hour,
      charge: hour === 0 ? 1e-20 : 0,
      discharge: 0,
    })),
  }
  const result = replay(input)
  assert.deepEqual(result.firstLimit?.groups, [0, 1])
  assert.equal(result.window.recommendedMaxSoc, input.minSoc)
  const valid = check(JSON.stringify({ kind: 'PackReplay', version: 1, input, result }))
  assert.equal(valid.status, 0, valid.stderr)
  assert.match(valid.stdout, /First limit 00:00:00 charge G01/)
})
