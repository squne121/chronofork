// @vitest-environment jsdom
// Issue #211: v5 実験入口の構成境界。100年の実計算は limited-v5-known-history-long.test.ts（オプトイン）と実ブラウザ受入で行う。
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { createExperimentalWorld, createMultiHouseDemandWorld, multiHouseDemandRunConfigIdentity, multiHouseLineageRunConfigDigest,
  multiHouseLineageRunConfigIdentity } from '../../../../src/scenario/experimental/index.ts'
import type { DecisionTrace, JsonValue, Person } from '../../../../src/simulation/contracts/index.ts'
import { lineageContinuity } from '../../../../src/simulation/legal/lineage-continuity.ts'
import { rngVersion } from '../../../../src/simulation/random.ts'
import { EXPERIMENTAL_TUNING } from '../../../../src/simulation/tuning.ts'
import { SingleA0Cache } from '../../../../src/ui/a0-cache.ts'
import { playConfigDigest, playConfigId, playModifier, runPlayComparison, runPlayObservation, sliceA0Observation } from '../../../../src/ui/branch-play-source.ts'
import type { PlayView } from '../../../../src/ui/branch-play-source.ts'
import { RecordedNegotiation } from '../../../../src/ui/desk/documents/RelationshipEvidence.tsx'
import { reasonSentence } from '../../../../src/ui/observation/reason-labels.ts'
import { historyFromObservation, historyFromPlayView, matchesObservation, matchesPlayRequest, sameHistoryYearRef } from '../../../../src/ui/desk/data/history.ts'
import { isCompleteLimitedA0, limitedPlayConfig, limitedSeed } from '../../../../src/ui/desk/data/limited-config.ts'
import { createLimitedPlaytestSession, limitedComparisonInput, limitedObservationInput } from '../../../../src/ui/desk/data/limited-playtest.ts'
import { candidateSetMatches, extractCandidatesFromA0 } from '../../../../src/ui/play-candidates.ts'
import { createWorkerPlayRunner } from '../../../../src/ui/play-runner.ts'
import type { WorkerLike } from '../../../../src/ui/play-runner.ts'
import type { WorkerResponse } from '../../../../src/ui/play-worker.ts'
import { evidenceBuild, EvidenceError, exportPlaytestEvidence, limitedEvidenceConfiguration, limitedReplayInputFor, parseEvidence } from '../../../../src/ui/playtest-evidence.ts'
import type { TimelineRun } from '../../../../src/ui/timeline-source.ts'

const V5 = 'LIMITED_PLAYTEST_V5', V2 = 'LIMITED_PLAYTEST'
const initialWorld = createMultiHouseDemandWorld(0)
const intervention = { firstPersonId: 'person-exp-04', secondPersonId: 'person-exp-05', signedDelta: -20, durationYears: 1 }

/** 照合境界の検査専用 DTO。実歴史の結果ではない。 */
function fixture(configuration: typeof V5 | typeof V2) {
  const input = limitedComparisonInput(1251, intervention, configuration)
  const modifier = playModifier(input, [input.firstPersonId, input.secondPersonId])
  const a0: TimelineRun = {
    initialWorld, playLedger: [], playModifierIds: [],
    inputs: { ...limitedPlayConfig(configuration), seed: input.seed, scenarioId: 'fixture', rulesetVersion: EXPERIMENTAL_TUNING.rulesetVersion, rngVersion, evaluatedRuleIds: [] },
    result: {
      seed: input.seed, branchId: 'A0-play', rngVersion, status: 'COMPLETED', startYear: 1250,
      transitions: 100, snapshots: Array.from({ length: 101 }, (_, i) => ({ ...initialWorld, year: 1250 + i, pairTrustThroughYear: 1249 + i })),
      eventLog: [], decisionTraces: [], halt: null, goal: null, technicalGoal: null,
      coverage: { implementedRuleIds: [], todoRuleIds: [], executedRuleIds: [], injectedTodoRuleIds: [] },
      autonomousHistory: { status: 'NOT_ESTABLISHED', blockers: [] },
    },
  }
  const a1: TimelineRun = { ...a0, playLedger: [modifier], playModifierIds: [modifier.modifierId], result: { ...a0.result, branchId: 'A1-play' } }
  const view: PlayView = { input, mode: input.mode, modifier, a0, a1 }
  const request = limitedObservationInput(1251, configuration)
  const slice = sliceA0Observation(a0, request.year, request.mode, 'COMPUTED', configuration)!
  return { input, modifier, a0, a1, view, request, slice }
}
const v5 = fixture(V5), v2 = fixture(V2)

