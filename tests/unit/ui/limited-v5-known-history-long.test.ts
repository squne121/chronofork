// Issue #211: v5 実験入口の既知実履歴の回帰（100年・実計算）。通常の quick-check には入れないオプトイン:
//   CHRONOFORK_LONG_V5=1 NODE_OPTIONS=--max-old-space-size=6144 npx vitest run tests/unit/ui/limited-v5-known-history-long.test.ts
// 期待値は #209 の実証跡（seed 20260102）と同じ実計算から測った校正ケース。ゲームの答え・攻略として画面に出さない。
// 婚姻・出生・勝利を強制しない。介入の差が仮説と違えば、測定値に合わせて記録する（CALIBRATION_ONLY）。
import { isDeepStrictEqual } from 'node:util'
import { describe, expect, it } from 'vitest'
import { SingleA0Cache } from '../../../src/ui/a0-cache.ts'
import { runPlayComparison, runPlayObservation } from '../../../src/ui/branch-play-source.ts'
import type { PlayComparison } from '../../../src/ui/branch-play-source.ts'
import { historyFromObservation, historyFromPlayView, matchesObservation, matchesPlayRequest } from '../../../src/ui/desk/data/history.ts'
import { limitedComparisonInput, limitedObservationInput } from '../../../src/ui/desk/data/limited-playtest.ts'
import { toDisplayView } from '../../../src/ui/play-view.ts'
import type { TimelineRun } from '../../../src/ui/timeline-source.ts'

const longTest = process.env.CHRONOFORK_LONG_V5 === '1' ? describe : describe.skip
const V5 = 'LIMITED_PLAYTEST_V5'
const P4 = 'person-exp-04', P5 = 'person-exp-05'
const pairOf = (ids: readonly string[]) => ids.length === 2 && ids.includes(P4) && ids.includes(P5)
const cache = new SingleA0Cache()

function observe(year: number) {
  const input = limitedObservationInput(year, V5)
  const result = runPlayObservation(input, cache)
  if (!result.ok) throw new Error(result.code)
  expect(matchesObservation(input, result.observation)).toBe(true)
  return result.observation
}
function compare(signedDelta: number): PlayComparison {
  const input = limitedComparisonInput(1251, { firstPersonId: P4, secondPersonId: P5, signedDelta, durationYears: 1 }, V5)
  const result = runPlayComparison(input, undefined, { cache })
  if (!result.ok) throw new Error(result.code)
  const view = toDisplayView(result.comparison)
  expect(matchesPlayRequest(input, view)).toBe(true)
  expect(historyFromPlayView(view)?.at('A1', 1251)?.ref.origin.modifierIds).toEqual([result.comparison.modifier.modifierId])
  return result.comparison
}
const pairTraces = (run: TimelineRun, year: number) => run.result.decisionTraces.filter(t => t.year === year &&
  ['B-004', 'B-005', 'A-LEG-01'].includes(t.ruleId) && t.actorRef.kind === 'PERSON_PAIR' && pairOf(t.actorRef.ids)).map(t => `${t.ruleId}:${t.status}`)
const marriages = (run: TimelineRun) => run.result.snapshots.at(-1)!.legal.marriages.filter(m => pairOf(m.personIds)).map(m => m.registeredYear)
const children = (run: TimelineRun) => run.result.snapshots.at(-1)!.persons.filter(p => p.fatherId === P4 && p.motherId === P5)
  .map(p => [p.birthYear, p.houseId, p.legalDynasty.status === 'DETERMINED' ? p.legalDynasty.dynastyId : p.legalDynasty.status])
const holder = (run: TimelineRun, year: number, titleId: string) => run.result.snapshots[year - 1250]!.titles.find(t => t.titleId === titleId)!.holder
const firstDifference = (c: PlayComparison) => {
  const i = c.a1.result.snapshots.findIndex((w, index) => !isDeepStrictEqual(w, c.a0.result.snapshots[index]))
  return i < 0 ? null : 1250 + i
}

