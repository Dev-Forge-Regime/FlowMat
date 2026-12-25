import { useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useApplyProcessTemplateMutation } from '../../../entities/workflow/api/useApplyProcessTemplateMutation'
import { useProcessTemplatesQuery } from '../../../entities/workflow/api/useProcessTemplatesQuery'
import {
  useDeleteProcessTemplateMutation,
  useSaveProcessTemplateMutation,
} from '../../../entities/workflow/api/useSaveProcessTemplateMutation'
import { useWorkflowsQuery } from '../../../entities/workflow/api/useWorkflowsQuery'
import { useMyPermissionsQuery } from '../../../entities/auth/api/useMyPermissionsQuery'
import { errorMessage } from '../../../shared/lib/errorMessage'
import type { ProcessTemplateDto } from '../../../shared/types/api'
import { t, nameOf } from '../../../shared/i18n/t'
import { askConfirm } from '../../../shared/ui/ask'
import { EmptyState, LoadingState } from '../../../shared/ui/States'

// Mirrors the backend NodeType enum.
const NODE_TYPES = ['process', 'equipment', 'storage', 'input', 'output']

interface TemplateForm {
  templateName: string
  templateCategory: string
  templateType: string
  defaultColorScheme: string
  defaultDesc: string
  isPublic: boolean
  sortOrder: string
}

const EMPTY_FORM: TemplateForm = {
  templateName: '',
  templateCategory: '',
  templateType: 'process',
  defaultColorScheme: '',
  defaultDesc: '',
  isPublic: true,
  sortOrder: '0',
}

