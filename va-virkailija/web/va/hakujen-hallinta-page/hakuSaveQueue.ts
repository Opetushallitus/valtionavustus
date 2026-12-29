type PendingSave = {
  save: () => Promise<unknown>
  delayMs: number
}

type HakuSaveState = {
  running: boolean
  pending?: PendingSave
  timer?: ReturnType<typeof setTimeout>
}

export function createHakuSaveQueue() {
  const saves = new Map<number, HakuSaveState>()

  async function runReadySave(id: number, state: HakuSaveState): Promise<void> {
    // The timer can fire before Date.now() reaches the calculated deadline in Firefox.
    // Once it fires, only an in-flight save can delay the pending edit.
    if (state.running || !state.pending || state.timer !== undefined) return

    const { save } = state.pending
    state.pending = undefined
    state.running = true
    try {
      await save()
    } catch (error) {
      console.error(`Failed to save avustushaku ${id}`, error)
    } finally {
      state.running = false
      if (state.pending) {
        void runReadySave(id, state)
      } else {
        saves.delete(id)
      }
    }
  }

  function schedule(id: number, delayMs: number, save: () => Promise<unknown>): void {
    let state = saves.get(id)
    if (!state) {
      state = { running: false }
      saves.set(id, state)
    }

    // A normal edit must not postpone an already scheduled immediate save (e.g. publishing).
    const pending = state.pending
    if (pending && pending.delayMs < delayMs) {
      pending.save = save
      return
    }

    state.pending = { save, delayMs }
    clearTimeout(state.timer)
    const currentState = state
    state.timer = setTimeout(() => {
      currentState.timer = undefined
      void runReadySave(id, currentState)
    }, delayMs)
  }

  return { schedule }
}