afterEach(cleanup)

describe('v5 実験入口の構成 identity', () => {
  it('SIM の v5 drift-0 MOTIVATION 完全構成を使い、既存 v2 限定試遊の identity/digest/seed は変えない', () => {
    expect(limitedPlayConfig(V5)).toEqual({
      configId: 'experimental-multi-house-v5-dec197-lineage-continuity-drift-0',
      configDigest: multiHouseLineageRunConfigDigest(0, 'MOTIVATION'),
      configIdentity: JSON.stringify(multiHouseLineageRunConfigIdentity(0, 'MOTIVATION')),
    })
    expect(limitedPlayConfig(V5).configDigest).toBe('0eccfe24aea8af2c')
    expect(limitedPlayConfig().configDigest).toBe('844299b001142fee')
    expect(limitedPlayConfig(V2)).toBe(limitedPlayConfig())
    expect([limitedSeed(V5), limitedSeed(V2)]).toEqual([20260102, 20260303])
    expect(limitedObservationInput(1250)).toEqual({ mode: 'MULTI_HOUSE_EXPERIMENTAL', configuration: V2, seed: 20260303, year: 1250 })
    expect(playConfigId('MULTI_HOUSE_EXPERIMENTAL', V5)).toBe(limitedPlayConfig(V5).configId)
    expect(playConfigDigest('MULTI_HOUSE_EXPERIMENTAL', V5)).toBe('0eccfe24aea8af2c')
    // 通常入口の既定構成は不変。
    expect(playConfigDigest('MULTI_HOUSE_EXPERIMENTAL')).toBe('5090c8485f4b8570')
  })

  it('年初の信頼基礎値の観測器を共有できる根拠：v5 は v2 drift-0 と同じ開始世界と B-009 校正', () => {
    const lineage: Readonly<Record<string, unknown>> = multiHouseLineageRunConfigIdentity(0, 'MOTIVATION'), demand = multiHouseDemandRunConfigIdentity(0)
    expect(lineage.world).toEqual(demand.world)
    expect(lineage.b009).toEqual(demand.b009)
    expect(lineage.nextgenContract).not.toEqual(demand.nextgenContract)
  })

  it('構成と seed の組を混ぜない（v5 に v2 seed、v2 に v5 seed、未知構成を拒否）', () => {
    const cache = new SingleA0Cache()
    expect(runPlayObservation({ ...v5.request, seed: 20260303 }, cache)).toMatchObject({ code: 'INVALID_CONFIGURATION' })
    expect(runPlayObservation({ ...v2.request, seed: 20260102 }, cache)).toMatchObject({ code: 'INVALID_CONFIGURATION' })
    expect(runPlayObservation({ ...v5.request, configuration: 'LIMITED_PLAYTEST_V9' as typeof V5 }, cache)).toMatchObject({ code: 'INVALID_CONFIGURATION' })
    expect(runPlayComparison({ ...v5.input, seed: 20260303 })).toMatchObject({ code: 'INVALID_CONFIGURATION' })
    expect(runPlayComparison({ ...v5.input, second: { ...intervention, firstPersonId: 'person-exp-01' } })).toMatchObject({ code: 'UNSUPPORTED_FOLLOWUP' })
    expect(cache.get('x')).toBeUndefined()
  })
})

