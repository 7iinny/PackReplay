import { useState, useRef, type ReactNode } from 'react'
import {
  Box,
  Workflow,
  FileUp,
  ArrowUpRight,
  ArrowRight,
  Download,
  FileJson2,
  FileSpreadsheet,
  FileText,
  SlidersHorizontal,
  Save,
  CheckCircle,
  Database,
  ChevronRight,
} from 'lucide-react'
import {
  canConnect,
  makeStudy,
  openSource,
  resizeStudy,
  sendStudy,
  type Pack,
  type Source,
  type Study,
} from './bridge/index.ts'
import { makeGroups } from './experiments/index.ts'
import { replay, type ReplayResult, type Group } from './core/replay.ts'
import {
  inputOf,
  workForPack,
  workForPlan,
  parseFile,
  saveWork,
  feederArchive,
  groupsCSV,
  ledgerCSV,
  type ImportItem,
  type Work,
} from './workspace.ts'
import { download, gid, message, pct, short, urls, type T } from './base.ts'
import { Dialog, GroupPick, Range, Seg } from './ui.tsx'
import { report } from './report.ts'
import { transfer } from './bridge/link.ts'
type Base = { t: T; work: Work; close: () => void }
type Modal = Pick<Base, 't' | 'close'>

function ListButton({
  icon,
  label,
  description,
  click,
  right,
}: {
  icon: ReactNode
  label: string
  description: string
  click: () => void
  right?: ReactNode
}) {
  return (
    <button className="list-btn" onClick={click}>
      <span className="list-icon">{icon}</span>
      <span>
        <b>{label}</b>
        <small>{description}</small>
      </span>
      {right ?? <ChevronRight />}
    </button>
  )
}
export function ImportDialog({
  work,
  t,
  close,
  preview,
  error,
}: { preview: (item: ImportItem) => void; error?: string } & Base) {
  const [problem, setProblem] = useState(error ?? '')
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  async function load(file?: File) {
    if (!file || busy) return
    setBusy(true)
    try {
      if (file.size > 8388608) throw Error(t('文件不得超过 8 MiB。', 'The file exceeds 8 MiB.'))
      const item = parseFile(await file.text(), work)
      if (item.kind === 'plan' && item.plan.study.scenario.battery.capacity === 0)
        throw Error(t('这份计划没有储能容量。', 'This plan has no storage capacity.'))
      preview(item)
    } catch (e) {
      setProblem(message(e))
    } finally {
      if (input.current) input.current.value = ''
      setBusy(false)
    }
  }
  function open(peer: Source) {
    try {
      if (canConnect()) openSource(peer)
      else window.open(peer === 'lab' ? urls.lab : urls.ws, '_blank', 'noopener,noreferrer')
    } catch (e) {
      setProblem(message(e))
    }
  }
  return (
    <Dialog t={t} title={t('接入数据', 'Connect data')} close={close}>
      <div className="list">
        <ListButton
          icon={<Box />}
          label="EnergyStorageLab"
          description={t(
            '读取串并联结构、额定容量和直流参考参数。',
            'Read topology, nameplate capacity and DC references.',
          )}
          click={() => open('lab')}
          right={<ArrowUpRight />}
        />
        <ListButton
          icon={<Workflow />}
          label="WattShift"
          description={t(
            '读取 24 小时联合方案、任务和交流效率。',
            'Read the 24-hour joint schedule, tasks and AC efficiency.',
          )}
          click={() => open('wattshift')}
          right={<ArrowUpRight />}
        />
      </div>
      <p className="fine">
        {canConnect()
          ? t(
              '在新标签页里选“发送到 PackReplay”，确认预览后再载入数据。',
              'Choose “Send to PackReplay” in the new tab, then confirm the preview.',
            )
          : t(
              '当前环境用文件交接。上方链接指向在线版。',
              'Use file exchange here. Links above open the hosted apps.',
            )}
      </p>
      <button
        className="drop"
        disabled={busy}
        onClick={() => input.current?.click()}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault()
          void load(e.dataTransfer.files[0])
        }}
      >
        <FileUp />
        <b>{t('选择或拖入本地文件', 'Choose or drop a local file')}</b>
        <span>
          {t(
            '电池包 CSV · 组参数 CSV · WattShift 结果 JSON · 回放存档',
            'Pack or group CSV · WattShift result JSON · Replay archive',
          )}
        </span>
      </button>
      <input
        hidden
        ref={input}
        type="file"
        accept=".csv,.json"
        onChange={(e) => void load(e.target.files?.[0])}
      />
      {problem && (
        <p className="error" role="alert">
          {problem}
        </p>
      )}
      <div className="source-note">
        <b>{t('当前输入', 'Current inputs')}</b>
        <span>
          {work.pack.series}S{work.pack.parallel}P · {short(work.pack.capacityKWh)} kWh ·{' '}
          {work.plan.study.jobs.length} {t('项任务', 'tasks')}
        </span>
        <span>
          {t('直流参考效率', 'DC reference')}{' '}
          {work.source === 'inferred' ? '—' : pct(work.pack.roundTripEfficiency, 2)} ·{' '}
          {t('交流往返效率', 'AC round trip')} {pct(work.plan.study.scenario.battery.efficiency, 2)}
        </span>
      </div>
    </Dialog>
  )
}

