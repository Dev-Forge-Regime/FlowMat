import { t } from '../i18n/t'
import './ui.css'

/**
 * The app's own question, in place of window.confirm and window.prompt (docs/design/ui-direction.md). It is a native
 * modal dialog, so the keyboard stays inside it, Escape refuses, the screen behind is inert and the keyboard goes back
 * to what opened it. The button that agrees is named for what will happen, not "OK". Plain DOM, so a hook or a model
 * can ask as well as a component.
 */
interface Question {
  message: string
  /** What the button that agrees says: "Delete", "Cancel order". */
  action: string
  /** A thing that cannot be taken back: the button is drawn as such. */
  danger?: boolean
  /**
   * The question is about a move of the address that the router is holding: the address moving (the router putting the
   * Back button's move back) does not close it.
   */
  stays?: boolean
}

/** True when the person pressed the action; false for "Go back", Escape or leaving the screen. */
export function askConfirm(question: Question): Promise<boolean> {
  return open(question, null).then((answer) => answer !== null)
}

/** The answer of the other button; a typed text cannot hold this character. */
const OTHER = '\u0000'

/**
 * A yes that has another answer beside it, not just "go back": true for the action, false for the other one. null when
 * neither was chosen (Escape or leaving the screen), and then nothing should happen at all.
 */
export function askEither(question: Question & { other: string }): Promise<boolean | null> {
  return open(question, null).then((answer) => (answer === null ? null : answer !== OTHER))
}

/**
 * What was typed, which may be empty; null when the person went back. A first value of more than one line is edited in
 * a box that keeps its lines, where Enter starts a new one and Ctrl+Enter agrees.
 */
export function askText(question: Question & { initial?: string }): Promise<string | null> {
  return open(question, question.initial ?? '')
}

let count = 0

function open({ message, action, danger, other, stays }: Question & { other?: string }, initial: string | null): Promise<string | null> {
  const id = `ask-${++count}`
  const dialog = document.createElement('dialog')
  dialog.className = 'ask'
  dialog.dataset.ask = initial === null ? 'confirm' : 'prompt'
  dialog.setAttribute('aria-labelledby', id)
  // The keys belong to the question: a screen's own shortcuts would act behind it, and one that takes Escape would
  // keep it from closing.
  dialog.addEventListener('keydown', (event) => {
    event.stopPropagation()
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && input instanceof HTMLTextAreaElement) {
      event.preventDefault()
      form.requestSubmit(agree)
    }
  })

  const form = document.createElement('form')
  form.method = 'dialog'
  const text = document.createElement(initial === null ? 'p' : 'label')
  text.id = id
  text.className = 'ask__message'
  text.textContent = message
  form.append(text)
  let input: HTMLInputElement | HTMLTextAreaElement | null = null
  let hint: HTMLParagraphElement | null = null
  // An input would drop the line breaks of what it is given.
  if (initial !== null) {
    if (/[\r\n]/.test(initial)) {
      input = document.createElement('textarea')
      input.rows = Math.min(10, initial.split('\n').length + 1)
      hint = document.createElement('p')
      hint.id = `${id}-hint`
      hint.className = 'ask__hint'
      hint.textContent = t('Ctrl+Enter saves.')
      input.setAttribute('aria-describedby', hint.id)
    } else {
      input = document.createElement('input')
    }
    input.id = `${id}-text`
    input.value = initial
    input.className = 'ask__input'
    ;(text as HTMLLabelElement).htmlFor = input.id
    form.append(input)
    if (hint) form.append(hint)
  }
  // What the box shows for the first value, to give an unchanged one back exactly as it came.
  const shown = input?.value

  const buttons = document.createElement('div')
  buttons.className = 'ask__buttons'
  // The agreeing button submits the form (Enter in the field presses it); going back is the other one, first in order.
  const back = document.createElement('button')
  back.type = 'button'
  back.className = 'ask__button'
  back.textContent = other ?? t('Go back')
  back.addEventListener('click', () => dialog.close(other === undefined ? '' : 'other'))
  const agree = document.createElement('button')
  agree.type = 'submit'
  agree.value = 'yes'
  agree.className = `ask__button ask__button--${danger ? 'danger' : 'primary'}`
  agree.textContent = action
  buttons.append(back, agree)
  form.append(buttons)
  dialog.append(form)

  const opener = document.activeElement
  return new Promise((resolve) => {
    const leave = () => dialog.close('')
    dialog.addEventListener('close', () => {
      window.removeEventListener('popstate', leave)
      dialog.remove()
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus()
      resolve(dialog.returnValue === 'yes' ? (input && input.value !== shown ? input.value : initial ?? '') : dialog.returnValue === 'other' ? OTHER : null)
    })
    // Another screen: the question was about the one left behind.
    if (!stays) window.addEventListener('popstate', leave)
    document.body.append(dialog)
    dialog.showModal()
    // A question that only asks for a yes starts on the way back, so a stray Enter does nothing. With two real answers
    // it starts on neither.
    if (other !== undefined) dialog.tabIndex = -1
    ;(input ?? (other === undefined ? back : dialog)).focus()
  })
}
