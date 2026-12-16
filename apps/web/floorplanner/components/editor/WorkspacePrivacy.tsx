'use client'

import { useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { sharedDevice, clearTemporaryHistory } from '../../lib/desk-storage'
import { getCloudSession, CloudRequestError } from '@floorplanner/lib/cloud-layouts'

/** Cover the whole editor (including an open import) while a tab is away.
 * Check the signed-in actor again before revealing an old tab or bfcache entry.
 */
export default function WorkspacePrivacy() {
  const curtain = useRef<HTMLDialogElement>(null)
  const [retry, setRetry] = useState(0)
  const [failed, setFailed] = useState(false)
  useLayoutEffect(() => {
    const dialog = curtain.current!
    let check: AbortController | undefined
    function cover() {
      check?.abort()
      if (!dialog.open) dialog.showModal()
    }
    async function verify() {
      cover()
      if (document.hidden) return
      const controller = new AbortController()
      check = controller
      setFailed(false)
      try {
        await getCloudSession(AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]))
        if (!controller.signal.aborted) dialog.close()
      } catch (error) {
        if (controller.signal.aborted) return
        if (sharedDevice() && error instanceof CloudRequestError && error.status===401) {
          clearTemporaryHistory()
          window.location.reload()
          return
        }
        setFailed(true)
      }
    }
    function leave() {
      cover()
      if (sharedDevice()) clearTemporaryHistory()
    }
    function restore(event: PageTransitionEvent) {
      if (!event.persisted) return
      if (sharedDevice()) window.location.reload()
      else void verify()
    }
    document.addEventListener('visibilitychange', verify)
    window.addEventListener('pagehide', leave)
    window.addEventListener('pageshow', restore)
    void verify()
    return () => {
      check?.abort()
      document.removeEventListener('visibilitychange', verify)
      window.removeEventListener('pagehide', leave)
      window.removeEventListener('pageshow', restore)
    }
  }, [retry])

  return createPortal(<dialog data-planner-privacy="" ref={curtain} onCancel={e => e.preventDefault()} aria-label="Check planner access"
    className="m-auto max-w-sm rounded-xl bg-white p-6 text-slate-900 backdrop:bg-slate-950">
    {failed ? <>
      <h2 className="font-semibold">Planner hidden</h2>
      <p className="my-3 text-sm">Reconnect or sign back into the same account in another tab, then retry. Reload to open the current account.</p>
      <button className="rounded-lg bg-blue-700 px-4 py-2 text-white" onClick={() => setRetry(n => n + 1)}>Retry</button>
      <button className="ml-3 px-4 py-2" onClick={() => window.location.reload()}>Reload</button>
    </> : <p role="status">Checking planner access…</p>}
  </dialog>, document.body)
}
