import { useState, useMemo, useEffect, useRef, useCallback } from 'react'
import { createRoot } from 'react-dom/client'
import {
  AudioLines,
  BookOpen,
  Boxes,
  Cable,
  ChevronRight,
  CircleHelp,
  CloudSun,
  Download,
  Factory,
  FlaskConical,
  Github,
  HousePlug,
  ListChecks,
  Moon,
  Redo2,
  RotateCcw,
  Sun,
  TableProperties,
  Undo2,
  type LucideIcon,
} from 'lucide-react'
import { demos } from './bridge/demo.ts'
import { receiveInputs } from './bridge/index.ts'
import { inputOf, matchDemo, sampleWork, type ImportItem, type Work } from './workspace.ts'
import { replay, sampleAt, type Group } from './core/replay.ts'
import { demoTitle, labels, short, urls, type Page, type Lang } from './base.ts'
import { BatteryMap } from './BatteryMap.tsx'
import { LimitCard, Revision, Details } from './Insights.tsx'
import { Timeline } from './Timeline.tsx'
import { Ledger } from './Ledger.tsx'
import { Experiments, defaults, type Trial } from './Experiments.tsx'
import { Guide } from './Guide.tsx'
import {
  ErrorDialog,
  ExportDialog,
  GroupEditor,
  ImportDialog,
  PreviewDialog,
  SendDialog,
} from './Exchange.tsx'
import { Pick } from './ui.tsx'
import '@radix-ui/colors/teal.css'
import '@radix-ui/colors/teal-dark.css'
import '@radix-ui/colors/sage.css'
import '@radix-ui/colors/sage-dark.css'
import './styles.css'
import './panels.css'

type Modal = 'connect' | 'preview' | 'send' | 'group' | 'export' | 'error' | null
const query = new URLSearchParams(location.search)
const pages: Page[] = ['replay', 'experiments', 'ledger', 'guide']
const readPage = () => pages.find((p) => p === location.hash.slice(1)) ?? 'replay'
const first = demos.find((d) => d.id === query.get('case')) ?? demos[0]
const initial = sampleWork(first, query.get('plan') === 'revised')
const startTrial =
  (['mean', 'random', 'balance', 'drift'] as Trial[]).find((k) => k === query.get('trial')) ??
  'mean'
