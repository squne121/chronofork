// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import App from '../../../../src/ui/App.tsx'
import type { PlayOutcome } from '../../../../src/ui/play-runner.ts'
import type { WorkerRequest, WorkerResponse } from '../../../../src/ui/play-worker.ts'

const workers: PendingWorker[] = []
class PendingWorker {
  onmessage: ((event: MessageEvent<WorkerResponse>) => void) | null = null
  postMessage = vi.fn<(request: WorkerRequest) => void>()
  terminate = vi.fn()
  constructor() { workers.push(this) }
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  workers.length = 0
})

it('限定入口・再開始・退出で別 Worker を使い、旧世代の応答を表示しない', async () => {
  window.history.replaceState({}, '', '/')
  vi.stubGlobal('Worker', PendingWorker)
  const observeNormal = vi.fn()
  const resetNormal = vi.fn()
  const playRunner = Object.assign(() => ({ promise: new Promise<PlayOutcome>(() => {}), cancel: vi.fn() }),
    { observe: observeNormal, reset: resetNormal })
  render(<App playRunner={playRunner} />)
  const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
  click('限定試遊を開始')
  expect(resetNormal).toHaveBeenCalledTimes(1)
  expect(workers).toHaveLength(0)
  fireEvent.click(screen.getByTestId('obs-start'))
  const request = { observe: { mode: 'MULTI_HOUSE_EXPERIMENTAL', configuration: 'LIMITED_PLAYTEST', seed: 20260303, year: 1250 } }
  expect(workers[0]?.postMessage).toHaveBeenCalledWith(request)
  const late = workers[0]?.onmessage
  expect(late).toBeTypeOf('function')
  click('限定試遊を最初からやり直す')
  expect(workers[0]?.terminate).toHaveBeenCalledTimes(1)
  expect(screen.queryByTestId('obs-loading')).toBeNull()
  fireEvent.click(screen.getByTestId('obs-start'))
  expect(workers[1]?.postMessage).toHaveBeenCalledWith(request)
  await act(() => late?.(new MessageEvent('message', { data: { ok: false, code: 'OLD', message: '旧要求の応答', computeMs: 0 } })))
  expect(screen.queryByTestId('obs-error')).toBeNull()
  expect(screen.getByTestId('obs-loading')).toBeTruthy()
  click('限定試遊を退出して通常入口へ')
  expect(workers[1]?.terminate).toHaveBeenCalledTimes(1)
  expect(observeNormal).not.toHaveBeenCalled()
  expect(resetNormal).toHaveBeenCalledTimes(1)
  expect(screen.getByTestId('obs-seed-input')).toHaveProperty('value', '20260101')
  expect(screen.getByTestId('obs-intro')).toBeTruthy()
})

it('v5 は ?play=v5 からだけ開き、やり直しは v5 のまま、退出で URL の入口指定だけ外し、再訪できる', () => {
  vi.stubGlobal('Worker', PendingWorker)
  const v5Request = { observe: { mode: 'MULTI_HOUSE_EXPERIMENTAL', configuration: 'LIMITED_PLAYTEST_V5', seed: 20260102, year: 1250 } }
  const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
  window.history.replaceState({}, '', '/?play=v9')
  render(<App />)
  expect(screen.getByTestId('obs-seed-input')).toHaveProperty('value', '20260101')
  expect(screen.getByTestId('experimental-banner').textContent).not.toContain('v5')
  // v5 以外の play 値は通常入口。そこから v2 を開始して退出しても URL の指定は変えない。
  click('限定試遊を開始')
  click('限定試遊を退出して通常入口へ')
  expect(window.location.search).toBe('?play=v9')
  cleanup()

  window.history.replaceState({}, '', '/?play=v5&lang=ja')
  render(<App />)
  expect(screen.getByTestId('obs-seed-input')).toHaveProperty('value', '20260102')
  expect(screen.getByTestId('obs-seed-input').hasAttribute('readonly')).toBe(true)
  expect(screen.getByTestId('experimental-banner').textContent).toContain('限定試遊 v5 実験入口')
  expect(screen.getByTestId('limited-configuration').textContent)
    .toBe('experimental-multi-house-v5-dec197-lineage-continuity-drift-0 / 0eccfe24aea8af2c / seed 20260102 / drift 0 / MOTIVATION')
  expect(screen.queryByTestId('legacy-workspace')).toBeNull()
  fireEvent.click(screen.getByTestId('obs-start'))
  expect(workers[0]?.postMessage).toHaveBeenCalledWith(v5Request)
  click('限定試遊を最初からやり直す')
  expect(workers[0]?.terminate).toHaveBeenCalledTimes(1)
  expect(screen.getByTestId('limited-configuration').textContent).toContain('0eccfe24aea8af2c')
  fireEvent.click(screen.getByTestId('obs-start'))
  expect(workers[1]?.postMessage).toHaveBeenCalledWith(v5Request)
  click('限定試遊を退出して通常入口へ')
  expect(workers[1]?.terminate).toHaveBeenCalledTimes(1)
  expect(window.location.search).toBe('?lang=ja')
  expect(screen.getByTestId('obs-seed-input')).toHaveProperty('value', '20260101')
  // 通常入口の「限定試遊を開始」は従来の v2 のまま。
  click('限定試遊を開始')
  fireEvent.click(screen.getByTestId('obs-start'))
  expect(workers[2]?.postMessage).toHaveBeenCalledWith({ observe: { mode: 'MULTI_HOUSE_EXPERIMENTAL', configuration: 'LIMITED_PLAYTEST', seed: 20260303, year: 1250 } })
  expect(screen.getByTestId('experimental-banner').textContent).not.toContain('v5')
  cleanup()

  window.history.replaceState({}, '', '/?play=v5')
  render(<App />)
  expect(screen.getByTestId('obs-seed-input')).toHaveProperty('value', '20260102')
  window.history.replaceState({}, '', '/')
})