describe('v5 と v2 の DTO・候補・来歴の相互拒否', () => {
  it('観測と候補は要求した構成の完全 identity でだけ一致する', () => {
    expect(matchesObservation(v5.request, v5.slice)).toBe(true)
    expect(matchesObservation(v2.request, v2.slice)).toBe(true)
    expect(matchesObservation(v5.request, v2.slice)).toBe(false)
    expect(matchesObservation(v2.request, v5.slice)).toBe(false)
    // seed を書き換えても、別構成の identity は通らない。
    expect(matchesObservation(v5.request, { ...v2.slice, seed: v5.request.seed, configuration: V5 })).toBe(false)
    expect(matchesObservation(v5.request, { ...v5.slice, configIdentity: limitedPlayConfig(V2).configIdentity })).toBe(false)
    expect(isCompleteLimitedA0(v5.a0, V5)).toBe(true)
    expect(isCompleteLimitedA0(v5.a0)).toBe(false)
    expect(isCompleteLimitedA0(v2.a0, V5)).toBe(false)
    expect(sliceA0Observation(v2.a0, 1251, 'MULTI_HOUSE_EXPERIMENTAL', 'COMPUTED', V5)).toBeUndefined()
    expect(extractCandidatesFromA0(v5.a0, 'MULTI_HOUSE_EXPERIMENTAL', V2)).toBeUndefined()
    expect(candidateSetMatches(v5.slice.candidates, 20260102, 'MULTI_HOUSE_EXPERIMENTAL', V5)).toBe(true)
    expect(candidateSetMatches(v5.slice.candidates, 20260102, 'MULTI_HOUSE_EXPERIMENTAL', V2)).toBe(false)
    expect(candidateSetMatches(v2.slice.candidates, 20260303, 'MULTI_HOUSE_EXPERIMENTAL', V5)).toBe(false)
  })

  it('比較は構成・台帳・枝・年で照合し、v5 の参照は v2 の同年参照と別来歴になる', () => {
    expect(matchesPlayRequest(v5.input, v5.view)).toBe(true)
    expect(matchesPlayRequest(v2.input, v2.view)).toBe(true)
    expect(matchesPlayRequest(v5.input, v2.view)).toBe(false)
    expect(matchesPlayRequest({ ...v2.input, configuration: V5 }, v2.view)).toBe(false)
    expect(historyFromPlayView({ ...v5.view, a1: { ...v5.a1, inputs: v2.a1.inputs } })).toBeUndefined()
    expect(historyFromPlayView({ ...v5.view, a1: { ...v5.a1, playLedger: [] } })).toBeUndefined()
    expect(historyFromPlayView({ ...v5.view, a1: { ...v5.a1, result: { ...v5.a1.result, branchId: 'A0-play' } } })).toBeUndefined()
    const ref5 = historyFromPlayView(v5.view)!.at('A1', 1251)!.ref
    const ref2 = historyFromPlayView(v2.view)!.at('A1', 1251)!.ref
    expect(sameHistoryYearRef(ref5, structuredClone(ref5))).toBe(true)
    expect(sameHistoryYearRef(ref5, { ...ref5, origin: { ...ref5.origin, configuration: ref2.origin.configuration } })).toBe(false)
    expect(sameHistoryYearRef(historyFromObservation(v5.slice).at(1251).ref, historyFromObservation(v2.slice).at(1251).ref)).toBe(false)
  })

  it('v5 の Worker 応答に v2 の観測・比較が返っても採用しない（要求ごとの照合）', async () => {
    let last: { onmessage: ((e: MessageEvent<WorkerResponse>) => void) | null } | undefined
    const reply = (data: WorkerResponse) => last?.onmessage?.(new MessageEvent('message', { data }))
    const runner = createWorkerPlayRunner({ createWorker: () => {
      const worker: WorkerLike = { onmessage: null, onerror: null, onmessageerror: null, postMessage: () => {}, terminate: () => {} }
      last = worker
      return worker
    } })
    const observing = runner.observe(v5.request)
    reply({ ok: true, observation: v2.slice, computeMs: 1 })
    expect(await observing.promise).toMatchObject({ kind: 'FAILED', code: 'HISTORY_MISMATCH' })
    const observed = runner.observe(v5.request)
    reply({ ok: true, observation: v5.slice, computeMs: 1 })
    expect(await observed.promise).toMatchObject({ kind: 'DONE', result: { ok: true } })
    const comparing = runner(v5.input)
    reply({ ok: true, view: v2.view, computeMs: 1, viewMs: 1 })
    expect(await comparing.promise).toMatchObject({ kind: 'FAILED', code: 'HISTORY_MISMATCH' })
    runner.reset()
  })

  it('入口ごとのセッションは自分の構成の要求だけを作る', () => {
    const session = createLimitedPlaytestSession(V5)
    expect(session.playConfiguration).toBe(V5)
    expect(session.seed).toBe(20260102)
    expect(session.configuration).toBe(limitedPlayConfig(V5))
    expect(session.observationInput(1251)).toEqual(v5.request)
    expect(createLimitedPlaytestSession().playConfiguration).toBe(V2)
    session.reset()
  })
})

