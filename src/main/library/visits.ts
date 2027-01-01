import type { BrowserSnapshot } from '../../shared/browser'
import { shouldRecordVisit } from '../../shared/library'
import type { LibraryStore } from './store'

export class VisitRecorder {
  private readonly loading = new Map<string, boolean>()

  constructor(private readonly store: LibraryStore) {}

  observe(snapshot: BrowserSnapshot): boolean {
    const open = new Set(snapshot.tabs.map((tab) => tab.id))
    for (const id of this.loading.keys()) {
      if (!open.has(id)) {
        this.loading.delete(id)
      }
    }

    let changed = false
    for (const tab of snapshot.tabs) {
      const previous = this.loading.get(tab.id)
      this.loading.set(tab.id, tab.isLoading)
      if (tab.isLoading || tab.error || !shouldRecordVisit(tab.url)) {
        continue
      }
      if (previous === true || previous === undefined) {
        changed = this.store.recordVisit(tab.title, tab.url) !== null || changed
        continue
      }
      const before = this.store.getSnapshot().history[0]?.title
      this.store.updateLatestTitle(tab.url, tab.title)
      if (this.store.getSnapshot().history[0]?.title !== before) {
        changed = true
      }
    }
    return changed
  }
}
