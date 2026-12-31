import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import UpdateBanner from './UpdateBanner.vue'

const { update } = vi.hoisted(() => ({ update: { ready: null as any, applying: null as any, apply: vi.fn(), later: vi.fn() } }))
mockNuxtImport('useAppUpdate', () => () => update)

beforeEach(() => {
  update.ready = ref(true)
  update.applying = ref(false)
  update.apply.mockClear()
  update.later.mockClear()
})

describe('UpdateBanner', () => {
  it('lets the pilot update now or later', async () => {
    const wrapper = await mountSuspended(UpdateBanner)
    expect(wrapper.text()).toContain('SeniorityGuru update ready')
    const button = (label: string) => wrapper.findAll('button').find(b => b.text() === label)!
    await button('Later').trigger('click')
    expect(update.later).toHaveBeenCalledOnce()
    expect(update.apply).not.toHaveBeenCalled()
    await button('Update').trigger('click')
    expect(update.apply).toHaveBeenCalledOnce()
  })

  it('announces the update inside a status region that is already on the page', async () => {
    update.ready.value = false
    const wrapper = await mountSuspended(UpdateBanner)
    const status = wrapper.find('[role="status"]')
    expect(status.text()).toBe('')
    update.ready.value = true
    await wrapper.vm.$nextTick()
    expect(status.text()).toContain('SeniorityGuru update ready')
  })
})
