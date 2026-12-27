import assert from 'node:assert/strict'
import test from 'node:test'
import { canConnect, openSource, receiveInputs, sendStudy } from '../src/bridge/index.ts'
import { demos } from '../src/bridge/demo.ts'

const origin = 'https://7iinny.github.io'
const page = (path: string) => ({ location: new URL(path, origin), closed: false })
function environment() {
  const events = new EventTarget()
  const opener = page('/EnergyStorageLab/#pack')
  const child = page('/WattShift/')
  const app = Object.assign(events, page('/PackReplay/'), {
    opener,
    open: (_url: string) => child,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
  })
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window')
  Object.defineProperty(globalThis, 'window', { configurable: true, value: app })
  function restore() {
    if (previous) Object.defineProperty(globalThis, 'window', previous)
    else Reflect.deleteProperty(globalThis, 'window')
  }
  function hello(source: unknown, from = 'lab', claimed = origin) {
    const sent: string[] = []
    const port = {
      onmessage: undefined as undefined | ((e: { data: unknown }) => void),
      postMessage: (v: string) => sent.push(v),
      close: () => {},
    }
    const data = { channel: 'PackReplay/1', to: 'replay', from }
    events.dispatchEvent(
      Object.assign(new Event('message'), { source, data, origin: claimed, ports: [port] }),
    )
    return { sent, submit: (value: unknown) => port.onmessage?.({ data: value }) }
  }
  return { app, opener, child, hello, restore }
}

test('exact host and project path are required, with local file and blocked-popup fallback', async () => {
  assert.equal(canConnect(), false)
  const { app, restore } = environment()
  try {
    for (const url of [
      'file:///D:/PackReplay/index.html',
      'https://unrelated.example/PackReplay/',
      origin + '/PackReplay/mirror/',
      origin + '/PackReplay2/',
      'http://7iinny.github.io/PackReplay/',
    ]) {
      app.location = new URL(url)
      assert.equal(canConnect(), false)
      assert.throws(() => openSource('lab'), /CSV/)
      await assert.rejects(sendStudy(demos[0].plan.study), /CSV/)
    }
    app.location = new URL('http://127.0.0.1:4173/PackReplay/index.html')
    assert.equal(canConnect(), true)
    Object.assign(app, { open: () => null })
    assert.throws(() => openSource('wattshift'), /弹窗/)
  } finally {
    restore()
  }
})

test('only the opener or registered child can offer data, including after navigation', () => {
  const { opener, child, hello, restore } = environment()
  const values: unknown[] = []
  const errors: Error[] = []
  const stop = receiveInputs(
    (input) => values.push(input),
    (e) => errors.push(e),
  )
  try {
    assert.deepEqual(hello(page('/EnergyStorageLab/')).sent, [])
    assert.deepEqual(hello(opener, 'wattshift').sent, [])
    assert.deepEqual(hello(opener, 'lab', 'https://unrelated.example').sent, [])
    assert.deepEqual(hello(child, 'wattshift').sent, [])
    openSource('wattshift')
    assert.deepEqual(hello(child, 'wattshift').sent, ['ready'])
    const stale = hello(opener)
    opener.location = new URL('/Other/', origin)
    assert.deepEqual(hello(opener).sent, [])
    stale.submit(demos[0].pack)
    assert.equal(values.length, 0)
    opener.location = new URL('/EnergyStorageLab/index.html', origin)
    const valid = hello(opener)
    valid.submit({ ...demos[0].pack, serial: 'private' })
    assert.deepEqual(valid.sent, ['ready', 'accepted'])
    assert.deepEqual(values, [{ kind: 'pack', pack: demos[0].pack }])
    const invalid = hello(opener)
    invalid.submit({ series: 100 })
    assert.deepEqual(invalid.sent, ['ready', 'rejected'])
    assert.equal(errors.length, 1)
    stop()
    assert.deepEqual(hello(opener).sent, [])
  } finally {
    stop()
    restore()
  }
})

test('only an anonymous native study crosses the acknowledged port, never the URL or handshake', async () => {
  const { app, child, restore } = environment()
  const study = structuredClone(demos[0].replanned.study)
  Object.assign(study.jobs[0], {
    id: 'private id',
    name: 'private label',
    serial: 'private serial',
  })
  Object.assign(study.packReplay!.groups[0], { note: 'private group' })
  const opened: string[] = []
  const greetings: unknown[] = []
  let received: unknown
  try {
    app.open = (url) => {
      opened.push(url)
      return child
    }
    Object.assign(child, {
      postMessage: (hello: unknown, to: string, [port]: MessagePort[]) => {
        greetings.push({ hello, to })
        port.onmessage = (event) => {
          received = event.data
          port.postMessage('accepted')
          port.close()
        }
        port.postMessage('ready')
      },
      focus: () => {},
    })
    await sendStudy(study)
    assert.deepEqual(opened, [origin + '/WattShift/'])
    assert.deepEqual(greetings, [
      { hello: { channel: 'PackReplay/1', from: 'replay', to: 'wattshift' }, to: origin },
    ])
    assert.doesNotMatch(JSON.stringify(received), /private/)
    assert.match(JSON.stringify(received), /job-1/)
    assert.equal(study.jobs[0].id, 'private id')
  } finally {
    restore()
  }
})