export function TemplatesRoute() {
  const { projectId = '' } = useParams<{ projectId: string }>()
  const templatesQuery = useProcessTemplatesQuery()
  const templates = templatesQuery.data ?? []
  const workflowsQuery = useWorkflowsQuery(projectId)
  const workflows = workflowsQuery.data ?? []
  const canManage = useMyPermissionsQuery().data?.canManageTemplates ?? false

  const [selectedWorkflowId, setSelectedWorkflowId] = useState('')
  const [applyingId, setApplyingId] = useState<string | null>(null)
  const [applyNotice, setApplyNotice] = useState<string | null>(null)
  const applyMutation = useApplyProcessTemplateMutation(selectedWorkflowId)

  const saveMutation = useSaveProcessTemplateMutation()
  const deleteMutation = useDeleteProcessTemplateMutation()
  const [editing, setEditing] = useState<ProcessTemplateDto | null>(null)
  const [form, setForm] = useState<TemplateForm>(EMPTY_FORM)

  async function handleApply(e: FormEvent, template: ProcessTemplateDto) {
    e.preventDefault()
    if (!selectedWorkflowId) return
    setApplyingId(template.templateId)
    setApplyNotice(null)
    try {
      await applyMutation.mutateAsync({ templateId: template.templateId, workflowId: selectedWorkflowId })
      setApplyNotice(t('Added "{templateName}" to the workflow. Open the canvas to review it.', { templateName: template.templateName }))
    } catch {
      // Surfaced through applyMutation.error below.
    } finally {
      setApplyingId(null)
    }
  }

  function resetForm() {
    setEditing(null)
    setForm(EMPTY_FORM)
    saveMutation.reset()
  }

  function startEdit(template: ProcessTemplateDto) {
    setEditing(template)
    setForm({
      templateName: template.templateName,
      templateCategory: template.templateCategory,
      templateType: template.templateType,
      defaultColorScheme: template.defaultColorScheme ?? '',
      defaultDesc: template.defaultDesc ?? '',
      isPublic: template.publicYn === 'Y',
      sortOrder: String(template.sortOrder ?? 0),
    })
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault()
    try {
      await saveMutation.mutateAsync({
        templateId: editing?.templateId,
        templateName: form.templateName.trim(),
        templateCategory: form.templateCategory.trim(),
        templateType: form.templateType,
        defaultColorScheme: form.defaultColorScheme.trim() || undefined,
        defaultDesc: form.defaultDesc.trim() || undefined,
        publicYn: form.isPublic ? 'Y' : 'N',
        sortOrder: Number(form.sortOrder) || 0,
      })
      resetForm()
    } catch {
      // Surfaced through saveMutation.error below.
    }
  }

  async function handleDelete(template: ProcessTemplateDto) {
    if (!await askConfirm({ message: t('Delete template "{templateName}"? Existing nodes keep their data.', { templateName: template.templateName }),
      action: t('Delete'), danger: true })) return
    deleteMutation.mutate(template.templateId, {
      onSuccess: () => {
        if (editing?.templateId === template.templateId) resetForm()
      },
    })
  }

  return (
    <div className={canManage ? 'app-page' : 'app-page ui-page--narrow'}>
      <Link to="/" className="ui-back-link">{t('Back to home')}</Link>
      <h1>{t('Process Templates')}</h1>

      <label className="ui-inline ui-inline--toolbar">
        <span>{t('Target workflow')}</span>
        <select value={selectedWorkflowId} onChange={(e) => setSelectedWorkflowId(e.target.value)}>
          <option value="">{t('Select...')}</option>
          {workflows.map((workflow) => (
            <option key={workflow.workflowId} value={workflow.workflowId}>{workflow.workflowName}</option>
          ))}
        </select>
      </label>
      {applyNotice && <p className="ui-success ui-small">{applyNotice}</p>}
      {applyMutation.isError && (
        <p className="ui-danger ui-small">{errorMessage(applyMutation.error, t('Failed to apply template.'))}</p>
      )}

      <div className={canManage ? 'ui-split ui-split--side-340' : 'ui-split'}>
        <section>
          {templatesQuery.isLoading && <LoadingState message={t('Loading templates...')} />}
          {templatesQuery.isError && (
            <p className="ui-danger">{errorMessage(templatesQuery.error, t('Failed to load templates.'))}</p>
          )}
          {!templatesQuery.isLoading && templates.length === 0 && <EmptyState message={t('No templates available.')} />}

          <div className="ui-card-grid">
            {templates.map((template) => (
              <div
                key={template.templateId}
                className={editing?.templateId === template.templateId ? 'ui-tile ui-tile--active' : 'ui-tile'}
              >
                <div className="ui-tile__head">
                  <span className="ui-tile__name">{template.templateName}</span>
                  {template.publicYn !== 'Y' && (
                    <span className="ui-pill">
                      {t('private')}
                    </span>
                  )}
                </div>
                <div className="ui-meta">
                  {template.templateCategory} | {nameOf('nodeType', template.templateType)}
                </div>
                {template.defaultDesc && <div className="ui-meta ui-meta--faint">{template.defaultDesc}</div>}
                <form onSubmit={(e) => void handleApply(e, template)} className="ui-tile__apply">
                  <button type="submit" disabled={!selectedWorkflowId || applyingId === template.templateId}>
                    {applyingId === template.templateId ? t('Applying...') : t('Apply to Canvas')}
                  </button>
                </form>
                {canManage && (
                  <div className="ui-row-actions">
                    <button type="button" onClick={() => startEdit(template)}>
                      {t('Edit')}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(template)}
                      disabled={deleteMutation.isPending}
                      data-tone="danger"
                    >
                      {t('Delete')}
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
          {deleteMutation.isError && (
            <p className="ui-danger ui-caption">{errorMessage(deleteMutation.error, t('Failed to delete template.'))}</p>
          )}
        </section>

        {canManage && (
          <section className="ui-panel">
            <h3>{editing ? t('Edit Template') : t('New Template')}</h3>
            <form onSubmit={(e) => void handleSave(e)} className="ui-stack">
              <label className="ui-field">
                <span>{t('Name *')}</span>
                <input
                  value={form.templateName}
                  onChange={(e) => setForm((f) => ({ ...f, templateName: e.target.value }))}
                  required
                />
              </label>
              <label className="ui-field">
                <span>{t('Category *')}</span>
                <input
                  value={form.templateCategory}
                  onChange={(e) => setForm((f) => ({ ...f, templateCategory: e.target.value }))}
                  placeholder={t('e.g. assembly, packaging')}
                  required
                />
              </label>
              <label className="ui-field">
                <span>{t('Node type')}</span>
                <select value={form.templateType} onChange={(e) => setForm((f) => ({ ...f, templateType: e.target.value }))}>
                  {NODE_TYPES.map((type) => <option key={type} value={type}>{nameOf('nodeType', type)}</option>)}
                </select>
              </label>
              <label className="ui-field">
                <span>{t('Default color')}</span>
                <input
                  value={form.defaultColorScheme}
                  onChange={(e) => setForm((f) => ({ ...f, defaultColorScheme: e.target.value }))}
                  placeholder={t('e.g. sky, emerald')}
                />
              </label>
              <label className="ui-field">
                <span>{t('Description')}</span>
                <textarea
                  rows={3}
                  value={form.defaultDesc}
                  onChange={(e) => setForm((f) => ({ ...f, defaultDesc: e.target.value }))}
                />
              </label>
              <div className="ui-pair ui-pair--end">
                <label className="ui-inline">
                  <input
                    type="checkbox"
                    checked={form.isPublic}
                    onChange={(e) => setForm((f) => ({ ...f, isPublic: e.target.checked }))}
                  />
                  <span>{t('Visible to all users')}</span>
                </label>
                <label className="ui-field">
                  <span>{nameOf('sortColumn', 'Order')}</span>
                  <input
                    type="number"
                    value={form.sortOrder}
                    onChange={(e) => setForm((f) => ({ ...f, sortOrder: e.target.value }))}
                  />
                </label>
              </div>
              <div className="ui-actions">
                <button type="submit" disabled={saveMutation.isPending}>
                  {saveMutation.isPending ? t('Saving...') : editing ? t('Save') : t('Create')}
                </button>
                {editing && (
                  <button type="button" onClick={resetForm} data-tone="ghost">
                    {t('Cancel')}
                  </button>
                )}
              </div>
              {saveMutation.isError && (
                <p className="ui-danger ui-caption ui-flush">
                  {errorMessage(saveMutation.error, t('Failed to save template.'))}
                </p>
              )}
            </form>
          </section>
        )}
      </div>
    </div>
  )
}
