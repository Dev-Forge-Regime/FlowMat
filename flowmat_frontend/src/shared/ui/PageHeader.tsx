import type { ReactNode } from 'react'
import './ui.css'

/** A screen's one title, with its main action at the right when it has one. */
export function PageHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <header className="page-head">
      <h1>{title}</h1>
      {children}
    </header>
  )
}