function TransferButtons({ study, t }: { study: Study; t: T }) {
  const [state, setState] = useState('')
  const [busy, setBusy] = useState(false)
  async function send() {
    setBusy(true)
    try {
      await sendStudy(study)
      setState('ok')
    } catch (e) {
      setState(message(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      {study.importCaps && (
        <p className="warning-note">
          {t(
            '将保留 24 个园区净购电上限，请使用 WattShift 1.2 或以上版本。',
            'All 24 site import limits travel with this study. Use WattShift 1.2 or later.',
          )}
        </p>
      )}
      <div className="dlg-end">
        <button
          className="secondary"
          onClick={() =>
            download('WattShift-from-PackReplay.json', JSON.stringify(study, null, 2) + '\n')
          }
        >
          <Download />
          {t('下载重排 JSON', 'Save study JSON')}
        </button>
        {canConnect() && (
          <button className="primary" disabled={busy} onClick={() => void send()}>
            {busy ? t('连接中…', 'Connecting…') : t('发送到 WattShift', 'Send to WattShift')}
            <ArrowUpRight />
          </button>
        )}
      </div>
      {state === 'ok' ? (
        <p className="note">
          <CheckCircle />
          {t(
            '已送达。请在 WattShift 确认应用并导出回放结果。',
            'Delivered. Apply in WattShift, then send the joint result back.',
          )}
        </p>
      ) : (
        state && (
          <p className="error" role="alert">
            {state}
          </p>
        )
      )}
      <p className="fine">
        {canConnect()
          ? t(
              '在线发送会匿名化任务名称和编号，下载的文件保留原值。',
              'Online transfer anonymizes job names and IDs. Downloads retain them.',
            )
          : t(
              '文件保留任务名和编号，分享前请检查。在 WattShift 中导入，重算后将完整结果载回本页。',
              'Files retain job names and IDs. Check before sharing. Import in WattShift and load the full result here.',
            )}
      </p>
    </>
  )
}
export function SendDialog({ work, t, result, close }: Base & { result: ReplayResult }) {
  const { plan, pack, groups } = work
  const old = plan.study.scenario.battery.maxSoc
  const ceiling = Math.min(old, result.window.recommendedMaxSoc)
  const study = makeStudy(plan, pack, groups, ceiling)
  return (
    <Dialog title={t('交回 WattShift', 'Return to WattShift')} close={close} t={t}>
      <div className="transfer-summary">
        <span>{t('调度 SOC 上限', 'Dispatch ceiling')}</span>
        <b>
          {short(old * 100, 3)}% <ArrowRight /> {short(ceiling * 100, 3)}%
        </b>
        <span>
          {short(pack.capacityKWh)} kWh · {t('单组边界', 'Group limits')} {pct(plan.minSoc, 2)} –{' '}
          {pct(plan.maxSoc, 2)}
        </span>
      </div>
      <p>
        {t(
          '保留容量、任务、场景与单组原始边界。按可充入电量折算上限，向下取整到 1 个百分点，且不提高本轮上限。',
          'Keep the capacity, tasks, scenario and physical group bounds. Round the charge headroom down to 1 percentage point without increasing the current ceiling.',
        )}
      </p>
      <ol className="steps">
        {canConnect() ? (
          <>
            <li>
              {t('在 WattShift 预览后选择“确认应用”。', 'Preview in WattShift, then confirm.')}
            </li>
            <li>
              {t(
                '在“导出实验”中选择“发送到 PackReplay”。',
                'Under Export, select Send to PackReplay.',
              )}
            </li>
          </>
        ) : (
          <>
            <li>
              {t(
                '下载重排 JSON，在 WattShift 中导入并确认应用。',
                'Download the study JSON. Import it in WattShift and confirm.',
              )}
            </li>
            <li>
              {t(
                '在 WattShift 选择“导出 → 完整计算结果”，再回到 PackReplay 的“接入数据”中载入。',
                'In WattShift choose Export → Full results. Then use Connect data in PackReplay to load the result.',
              )}
            </li>
          </>
        )}
        <li>
          {t(
            '检查重新载入后是否仍有截断，核对成本与末端偏差。',
            'Review remaining interruptions, cost and terminal deviation.',
          )}
        </li>
      </ol>
      {ceiling === plan.minSoc && (
        <p className="warning-note">
          {t(
            '没有调度余量，重排将停用电池。',
            'No scheduling headroom. The new plan will not use the battery.',
          )}
        </p>
      )}
      <TransferButtons study={study} t={t} />
    </Dialog>
  )
}

function Resize({ t, work, pack }: Omit<Base, 'close'> & { pack: Pack }) {
  let study: Study | undefined
  let issue = ''
  try {
    study = resizeStudy(work.plan, pack)
    const { minSoc, maxSoc } = work.plan
    study.packReplay = {
      version: 1,
      pack,
      groups: makeGroups(pack.series, pack.capacityAh, minSoc),
      minSoc,
      maxSoc,
    }
  } catch (e) {
    issue = message(e)
  }
  return (
    <>
      <p className="warning-note">
        {t(
          '计划与电池包的容量不符。需要先重排，原计划不会被直接缩放。',
          'Capacity mismatch. Replan before replaying. The old commands are not scaled.',
        )}
      </p>
      <div className="transfer-summary">
        <span>{t('更新额定容量', 'New nameplate capacity')}</span>
        <b>
          {short(work.pack.capacityKWh)} <ArrowRight /> {short(pack.capacityKWh)} kWh
        </b>
        <span>
          {pack.series}S{pack.parallel}P · {short(pack.capacityAh)} Ah
        </span>
      </div>
      {study ? <TransferButtons study={study} t={t} /> : <p className="error">{issue}</p>}
    </>
  )
}

export function PreviewDialog({
  work,
  t,
  close,
  item,
  apply,
}: { item: ImportItem; apply: (v: Work) => void } & Base) {
  const mismatched =
    item.kind === 'pack' && Math.abs(work.pack.capacityKWh - item.pack.capacityKWh) > 1e-9
  const title =
    item.kind === 'pack'
      ? 'EnergyStorageLab'
      : item.kind === 'plan'
        ? 'WattShift'
        : item.kind === 'work'
          ? 'PackReplay'
          : t('组参数', 'Group data')
  if (mismatched)
    return (
      <Dialog title={title} close={close} t={t}>
        <Resize pack={item.pack} t={t} work={work} />
      </Dialog>
    )
  try {
    const next =
      item.kind === 'pack'
        ? workForPack(item.pack, work)
        : item.kind === 'plan'
          ? workForPlan(item.plan, work)
          : item.kind === 'groups'
            ? { ...work, groups: item.groups }
            : item.work
    const result = replay(inputOf(next))
    return (
      <Dialog title={t('预览', 'Preview') + ' · ' + title} close={close} t={t}>
        <div className="transfer-summary">
          <span>{t('即将载入', 'Incoming data')}</span>
          <b>
            {next.pack.series}S{next.pack.parallel}P · {short(next.pack.capacityKWh)} kWh
          </b>
          <span>
            {next.plan.study.jobs.length} {t('项任务', 'tasks')} · {t('单组 SOC', 'Group SOC')}{' '}
            {pct(next.plan.minSoc)} – {pct(next.plan.maxSoc)} · {t('计划上限', 'Plan ceiling')}{' '}
            {pct(next.plan.study.scenario.battery.maxSoc)}
          </span>
        </div>
        {next.plan.study.importCaps && (
          <p className="warning-note">
            {t(
              '原计划采用园区净购电上限。若发生截断，实际购电可能超限，请在 FeederScope 中复核。',
              'The plan includes site import ceilings. A cutoff may violate them. Check the delivered profile in FeederScope.',
            )}
          </p>
        )}
        <p>
          {item.kind === 'pack'
            ? t(
                '使用新电池包的额定参数重建一致组，保留当前等容量指令。可在载入后设置容量差异。',
                'Matched groups will be rebuilt from this pack. The existing, size-matched commands are retained.',
              )
            : item.kind === 'groups'
              ? t(
                  '只替换各组容量与初始电量，保留现有排程。',
                  'Replace only the group capacities and initial SOC.',
                )
              : item.kind === 'plan' && item.plan.groups
                ? t(
                    '已识别重排时保留的电池包和物理边界，不会重复降额。',
                    'The original group bounds traveled with the replan. Derating is not repeated.',
                  )
                : item.kind === 'work'
                  ? t(
                      '已核对输入，所有结论将重新计算。',
                      'Inputs checked. Results are recalculated.',
                    )
                  : item.kind === 'plan' && next.groups === work.groups
                    ? t(
                        '沿用当前等容量电池包和各组设置。',
                        'Using the current matching pack and group settings.',
                      )
                    : t(
                        '用计划下限和相同额定组容量开始回放。若这是重排后的计划，请用保留组参数的新版 WattShift 导出。',
                        'Start with matched groups at the dispatch floor. For a replan, use the latest WattShift export with original group limits.',
                      )}
        </p>
        {next.source === 'inferred' && (
          <p className="warning-note">
            {t(
              '计划未提供匹配的电池包，已从额定容量推算示意拓扑。建议再从 EnergyStorageLab 导入真实设计。',
              'This plan has no matching topology. A reference layout is inferred from its rating. Import the matching pack design when available.',
            )}
          </p>
        )}
        <p className="fine">
          {t('回放预计截断 ', 'Predicted clipped hours: ') +
            result.limits.length +
            t(' 个时段。载入后可撤销。', '. Loading can be undone.')}
        </p>
        <div className="dlg-end">
          <button className="secondary" onClick={close}>
            {t('取消', 'Cancel')}
          </button>
          <button className="primary" onClick={() => apply(next)}>
            {t('载入回放', 'Load replay')}
            <ArrowRight />
          </button>
        </div>
      </Dialog>
    )
  } catch (e) {
    return (
      <Dialog title={title} t={t} close={close}>
        <p role="alert" className="error">
          {message(e)}
        </p>
      </Dialog>
    )
  }
}

export function ExportDialog({ work, t, close, result }: Base & { result: ReplayResult }) {
  const [state, set] = useState<'idle' | 'sending' | 'sent' | 'failed'>('idle')
  async function send() {
    if (state === 'sending') return
    set('sending')
    try {
      await transfer('replay', 'scope', feederArchive(work))
      set('sent')
    } catch {
      set('failed')
    }
  }
  return (
    <Dialog title={t('导出实验', 'Export experiment')} close={close} t={t}>
      <div className="list">
        <ListButton
          icon={<FileJson2 />}
          label={t('完整回放 JSON', 'Replay archive · JSON')}
          description={t(
            '保留输入与结果，支持再次载入及 Python 复算。',
            'Inputs and results for reloading and Python checks.',
          )}
          click={() => download('PackReplay.json', saveWork(work))}
          right={<Download />}
        />
        <ListButton
          icon={<FileText />}
          label={t('实验报告 HTML', 'Experiment report · HTML')}
          description={t(
            '可离线打开，使用浏览器打印或保存为 PDF。',
            'An offline report ready for printing to PDF.',
          )}
          click={() => download('PackReplay-report.html', report(work, result, t))}
          right={<Download />}
        />
        <ListButton
          icon={<FileSpreadsheet />}
          label={t('逐时账本 CSV', 'Hourly ledger · CSV')}
          description={t(
            '含每小时的计划、执行量与受限记录。',
            'Commands, delivered energy and limiting events.',
          )}
          click={() => download('PackReplay-ledger.csv', ledgerCSV(result))}
          right={<Download />}
        />
        <ListButton
          icon={<Database />}
          label={t('组参数 CSV', 'Group parameters · CSV')}
          description={t(
            '修改每组容量与初始 SOC 后可重新导入。',
            'Edit the capacities and initial SOC, then reimport.',
          )}
          click={() => download('PackReplay-groups.csv', groupsCSV(work.groups))}
          right={<Download />}
        />
        {canConnect() && (
          <ListButton
            icon={<Workflow />}
            label={
              state === 'sending'
                ? t('连接中…', 'Connecting…')
                : t('发送到 FeederScope', 'Send to FeederScope')
            }
            description={t(
              '发送实际充放电和截断时间，替换任务名与编号。',
              'Share delivered power and cutoff times with anonymous job labels.',
            )}
            click={send}
            right={<ArrowUpRight />}
          />
        )}
      </div>
      {(state === 'sent' || state === 'failed') && (
        <p className="note" role="status">
          {state === 'sent'
            ? t('已送到 FeederScope，请确认预览。', 'Review the data in FeederScope.')
            : t(
                '发送失败，请下载完整回放 JSON 后导入 FeederScope。',
                'Transfer failed. Import the replay archive JSON in FeederScope.',
              )}
        </p>
      )}
      <p className="fine">
        {t(
          '完整文件可能含有自定义任务名。分享前请先核对。',
          'Archives may include your job names. Review them before sharing.',
        )}
      </p>
    </Dialog>
  )
}

type Mode = 'group' | 'uniform' | 'weak' | 'scatter'
export function GroupEditor({
  t,
  close,
  work,
  index,
  apply,
}: Base & { index: number; apply: (g: Group[], i: number) => void }) {
  const [mode, setMode] = useState<Mode>('group')
  const [custom, setFocus] = useState(index)
  const [weak, setWeak] = useState(index)
  const focus = mode === 'weak' ? weak : custom
  const [draft, setDraft] = useState(work.groups)
  const [spread, setSpread] = useState(5)
  const [seed, setSeed] = useState(2026)
  const [loss, setLoss] = useState(10)
  const [err, setErr] = useState('')
  const [ah, setAh] = useState(String(draft[index].capacityAh))
  const [soc, setSoc] = useState(String(draft[index].initialSoc * 100))
  const { pack, plan } = work
  const select = (i: number) => {
    const saved = save()
    if (!saved) return
    setDraft(saved)
    setFocus(i)
    setAh(String(saved[i].capacityAh))
    setSoc(String(saved[i].initialSoc * 100))
  }
  function save() {
    const value = Number(ah),
      z = Number(soc) / 100
    if (
      !ah.trim() ||
      !soc.trim() ||
      !Number.isFinite(value) ||
      value < 1e-6 ||
      value > 1e6 ||
      !Number.isFinite(z) ||
      z < plan.minSoc - 1e-12 ||
      z > plan.maxSoc + 1e-12
    ) {
      setErr(t('请核对容量和单组 SOC 边界。', 'Check capacity and the SOC window.'))
      return null
    }
    setErr('')
    const prior = draft[focus]
    const exact =
      Math.abs(prior.capacityAh - value) < 1e-9 && Math.abs(prior.initialSoc - z) < 1e-10
    return draft.map((g, i) =>
      i === focus && !exact
        ? { capacityAh: value, initialSoc: Math.min(plan.maxSoc, Math.max(z, plan.minSoc)) }
        : g,
    )
  }
  function commit() {
    const groups =
      mode === 'group'
        ? save()
        : makeGroups(pack.series, pack.capacityAh, plan.minSoc, {
            mode,
            weakIndex: focus,
            weakFraction: 1 - loss / 100,
            spread: spread / 100,
            seed,
          })
    if (groups) apply(groups, focus)
  }
  return (
    <Dialog t={t} title={t('设置各组差异', 'Group settings')} close={close}>
      <Seg<Mode>
        label={t('容量模型', 'Capacity model')}
        value={mode}
        change={(m) => {
          setMode(m)
          setErr('')
        }}
        items={[
          ['group', t('逐组', 'Custom')],
          ['weak', t('单弱组', 'One weak')],
          ['scatter', t('随机离散', 'Scatter')],
          ['uniform', t('全一致', 'Matched')],
        ]}
      />
      <div className="inline">
        <span>
          {t('额定单组', 'Rated group')} {short(pack.capacityAh, 3)} Ah
        </span>
        {(mode === 'group' || mode === 'weak') && (
          <GroupPick
            index={focus}
            count={pack.series}
            select={mode === 'group' ? select : setWeak}
            t={t}
          />
        )}
      </div>
      {mode === 'group' ? (
        <div className="input-row">
          <label>
            {gid(focus)} {t('容量', 'capacity')} (Ah)
            <input
              type="number"
              required
              min={0.000001}
              max={1000000}
              step="any"
              value={ah}
              onChange={(e) => setAh(e.target.value)}
            />
          </label>
          <label>
            {t('初始 SOC', 'Initial SOC')} (%)
            <input
              type="number"
              required
              min={plan.minSoc * 100}
              max={plan.maxSoc * 100}
              step="any"
              value={soc}
              onChange={(e) => setSoc(e.target.value)}
            />
          </label>
        </div>
      ) : mode === 'scatter' ? (
        <>
          <Range
            label={t('相对额定容量的波动', 'Variation around rating')}
            min={0}
            max={25}
            step={0.5}
            value={spread}
            change={setSpread}
            show={'±' + spread + '%'}
          />
          <button className="secondary" onClick={() => setSeed((v) => v + 1)}>
            <SlidersHorizontal />
            {t('更换随机种子', 'Next seed')} · {seed}
          </button>
        </>
      ) : mode === 'weak' ? (
        <Range
          label={gid(focus) + t(' 的容量降幅', ' capacity reduction')}
          min={0}
          max={50}
          step={0.5}
          value={loss}
          change={setLoss}
          unit="%"
        />
      ) : (
        <p>
          {t('所有串联组将恢复到相同的额定容量。', 'Restore all groups to the rated capacity.')}
        </p>
      )}
      <p className="fine">
        {mode === 'group'
          ? t(
              '用左右箭头逐组编辑，未修改的组保持不变。',
              'Use the arrows to edit several groups. Other groups stay unchanged.',
            )
          : t(
              '此模式会重建全部组参数，初始电量取单组下限。',
              'This mode rebuilds every group at the lower SOC boundary.',
            )}{' '}
        {t('单组范围', 'Group window')} {short(plan.minSoc * 100, 4)}% –{' '}
        {short(plan.maxSoc * 100, 4)}%
      </p>
      {err && (
        <p role="alert" className="error">
          {err}
        </p>
      )}
      <div className="dlg-end">
        <button
          className="secondary"
          onClick={() => download('PackReplay-groups.csv', groupsCSV(work.groups))}
        >
          <Download />
          {t('当前组 CSV', 'Current CSV')}
        </button>
        <button className="primary" onClick={commit}>
          <Save />
          {t('应用并回放', 'Apply & replay')}
        </button>
      </div>
    </Dialog>
  )
}
export function ErrorDialog({ t, close, text }: Modal & { text: string }) {
  return (
    <Dialog title={t('未能载入', 'Could not load')} t={t} close={close}>
      <p role="alert" className="error">
        {text}
      </p>
    </Dialog>
  )
}
