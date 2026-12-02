import type { ProgressObserver, SecondPlayInput } from '../../branch-play-source.ts'
import { createWorkerPlayRunner } from '../../play-runner.ts'
import type { ObservationHandle, PlayRunHandle, PlayRunHooks } from '../../play-runner.ts'
import { limitedPlayConfig, limitedSeed } from './limited-config.ts'
import type { PlayConfiguration } from './limited-config.ts'

const selectionOf = (configuration: PlayConfiguration) =>
  ({ mode: 'MULTI_HOUSE_EXPERIMENTAL', configuration, seed: limitedSeed(configuration) }) as const

export function limitedObservationInput(year: number, configuration: PlayConfiguration = 'LIMITED_PLAYTEST') {
  return { ...selectionOf(configuration), year }
}

export function limitedComparisonInput(year: number, intervention: SecondPlayInput, configuration: PlayConfiguration = 'LIMITED_PLAYTEST') {
  const { firstPersonId, secondPersonId, signedDelta, durationYears } = intervention
  return { ...selectionOf(configuration), year, firstPersonId, secondPersonId, signedDelta, durationYears }
}

/**
 * 画面の限定試遊入口ごとに作成し、退出時に reset する。通常入口・別構成の Worker とは共有しない。
 * 省略時は既存の v2 限定試遊。v5 は実験入口（?play=v5）からだけ明示的に作成する。
 */
export function createLimitedPlaytestSession(configuration: PlayConfiguration = 'LIMITED_PLAYTEST') {
  const runner = createWorkerPlayRunner()
  return {
    playConfiguration: configuration,
    configuration: limitedPlayConfig(configuration),
    seed: limitedSeed(configuration),
    observationInput(year: number) {
      return limitedObservationInput(year, configuration)
    },
    observe(year: number, onProgress?: ProgressObserver): ObservationHandle {
      return runner.observe(limitedObservationInput(year, configuration), onProgress)
    },
    compare(year: number, intervention: SecondPlayInput, onProgress?: ProgressObserver, hooks?: PlayRunHooks): PlayRunHandle {
      return runner(limitedComparisonInput(year, intervention, configuration), onProgress, hooks)
    },
    reset: runner.reset,
  } as const
}