function getPref(key: string) {
  try {
    return localStorage.getItem('PackReplay.' + key)
  } catch {
    return null
  }
}
function setPref(key: string, v: string) {
  try {
    localStorage.setItem('PackReplay.' + key, v)
  } catch {
    /* Private and file: contexts can block storage. */
  }
}
function App() {
  const [lang, setLang] = useState<Lang>(() =>
    (query.get('lang') ?? getPref('lang')) === 'en' ? 'en' : 'zh',
  )
  const [dark, setDark] = useState(
    () => (query.get('theme') ?? getPref('theme') ?? 'light') === 'dark',
  )
  const t = useMemo(() => labels(lang), [lang])
  const [page, setPage] = useState<Page>(readPage)
  const [work, setWork] = useState<Work>(initial)
  const [history, past] = useState<Work[]>([])
  const [future, next] = useState<Work[]>([])
  const [index, setIndex] = useState(first.weakIndex)
  const [trial, setTrial] = useState<Trial>(startTrial)
  const [settings, changeSettings] = useState({
    ...defaults,
    correct: startTrial === 'drift' && query.get('rest') === '1',
  })
  const [modal, show] = useState<Modal>(null)
  const [incoming, setIncoming] = useState<ImportItem | null>(null)
  const [warning, setWarning] = useState('')
  const [playing, play] = useState(false)
  const [speed, setSpeed] = useState(1)
  const input = useMemo(() => inputOf(work), [work])
  const result = useMemo(() => replay(input), [input])
  const demo = useMemo(() => matchDemo(work, demos), [work])
  const [minute, setMinute] = useState(() => result.firstLimit?.minute ?? 120)
  const sample = useMemo(() => sampleAt(input, minute, result), [input, minute, result])
  const lastChange = useRef(0)
  const raf = useRef(0)
  const selected = Math.min(index, work.groups.length - 1)
  const nav: [Page, LucideIcon, string][] = [
    ['replay', AudioLines, t('回放台', 'Replay')],
    ['experiments', FlaskConical, t('对照实验', 'Experiments')],
    ['ledger', TableProperties, t('逐时账本', 'Ledger')],
    ['guide', BookOpen, t('实验手册', 'Guide')],
  ]
  const title =
    page === 'replay' ? t('电池包回放', 'Battery replay') : nav.find(([k]) => k === page)![2]
  const objective = work.plan.study.objective
  function go(to: Page) {
    setPage(to)
    play(false)
    if (location.hash !== '#' + to) location.hash = to
    window.scrollTo({ top: 0 })
  }
  function seek(m: number) {
    play(false)
    setMinute(m)
  }
  function open(name: Modal) {
    play(false)
    show(name)
  }
  function inspect(work: Work, i?: number) {
    const v = replay(inputOf(work))
    seek(v.firstLimit?.minute ?? 120)
    const chosen =
      i ?? v.firstLimit?.group ?? work.groups.findIndex((g) => g.capacityAh < work.pack.capacityAh)
    setIndex(Math.max(0, Math.min(chosen, work.groups.length - 1)))
    setWork(work)
  }
  function commit(value: Work, i?: number, continuous = false) {
    const now = performance.now()
    if (!continuous || !lastChange.current || now - lastChange.current > 800)
      past((h) => [...h, work].slice(-30))
    lastChange.current = continuous ? now : 0
    next([])
    inspect(value, i)
  }
  function undo() {
    if (!history.length) return
    next((f) => [work, ...f])
    inspect(history[history.length - 1])
    past((h) => h.slice(0, -1))
    lastChange.current = 0
  }
  function redo() {
    if (!future.length) return
    past((h) => [...h, work])
    inspect(future[0])
    next((f) => f.slice(1))
    lastChange.current = 0
  }
  function loadDemo(id: string, rev = false) {
    const d = demos.find((v) => v.id === id)
    if (!d) return
    commit(sampleWork(d, rev), d.weakIndex)
    const url = new URL(location.href)
    url.searchParams.set('case', d.id)
    if (rev) url.searchParams.set('plan', 'revised')
    else url.searchParams.delete('plan')
    window.history.replaceState(null, '', url)
  }
  function applyGroups(groups: Group[], i = selected) {
    commit({ ...work, groups }, i)
    show(null)
    if (page !== 'replay') go('replay')
  }
  function update(group: Group) {
    commit(
      { ...work, groups: work.groups.map((g, i) => (i === selected ? group : g)) },
      selected,
      true,
    )
  }
  function preview(item: ImportItem) {
    setIncoming(item)
    open('preview')
  }
  const accept = useCallback((item: ImportItem) => {
    play(false)
    setIncoming(item)
    show('preview')
  }, [])
  useEffect(
    () =>
      receiveInputs(accept, (e) => {
        play(false)
        setWarning(e.message)
        show('error')
      }),
    [accept],
  )
  useEffect(() => {
    const navigate = () => {
      setPage(readPage())
      play(false)
      window.scrollTo({ top: 0 })
    }
    window.addEventListener('hashchange', navigate)
    return () => window.removeEventListener('hashchange', navigate)
  }, [])
  useEffect(() => {
    document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en'
    document.title = 'PackReplay · ' + title
    document.documentElement.classList.toggle('dark', dark)
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', dark ? '#0e191c' : '#f5f7f7')
  }, [lang, dark, title])
  useEffect(() => {
    if (!playing) return
    let last = 0
    function tick(now: number) {
      const dt = last ? Math.min(200, now - last) : 0
      if (!last || dt >= 40) {
        setMinute((m) => Math.min(1440, m + dt * speed * 0.04))
        last = now
      }
      raf.current = requestAnimationFrame(tick)
    }
    raf.current = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf.current)
  }, [playing, speed])
  useEffect(() => {
    if (minute >= 1440 && playing) play(false)
  }, [minute, playing])
  const common = { t, work, close: () => show(null) }
  const modes = demos.map((d) => [d.id, demoTitle(d.id, t)] as [string, string])
  if (!work.example) modes.unshift(['custom', t('外部数据', 'Imported')])
  const notice =
    work.source === 'inferred'
      ? t(
          '示意拓扑由容量推算，可从 EnergyStorageLab 载入匹配设计。',
          'Reference topology inferred from capacity. Import the matching laboratory pack.',
        )
      : work.example && work.plan.study.packReplay
        ? t(
            '正在回放 WattShift 的重排样例，保留原始电芯组边界。',
            'Showing the revised WattShift example with original physical limits.',
          )
        : null
  const previous = history.at(-1)
  const objectiveName =
    objective === 'cost'
      ? t('成本优先', 'Cost')
      : objective === 'carbon'
        ? t('排放优先', 'Emissions')
        : t('综合目标', 'Blended')
  return (
    <>
      <a
        className="skip"
        href="#workspace"
        onClick={(e) => {
          e.preventDefault()
          document.getElementById('workspace')?.focus()
        }}
      >
        {t('跳至工作区', 'Skip to main')}
      </a>
      <header className="site-head">
        <div className="wrap nav-wrap">
          <a className="brand" href="#replay" onClick={() => go('replay')}>
            <img width="37" height="37" src="./mark.svg" alt="" />
            Pack<span>Replay</span>
          </a>
          <nav aria-label={t('实验导航', 'Navigation')}>
            {nav.map(([key, Icon, name]) => (
              <a key={key} href={'#' + key} aria-current={key === page ? 'page' : undefined}>
                <Icon />
                {name}
              </a>
            ))}
          </nav>
          <div className="tools">
            <button
              className="lang"
              aria-label={lang === 'zh' ? 'EN · Switch to English' : '中文 · 切换中文'}
              onClick={() => {
                const v = lang === 'zh' ? 'en' : 'zh'
                setLang(v)
                setPref('lang', v)
              }}
            >
              {lang === 'zh' ? 'EN' : '中文'}
            </button>
            <button
              className="icon"
              aria-label={t('切换主题', 'Toggle theme')}
              onClick={() => {
                setDark(!dark)
                setPref('theme', dark ? 'light' : 'dark')
              }}
            >
              {dark ? <Sun /> : <Moon />}
            </button>
            <a
              href={urls.repo}
              className="icon"
              aria-label="GitHub"
              target="_blank"
              rel="noreferrer"
            >
              <Github />
            </a>
          </div>
        </div>
      </header>
      <main className="wrap" tabIndex={-1} id="workspace">
        <div className="headline">
          <div className="head-title">
            <h1>{title}</h1>
            {page !== 'guide' && (
              <Pick<string>
                value={work.example ?? 'custom'}
                change={loadDemo}
                label={t('切换样例', 'Scenario')}
                items={modes}
                icon={
                  work.example === 'studio' ? (
                    <Factory />
                  ) : work.example === 'campus' ? (
                    <HousePlug />
                  ) : work.example === 'cluster' ? (
                    <CloudSun />
                  ) : (
                    <Boxes />
                  )
                }
              />
            )}
          </div>
          <div className="actions">
            <div className="history">
              <button
                className="icon"
                aria-label={t('撤销', 'Undo')}
                title={t('撤销', 'Undo')}
                onClick={undo}
                disabled={!history.length}
              >
                <Undo2 />
              </button>
              <button
                className="icon"
                aria-label={t('重做', 'Redo')}
                title={t('重做', 'Redo')}
                onClick={redo}
                disabled={!future.length}
              >
                <Redo2 />
              </button>
              <button
                className="icon"
                aria-label={t('重置样例', 'Reset sample')}
                title={t('重置样例', 'Reset sample')}
                onClick={() => {
                  loadDemo(work.example ?? 'studio')
                  changeSettings(defaults)
                }}
              >
                <RotateCcw />
              </button>
            </div>
            <button className="secondary" onClick={() => open('connect')}>
              <Cable />
              {t('接入数据', 'Connect data')}
            </button>
            <button className="primary" onClick={() => open('export')}>
              <Download />
              {t('导出实验', 'Export')}
            </button>
          </div>
        </div>
        {page !== 'guide' && (
          <div className="source-line">
            <button onClick={() => open('connect')}>
              <i className="source-dot" />
              EnergyStorageLab <b>{short(input.capacityKWh)} kWh</b>
            </button>
            <ChevronRight />
            <button onClick={() => open('connect')}>
              <i className="source-dot ws" />
              WattShift <b>{objectiveName}</b>
            </button>
            <span className="source-extra">
              ·　{t('交流往返效率', 'AC efficiency')} {short(input.efficiency * 100, 3)}%　·　
              {t('单组 SOC', 'Group SOC')} {short(input.minSoc * 100)}–{short(input.maxSoc * 100)}%
            </span>
            <button
              className="source-help"
              aria-label={t('模型说明', 'Model notes')}
              onClick={() => go('guide')}
            >
              <CircleHelp />
            </button>
            <span className="source-flag">
              {work.source === 'sample'
                ? t('合成样例', 'Synthetic case')
                : work.source === 'inferred'
                  ? t('推算拓扑', 'Inferred topology')
                  : t('外部输入', 'Imported data')}
            </span>
          </div>
        )}
        {page !== 'guide' && notice && (
          <div className="notice">
            <ListChecks />
            {notice}
          </div>
        )}
        {page === 'replay' ? (
          <>
            <div className="foundation">
              <BatteryMap
                t={t}
                result={result}
                input={input}
                index={selected}
                select={setIndex}
                sample={sample}
                edit={() => open('group')}
              />
              <LimitCard
                t={t}
                result={result}
                input={input}
                index={selected}
                update={update}
                locate={() => {
                  if (result.firstLimit) {
                    seek(result.firstLimit.minute)
                    setIndex(result.firstLimit.group)
                  }
                }}
                edit={() => open('group')}
              />
              <Timeline
                t={t}
                result={result}
                input={input}
                index={selected}
                minute={minute}
                sample={sample}
                seek={seek}
                playing={playing}
                speed={speed}
                setSpeed={setSpeed}
                toggle={() => {
                  if (minute >= 1440) setMinute(0)
                  play(!playing)
                }}
              />
              <Revision
                t={t}
                result={result}
                input={input}
                plan={work.plan}
                demo={demo}
                previous={previous && previous.plan !== work.plan ? previous.plan : undefined}
                changeDemo={(rev) => loadDemo(work.example ?? 'studio', rev)}
                open={() => open('send')}
                ledger={() => go('ledger')}
              />
            </div>
            <Details t={t} result={result} input={input} openLedger={() => go('ledger')} />
          </>
        ) : page === 'ledger' ? (
          <Ledger
            t={t}
            result={result}
            locate={(m, i) => {
              seek(m)
              if (i !== undefined) setIndex(i)
              go('replay')
            }}
          />
        ) : page === 'experiments' ? (
          <Experiments
            t={t}
            input={input}
            result={result}
            index={selected}
            select={setIndex}
            apply={(g) => {
              applyGroups(g)
              if (trial === 'balance') changeSettings({ ...settings, boost: 0 })
            }}
            trial={trial}
            setTrial={setTrial}
            settings={settings}
            update={changeSettings}
            guide={() => go('guide')}
          />
        ) : (
          <Guide
            t={t}
            connect={() => open('connect')}
            go={(dest) => {
              if (dest === 'replay') {
                loadDemo('studio')
                go('replay')
              } else if (dest === 'ledger') go('ledger')
              else {
                setTrial(dest)
                go('experiments')
              }
            }}
          />
        )}
      </main>
      <footer className="wrap foot">
        <span>
          {t(
            '教学模拟 · 本地计算 · 刷新前请导出实验',
            'Teaching model · Local computation · Export before refreshing',
          )}
        </span>
        <div>
          <span>PackReplay v1.1</span>
          <a href={urls.repo + '/blob/main/docs/model.md'} rel="noreferrer" target="_blank">
            {t('模型说明', 'Model')}
          </a>
          <a href={urls.zip}>{t('离线课堂包', 'Offline kit')}</a>
        </div>
      </footer>
      {modal === 'connect' && <ImportDialog {...common} preview={preview} />}
      {modal === 'export' && <ExportDialog {...common} result={result} />}
      {modal === 'preview' && incoming && (
        <PreviewDialog
          {...common}
          item={incoming}
          apply={(v) => {
            commit(v)
            show(null)
            go('replay')
          }}
        />
      )}
      {modal === 'send' && <SendDialog {...common} result={result} />}
      {modal === 'group' && <GroupEditor {...common} index={selected} apply={applyGroups} />}
      {modal === 'error' && <ErrorDialog {...common} text={warning} />}
    </>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
