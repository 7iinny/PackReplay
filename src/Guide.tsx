import { ArrowRight, BookOpen, Download, FileCode2, GraduationCap } from 'lucide-react'
import { urls, type T } from './base.ts'
import { canConnect } from './bridge/index.ts'
import type { Trial } from './Experiments.tsx'
type Destination = Trial | 'replay' | 'ledger'
export function Guide({
  t,
  go,
  connect,
}: {
  t: T
  go: (to: Destination) => void
  connect: () => void
}) {
  const exercises: [Destination, string, string, string][] = [
    [
      'replay',
      t('从电流算到受限时刻', 'Find the interruption time'),
      t('微积分（甲）Ⅰ · Python程序设计', 'Calculus & Python'),
      t(
        '载入园区原计划。G17 有 270 Ah，从 10% 充到 90% 需 216 Ah。用第一小时 80 kW 与第二小时 11.0736 kW 复算停止时刻。',
        'Load the park case. G17 needs 216 Ah to move from 10% to 90%. Use 80 kW and 11.0736 kW in the first two hours to find the stop time.',
      ),
    ],
    [
      'mean',
      t('构造相同均值的两个包', 'Two packs, one mean'),
      t('储能原理 · 电工电子学及实验', 'Energy storage & circuits'),
      t(
        '控制各组容量总和，比较最小容量与共享窗口。为什么平均值无法预测首个受限时刻？',
        'Hold total Ah constant. Why does average capacity miss the first limiting group?',
      ),
    ],
    [
      'random',
      t('检验随机抽样', 'Check sampling'),
      t('概率论与数理统计 · 科研训练基础', 'Statistics & research methods'),
      t(
        '保持 ±5% 离散和 95.2% 达标线，改变种子和样本数。用解析概率检查结果，不把一次抽样当结论。',
        'Hold spread at ±5% and target at 95.2%. Vary seed and trial count. Compare against the analytical probability.',
      ),
    ],
    [
      'balance',
      t('对照两类均衡损耗', 'Balance energy flows'),
      t('电化学储能基础 · 电力储能技术', 'Electrochemistry & power storage'),
      t(
        '使一组初始 SOC 高 15 个百分点。比较 1 小时后各策略送出、收到和损失的能量。检验三者守恒。',
        'Raise one group by 15 percentage points. Check that energy removed equals energy received plus losses.',
      ),
    ],
    [
      'drift',
      t('测量偏差的累积', 'Track sensor drift'),
      t('微机原理与工业物联网 · 计算方法', 'Industrial IoT & numerical methods'),
      t(
        '使电流偏高 0.1 A。对比不同容量组的日末误差，再将偏差反号。结合自动控制理论，启用静置校准，比较两种方法的均方根误差。',
        'Introduce a +0.1 A bias. Compare end errors for two different capacities and reverse the sign. Use rest correction to compare RMSE with a two-state observer.',
      ),
    ],
    [
      'ledger',
      t('对照原计划和重排结果', 'Audit the replan'),
      t('储能实验 · 能源工程伦理与管理', 'Lab practice & engineering ethics'),
      t(
        '在原计划与重排后各导出一份存档。核对少充、少放、期末偏差及成本来源，并写下模型尚未覆盖的约束。',
        'Archive both plans. Compare curtailed charge and discharge, terminal deviations and scheduled costs. List omitted constraints.',
      ),
    ],
  ]
  return (
    <div className="guide-view">
      <section className="panel quick">
        <div className="panel-head">
          <h2>
            <BookOpen />
            {t('三站联动', 'Connect the three labs')}
          </h2>
          <button className="secondary compact" onClick={connect}>
            {t('接入数据', 'Connect data')}
            <ArrowRight />
          </button>
        </div>
        <div className="route">
          <div>
            <b>01　EnergyStorageLab</b>
            <p>
              {t(
                '在电池包页发送设计，或导出电池包 CSV。直流效率仅留作参考。',
                'Send a pack from the Pack page or export the pack CSV. DC efficiency is for reference only.',
              )}
            </p>
          </div>
          <ArrowRight />
          <div>
            <b>02　WattShift</b>
            <p>
              {t(
                '选择相同额定容量，在“导出实验”发送联合结果或下载完整结果 JSON。',
                'Match the nameplate capacity. Under Export, send the joint plan or download full result JSON.',
              )}
            </p>
          </div>
          <ArrowRight />
          <div>
            <b>03　PackReplay</b>
            <p>
              {t(
                '设置容量差异，回放后交回上限。让 WattShift 重新排程，再发回验证。',
                'Set differences, replay, then send the ceiling back. Replan in WattShift and verify again here.',
              )}
            </p>
          </div>
        </div>
        <p className="note">
          {t(
            '内置样例可以离线演练全部对照。修改了参数的计划需要由 WattShift 重新求解。',
            'Built-in comparisons work offline. Changed plans require a new WattShift solve.',
          )}
          {!canConnect() &&
            t(
              ' 离线时使用电池包 CSV 和完整结果 JSON，在线发送按钮仅在同站点网页版显示。',
              ' Use pack CSV and full result JSON offline. Direct send buttons appear on the shared hosted site.',
            )}
        </p>
      </section>
      <section className="panel exercises">
        <div className="panel-head">
          <h2>
            <GraduationCap />
            {t('课程实验', 'Course labs')}
          </h2>
          <a className="text-link" href={urls.zip}>
            <Download />
            {t('课堂包', 'Study kit')}
          </a>
        </div>
        <p className="muted">
          {t(
            '按储能科学与工程课程设计的独立练习。课名参考',
            'Independent exercises informed by the ',
          )}
          <a
            href="https://bksy.zju.edu.cn/2026/0823/c94272a3196448/page.htm"
            target="_blank"
            rel="noreferrer"
          >
            {t('浙江大学 2026 级培养方案', '2026 Zhejiang University curriculum')}
          </a>
          {t('，不代表学校课程要求。', '. No university affiliation.')}
        </p>
        <div className="exercise-grid">
          {exercises.map(([key, name, course, body], i) => (
            <div key={key} className="exercise">
              <small>
                {'0' + (i + 1)} / {course}
              </small>
              <h3>{name}</h3>
              <p>{body}</p>
              <button className="text-link" onClick={() => go(key)}>
                {t('进入实验', 'Try it')}
                <ArrowRight />
              </button>
            </div>
          ))}
        </div>
      </section>
      <section className="panel reading">
        <div className="panel-head">
          <h2>
            <FileCode2 />
            {t('模型与复算', 'Model & verification')}
          </h2>
        </div>
        <details open>
          <summary>{t('为什么电量不同步？', 'Why do the SOC values diverge?')}</summary>
          <p>
            {t(
              '每个串联组流过相同安时量。组容量越低，相同电量对应的 SOC 变化越大。取交流往返效率的平方根作为固定单程效率 η，V 为 3.6 V 乘以串联数。',
              'Every series group receives the same Ah. Smaller groups undergo a larger SOC change. One-way efficiency η is the square root of the AC round-trip value. Voltage V is 3.6 V times the number of groups.',
            )}
          </p>
          <div className="formula">
            Δq = 1000 × (Pᶜ × η − Pᵈ / η) × Δt / V<br />
            SOCᵢ = SOCᵢ₀ + Δq / Qᵢ
          </div>
          <p>
            {t(
              'Pᶜ、Pᵈ 是同一时段内的充放电功率（kW），Δt 用小时，Δq 用 Ah，Qᵢ 是该串联组的总容量。跨时段需对 Δq 求和。',
              'Charge and discharge are in kW. Δt is in hours and Qᵢ in Ah. Sum Δq across intervals.',
            )}
          </p>
        </details>
        <details>
          <summary>{t('如何解释时间与截断？', 'How are stops calculated?')}</summary>
          <p>
            {t(
              '每小时按恒功率执行，组触及边界且指令还要求继续时才截断。时刻精确到秒只是模型插值。日末相同也可能漏掉中途少充、少放。等效 SOC 从调度下限起算，不等于所有组 SOC 的平均。',
              'Each hourly command runs at constant power. Only a command that would exceed the limit is clipped. Seconds are interpolated, not measured. Equal terminal energy can conceal missed transfers. Equivalent SOC uses the dispatch floor, not the group average.',
            )}
          </p>
        </details>
        <details>
          <summary>{t('模型适用范围', 'Limits of the model')}</summary>
          <p>
            {t(
              '假设并联组内部一致、组参考电压恒定、转换效率固定，忽略端电压动态、温升、老化演化、单体限流与热保护。均衡是独立的停置实验。这里验证的是电量窗口，不能据此控制真实设备或判断电池安全。',
              'This fixed-voltage, fixed-efficiency model omits terminal dynamics, heat, aging, branch mismatch, current limits and protection logic. Rest balancing is a separate study. The results test charge bounds only and cannot certify or operate equipment.',
            )}
          </p>
        </details>
        <details>
          <summary>{t('Python 独立核验', 'Independent Python check')}</summary>
          <p>
            {t(
              '下载课堂包并解压，在同一目录放入导出的完整 JSON，使用 Python 3.8 或更新版本运行。',
              'Extract the study kit. Add your full replay archive and run with Python 3.8 or later.',
            )}
          </p>
          <pre>python examples/check_replay.py PackReplay.json</pre>
          <p>
            {t(
              '实验存档包含全部输入。复算脚本独立核对每个小时和两个参考包。',
              'The archive contains all inputs. This script checks each hour and both reference packs.',
            )}
          </p>
        </details>
      </section>
    </div>
  )
}
