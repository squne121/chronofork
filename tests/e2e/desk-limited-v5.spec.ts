import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import type { WorkerRequest, WorkerResponse } from '../../src/ui/play-worker.ts'
import { parseEvidence } from '../../src/ui/playtest-evidence/schema.ts'

test.use({ locale: 'ja-JP' })

const V5_DIGEST = '0eccfe24aea8af2c'
type Probe = Window & { digests: string[]; requests: string[] }

/** Worker の実応答を変更せず、要求構成と応答の digest だけを記録する。 */
async function recordWorker(page: Page) {
  await page.addInitScript(() => {
    const probe = window as unknown as Probe
    probe.digests = []
    probe.requests = []
    const send = Worker.prototype.postMessage
    Worker.prototype.postMessage = function (this: Worker, request: WorkerRequest, transfer?: Transferable[] | StructuredSerializeOptions) {
      const body = 'observe' in request ? request.observe : 'input' in request ? request.input : request.candidates
      probe.requests.push(`${'observe' in request ? 'observe' : 'input' in request ? 'compare' : 'candidates'}:${body.configuration}:${body.seed}`)
      const receive = ({ data }: MessageEvent<WorkerResponse>) => {
        if ('kind' in data) return
        this.removeEventListener('message', receive)
        if (data.ok && 'observation' in data) probe.digests.push(data.observation.configDigest ?? 'none')
        if (data.ok && 'view' in data) probe.digests.push(...[data.view.a0, data.view.a1].map(run => run.inputs.configDigest ?? 'none'))
      }
      this.addEventListener('message', receive)
      if (Array.isArray(transfer)) send.call(this, request, { transfer })
      else send.call(this, request, transfer)
    }
  })
}

test('v5 は ?play=v5 の実験入口からだけ開き、退出・再訪でき、通常入口と v2 限定試遊は従来どおり', async ({ page }) => {
  await page.goto('./?play=v5')
  await expect(page.getByTestId('experimental-banner')).toContainText('限定試遊 v5 実験入口')
  await expect(page.getByTestId('obs-seed-input')).toHaveValue('20260102')
  await expect(page.getByTestId('obs-seed-input')).toHaveAttribute('readonly', '')
  await expect(page.getByTestId('limited-configuration')).toHaveText(
    `experimental-multi-house-v5-dec197-lineage-continuity-drift-0 / ${V5_DIGEST} / seed 20260102 / drift 0 / MOTIVATION`)
  await expect(page.getByTestId('legacy-workspace')).toHaveCount(0)
  await page.getByRole('button', { name: '限定試遊を最初からやり直す' }).click()
  await expect(page.getByTestId('obs-seed-input')).toHaveValue('20260102')
  await page.getByRole('button', { name: '限定試遊を退出して通常入口へ' }).click()
  await expect(page).not.toHaveURL(/play=/)
  await expect(page.getByTestId('obs-seed-input')).toHaveValue('20260101')
  await expect(page.getByTestId('legacy-workspace')).toHaveCount(1)
  await page.reload()
  await expect(page.getByTestId('obs-seed-input')).toHaveValue('20260101')
  await page.getByRole('button', { name: '限定試遊を開始', exact: true }).click()
  await expect(page.getByTestId('obs-seed-input')).toHaveValue('20260303')
  await expect(page.getByTestId('experimental-banner')).not.toContainText('v5')
  await page.goto('./?play=v5')
  await expect(page.getByTestId('obs-seed-input')).toHaveValue('20260102')
  await page.goto('./?play=other')
  await expect(page.getByTestId('obs-seed-input')).toHaveValue('20260101')
})