longTest('v5 実験入口・seed 20260102 の既知実履歴（UI の実データ経路）', () => {
  it('A0：1251年の婚姻合意と登録、1252年の出生・法的王朝、1272/1290年の称号移転が出典に辿れる', () => {
    const y1251 = observe(1251)
    expect(y1251.a0Source).toBe('COMPUTED')
    expect(y1251.configDigest).toBe('0eccfe24aea8af2c')
    expect(y1251.goal).toBeNull()
    const h1251 = historyFromObservation(y1251).at(1251)
    const negotiation = h1251.trace('trace:1251:p3:B-005:13', 'B-005')
    expect(negotiation.kind).toBe('RECORDED')
    const b005 = negotiation.kind === 'RECORDED' ? negotiation.record : undefined
    expect(b005?.status).toBe('ACCEPT')
    expect(b005?.candidates[0]?.inputs?.continuityEvidence).toBeTypeOf('object')
    expect(b005?.candidates[0]?.inputs?.continuityUtilities).toBeInstanceOf(Array)
    const registered = y1251.events.find(e => e.eventType === 'MARRIAGE_REGISTER' && e.involvedRefs.some(r => r.kind === 'PERSON_PAIR' && pairOf(r.ids)))
    expect(registered?.sourceTraceIds).toHaveLength(1)
    const legal = h1251.trace(registered!.sourceTraceIds[0]!, 'A-LEG-01')
    expect(legal.kind === 'RECORDED' && legal.record.status).toBe('ACCEPT')
    // 技術上の登録枠による保留は別の Trace として残り、法的拒否と混ぜない。
    expect(y1251.traces.filter(t => t.reasonCodes.includes('SUPPORTING_REGISTRATION_BUDGET_EXCEEDED')).length).toBe(3)

    const y1252 = observe(1252)
    expect(y1252.a0Source).toBe('REUSED')
    const birth = y1252.events.find(e => e.eventType === 'PERSON_BIRTH' && e.stateChanges.some(c =>
      typeof c.after === 'object' && c.after !== null && 'fatherId' in c.after && c.after.fatherId === P4 && 'motherId' in c.after && c.after.motherId === P5))
    expect(birth).toBeDefined()
    const childId = birth!.involvedRefs.find(r => r.kind === 'PERSON')
    expect(childId?.kind).toBe('PERSON')
    const id = childId?.kind === 'PERSON' ? childId.id : ''
    expect(y1252.events.some(e => e.eventType === 'LEGAL_DYNASTY_SET' && e.involvedRefs.some(r => r.kind === 'PERSON' && r.id === id))).toBe(true)
    const child = observe(1253).world.persons.find(p => p.personId === id)
    expect([child?.houseId, child?.legalDynasty]).toEqual(['house-vargas', { status: 'DETERMINED', dynastyId: 'dynasty-cardon' }])

    for (const year of [1272, 1290]) {
      const transfer = observe(year).events.find(e => e.eventType === 'LEGAL_TITLE_TRANSFER' && e.involvedRefs.some(r => r.kind === 'PERSON' && r.id === id))
      expect(transfer?.sourceTraceIds[0]).toMatch(new RegExp(`^trace:${year}:p4:A-TIT-07:`))
    }
  })

  it('A1 −20：介入前は一致し、1251年の審査が不採用になり、婚姻・子・西の継承が実計算で変わる', () => {
    const c = compare(-20)
    expect(c.a0Source).toBe('REUSED')
    expect(isDeepStrictEqual(c.a0.result.snapshots[1], c.a1.result.snapshots[1])).toBe(true)
    expect(firstDifference(c)).toBe(1252)
    expect(pairTraces(c.a0, 1251)).toEqual(['B-004:ACCEPT', 'B-005:ACCEPT', 'A-LEG-01:ACCEPT'])
    expect(pairTraces(c.a1, 1251)).toEqual(['B-004:REJECT', 'B-005:DEFER'])
    expect(c.a1.result.decisionTraces.find(t => t.year === 1251 && t.ruleId === 'B-004' && t.actorRef.kind === 'PERSON_PAIR' && pairOf(t.actorRef.ids))
      ?.modifierIds).toEqual([c.modifier.modifierId])
    expect([marriages(c.a0), marriages(c.a1)]).toEqual([[1251], []])
    expect(children(c.a0)).toEqual([1252, 1254, 1260, 1268].map(year => [year, 'house-vargas', 'dynasty-cardon']))
    expect(children(c.a1)).toEqual([])
    expect([holder(c.a0, 1273, 'title-exp-west').status, holder(c.a1, 1273, 'title-exp-west').status]).toEqual(['HELD', 'UNDETERMINED'])
    // 技術 Goal は正式勝利ではなく、ここでは差を作らなかった（成功条件にしない）。
    expect([c.a0.result.technicalGoal?.status, c.a1.result.technicalGoal?.status]).toEqual(['ACHIEVED', 'ACHIEVED'])
  })

  it('弱い対照 +1：判断・婚姻・子・Event/Trace 件数は不変、記録される同意値だけが +1 になる', () => {
    const c = compare(1)
    expect(pairTraces(c.a1, 1251)).toEqual(pairTraces(c.a0, 1251))
    expect(marriages(c.a1)).toEqual(marriages(c.a0))
    expect(children(c.a1)).toEqual(children(c.a0))
    expect([c.a1.result.eventLog.length, c.a1.result.decisionTraces.length]).toEqual([c.a0.result.eventLog.length, c.a0.result.decisionTraces.length])
    expect(firstDifference(c)).toBe(1252)
    const agreement = (run: TimelineRun) => {
      const m = run.result.snapshots[2]!.legal.marriages.find(x => pairOf(x.personIds))
      const selection = (m?.contract as { selection?: { agreement?: { firstConsentScore?: number; secondConsentScore?: number } } } | undefined)?.selection
      return [selection?.agreement?.firstConsentScore, selection?.agreement?.secondConsentScore]
    }
    expect([agreement(c.a0), agreement(c.a1)]).toEqual([[55, 57], [56, 58]])
  })
})
