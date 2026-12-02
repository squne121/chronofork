import { useMemo, useState } from 'react'
import { reasonSentence } from '../../observation/reason-labels.ts'
import type { DecisionTrace } from '../../../simulation/contracts/index.ts'
import type { HistoryYear } from '../data/history.ts'

/** 当年の判断と、同じ枝の年初に読める基礎値を別々に表示する。 */
export function RelationshipBasis({ history, left, right }: Readonly<{ history: HistoryYear; left: string; right: string }>) {
  const result = useMemo(() => history.relationship(left, right), [history, left, right])
  return <p data-testid="relationship-basis">年初の信頼基礎値（当年の介入・判断とは別）：{result.kind !== 'YEAR_START_BASE'
    ? 'この参照では取得できません'
    : result.observation.status === 'UNKNOWN' ? '未確定（UNKNOWN）。値ゼロとは扱いません。'
    : `${result.observation.value}（${result.observation.throughYear}年までの基礎値・${result.observation.status === 'RECORDED' ? '記録済み（RECORDED）' : '過去の記録・初期値から導出（DERIVED）'}）`}</p>
}

export function pairJudgments(history: HistoryYear, left: string, right: string) {
  return history.records.kind === 'COMMITTED' ? history.records.traces.filter(trace =>
    (trace.ruleId === 'B-004' || trace.ruleId === 'B-005') && trace.actorRef.kind === 'PERSON_PAIR' &&
    trace.actorRef.ids.includes(left) && trace.actorRef.ids.includes(right)) : []
}

export function PersonRelationship({ history, personId, nameOf, onTrace }: Readonly<{
  history: HistoryYear; personId: string; nameOf: (id: string) => string; onTrace: (trace: DecisionTrace) => void
}>) {
  const [right, setRight] = useState('')
  if (history.start.kind !== 'CONFIRMED') return null
  const others = history.start.world.persons.filter(p => p.personId !== personId)
  const selected = others.some(p => p.personId === right)
  const judgments = selected ? pairJudgments(history, personId, right) : []
  return <section aria-label="人物間の信頼と判断">
    <label>この年の信頼を調べる相手 <select value={selected ? right : ''} onChange={e => setRight(e.target.value)}>
      <option value="">選択してください</option>
      {others.map(p => <option key={p.personId} value={p.personId}>{nameOf(p.personId)}{p.alive ? '' : '（年初に死亡済み）'}</option>)}
    </select></label>
    {selected && <>
      <RelationshipBasis history={history} left={personId} right={right} />
      <h5>選んだ2人についての当年の実判断</h5>
      {judgments.length === 0 ? <p>取得範囲に婚姻候補・交渉の判断記録はありません。</p> : <ul>{judgments.map(trace => <li key={trace.traceId}>
        <button type="button" onClick={() => onTrace(trace)}>{reasonSentence(trace.reasonCodes)}（{trace.eventIds.length === 0 ? '関連Eventなし' : '関連Eventあり'}）</button>
        <RecordedTrust trace={trace} />
      </li>)}</ul>}
    </>}
  </section>
}

export function RecordedTrust({ trace }: Readonly<{ trace: DecisionTrace }>) {
  if (trace.ruleId !== 'B-004') return null
  return trace.candidates.map(candidate => {
    const value = candidate.inputs?.effectiveTrust
    if (typeof value !== 'number') return null
    const weight = candidate.inputs?.trustWeight
    return <p key={candidate.candidateId} data-testid="recorded-effective-trust">当年の婚姻候補審査で使った実効信頼：{value}
      （{trace.modifierIds.length ? '介入の補正を反映' : '適用された介入なし'}）。
      {typeof weight === 'number' && `信頼の重み ${weight}。`}
      {typeof candidate.score === 'number' && `比較に使った得点 ${candidate.score}。`}
      {typeof candidate.threshold === 'number' && `採用の閾値 ${candidate.threshold}。`}</p>
  })
}

type Obj = Record<string, unknown>
const isObj = (value: unknown): value is Obj => value !== null && typeof value === 'object' && !Array.isArray(value)
const num = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)

/** DEC-197 の記録値の表示語。SIM の状態名をそのまま区別し、不足と不明を混ぜない。
 * 判定は軸（家門・法的王朝）ごとに「本人と同じ所属を持つ存命の直系子孫」の有無であり、別所属の存命子孫は数えない。 */
const continuityStatus = (status: string, label: string): string => ({
  SATISFIED: `記録上、この${label}に属する存命の直系子孫がいる`,
  RECORDED_SHORTFALL: `記録上の不足（この${label}に属する存命の直系子孫が確認できない）`,
  UNKNOWN: '記録からは不明（不足とは扱わない）',
} as Readonly<Record<string, string>>)[status] ?? status
const eligibilityText: Readonly<Record<string, string>> = {
  NOT_LIVING: '存命でないため対象外', NOT_ADULT: '成年前のため対象外',
  ACTIVE_MARRIAGE: '既婚のため対象外', NO_ACTIVE_HEREDITARY_TITLE: '世襲の称号を保持していないため対象外',
}
const childHouseBasis: Readonly<Record<string, string>> = {
  PATERNAL_DEFAULT: '父方原則', MATERNAL_CONTRACT_CLAUSE: '母方家門条項',
}