describe('v5 の試遊証跡（schemaVersion 1 のまま構成を区別）', () => {
  const build = evidenceBuild('local')
  const requestId = 1
  const observed = () => exportPlaytestEvidence({ kind: 'OBSERVATION', input: v5.request, build, requestId,
    selected: historyFromObservation(v5.slice).at(1251).ref, outcome: { kind: 'DONE', requestId, result: v5.slice } })

  it('v5 の構成 ID・digest・identity SHA-256 と固定 seed を記録し、v2 とは異なる', async () => {
    const evidence = await observed()
    expect(evidence.schemaVersion).toBe(1)
    expect(evidence.seed).toBe(20260102)
    expect(evidence.config).toEqual(await limitedEvidenceConfiguration(V5))
    expect(evidence.config).toMatchObject({ configuration: V5, configDigest: '0eccfe24aea8af2c' })
    expect(evidence.config.identitySha256).not.toBe((await limitedEvidenceConfiguration(V2)).identitySha256)
    expect(parseEvidence(JSON.stringify(evidence))).toEqual(evidence)
    expect(limitedReplayInputFor(V5)).toEqual({ mode: 'MULTI_HOUSE_EXPERIMENTAL', configuration: V5, seed: 20260102 })
  })

  it('構成と seed の組が違う証跡・未知構成を読み込み時に拒否する', async () => {
    const evidence = await observed()
    const code = (value: unknown) => { try { parseEvidence(JSON.stringify(value)); return 'OK' } catch (e) { return e instanceof EvidenceError ? e.code : 'OTHER' } }
    expect(code({ ...evidence, seed: 20260303 })).toBe('UNSUPPORTED_CONFIGURATION')
    expect(code({ ...evidence, config: { ...evidence.config, configuration: V2 } })).toBe('UNSUPPORTED_CONFIGURATION')
    expect(code({ ...evidence, config: { ...evidence.config, configuration: 'LIMITED_PLAYTEST_V9' } })).toBe('UNSUPPORTED_CONFIGURATION')
  })

  it('v2 入力で v5 の結果を、v5 入力で v2 の結果を証跡にしない', async () => {
    await expect(exportPlaytestEvidence({ kind: 'OBSERVATION', input: v2.request, build, requestId,
      selected: historyFromObservation(v5.slice).at(1251).ref, outcome: { kind: 'DONE', requestId, result: v5.slice } }))
      .rejects.toMatchObject({ code: 'OBSERVATION_MISMATCH' })
    await expect(exportPlaytestEvidence({ kind: 'COMPARISON', input: v5.input, build, requestId,
      selected: historyFromPlayView(v2.view)!.at('A1', 1251)!.ref, outcome: { kind: 'DONE', requestId, result: v2.view } }))
      .rejects.toMatchObject({ code: 'COMPARISON_MISMATCH' })
  })
})

