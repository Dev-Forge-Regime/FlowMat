import { useCallback, useEffect, useState } from 'react'
import { create } from 'zustand'

/** A form of the inspector as it was opened and as it is now, and why single fields could not be saved. */
export interface KeptForm<Form> {
  start: Form
  form: Form
  reasons?: Record<string, string>
}

/**
 * The inspector's forms, by what they belong to and which form it is (`formKey`). The inspector shows one process or
 * connection at a time, so what was typed for another waits here and comes back with it. In memory only, for the open flow.
 */
export const useUnsavedForms = create<{ forms: Record<string, KeptForm<unknown>> }>(() => ({ forms: {} }))

const SEPARATOR = '|'
/** `part` names the form among those of one process or connection: `port:<id>`, `policy`. */
export const formKey = (ownerId: string, part: string) => `${ownerId}${SEPARATOR}${part}`

export const same = (one: unknown, other: unknown) => one === other || JSON.stringify(one) === JSON.stringify(other)
export const isChanged = (kept: KeptForm<unknown> | undefined) => kept !== undefined && !same(kept.start, kept.form)

export function keptForm<Form>(key: string): KeptForm<Form> | undefined {
  return useUnsavedForms.getState().forms[key] as KeptForm<Form> | undefined
}

export function keepForm<Form>(key: string, kept: KeptForm<Form>) {
  useUnsavedForms.setState(({ forms }) => ({ forms: { ...forms, [key]: kept } }))
}

export function forgetForm(key: string) {
  forgetForms((one) => one === key)
}

export function forgetForms(which: (key: string) => boolean) {
  const { forms } = useUnsavedForms.getState()
  if (!Object.keys(forms).some(which)) return
  useUnsavedForms.setState({ forms: Object.fromEntries(Object.entries(forms).filter(([key]) => !which(key))) })
}

/** What a process or connection that is gone had typed goes with it, and so does what one of its gone ports had. */
export function forgetGone(ownerIds: ReadonlySet<string>, portIds: ReadonlySet<string>) {
  forgetForms((key) => {
    const at = key.lastIndexOf(SEPARATOR)
    const portId = /^port:(.+)$/.exec(key.slice(at + 1))?.[1]
    return !ownerIds.has(key.slice(0, at)) || (portId !== undefined && !portIds.has(portId))
  })
}

/** `sent` was saved: the form is done with, unless more was typed meanwhile, which stays to be saved. */
export function formSaved<Form>(key: string, sent: Form, typedSince: (form: Form) => Form = (form) => form) {
  const kept = keptForm<Form>(key)
  if (!kept) return
  if (same(kept.form, sent)) forgetForm(key)
  else keepForm(key, { start: typedSince(sent), form: typedSince(kept.form) })
}

/** Whether something is typed and not saved, among the forms that count. */
export function hasUnsavedForms(counts: (ownerId: string, part: string) => boolean = () => true): boolean {
  return Object.entries(useUnsavedForms.getState().forms).some(([key, kept]) => {
    const at = key.lastIndexOf(SEPARATOR)
    return isChanged(kept) && counts(key.slice(0, at), key.slice(at + 1))
  })
}

const WORK_PARTS = ['requirements', 'http', 'executor', 'webhook']
/** A gateway only sends on what arrives, so it has none of the forms that say how a step does its work. */
export const doesWork = (nodeType: string) => !['exclusive', 'join', 'split'].includes(nodeType.toLowerCase())
export const formShownFor = (nodeType: string, part: string) => doesWork(nodeType) || !WORK_PARTS.includes(part)

/** The parts of one process or connection with something typed and not saved, oldest first. */
export function unsavedParts(ownerId: string): string[] {
  const prefix = formKey(ownerId, '')
  return Object.entries(useUnsavedForms.getState().forms).filter(([key, kept]) => key.startsWith(prefix) && isChanged(kept))
    .map(([key]) => key.slice(prefix.length))
}

const saving = new Set<Promise<unknown>>()

/** A save that is on its way, which leaving the flow waits for before it asks anything. */
export function trackSaving<Result>(save: Promise<Result>): Promise<Result> {
  saving.add(save)
  const done = () => { saving.delete(save) }
  save.then(done, done)
  return save
}

export async function savesSettled(): Promise<void> {
  while (saving.size > 0) await Promise.allSettled([...saving])
}

/**
 * One form that opens with a button and closes when it is saved or given up. `form` is null while it is closed. Give the
 * component its process's key, so that another process starts another one.
 */
export function useKeptForm<Form extends object>(key: string) {
  const kept = useUnsavedForms((state) => state.forms[key]) as KeptForm<Form> | undefined
  // Said only of what comes back, not while it is being typed.
  const [cameBack, setCameBack] = useState(() => isChanged(kept))
  const open = useCallback((form: Form) => {
    setCameBack(false)
    keepForm(key, { start: form, form })
  }, [key])
  const change = useCallback((next: (form: Form) => Form) => {
    const now = keptForm<Form>(key)
    if (now) keepForm(key, { ...now, form: next(now.form) })
  }, [key])
  const close = useCallback(() => {
    setCameBack(false)
    forgetForm(key)
  }, [key])
  // Opened and left as it was: nothing to bring back.
  useEffect(() => () => {
    if (!isChanged(keptForm(key))) forgetForm(key)
  }, [key])
  return { form: kept?.form ?? null, restored: cameBack && isChanged(kept), open, change, close }
}
