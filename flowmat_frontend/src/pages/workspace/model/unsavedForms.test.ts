import { beforeEach, describe, expect, it } from 'vitest'
import {
  forgetForms, forgetGone, formKey, formSaved, hasUnsavedForms, keepForm, keptForm, savesSettled, trackSaving, unsavedParts,
} from './unsavedForms'

const policy = formKey('mix', 'policy')

describe('unsaved forms', () => {
  beforeEach(() => forgetForms(() => true))

  it('counts a form only once something in it is changed', () => {
    keepForm(policy, { start: { limit: '' }, form: { limit: '' } })
    expect(hasUnsavedForms()).toBe(false)
    keepForm(policy, { start: { limit: '' }, form: { limit: '60' } })
    expect(hasUnsavedForms()).toBe(true)
    expect(unsavedParts('mix')).toEqual(['policy'])
    expect(unsavedParts('mi')).toEqual([])
  })

  it('is done with a form once what it holds is saved', () => {
    const sent = { limit: '60', version: 1 }
    keepForm(policy, { start: { limit: '', version: 1 }, form: sent })
    formSaved(policy, sent)
    expect(keptForm(policy)).toBeUndefined()
  })

  it('keeps what was typed while the save was on its way, over the version that was saved', () => {
    const sent = { limit: '60', version: 1 }
    keepForm(policy, { start: { limit: '', version: 1 }, form: { limit: '90', version: 1 } })
    formSaved(policy, sent, (form) => ({ ...form, version: 2 }))
    expect(keptForm(policy)).toEqual({ start: { limit: '60', version: 2 }, form: { limit: '90', version: 2 } })
  })

  it('forgets what belonged to a process, connection or port that is gone', () => {
    for (const [owner, part] of [['mix', 'port:p1'], ['mix', 'port:p2'], ['mix', 'new-input'], ['pipe', 'connection'], ['old', 'policy']]) {
      keepForm(formKey(owner, part), { start: {}, form: { typed: true } })
    }
    forgetGone(new Set(['mix']), new Set(['p1']))
    expect(unsavedParts('mix')).toEqual(['port:p1', 'new-input'])
    expect(unsavedParts('pipe')).toEqual([])
    expect(unsavedParts('old')).toEqual([])
  })

  it('waits for every save on its way, one that fails too', async () => {
    let finish = () => {}
    let settled = false
    trackSaving(new Promise<void>((resolve) => { finish = resolve }))
    trackSaving(Promise.reject(new Error('refused'))).catch(() => undefined)
    const waiting = savesSettled().then(() => { settled = true })
    await Promise.resolve()
    expect(settled).toBe(false)
    finish()
    await waiting
    expect(settled).toBe(true)
  })
})