function ContinuityParties({ evidence, nameOf, houseOf, dynastyOf }: Readonly<{ evidence: Obj; nameOf: (id: string) => string
  houseOf: (id: string) => string | undefined; dynastyOf: (id: string) => string | undefined }>) {
  const parties = Array.isArray(evidence.parties) ? evidence.parties.filter(isObj) : []
  const calibration = isObj(evidence.calibration) ? evidence.calibration : undefined
  const axis = (label: string, basis: unknown, nameOfId: (id: string) => string | undefined) => {
    if (!isObj(basis)) return null
    const own = typeof basis.ownId === 'string' ? nameOfId(basis.ownId) ?? '名称未確認' : '所属が記録にない'
    return <>{label}（{own}）：{typeof basis.status === 'string' ? continuityStatus(basis.status, label) : '記録なし'}。</>
  }
  return <section aria-label="家系存続の記録" data-testid="continuity-evidence">
    <p>家系存続の記録（家門と法的王朝は別々に判定。法的な後継資格や断絶の判定ではありません）
      {calibration?.status === 'CALIBRATION_ONLY' && '。加点は試験値（CALIBRATION_ONLY）'}
      {num(evidence.consentThreshold) && `。同意の基準値 ${evidence.consentThreshold}`}。</p>
    <ul>{parties.map((party, i) => <li key={typeof party.personId === 'string' ? party.personId : i}>
      {typeof party.personId === 'string' ? nameOf(party.personId) : '人物不明'}：
      {party.eligibility !== 'ELIGIBLE' ? `${typeof party.eligibility === 'string' ? eligibilityText[party.eligibility] ?? party.eligibility : '判定記録なし'}。`
        : <>{axis('家門', party.house, houseOf)}{axis('法的王朝', party.dynasty, dynastyOf)}</>}
    </li>)}</ul>
  </section>
}

function utilityText(utility: unknown): string | undefined {
  if (!isObj(utility) || !num(utility.baseUtility) || !num(utility.marriageBonus) || !num(utility.affiliationBonus)) return undefined
  const kept = [utility.preservesShortfallHouse === true && '家門', utility.preservesShortfallDynasty === true && '王朝'].filter(Boolean).join('・')
  return `基礎 ${utility.baseUtility}＋婚姻による存続 ${utility.marriageBonus}＋所属の継続 ${utility.affiliationBonus}${kept ? `（不足の${kept}を子が継ぐ）` : ''}`
    + `${utility.consents === true ? '・同意' : utility.consents === false ? '・不同意' : ''}`
}

export function RecordedNegotiation({ trace, nameOf, dynastyOf, houseOf = () => undefined }: Readonly<{ trace: DecisionTrace; nameOf: (id:string) => string
  dynastyOf: (id:string) => string | undefined; houseOf?: (id:string) => string | undefined }>) {
  if (trace.ruleId !== 'B-005' || trace.actorRef.kind !== 'PERSON_PAIR') return null
  const [left, right] = trace.actorRef.ids.map(nameOf)
  return trace.candidates.map(candidate => {
    const { sourceB004Score, contractOptions, selectedContractKey, partnerHouseInterests, continuityEvidence, continuityUtilities } = candidate.inputs ?? {}
    const options = Array.isArray(contractOptions) ? contractOptions.flatMap(option => {
      if (option === null || typeof option !== 'object' || Array.isArray(option) || !('key' in option) ||
        typeof option.firstConsentScore !== 'number' || typeof option.secondConsentScore !== 'number') return []
      return [option]
    }) : []
    const utilities = Array.isArray(continuityUtilities) ? continuityUtilities.filter(isObj) : []
    const utilityOf = (key: unknown) => {
      const found = utilities.find(u => u.key === key)
      return Array.isArray(found?.utility) ? found.utility : undefined
    }
    return <div key={candidate.candidateId}>
      {typeof sourceB004Score === 'number' && <p>交渉が参照した婚姻候補審査の得点：{sourceB004Score}。</p>}
      {Array.isArray(partnerHouseInterests) && typeof partnerHouseInterests[0] === 'number' && typeof partnerHouseInterests[1] === 'number' &&
        <p>候補比較に記録された家門の利害値：{left} {partnerHouseInterests[0]}／{right} {partnerHouseInterests[1]}。</p>}
      {isObj(continuityEvidence) && <ContinuityParties evidence={continuityEvidence} nameOf={nameOf} houseOf={houseOf} dynastyOf={dynastyOf} />}
      {options.length > 0 && <details><summary>記録された契約案と両者の同意値（{options.length}件）</summary>
        <ol>{options.map((option, i) => {
          const childHouse = 'childHouse' in option && isObj(option.childHouse) ? option.childHouse : undefined
          const utility = utilityOf(option.key)
          const [first, second] = [utilityText(utility?.[0]), utilityText(utility?.[1])]
          return <li key={i}>案{i + 1}{typeof option.dynastyId === 'string' ? `（王朝条項：${dynastyOf(option.dynastyId) ?? '名称未確認'}）`
            : option.dynastyId === null ? '（王朝の指定なし）' : ''}
            {childHouse && typeof childHouse.houseId === 'string' && `（子の家門：${houseOf(childHouse.houseId) ?? '名称未確認'}・${typeof childHouse.basis === 'string' ? childHouseBasis[childHouse.basis] ?? childHouse.basis : '根拠未記録'}）`}
            ：{left} {String(option.firstConsentScore)}／{right} {String(option.secondConsentScore)}。
            {option.mutuallyAccepted === true ? '相互同意あり。' : option.mutuallyAccepted === false ? '相互同意なし。' : ''}
            {typeof selectedContractKey === 'string' && option.key === selectedContractKey && '記録上の選択案。'}
            {(first || second) && <span data-testid="continuity-utility">内訳：{left} {first ?? '記録なし'}／{right} {second ?? '記録なし'}。</span>}</li>
        })}</ol>
      </details>}
    </div>
  })
}