// 既知入力による受入（#209 の実証跡で確認済みの校正ケース）。独立探索とは別記録。製品UIの初期値・ヒントには使わない。
const [P4, P5] = ['person-exp-04', 'person-exp-05']
for (const width of [1280, 960]) {
  test(`v5 実Workerの縦断（観測→資料→介入→比較→証跡）・${width}px`, async ({ page }, testInfo) => {
    test.skip(process.env.CHRONOFORK_E2E_LIMITED !== '1', 'CHRONOFORK_E2E_LIMITED=1 で100年の実計算を行う')
    test.setTimeout(240_000)
    await page.setViewportSize({ width, height: 900 })
    page.setDefaultTimeout(15_000)
    await recordWorker(page)
    const errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    const get = (id: string) => page.getByTestId(id)
    const dialogs = page.getByRole('dialog')
    const stage = (year: number) => expect(get('obs-chronicle')).toHaveAttribute('data-year', String(year), { timeout: 60_000 })
    const shot = async (name: string) => {
      await page.evaluate(() => document.fonts.ready.then(() => undefined))
      const path = testInfo.outputPath(`${name}-${width}.png`)
      await page.screenshot({ path, animations: 'disabled' })
      await testInfo.attach(name, { path, contentType: 'image/png' })
      // CJK フォントのない環境でも読めるよう、同時点の表示テキストを併記する。
      await testInfo.attach(`${name}-text`, { body: await page.locator('body').innerText(), contentType: 'text/plain' })
    }
    const build = process.env.VITE_BUILD_SHA ? { kind: 'COMMIT', sha: process.env.VITE_BUILD_SHA } : { kind: 'LOCAL', reason: 'LOCAL' }
    const download = async (group: string, name: string) => {
      const panel = get('playtest-evidence').getByRole('group', { name: group })
      const waiting = page.waitForEvent('download')
      await panel.getByRole('button', { name: 'JSON を保存' }).click()
      const path = testInfo.outputPath(`${name}-${width}.json`)
      await (await waiting).saveAs(path)
      const evidence = parseEvidence(await readFile(path, 'utf8'))
      expect(evidence).toMatchObject({ build, seed: 20260102, config: { configuration: 'LIMITED_PLAYTEST_V5', configDigest: V5_DIGEST },
        player: { officialGoal: 'NOT_ESTABLISHED' } })
      return evidence
    }

    await page.goto('./?play=v5')
    await page.getByText('技術情報', { exact: true }).click()
    await get('obs-start').click()
    await stage(1250)
    await expect(get('obs-goal')).toBeVisible()
    await shot('v5-原史1250')
    await page.getByRole('button', { name: '翌年', exact: true }).click()
    await stage(1251)
    await expect(get('playtest-evidence').getByRole('group', { name: 'A0 原史観測' })).toContainText('1251年・主観測')
    const observed = await download('A0 原史観測', 'v5-a0-1251')
    expect(observed).toMatchObject({ kind: 'OBSERVATION', year: 1251, branch: 'A0' })

    // 資料調査：1251年の P4 と P5 の当年判断（候補審査と契約交渉）を開く。
    await get('obs-person').selectOption(P4)
    await page.getByRole('button', { name: '人物の資料を開く', exact: true }).click()
    const person = page.getByRole('dialog', { name: `人物 ${P4}`, exact: true })
    await person.getByLabel('この年の信頼を調べる相手').selectOption(P5)
    await expect(person.getByTestId('relationship-basis')).toBeVisible()
    await expect(person.getByTestId('recorded-effective-trust')).toContainText('実効信頼：33')
    const judgments = person.getByRole('listitem').filter({ has: page.getByRole('button') })
    await judgments.filter({ hasNot: get('recorded-effective-trust') }).getByRole('button').first().click()
    const negotiation = dialogs.filter({ has: page.getByRole('heading', { name: '婚姻契約の交渉', exact: true }) })
    await expect(negotiation.getByTestId('document-reference')).toHaveText('A0 / 1251年 / seed 20260102')
    const continuity = negotiation.getByTestId('continuity-evidence')
    await expect(continuity).toContainText('家門と法的王朝は別々に判定')
    await expect(continuity).toContainText('記録上の不足')
    await negotiation.getByText(/記録された契約案と両者の同意値/).click()
    await expect(negotiation.getByTestId('continuity-utility').first()).toContainText('婚姻による存続')
    await expect(negotiation).toContainText('記録上の選択案')
    await shot('v5-交渉の家系存続記録')
    await negotiation.getByRole('button', { name: 'この交渉が参照した婚姻候補の審査を開く' }).click()
    const candidate = dialogs.filter({ has: page.getByRole('heading', { name: '婚姻候補の審査', exact: true }) })
    await expect(candidate.getByTestId('recorded-effective-trust')).toContainText('比較に使った得点 33。採用の閾値 30。')
    await shot('v5-候補審査')

    // 本人入力の介入：既定値なし。年・人物ペアは資料から、補正量・期間は入力。
    await candidate.getByRole('button', { name: '1251年のこの2人の信頼を介入として検討する' }).click()
    const form = page.getByRole('dialog', { name: '介入', exact: true })
    await expect(form.getByTestId('branch-fork-year')).toHaveValue('1251')
    for (const id of ['branch-trust-delta', 'branch-duration']) await expect(form.getByTestId(id)).toHaveValue('')
    await form.getByTestId('branch-trust-delta').fill('-20')
    await form.getByTestId('branch-duration').fill('1')
    await form.getByTestId('branch-run').click()
    const compareButton = form.getByRole('button', { name: '同じ年の歴史を比較' })
    await expect(compareButton).toBeVisible({ timeout: 90_000 })
    await compareButton.click()
    const comparison = page.getByRole('dialog', { name: '歴史の比較', exact: true })
    await expect(comparison).toContainText('観測年 1251年')
    await expect(comparison.getByRole('region', { name: '年初の状態差' })).toContainText('実値に差なし')
    await expect(comparison.getByRole('region', { name: 'A1の記録' }).getByTestId('recorded-effective-trust')).toContainText('実効信頼：13')
    await expect(comparison.getByRole('region', { name: '記録差分' })).toContainText('婚姻')
    await shot('v5-比較1251')
    const pair = await download('A0/A1 比較（両枝を保存）', 'v5-a0-a1-1251')
    expect(pair).toMatchObject({ kind: 'COMPARISON', year: 1251, intervention: { firstPersonId: P4, secondPersonId: P5, signedDelta: -20, durationYears: 1 } })
    const year = comparison.getByLabel('比較する年')
    await year.fill('1252')
    await year.press('Enter')
    await expect(comparison.getByRole('region', { name: '年初の状態差' })).toContainText('実値に差あり')
    await shot('v5-比較1252')
    await year.fill('1273')
    await year.press('Enter')
    await shot('v5-比較1273')

    const probe = await page.evaluate(() => { const p = window as unknown as Probe; return { digests: p.digests, requests: p.requests } })
    expect(probe.digests.length).toBeGreaterThanOrEqual(4)
    expect(new Set(probe.digests)).toEqual(new Set([V5_DIGEST]))
    expect(probe.requests.every(r => r.endsWith(':LIMITED_PLAYTEST_V5:20260102'))).toBe(true)
    await testInfo.attach('Worker要求と応答digest', { body: JSON.stringify(probe, null, 2), contentType: 'application/json' })

    // 退出後は v5 の結果を通常入口・v2 に持ち越さない。
    await comparison.getByRole('button', { name: '元の調査へ戻る' }).click()
    await page.getByRole('button', { name: '限定試遊を退出して通常入口へ' }).click()
    await expect(page).not.toHaveURL(/play=/)
    await expect(dialogs).toHaveCount(0)
    await page.getByRole('button', { name: '限定試遊を開始', exact: true }).click()
    await expect(get('obs-seed-input')).toHaveValue('20260303')
    await expect(get('obs-intro')).toBeVisible()
    expect(errors).toEqual([])
  })
}
