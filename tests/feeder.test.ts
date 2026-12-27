import assert from 'node:assert/strict'
import { test } from 'node:test'
import { demos } from '../src/bridge/demo.ts'
import { makeStudy, parseResult, parseStudy } from '../src/bridge/plan.ts'
import { canCompare, feederArchive, restoreWork, sampleWork, saveWork } from '../src/workspace.ts'

test('FeederScope ceilings survive archive and replan without relaxing limits or exposing job labels', () => {
  const w = structuredClone(sampleWork(demos[0]))
  w.plan.study.jobs[0].id = 'local-code'
  w.plan.study.jobs[0].name = 'local-name'
  w.plan.study.importCaps = Array(24).fill(200)
  assert.equal(canCompare(w.plan, demos[0].plan), false)
  const local = saveWork(w)
  assert.equal(JSON.parse(local).version, 2)
  assert.throws(() => restoreWork({ ...JSON.parse(local), version: 1 }))
  assert.throws(() => restoreWork({ ...JSON.parse(saveWork(sampleWork(demos[0]))), version: 2 }))
  assert.match(local, /local-name/)
  const raw = feederArchive(w)
  assert.doesNotMatch(JSON.stringify(raw), /local-name|local-code/)
  const back = restoreWork(raw)
  assert.deepEqual(back.plan.study.importCaps, w.plan.study.importCaps)
  assert.equal(back.plan.study.jobs[0].name, 'Job 1')
  const study = makeStudy(back.plan, back.pack, back.groups, 0.82)
  assert.equal(Object(study).version, 2)
  assert.equal(study.scenario.battery.maxSoc, 0.82)
  assert.deepEqual(study.importCaps, w.plan.study.importCaps)
  assert.deepEqual(study.packReplay?.groups, w.groups)
  assert.equal(w.plan.study.jobs[0].name, 'local-name')
})

test('a constrained joint plan must carry a matching flag and pass meter checks', () => {
  const { study, starts, hours, cost } = structuredClone(demos[0].plan)
  const joint = { starts, simulation: { rows: hours }, cost, importCapsApplied: true }
  const payload = { version: 1, study, solution: { plans: { joint } } }
  assert.throws(() => parseResult(payload))
  study.importCaps = Array(24).fill(200)
  assert.throws(() => parseResult(payload))
  payload.version = 2
  assert.deepEqual(parseResult(payload).study.importCaps, study.importCaps)
  joint.importCapsApplied = false
  assert.throws(() => parseResult(payload))
  joint.importCapsApplied = true
  study.importCaps[0] = 0
  assert.throws(() => parseResult(payload))
  for (const caps of [
    null,
    Array(24),
    Array(23).fill(20),
    Array(24).fill(-1),
    Array(24).fill(Infinity),
  ])
    assert.throws(() => parseStudy({ ...study, importCaps: caps }))
})
