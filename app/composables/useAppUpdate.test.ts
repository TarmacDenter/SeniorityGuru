// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest'
import { useAppUpdate } from './useAppUpdate'

vi.mock('vue', () => ({
  ref: (value: boolean) => ({ value }),
  onMounted: (start: () => void) => start(),
  onUnmounted: vi.fn(),
}))

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

function setup(controlled: boolean) {
  const worker = Object.assign(new EventTarget(), { state: 'installing', postMessage: vi.fn() })
  const registration = Object.assign(new EventTarget(), {
    installing: worker,
    waiting: null as typeof worker | null,
    update: vi.fn().mockRejectedValue(new Error('offline')),
  })
  const serviceWorker = Object.assign(new EventTarget(), {
    controller: controlled ? {} : null,
    register: vi.fn().mockResolvedValue(registration),
  })
  const reload = vi.fn()
  vi.stubEnv('PROD', true)
  vi.stubGlobal('navigator', { serviceWorker })
  vi.stubGlobal('window', Object.assign(new EventTarget(), { location: { reload } }))
  vi.stubGlobal('document', new EventTarget())
  return { worker, registration, serviceWorker, reload, ...useAppUpdate() }
}

it('waits for a complete download and reloads only after acceptance and takeover', async () => {
  const app = setup(true)
  await Promise.resolve()
  expect(app.ready.value).toBe(false)
  app.registration.waiting = app.worker
  app.worker.state = 'installed'
  app.worker.dispatchEvent(new Event('statechange'))
  expect(app.ready.value).toBe(true)
  window.dispatchEvent(new Event('online'))
  expect(app.registration.update).toHaveBeenCalled()
  expect(app.worker.postMessage).not.toHaveBeenCalled()
  app.apply()
  expect(app.worker.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' })
  expect(app.reload).not.toHaveBeenCalled()
  app.serviceWorker.dispatchEvent(new Event('controllerchange'))
  expect(app.reload).toHaveBeenCalledOnce()
})

it('ignores first install and offers a reload after another window updates', async () => {
  const app = setup(false)
  await Promise.resolve()
  app.serviceWorker.dispatchEvent(new Event('controllerchange'))
  expect(app.ready.value).toBe(false)
  app.serviceWorker.dispatchEvent(new Event('controllerchange'))
  expect(app.ready.value).toBe(true)
  expect(app.reload).not.toHaveBeenCalled()
  app.apply()
  expect(app.reload).toHaveBeenCalledOnce()
})

it('stays dismissed for the same release and offers the next one', async () => {
  const app = setup(true)
  await Promise.resolve()
  app.registration.waiting = app.worker
  app.worker.state = 'installed'
  app.worker.dispatchEvent(new Event('statechange'))
  app.later()
  expect(app.ready.value).toBe(false)
  document.dispatchEvent(new Event('visibilitychange'))
  expect(app.ready.value).toBe(false)
  app.registration.waiting = { ...app.worker }
  document.dispatchEvent(new Event('visibilitychange'))
  expect(app.ready.value).toBe(true)
})

it('offers a dismissed release again once another window has switched to it', async () => {
  const app = setup(true)
  await Promise.resolve()
  app.registration.waiting = app.worker
  window.dispatchEvent(new Event('online'))
  app.later()
  app.registration.waiting = null
  app.serviceWorker.dispatchEvent(new Event('controllerchange'))
  expect(app.ready.value).toBe(true)
  app.later()
  document.dispatchEvent(new Event('visibilitychange'))
  expect(app.ready.value).toBe(false)
})
