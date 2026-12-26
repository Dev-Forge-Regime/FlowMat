import { useEffect, useRef, useState, type MutableRefObject } from 'react'
import { Link } from 'react-router-dom'
import type { WorkflowHeaderViewModel } from '../../../entities/workflow/model/types'
import type { WorkflowPaletteTool } from '../../../entities/workflow/model/nodeCatalog'
import { getToolLabel } from '../model/workspaceTools'
import { nameOf, t } from '../../../shared/i18n/t'

interface Props {
  workflow: WorkflowHeaderViewModel
  activeTool: WorkflowPaletteTool
  paletteDefinitions: Parameters<typeof getToolLabel>[1]
  /** Whether the name is being edited, for collaboration, which holds back a remote rename meanwhile. */
  editingRef: MutableRefObject<boolean>
  onRename(name: string): Promise<unknown>
}

/** The workspace's top bar: the way home, the workflow's name (double-click to rename) and what the current tool does. */
export function WorkspaceTopbar({ workflow, activeTool, paletteDefinitions, editingRef, onRename }: Props) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(workflow.workflowName)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    editingRef.current = editing
    if (editing) inputRef.current?.select()
  }, [editing, editingRef])

  async function commit() {
    setEditing(false)
    const trimmed = draft.trim()
    if (!trimmed || trimmed === workflow.workflowName) return
    await onRename(trimmed)
  }

  return (
    <header className="workspace-topbar">
      <div className="ws-topbar-title">
        <Link to="/" className="topbar-home-link" title={t('Back to home')}><span aria-hidden="true">← </span>{t('Home')}</Link>
        <Link to="drawing" relative="path" className="topbar-home-link" title={t("Open this workflow's drawing")}>
          {t('Drawing')}
        </Link>
        <div className="ui-field">
          {editing ? (
            <input
              ref={inputRef}
              className="workspace-topbar__name-input"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onBlur={() => void commit()}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void commit()
                if (e.key === 'Escape') {
                  setDraft(workflow.workflowName)
                  setEditing(false)
                }
              }}
            />
          ) : (
            <span
              className="workspace-topbar__project"
              title={t('Double-click to rename workflow')}
              onDoubleClick={() => {
                setDraft(workflow.workflowName)
                setEditing(true)
              }}
            >
              {workflow.workflowName}
            </span>
          )}
          <span className="workspace-topbar__status">
            {nameOf('workflowStatus', workflow.workflowStatus)} | {nameOf('workflowType', workflow.workflowType)}
          </span>
        </div>
        {/* The workflow switcher, save status and presence are on the ribbon's Collaborate tab. */}
      </div>
      <div className="ws-topbar-tool">
        {/* Pointer and annotation tools, undo, redo, layout and export are on the ribbon (Home and Annotate tabs). */}
        <span className="ui-small ui-dim8">
          {t('Current tool: {tool}.', { tool: t(getToolLabel(activeTool, paletteDefinitions)) })}{' '}
          {t(toolHint(activeTool))}
        </span>
      </div>
    </header>
  )
}

function toolHint(tool: WorkflowPaletteTool): string {
  if (tool === 'select') return 'Click a node to see and edit it, or drag between handles to connect.'
  if (tool === 'annotation-freehand') {
    return 'Drag on empty canvas to sketch. Collaborators see a live preview before the final stroke is saved.'
  }
  if (tool === 'annotation-shape') return 'Click empty canvas to drop a shape annotation.'
  if (tool === 'annotation-text') return 'Click empty canvas to drop a text annotation.'
  if (tool.startsWith('editor-')) return 'Click empty canvas to create a backend editor element.'
  return 'Click the canvas to place one node. Hold Shift to place more.'
}
