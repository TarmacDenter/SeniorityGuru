import { onMounted, onUnmounted, ref } from 'vue'

export function useAppUpdate() {
  const ready = ref(false)
  const applying = ref(false)
  let registration: ServiceWorkerRegistration | undefined
  let controlled = false
  let changed = false
  let disposed = false
  // The waiting worker the pilot postponed. Null means they postponed a plain reload.
  let postponed: ServiceWorker | null | undefined

  function takeover() {
    if (controlled) {
      changed = true
      postponed = undefined
      if (applying.value) window.location.reload()
      else ready.value = true
    }
    controlled = true
  }

  function inspect() {
    const waiting = registration?.waiting ?? null
    ready.value = (changed || Boolean(controlled && waiting)) && waiting !== postponed
  }

  function track() {
    const worker = registration?.installing
    if (!worker) return
    function progress() {
      if (worker?.state === 'installed' || worker?.state === 'redundant') {
        worker.removeEventListener('statechange', progress)
        inspect()
      }
    }
    worker.addEventListener('statechange', progress)
  }

  async function check() {
    if (disposed || document.hidden) return
    try {
      if (registration) {
        inspect()
        await registration.update()
        return
      }
      const current = await navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' })
      if (disposed) return
      registration = current
      current.addEventListener('updatefound', track)
      track()
      inspect()
    } catch {
      // Keep using the saved release. Retry on resume or reconnect.
    }
  }

  function apply() {
    if (applying.value) return
    const waiting = registration?.waiting
    if (!waiting) {
      if (changed) window.location.reload()
      else inspect()
      return
    }
    applying.value = true
    waiting.postMessage({ type: 'SKIP_WAITING' })
  }

  function later() {
    postponed = registration?.waiting ?? null
    ready.value = false
  }

  onMounted(() => {
    if (!import.meta.env.PROD || !navigator.serviceWorker) return
    controlled = Boolean(navigator.serviceWorker.controller)
    navigator.serviceWorker.addEventListener('controllerchange', takeover)
    window.addEventListener('online', check)
    document.addEventListener('visibilitychange', check)
    void check()
  })

  onUnmounted(() => {
    disposed = true
    navigator.serviceWorker?.removeEventListener('controllerchange', takeover)
    registration?.removeEventListener('updatefound', track)
    window.removeEventListener('online', check)
    document.removeEventListener('visibilitychange', check)
  })

  return { ready, applying, apply, later }
}
