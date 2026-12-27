import { useMemo } from 'react'
import {
  ArrowUpRight,
  Equal,
  Sigma,
  Shuffle,
  Waves,
  BookOpen,
  Check,
  Dices,
  Download,
} from 'lucide-react'
import { DriftChart } from './DriftChart.tsx'
import { observe } from './experiments/observer.ts'
import { balanceExperiment, driftExperiment, monteCarlo } from './experiments/index.ts'
import { replay, type ReplayInput, type ReplayResult, type Group } from './core/replay.ts'
import { download, fmt, gid, pct, short, sign, time, type T } from './base.ts'
import { Range, GroupPick } from './ui.tsx'

export type Trial = 'mean' | 'random' | 'balance' | 'drift'
export type Settings = {
  spread: number
  target: number
  seed: number
  trials: number
  bias: number
  current: number
  rest: number
  eta: number
  boost: number
  correct: boolean
  noise: number
}
export const defaults: Settings = {
  spread: 5,
  target: 95.2,
  seed: 2026,
  trials: 500,
  bias: 0.1,
  current: 3,
  rest: 1,
  eta: 90,
  boost: 15,
  correct: false,
  noise: 2,
}
type Props = {
  input: ReplayInput
  result: ReplayResult
  index: number
  select: (n: number) => void
  apply: (groups: Group[]) => void
  t: T
  trial: Trial
  setTrial: (v: Trial) => void
  settings: Settings
  update: (s: Settings) => void
  guide: () => void
}
export function Experiments({
  input,
  result,
  index,
  select,
  apply,
  t,
  trial,
  setTrial,
  settings: s,
  update,
  guide,
}: Props) {
  const labs = [
    {
      id: 'mean',
      icon: Equal,
      name: t('同均值对照', 'Equal means'),
      course: t('储能原理 · 计算方法', 'Storage principles · Numerical methods'),
      q: t(
        '平均容量相同，可用能量就相同吗？',
        'Does equal mean capacity guarantee equal usable energy?',
      ),
    },
    {
      id: 'random',
      icon: Sigma,
      name: t('随机离散', 'Variation'),
      course: t('概率论与数理统计', 'Probability and statistics'),
      q: t('组数越多，容量达标越难吗？', 'How does the weakest group affect yield?'),
    },
    {
      id: 'balance',
      icon: Shuffle,
      name: t('均衡策略', 'Balancing'),
      course: t('电力储能技术', 'Power storage'),
      q: t('消耗和转移电量，代价有什么不同？', 'What does each balancing strategy cost?'),
    },
    {
      id: 'drift',
      icon: Waves,
      name: t('测量漂移', 'Sensor drift'),
      course: t('微机原理与工业物联网', 'Industrial IoT'),
      q: t('电流测量偏一点，24 小时后会差多少？', 'How much error builds up in a day?'),
    },
  ] as const
  const lab = labs.find((l) => l.id === trial)!
  const set = (key: Exclude<keyof Settings, 'correct'>) => (n: number) => update({ ...s, [key]: n })
  const comparison = useMemo(() => {
    const cap = result.window.nominalAh
    const uniform = input.groups.map(() => ({ capacityAh: cap * 0.95, initialSoc: input.minSoc }))
    const mixed = uniform.map((g) => ({ ...g }))
    if (mixed.length > 1) {
      mixed[index].capacityAh = cap * 0.9
      mixed[(index + 1) % mixed.length].capacityAh = cap
    }
    return [uniform, mixed].map((groups) => ({ groups, result: replay({ ...input, groups }) }))
  }, [input, index, result])
  const mc = useMemo(
    () =>
      monteCarlo(input, {
        seed: s.seed,
        trials: s.trials,
        spread: s.spread / 100,
        target: s.target / 100,
      }),
    [input, s.seed, s.trials, s.spread, s.target],
  )
  const base = input.groups.map((g, i) => ({
    ...g,
    initialSoc: i === index ? Math.min(input.maxSoc, g.initialSoc + s.boost / 100) : g.initialSoc,
  }))
  const balances = balanceExperiment(
    { ...input, groups: base },
    { durationHours: s.rest, currentA: s.current, efficiency: s.eta / 100 },
  )
  const drift = driftExperiment(input, s.bias, index)
  const observer = s.correct
    ? observe(input, index, s.bias, { seed: s.seed, noiseMV: s.noise })
    : null
  const titles = [t('不均衡', 'No balancing'), t('被动均衡', 'Passive'), t('主动均衡', 'Active')]
  const barMax = Math.max(...balances.map((b) => b.lossWh), 1)
  function save() {
    const values =
      trial === 'balance'
        ? balances
        : trial === 'drift'
          ? (observer ?? drift)
          : trial === 'random'
            ? mc
            : comparison.map((c) => ({
                groups: c.groups,
                window: c.result.window,
                firstLimit: c.result.firstLimit,
              }))
    download(
      'PackReplay-' + trial + '.json',
      JSON.stringify(
        {
          kind: 'PackReplay-experiment',
          version: 1,
          experiment: trial,
          settings: s,
          group: gid(index),
          input,
          values,
        },
        null,
        2,
      ) + '\n',
    )
  }
  return (
    <div className="lab-view">
      <div className="lab-tabs">
        {labs.map(({ id, name, course, icon: Icon }) => (
          <button key={id} onClick={() => setTrial(id)} aria-pressed={trial === id}>
            <Icon />
            <span>
              <b>{name}</b>
              <small>{course}</small>
            </span>
          </button>
        ))}
      </div>
      <section className="panel experiment">
        <div className="panel-head">
          <h2>{lab.q}</h2>
          <button
            className="secondary compact"
            disabled={trial === 'mean' && input.series < 2}
            onClick={save}
          >
            <Download />
            {t('保存实验数据', 'Save data')}
          </button>
        </div>
        {trial === 'mean' && (
          <>
            {input.series >= 2 && (
              <p className="muted">
                {t(
                  '两包都从单组下限出发。A 的每组容量为额定值的 95%，B 将其中一组降到 90%，另一组升到 100%。两者使用当前的同一份排程。',
                  'Both start at the group floor. A has 95% of rating in every group. In B, one group drops to 90% and another rises to 100%. The dispatch is identical.',
                )}
              </p>
            )}
            {input.series < 2 ? (
              <p className="note">
                {t('本对照至少需要两个串联组。', 'At least two groups are required.')}
              </p>
            ) : (
              <>
                <div className="lab-pair">
                  {comparison.map((c, k) => {
                    const r = c.result
                    return (
                      <div className="compare-scenario" key={k}>
                        <h3>
                          <span className="label-letter">{k ? 'B' : 'A'}</span>
                          {k ? t('容量分散', 'Unequal groups') : t('容量一致', 'Matched groups')}
                        </h3>
                        <div
                          className="capacity-tiles"
                          aria-label={t('各组容量', 'Group capacities')}
                        >
                          {c.groups.map((g, i) => (
                            <i
                              key={i}
                              className={
                                g.capacityAh / result.window.nominalAh < 0.925
                                  ? 'low'
                                  : g.capacityAh / result.window.nominalAh > 0.975
                                    ? 'full'
                                    : ''
                              }
                              style={{
                                height: (g.capacityAh / result.window.nominalAh) * 100 + '%',
                              }}
                              title={gid(i) + ' · ' + short(g.capacityAh) + ' Ah'}
                            />
                          ))}
                        </div>
                        <dl className="metrics">
                          <div>
                            <dt>{t('平均容量', 'Mean')}</dt>
                            <dd>{short(result.window.nominalAh * 0.95)} Ah</dd>
                          </div>
                          <div>
                            <dt>{t('最小容量', 'Minimum')}</dt>
                            <dd>{short(result.window.nominalAh * (k ? 0.9 : 0.95))} Ah</dd>
                          </div>
                          <div>
                            <dt>{t('可用窗口', 'Usable window')}</dt>
                            <dd>{fmt(r.window.usableKWh, 3)} kWh</dd>
                          </div>
                          <div>
                            <dt>{t('首次受限', 'First limit')}</dt>
                            <dd>
                              {r.firstLimit ? time(r.firstLimit.minute, true) : t('无', 'None')}
                            </dd>
                          </div>
                        </dl>
                        <button className="secondary" onClick={() => apply(c.groups)}>
                          {t('载入', 'Replay')} {k ? 'B' : 'A'}
                          <ArrowUpRight />
                        </button>
                      </div>
                    )
                  })}
                </div>
                <p className="note">
                  <Check />
                  {t(
                    '均值保持不变，B 的可用窗口比 A 少 ',
                    'Same average. B has less available energy by ',
                  )}
                  <b>
                    {fmt(
                      comparison[0].result.window.usableKWh - comparison[1].result.window.usableKWh,
                      3,
                    )}{' '}
                    kWh
                  </b>
                </p>
              </>
            )}
          </>
        )}
        {trial === 'random' && (
          <div className="lab-split">
            <div className="lab-controls">
              <Range
                min={0}
                max={20}
                step={0.5}
                value={s.spread}
                change={set('spread')}
                label={t('均匀分布半宽', 'Uniform half-width')}
                show={'±' + s.spread + '%'}
              />
              <Range
                min={80}
                max={100}
                value={s.target}
                step={0.1}
                change={set('target')}
                label={t('要求达到的名义窗口比例', 'Required share of nominal window')}
                unit="%"
              />
              <Range
                min={100}
                max={5000}
                value={s.trials}
                step={100}
                change={set('trials')}
                label={t('模拟电池包数', 'Trial count')}
              />
              <button className="secondary" onClick={() => set('seed')(s.seed + 1)}>
                <Dices />
                {t('更换种子', 'Change seed')} · {s.seed}
              </button>
              <p className="fine">
                {t('每个新包有 ', 'Each new pack has ') +
                  input.series +
                  t(
                    ' 个独立抽样的串联组，初始 SOC 一致。模拟基于额定容量，不继承当前自定义差异。',
                    ' independently sampled groups at equal initial SOC. Draws use nominal capacity, ignoring custom offsets.',
                  )}
              </p>
            </div>
            <div className="result-box">
              <small>{t('可用窗口未达标', 'Window below target')}</small>
              <div className="lab-number">
                {pct(mc.failureRate)}
                <em>
                  {mc.failures} / {mc.trials}
                </em>
              </div>
              <div className="risk-track">
                <i style={{ width: pct(mc.failureRate, 4) }} />
              </div>
              <dl className="metrics">
                <div>
                  <dt>{t('独立均匀分布的解析概率', 'Analytical probability')}</dt>
                  <dd>{pct(mc.exactFailureRate, 2)}</dd>
                </div>
                <div>
                  <dt>{t('达标线', 'Target energy')}</dt>
                  <dd>{fmt(result.window.nominalUsableKWh * mc.target, 3)} kWh</dd>
                </div>
                {[
                  [5, mc.p05KWh],
                  [50, mc.medianKWh],
                  [95, mc.p95KWh],
                ].map(([p, v]) => (
                  <div key={p}>
                    <dt>{t('第 ' + p + ' 百分位', 'P' + p)}</dt>
                    <dd>{fmt(v, 3)} kWh</dd>
                  </div>
                ))}
              </dl>
              <p className="fine">
                {t(
                  '概率仅针对设定的容量分布和达标线，不代表设备故障率。',
                  'This is a modeled capacity shortfall, not a hardware failure rate.',
                )}
              </p>
            </div>
          </div>
        )}
        {trial === 'balance' && (
          <>
            <div className="lab-split">
              <div className="lab-controls">
                <div className="inline">
                  <b>{t('初始偏高的组', 'Offset group')}</b>
                  <GroupPick index={index} select={select} count={input.series} t={t} />
                </div>
                <Range
                  label={t('初始 SOC 增量', 'Initial SOC offset')}
                  value={s.boost}
                  min={0}
                  max={50}
                  change={set('boost')}
                  unit={t(' 个百分点', ' pp')}
                />
                <Range
                  label={t('停置时间', 'Rest period')}
                  min={0}
                  max={12}
                  step={0.5}
                  value={s.rest}
                  change={set('rest')}
                  unit=" h"
                />
                <Range
                  label={t('各组端口限流', 'Current per port')}
                  min={0}
                  max={10}
                  step={0.25}
                  value={s.current}
                  change={set('current')}
                  unit=" A"
                />
                <Range
                  label={t('主动转移效率', 'Transfer efficiency')}
                  min={50}
                  max={100}
                  value={s.eta}
                  change={set('eta')}
                  unit="%"
                />
              </div>
              <div className="result-box">
                <h3>{t('均衡损耗', 'Balancing loss')} · Wh</h3>
                {balances.map((b, k) => (
                  <div key={b.mode} className="compare-bar">
                    <div className="inline">
                      <span>{titles[k]}</span>
                      <b>{fmt(b.lossWh, 3)} Wh</b>
                    </div>
                    <div className="track">
                      <div
                        className={k === 1 ? 'hot' : 'good'}
                        style={{ width: pct(b.lossWh / barMax, 4) }}
                      />
                    </div>
                    <small>
                      {t('接收电量', 'Received')} {fmt(b.receivedWh, 3)} Wh ·{' '}
                      {t('可再充入', 'Headroom')} {fmt(b.chargeHeadroomKWh, 3)} kWh
                    </small>
                  </div>
                ))}
              </div>
            </div>
            <p className="muted">
              {t(
                '在原初态上加偏差，上限处截断。',
                'Offset is applied to the initial state and capped. ',
              )}
              {gid(index)} → {pct(base[index].initialSoc)}
              {t('。', '. ')}
              {t(
                '无外部充放电，各组端口并行工作。被动策略向最低 SOC 放电，主动策略在组间转移能量。',
                'No external power. Independent ports bleed toward the lowest SOC or transfer energy between groups.',
              )}
            </p>
            <div className="scroll-table">
              <table>
                <thead>
                  <tr>
                    {[
                      t('方法', 'Strategy'),
                      t('送出 Wh', 'Drawn Wh'),
                      t('收到 Wh', 'Received Wh'),
                      t('SOC 极差', 'SOC range'),
                      t('可用窗口 kWh', 'Usable kWh'),
                      t('验证初态', 'Test start'),
                    ].map((v) => (
                      <th key={v}>{v}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {balances.map((b, i) => (
                    <tr key={b.mode}>
                      <td>{titles[i]}</td>
                      <td>{fmt(b.drawnWh, 3)}</td>
                      <td>{fmt(b.receivedWh, 3)}</td>
                      <td>{fmt(b.spread * 100, 3)} pp</td>
                      <td>{fmt(b.usableKWh, 3)}</td>
                      <td>
                        <button className="text-link" onClick={() => apply(b.groups)}>
                          {t('载入回放', 'Replay')}
                          <ArrowUpRight />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="fine">
              {t(
                '载入后将均衡后的状态作为零点初态，同一偏差不会重复写入。载入后增量自动归零。',
                'Loading uses the post-balancing state at midnight. The offset resets to zero after loading.',
              )}
            </p>
          </>
        )}
        {trial === 'drift' && (
          <div className="lab-split">
            <div className="lab-controls">
              <div className="inline">
                <b>{t('测量组', 'Measured group')}</b>
                <GroupPick t={t} index={index} count={input.series} select={select} />
              </div>
              <Range
                label={t('电流零点偏差', 'Current bias')}
                min={-1}
                max={1}
                step={0.01}
                value={s.bias}
                unit=" A"
                change={set('bias')}
              />
              <label className="correct-check">
                <input
                  type="checkbox"
                  checked={s.correct}
                  onChange={(e) => update({ ...s, correct: e.target.checked })}
                />
                {t('启用静置校准', 'Enable rest correction')}
              </label>
              {observer && (
                <>
                  <Range
                    label={t('电压噪声标准差', 'Voltage noise SD')}
                    min={0}
                    max={30}
                    step={0.5}
                    value={s.noise}
                    unit=" mV"
                    change={set('noise')}
                  />
                  <button className="secondary compact" onClick={() => set('seed')(s.seed + 1)}>
                    <Dices />
                    {t('更换种子', 'Change seed')} · {s.seed}
                  </button>
                  <p className="fine">
                    {t(
                      '整小时静置后，用带噪声的开路电压同步估计电量和电流偏差。假设线性 OCV = 3.1 + SOC（V），10%–90% 之外按同一直线外推。',
                      'A two-state Kalman filter uses noisy open-circuit measurements after full idle hours. The linear OCV = 3.1 + SOC (V) is extrapolated beyond 10–90%.',
                    )}
                  </p>
                </>
              )}
              <div className="formula">ΔSOC = ΔI × 24 h / Q</div>
              <p className="muted">
                {t(
                  '用实际执行电流累积安时量。偏差在静置时也会累积，估计值不截断。图中连线仅连接整点样本，分钟级变化见回放台。',
                  'Coulomb counting uses delivered current. Bias also accumulates at rest. Estimates are not clipped. Lines connect hourly samples. Replay shows the exact stop times.',
                )}
              </p>
            </div>
            <div className="result-box">
              <small>{t('24 小时后积分误差', 'Integration error after 24 h')}</small>
              <div className="lab-number">
                {sign(drift[24].error * 100, 3)}
                <em>{t('个百分点', 'pp')}</em>
              </div>
              <DriftChart t={t} drift={drift} observer={observer} />
              <p className="fine">
                {t('日末真值', 'True end SOC')} {pct(drift[24].trueSoc, 3)}　
                {t('积分', 'Integrated')} {pct(drift[24].estimatedSoc, 3)}
                {observer && (
                  <>
                    　{t('校准', 'Corrected')} {pct(observer.points[24].correctedSoc, 3)}
                  </>
                )}
              </p>
              {observer && (
                <>
                  <dl className="metrics">
                    <div>
                      <dt>{t('积分 RMSE', 'Raw RMSE')}</dt>
                      <dd>{fmt(observer.rawRmse * 100, 4)} pp</dd>
                    </div>
                    <div>
                      <dt>{t('校准后 RMSE', 'Corrected RMSE')}</dt>
                      <dd>{fmt(observer.correctedRmse * 100, 4)} pp</dd>
                    </div>
                    <div>
                      <dt>{t('日末偏置估计', 'Estimated bias')}</dt>
                      <dd>{sign(observer.estimatedBiasA, 5)} A</dd>
                    </div>
                    <div>
                      <dt>{t('静置观测次数', 'Rest readings')}</dt>
                      <dd>{observer.calibrationHours.length}</dd>
                    </div>
                  </dl>
                  {!observer.calibrationHours.length && (
                    <p className="warning-note">
                      {t(
                        '没有整小时静置观测，偏置估计保留初值，校准没有新增信息。',
                        'No complete rest hour. The bias estimate is still the prior and no correction was made.',
                      )}
                    </p>
                  )}
                  <p className="fine">
                    {t(
                      '圆点为观测时刻。RMSE 为 24 个时段末的均方根误差，单位为百分点。噪声可能让校准结果更差。',
                      'Dots mark rest observations. RMSE uses 24 hourly endpoints in percentage points. Noise can worsen the estimate.',
                    )}
                  </p>
                </>
              )}
            </div>
          </div>
        )}
        <div className="lab-foot">
          <span>{lab.course}</span>
          <button className="text-link" onClick={guide}>
            <BookOpen />
            {t('实验说明与复算', 'Guide & checks')}
          </button>
        </div>
      </section>
    </div>
  )
}
