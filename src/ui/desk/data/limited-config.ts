import { createMultiHouseDemandEvaluators, createMultiHouseDemandWorld, createMultiHouseLineageEvaluators, digestMultiHouseIdentity,
  multiHouseDemandRunConfigIdentity, multiHouseLineageRunConfigIdentity } from '../../../scenario/experimental/index.ts'
import { GOAL_YEAR, START_YEAR } from '../../../simulation/contracts/index.ts'
import type { StatModifier } from '../../../simulation/contracts/index.ts'
import type { EvaluatorMap } from '../../../simulation/engine/index.ts'
import { rngVersion } from '../../../simulation/random.ts'
import { EXPERIMENTAL_TUNING } from '../../../simulation/tuning.ts'
import type { TimelineRun } from '../../timeline-source.ts'
import type { WorldState } from '../../../simulation/contracts/index.ts'

/** 限定試遊の明示的な構成。v2 は既定の限定試遊、v5 は ?play=v5 の実験入口専用。 */
export type PlayConfiguration = 'LIMITED_PLAYTEST' | 'LIMITED_PLAYTEST_V5'
export const LIMITED_PLAYTEST_SEED = 20260303
/** v5（DEC-197 家系存続・drift 0・MOTIVATION）の最初の試験ケース。正式シナリオの開始 seed ではない。 */
export const LIMITED_PLAYTEST_V5_SEED = 20260102
export const LIMITED_PLAYTEST_DRIFT = 0
export const LIMITED_PLAYTEST_V5_VARIANT = 'MOTIVATION'

export const isPlayConfiguration = (value: unknown): value is PlayConfiguration =>
  value === 'LIMITED_PLAYTEST' || value === 'LIMITED_PLAYTEST_V5'

/** 構成ごとに固定。別構成の seed を受け付けない。 */
export function limitedSeed(configuration: PlayConfiguration): number {
  if (configuration === 'LIMITED_PLAYTEST') return LIMITED_PLAYTEST_SEED
  if (configuration === 'LIMITED_PLAYTEST_V5') return LIMITED_PLAYTEST_V5_SEED
  throw new RangeError('INVALID_PLAY_CONFIGURATION')
}

const identityOf = (configuration: PlayConfiguration): Readonly<Record<string, unknown>> => configuration === 'LIMITED_PLAYTEST_V5'
  ? multiHouseLineageRunConfigIdentity(LIMITED_PLAYTEST_DRIFT, LIMITED_PLAYTEST_V5_VARIANT)
  : multiHouseDemandRunConfigIdentity(LIMITED_PLAYTEST_DRIFT)

// キャッシュ・転送境界では、短い digest だけでなく SIM の構成全体を照合する。
const configs = new Map<PlayConfiguration, Readonly<{ configId: string; configDigest: string; configIdentity: string }>>()
/** 引数省略時は既存 v2 限定試遊。v5 の照合では必ず構成を渡す（省略すると v5 を拒否する側に倒れる）。 */
export function limitedPlayConfig(configuration: PlayConfiguration = 'LIMITED_PLAYTEST') {
  limitedSeed(configuration)
  let config = configs.get(configuration)
  if (config === undefined) {
    const identity = identityOf(configuration)
    if (typeof identity.configId !== 'string') throw new Error('限定試遊構成に ID がありません')
    config = Object.freeze({
      configId: identity.configId,
      configDigest: digestMultiHouseIdentity(identity),
      configIdentity: JSON.stringify(identity),
    })
    configs.set(configuration, config)
  }
  return config
}

/** A0 と A1 の評価器。fork 年初と台帳から、構成ごとの SIM の工場だけを使って生成する。 */
export function createLimitedEvaluators(configuration: PlayConfiguration, world: WorldState, ledger: readonly StatModifier[]): EvaluatorMap {
  if (configuration === 'LIMITED_PLAYTEST_V5')
    return createMultiHouseLineageEvaluators(world, ledger, LIMITED_PLAYTEST_DRIFT, LIMITED_PLAYTEST_V5_VARIANT)
  if (configuration === 'LIMITED_PLAYTEST') return createMultiHouseDemandEvaluators(world, ledger, LIMITED_PLAYTEST_DRIFT)
  throw new RangeError('INVALID_PLAY_CONFIGURATION')
}

let modelKey: string | undefined
/** 枝・seed の検証に加え、年初 snapshot のモデルと確定境界を照合する。 */
export function isLimitedYearStart(world: WorldState, year: number): boolean {
  modelKey ??= createMultiHouseDemandWorld(LIMITED_PLAYTEST_DRIFT).pairTrustModelKey
  return modelKey !== undefined && world.year === year && world.pairTrustDrift === LIMITED_PLAYTEST_DRIFT
    && world.pairTrustModelKey === modelKey && world.pairTrustThroughYear === year - 1
}

export const hasDemandTrust = (world: WorldState): boolean =>
  world.pairTrustDrift !== undefined || world.pairTrustModelKey !== undefined || world.pairTrustThroughYear !== undefined

/** 通常の every は疎配列の欠番を検査しない。Worker DTO の必須列はこちらを使う。 */
export function denseArray<T>(items: readonly T[], accepts: (item: T, index: number) => boolean): boolean {
  if (!Array.isArray(items)) return false
  for (let index = 0; index < items.length; index++) {
    const item = items[index]
    if (item == null || !accepts(item, index)) return false
  }
  return true
}

export function isLimitedTimeline(run: TimelineRun, branchId: 'A0-play' | 'A1-play', configuration: PlayConfiguration = 'LIMITED_PLAYTEST'): boolean {
  const { inputs, result } = run
  const config = limitedPlayConfig(configuration)
  return inputs.seed === limitedSeed(configuration) && result.seed === inputs.seed && result.branchId === branchId
    && inputs.configId === config.configId && inputs.configDigest === config.configDigest && inputs.configIdentity === config.configIdentity
    && inputs.rngVersion === rngVersion && result.rngVersion === rngVersion && inputs.rulesetVersion === EXPERIMENTAL_TUNING.rulesetVersion
    && !run.pending && result.status === 'COMPLETED' && result.halt === null && result.goal === null
    && result.startYear === START_YEAR && result.transitions === GOAL_YEAR - START_YEAR
    && isLimitedYearStart(run.initialWorld, START_YEAR) && result.snapshots.length === GOAL_YEAR - START_YEAR + 1
    && denseArray(result.snapshots, (world, i) => isLimitedYearStart(world, START_YEAR + i) && Array.isArray(world.persons))
    && denseArray(result.eventLog, e => typeof e.eventId === 'string' && e.year >= START_YEAR && e.year < GOAL_YEAR)
    && denseArray(result.decisionTraces, t => typeof t.traceId === 'string' && t.year >= START_YEAR && t.year < GOAL_YEAR)
}

export function isCompleteLimitedA0(run: TimelineRun, configuration: PlayConfiguration = 'LIMITED_PLAYTEST'): boolean {
  return !run.logsOmitted && run.playLedger?.length === 0 && run.playModifierIds?.length === 0 && isLimitedTimeline(run, 'A0-play', configuration)
}
