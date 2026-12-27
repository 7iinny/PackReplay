import { parsePack } from './context.ts'
import { parseResult, parseStudy, studyFile } from './plan.ts'
import { isHosted, listen, openSite, transfer } from './link.ts'
import type { Incoming, Source, Study } from './types.ts'

export function canConnect(): boolean {
  return isHosted('replay')
}

function explain(error: unknown): Error {
  switch (error instanceof Error && error.message) {
    case 'blocked':
      return Error('未能打开新标签页，请允许弹窗或使用文件交接。')
    case 'closed':
      return Error('接收页面已关闭，请重试或使用文件交接。')
    case 'timeout':
      return Error('页面连接超时，请检查网络或使用文件交接。')
    case 'invalid':
      return Error('WattShift 未通过数据校验，请检查实验设置。')
    default:
      return Error('跨页交接需要同源部署的在线版。可用 CSV 或 JSON 文件交接。')
  }
}

export function openSource(peer: Source): void {
  try {
    openSite('replay', peer)
  } catch (error) {
    throw explain(error)
  }
}

export async function sendStudy(study: Study): Promise<void> {
  const clean = parseStudy(study)
  clean.jobs.forEach((job, i) => {
    job.id = 'job-' + (i + 1)
    job.name = 'Job ' + (i + 1)
  })
  try {
    await transfer('replay', 'wattshift', studyFile(clean))
  } catch (error) {
    throw explain(error)
  }
}

export function receiveInputs(
  onInput: (input: Incoming) => void,
  onError?: (why: Error) => void,
): () => void {
  return listen('replay', (peer, raw) => {
    try {
      if (peer === 'lab') onInput({ kind: 'pack', pack: parsePack(raw) })
      else onInput({ kind: 'plan', plan: parseResult(raw) })
    } catch (error) {
      onError?.(error instanceof Error ? error : Error('无法读取收到的数据。'))
      throw error
    }
  })
}