describe('B-005 交渉資料の家系存続記録（DEC-197）', () => {
  // 実 Trace（seed 20260102・1251年 P4/P5）と同じ形の最小 fixture。値の正しさは SIM 側テストと実計算受入で確認する。
  const utility = (base: number, affiliation: number, house: boolean, dynasty: boolean) =>
    ({ baseUtility: base, marriageBonus: 6, preservesShortfallHouse: house, preservesShortfallDynasty: dynasty, affiliationBonus: affiliation, consents: true })
  const key = 'DEC190_CONTRACT_IDENTITY_1:["dynasty-cardon","PATERNAL_DEFAULT","house-vargas",null]'
  const trace: DecisionTrace = {
    traceId: 'trace:1251:p3:B-005:13', ruleId: 'B-005', year: 1251, phase: 3, status: 'ACCEPT', eventIds: [], modifierIds: [],
    ruleVersion: 'fixture', reasonCodes: ['CALIBRATION_ONLY'], actorRef: { kind: 'PERSON_PAIR', ids: ['person-exp-04', 'person-exp-05'] },
    candidates: [{ candidateId: 'b005', eligible: true, reasonCodes: [], inputs: {
      selectedContractKey: key, partnerHouseInterests: [4, 4],
      continuityEvidence: { calibration: { status: 'CALIBRATION_ONLY', version: 'v', marriageBonus: 6, affiliationBonus: 12 }, consentThreshold: 15,
        parties: [
          { personId: 'person-exp-04', eligibility: 'ELIGIBLE', house: { ownId: 'house-vargas', status: 'RECORDED_SHORTFALL' }, dynasty: { ownId: 'dynasty-vargas', status: 'UNKNOWN' } },
          { personId: 'person-exp-05', eligibility: 'NOT_ADULT', house: null, dynasty: null },
        ] },
      continuityUtilities: [{ key, utility: [utility(37, 12, true, false), utility(39, 12, false, true)] }],
      contractOptions: [{ key, dynastyId: 'dynasty-cardon', firstConsentScore: 55, secondConsentScore: 57, mutuallyAccepted: true,
        childHouse: { basis: 'PATERNAL_DEFAULT', houseId: 'house-vargas' } }],
    } }],
  }
  const names: Record<string, string> = { 'person-exp-04': '甲', 'person-exp-05': '乙', 'house-vargas': 'ヴァルガス家', 'dynasty-cardon': 'カルドン朝', 'dynasty-vargas': 'ヴァルガス朝' }

  it('家門と法的王朝・不足と不明・対象外・子の家門条項・加点内訳を記録値だけで区別する', () => {
    render(<RecordedNegotiation trace={trace} nameOf={id => names[id]!} dynastyOf={id => names[id]} houseOf={id => names[id]} />)
    const evidence = screen.getByTestId('continuity-evidence').textContent
    expect(evidence).toContain('家門と法的王朝は別々に判定')
    expect(evidence).toContain('試験値（CALIBRATION_ONLY）')
    expect(evidence).toContain('同意の基準値 15')
    expect(evidence).toContain('甲：家門（ヴァルガス家）：記録上の不足（この家門に属する存命の直系子孫が確認できない）')
    expect(evidence).toContain('法的王朝（ヴァルガス朝）：記録からは不明（不足とは扱わない）')
    expect(evidence).toContain('乙：成年前のため対象外')
    const option = screen.getByText(/案1/).textContent
    expect(option).toContain('王朝条項：カルドン朝')
    expect(option).toContain('子の家門：ヴァルガス家・父方原則')
    expect(option).toContain('記録上の選択案')
    expect(screen.getByTestId('continuity-utility').textContent).toBe(
      '内訳：甲 基礎 37＋婚姻による存続 6＋所属の継続 12（不足の家門を子が継ぐ）・同意／乙 基礎 39＋婚姻による存続 6＋所属の継続 12（不足の王朝を子が継ぐ）・同意。')
  })

  it('別所属の存命の直系子孫がいても、その軸は「同じ所属の存命子孫が確認できない」と表示し、存命の直系がいないとは言わない', () => {
    // SIM の実判定（DEC-197）：存命の直系子孫が別の家門に属する場合、家門の軸だけが不足になる。
    const world = createExperimentalWorld()
    const subject = world.persons.find(p => p.personId === 'person-exp-05')!
    const otherHouse = world.houses.find(h => h.houseId !== subject.houseId)!
    const child: Person = { ...subject, personId: 'recorded-child', name: '記録済み子孫', birthYear: 1248, alive: true,
      houseId: otherHouse.houseId, motherId: subject.personId }
    delete (child as { fatherId?: string }).fatherId
    delete (child as { deathYear?: number }).deathYear
    const party = lineageContinuity({ ...world, persons: [...world.persons, child] }, subject)
    expect(party).toMatchObject({ eligibility: 'ELIGIBLE', house: { status: 'RECORDED_SHORTFALL' }, dynasty: { status: 'SATISFIED' } })
    expect('records' in party && party.records).toEqual([expect.objectContaining({ personId: 'recorded-child', life: 'LIVING', verifiedPath: true })])
    const inputs = { ...trace.candidates[0]!.inputs, continuityEvidence: { consentThreshold: 15, parties: [JSON.parse(JSON.stringify(party)) as JsonValue] } }
    const label = (kind: 'house' | 'dynasty', id: string) => (kind === 'house' ? world.houses.find(h => h.houseId === id)?.name : world.legal.dynasties.find(d => d.dynastyId === id)?.name)
    render(<RecordedNegotiation trace={{ ...trace, candidates: [{ ...trace.candidates[0]!, inputs }] }} nameOf={id => id === subject.personId ? '乙' : id}
      houseOf={id => label('house', id)} dynastyOf={id => label('dynasty', id)} />)
    const evidence = screen.getByTestId('continuity-evidence').textContent
    expect(evidence).toContain('家門（')
    expect(evidence).toContain('記録上の不足（この家門に属する存命の直系子孫が確認できない）')
    expect(evidence).toContain('記録上、この法的王朝に属する存命の直系子孫がいる')
    expect(evidence).not.toMatch(/存命の直系が記録にない|存命の直系子孫がいない/)
  })

  it('合意理由は、相互同意した案が複数あっても「唯一の案」とは言わず、選択の基準（低い方の同意値が最大）を示す', () => {
    // SIM（nextgen-contract）の選択：相互同意案のうち min(両者の同意値) が最大の案が一つに定まれば ACCEPT。
    const sentence = reasonSentence(['BOTH_PARTIES_ACCEPT_UNIQUE_CONTRACT'])
    expect(sentence).not.toContain('唯一')
    expect(sentence).toContain('同意値の低い方が最も高い案が一つに定まり')
  })

  it('家系存続の記録がない旧構成の Trace には何も補わない', () => {
    const inputs = { ...trace.candidates[0]!.inputs }
    delete inputs.continuityEvidence
    delete inputs.continuityUtilities
    render(<RecordedNegotiation trace={{ ...trace, candidates: [{ ...trace.candidates[0]!, inputs }] }} nameOf={id => names[id]!} dynastyOf={id => names[id]} />)
    expect(screen.queryByTestId('continuity-evidence')).toBeNull()
    expect(screen.queryByTestId('continuity-utility')).toBeNull()
    expect(screen.getByText(/案1/).textContent).toContain('子の家門：名称未確認・父方原則')
  })
})
