import type { Dialog, Page } from '@playwright/test'

/**
 * Answers the app's own question (src/shared/ui/ask.ts) the way a test used to answer window.confirm and
 * window.prompt: the handler reads the message and accepts or dismisses, and the helper presses the dialog's buttons.
 */
export interface Asked {
  type(): 'confirm' | 'prompt'
  message(): string
  /** What the button that agrees says. */
  action(): string
  accept(text?: string): Promise<void>
  dismiss(): Promise<void>
}

type Handler = (asked: Asked) => unknown
type Entry = { handler: Handler; once: boolean }

const pages = new WeakMap<Page, Entry[]>()

const watch = () => {
  const seen = new WeakSet<Element>()
  const look = () => {
    for (const dialog of document.querySelectorAll<HTMLDialogElement>('dialog[data-ask]')) {
      if (seen.has(dialog)) continue
      seen.add(dialog)
      void (window as unknown as { answerAsk: (type: string, message: string, action: string) => Promise<void> }).answerAsk(
        dialog.dataset.ask!, dialog.querySelector('.ask__message')!.textContent!, dialog.querySelector('button[type="submit"]')!.textContent!)
    }
  }
  const start = () => {
    new MutationObserver(look).observe(document.documentElement, { childList: true, subtree: true })
    look()
  }
  if (document.documentElement) start()
  else document.addEventListener('DOMContentLoaded', start)
}

/** The entries that answer this question; the once ones are used up by it. */
function take(entries: Entry[]) {
  const current = [...entries]
  for (const one of current) if (one.once) entries.splice(entries.indexOf(one), 1)
  return current
}

/**
 * Screens that still ask with window.confirm or window.prompt reach the same handlers, so one flow can pass both kinds.
 * Remove this once every screen asks in the app.
 */
function listenNative(page: Page, entries: Entry[]) {
  page.on('dialog', async (dialog: Dialog) => {
    const type = dialog.type()
    const current = type === 'confirm' || type === 'prompt' ? take(entries) : []
    if (current.length === 0) {
      // Listening turns Playwright's own answer off; give it here unless the spec listens for itself.
      if ((page as unknown as { listenerCount(event: 'dialog'): number }).listenerCount('dialog') === 1) await (type === 'beforeunload' ? dialog.accept() : dialog.dismiss())
      return
    }
    const asked: Asked = {
      type: () => type as 'confirm' | 'prompt',
      message: () => dialog.message(),
      action: () => '',
      accept: (text) => dialog.accept(text),
      dismiss: () => dialog.dismiss(),
    }
    for (const one of current) await one.handler(asked)
  })
}

async function listen(page: Page, entry: Entry) {
  const known = pages.get(page)
  if (known) {
    known.push(entry)
    return
  }
  const entries = [entry]
  pages.set(page, entries)
  listenNative(page, entries)
  await page.exposeFunction('answerAsk', async (type: 'confirm' | 'prompt', message: string, action: string) => {
    const dialog = page.locator('dialog[data-ask]')
    const current = take(entries)
    const asked: Asked = {
      type: () => type,
      message: () => message,
      action: () => action,
      accept: async (text) => {
        if (text !== undefined) await dialog.getByRole('textbox').fill(text)
        await dialog.locator('button[type="submit"]').click()
      },
      dismiss: async () => { await dialog.locator('button[type="button"]').click() },
    }
    for (const one of current) await one.handler(asked)
  })
  await page.addInitScript(watch)
  await page.evaluate(watch)
}

export function onAsk(page: Page, handler: Handler) {
  return listen(page, { handler, once: false })
}

export function onceAsk(page: Page, handler: Handler) {
  return listen(page, { handler, once: true })
}

/** Stops every handler, as page.removeAllListeners('dialog') did. */
export function offAsk(page: Page) {
  pages.get(page)?.splice(0)
}
