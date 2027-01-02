import { showForm, showRow } from '../../../shared/ui/stackedForm'
import { useMemo, useState, type FormEvent, useRef } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useFlowRulesQuery } from '../../../entities/rule/api/useFlowRulesQuery'
import { useCreateFlowRuleMutation } from '../../../entities/rule/api/useCreateFlowRuleMutation'
import { useUpdateFlowRuleMutation } from '../../../entities/rule/api/useUpdateFlowRuleMutation'
import { useDeleteFlowRuleMutation } from '../../../entities/rule/api/useDeleteFlowRuleMutation'
import { useWorkflowsQuery } from '../../../entities/workflow/api/useWorkflowsQuery'
import { useItemsQuery } from '../../../entities/catalog/api/useItemsQuery'
import { useNamedStockQuery, useStockRecordQuery } from '../../../entities/inventory/api/useInventoriesQuery'
import { StockPicker } from '../../../entities/inventory/ui/StockPicker'
import { errorMessage } from '../../../shared/lib/errorMessage'
import type { FlowRuleDto, InventoryDto } from '../../../shared/types/api'
import { t, nameOf } from '../../../shared/i18n/t'
import { askConfirm } from '../../../shared/ui/ask'
import { LoadingState, EmptyState } from '../../../shared/ui/States'

// Mirrors FlowRuleServiceImpl.ALLOWED_TARGET_TYPES on the backend.
const TARGET_TYPES = [
  'project',
  'workflow',
  'item',
  'inventory',
  'run',
  'process',
  'process_io',
  'process_connection',
] as const
type TargetType = (typeof TARGET_TYPES)[number]

const CONDITION_TYPES = ['expression', 'always', 'never']
// validate/block/reject reject the request when the condition matches; other action types are stored but not enforced yet.
const ACTION_TYPES = ['validate', 'block', 'reject']

/** The facts a condition can read, by when they are there. Read at render so the words follow the language. */
const factHints = () => [
  'operation (run_start · run_item_record · run_finish)',
  `plannedOutputQty · runType — ${t('run start')}`,
  `requestQuantity · direction · item.itemCode — ${t('item record')}`,
  `actualOutputQty · finishedBy — ${t('run finish')}`,
]

/** A translated sentence with its {names} standing as code. */
function withCode(text: string, code: Record<string, string>) {
  return text.split(/(\{\w+\})/).map((part, index) => {
    const name = part.slice(1, -1)
    return name in code ? <code key={index}>{code[name]}</code> : part
  })
}

interface RuleForm {
  ruleName: string
  ruleDesc: string
  targetType: TargetType
  targetId: string
  conditionType: string
  conditionExpression: string
  actionType: string
  priority: string
  enabled: boolean
}

const EMPTY_FORM: RuleForm = {
  ruleName: '',
  ruleDesc: '',
  targetType: 'project',
  targetId: '',
  conditionType: 'expression',
  conditionExpression: '',
  actionType: 'validate',
  priority: '0',
  enabled: true,
}


export function RulesRoute() {
  const { projectId = '' } = useParams<{ projectId: string }>()
  const rulesQuery = useFlowRulesQuery(projectId)
  const workflowsQuery = useWorkflowsQuery(projectId)
  const itemsQuery = useItemsQuery(projectId)

  const createMutation = useCreateFlowRuleMutation(projectId)
  const updateMutation = useUpdateFlowRuleMutation(projectId)
  const deleteMutation = useDeleteFlowRuleMutation(projectId)

  const [editingRule, setEditingRule] = useState<FlowRuleDto | null>(null)
  const [form, setForm] = useState<RuleForm>(EMPTY_FORM)
  const [filter, setFilter] = useState<'all' | TargetType>('all')

  const rules = rulesQuery.data ?? []
  const visibleRules = filter === 'all' ? rules : rules.filter((rule) => rule.targetType === filter)

  // Only the stock the rules name is read, and what is searched for in the form (docs/architecture/adr/ADR-103-list-paging.md).
  const namedStock = useNamedStockQuery(projectId, rules.filter((rule) => rule.targetType === 'inventory').map((rule) => rule.targetId)).data
  const [pickedStock, setPickedStock] = useState<InventoryDto | null>(null)
  const chosenId = form.targetType === 'inventory' && form.targetId ? form.targetId : null
  const chosenStock = useStockRecordQuery(projectId, chosenId,
    [pickedStock, ...(namedStock ?? [])].find((stock) => stock?.inventoryId === chosenId) ?? undefined)
  const itemName = useMemo(
    () => new Map((itemsQuery.data ?? []).map((item) => [item.itemId, `${item.itemCode} · ${item.itemName}`])), [itemsQuery.data])
  const stockLabel = (stock: InventoryDto) =>
    `${itemName.get(stock.itemId) ?? stock.itemId}${stock.location ? ` @ ${stock.location}` : ''}${stock.lotNo ? ` · LOT ${stock.lotNo}` : ''}`

  const targetOptions = useMemo(() => {
    const items = itemsQuery.data ?? []
    return {
      workflow: (workflowsQuery.data ?? []).map((wf) => ({ id: wf.workflowId, label: wf.workflowName })),
      item: items.map((item) => ({ id: item.itemId, label: `${item.itemCode} · ${item.itemName}` })),
    } as Partial<Record<TargetType, { id: string; label: string }[]>>
  }, [workflowsQuery.data, itemsQuery.data])

  function describeTarget(rule: FlowRuleDto): string {
    if (rule.targetType === 'project') return t('This project')
    if (rule.targetType === 'inventory') {
      const stock = namedStock?.find((one) => one.inventoryId === rule.targetId)
      return stock ? stockLabel(stock) : rule.targetId
    }
    const match = targetOptions[rule.targetType as TargetType]?.find((option) => option.id === rule.targetId)
    return match?.label ?? rule.targetId
  }

  // Stacked, the form is below the list: the screen goes to it and back (shared/ui/stackedForm.ts).
  const listRef = useRef<HTMLElement>(null)
  const formRef = useRef<HTMLElement>(null)

  function resetForm() {
    setForm(EMPTY_FORM)
    setEditingRule(null)
    createMutation.reset()
    updateMutation.reset()
  }

  function startEdit(rule: FlowRuleDto) {
    setEditingRule(rule)
    setForm({
      ruleName: rule.ruleName,
      ruleDesc: rule.ruleDesc ?? '',
      targetType: (TARGET_TYPES as readonly string[]).includes(rule.targetType)
        ? (rule.targetType as TargetType)
        : 'project',
      targetId: rule.targetType === 'project' ? '' : rule.targetId,
      conditionType: rule.conditionType,
      conditionExpression: rule.conditionExpression,
      actionType: rule.actionType,
      priority: String(rule.priority ?? 0),
      enabled: rule.enabledYn === 'Y',
    })
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    const payload = {
      ruleName: form.ruleName.trim(),
      ruleDesc: form.ruleDesc.trim(),
      targetType: form.targetType,
      targetId: form.targetType === 'project' ? projectId : form.targetId.trim(),
      conditionType: form.conditionType,
      // The backend requires a non-blank expression even when the condition type ignores it.
      conditionExpression: form.conditionType === 'expression' ? form.conditionExpression.trim() : form.conditionType,
      actionType: form.actionType,
      priority: Number(form.priority) || 0,
      enabledYn: form.enabled ? 'Y' : 'N',
    }
    try {
      if (editingRule) {
        await updateMutation.mutateAsync({ ruleId: editingRule.ruleId, ...payload })
      } else {
        await createMutation.mutateAsync({ projectId, ...payload })
      }
      resetForm()
    } catch {
      // Surfaced through the mutation error state below the form.
    }
  }

  function toggleEnabled(rule: FlowRuleDto) {
    updateMutation.mutate({ ruleId: rule.ruleId, enabledYn: rule.enabledYn === 'Y' ? 'N' : 'Y' })
  }

  async function handleDelete(ruleId: string) {
    if (!await askConfirm({ message: t('Delete this rule?'), action: t('Delete'), danger: true })) return
    deleteMutation.mutate(ruleId, {
      onSuccess: () => {
        if (editingRule?.ruleId === ruleId) resetForm()
      },
    })
  }

  const isPending = createMutation.isPending || updateMutation.isPending
  const saveError = createMutation.error ?? updateMutation.error
  const options = targetOptions[form.targetType]

  return (
    <div className="app-page">
      <Link to="/" className="ui-back-link">{t('Back to home')}</Link>
      <h1>{t('Flow Rules')}</h1>
      <p className="ui-lede">
        {t('Rules are checked when runs start, record items, and finish. A rule whose condition matches blocks the request with its description as the error message.')}
      </p>

      <div className="ui-split ui-split--side-360" data-list-form="900">
        <section ref={listRef}>
          <button type="button" data-stacked-only onClick={() => { resetForm(); showForm(formRef.current) }}>{t('Add Rule')}</button>
          <label className="ui-filter">
            <span>{nameOf('ruleColumn', 'Target')}</span>
            <select value={filter} onChange={(e) => setFilter(e.target.value as 'all' | TargetType)}>
              <option value="all">{t('all')} ({rules.length})</option>
              {TARGET_TYPES.map((type) => (
                <option key={type} value={type}>
                  {nameOf('ruleTarget', type)} ({rules.filter((rule) => rule.targetType === type).length})
                </option>
              ))}
            </select>
          </label>

          {rulesQuery.isLoading && <LoadingState message={t('Loading rules...')} />}
          {rulesQuery.isError && (
            <p className="ui-danger">{errorMessage(rulesQuery.error, t('Failed to load rules.'))}</p>
          )}
          {!rulesQuery.isLoading && visibleRules.length === 0 && (rules.length > 0
            ? <EmptyState message={t('No rules for this target.')}>
              <button type="button" onClick={() => setFilter('all')}>{t('Clear the filter')}</button>
            </EmptyState>
            : <EmptyState message={t('No rules yet. Add one with the form.')} />
          )}
          {visibleRules.length > 0 && (
            <div className="ui-scroll-x">
              <table aria-label={t('Flow Rules')} data-width="full" data-density="cozy">
                <thead>
                  <tr className="ui-thead-row">
                    <th>{t('On')}</th>
                    <th>{t('Name')}</th>
                    <th>{nameOf('ruleColumn', 'Target')}</th>
                    <th>{t('Condition')}</th>
                    <th>{t('Action')}</th>
                    <th>{t('Priority')}</th>
                    <th><span className="sr-only">{t('Row actions')}</span></th>
                  </tr>
                </thead>
                <tbody>
                  {visibleRules.map((rule) => (
                    <tr
                      key={rule.ruleId}
                      data-row={rule.ruleId}
                      className={[
                        'ui-row',
                        editingRule?.ruleId === rule.ruleId ? 'ui-row--active' : '',
                        rule.enabledYn === 'Y' ? '' : 'ui-row--off',
                      ].filter(Boolean).join(' ')}
                    >
                      <td>
                        <input
                          type="checkbox"
                          aria-label={t('Enable {ruleName}', { ruleName: rule.ruleName })}
                          checked={rule.enabledYn === 'Y'}
                          disabled={updateMutation.isPending}
                          onChange={() => toggleEnabled(rule)}
                        />
                      </td>
                      <td>
                        <div>{rule.ruleName}</div>
                        {rule.ruleDesc && <div className="ui-meta ui-meta--faint">{rule.ruleDesc}</div>}
                      </td>
                      <td>
                        <div className="ui-meta--tiny">{nameOf('ruleTarget', rule.targetType)}</div>
                        <div>{describeTarget(rule)}</div>
                      </td>
                      <td>
                        {rule.conditionType === 'expression' ? <code>{rule.conditionExpression}</code> : nameOf('ruleCondition', rule.conditionType)}
                      </td>
                      <td className="ui-dim">{nameOf('ruleAction', rule.actionType)}</td>
                      <td className="ui-dim">{rule.priority}</td>
                      <td className="ui-nowrap">
                        <button type="button" onClick={() => { startEdit(rule); showForm(formRef.current) }}>
                          {t('Edit')}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(rule.ruleId)}
                          disabled={deleteMutation.isPending}
                          data-tone="danger"
                        >
                          {t('Delete')}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {deleteMutation.isError && (
            <p className="ui-danger ui-caption">
              {errorMessage(deleteMutation.error, t('Failed to delete rule. Only project owners can delete rules.'))}
            </p>
          )}
        </section>

        <section ref={formRef} className="ui-panel">
          <h3>{editingRule ? t('Edit Rule') : t('Add Rule')}</h3>
          {editingRule && <button type="button" data-stacked-only onClick={() => showRow(listRef.current, editingRule.ruleId)}>
            {t('Back to the list')}</button>}
          <form onSubmit={(e) => void handleSubmit(e)} className="ui-stack">
            <label className="ui-field">
              <span>{t('Name *')}</span>
              <input
                value={form.ruleName}
                onChange={(e) => setForm((f) => ({ ...f, ruleName: e.target.value }))}
                placeholder={t('e.g. Cap planned output')}
                required
              />
            </label>
            <label className="ui-field">
              <span>{t('Error message')}</span>
              <input
                value={form.ruleDesc}
                onChange={(e) => setForm((f) => ({ ...f, ruleDesc: e.target.value }))}
                placeholder={t('Shown to the user when the rule blocks')}
              />
            </label>
            <label className="ui-field">
              <span>{t('Target type')}</span>
              <select
                value={form.targetType}
                onChange={(e) => setForm((f) => ({ ...f, targetType: e.target.value as TargetType, targetId: '' }))}
              >
                {TARGET_TYPES.map((type) => <option key={type} value={type}>{nameOf('ruleTarget', type)}</option>)}
              </select>
            </label>
            {form.targetType === 'inventory' && <>
              <StockPicker key={editingRule?.ruleId ?? 'new'} projectId={projectId} label={t('Target *')} required
                chosen={chosenId ? chosenStock.data ?? null : null} optionText={stockLabel}
                onChoose={(stock) => { setPickedStock(stock); setForm((f) => ({ ...f, targetId: stock?.inventoryId ?? '' })) }} />
              {chosenId && chosenStock.isError && <p role="alert" className="ui-danger ui-caption ui-flush">
                {errorMessage(chosenStock.error, t('Could not load the stock.'))}</p>}
            </>}
            {form.targetType !== 'project' && form.targetType !== 'inventory' && (
              <label className="ui-field">
                <span>{t('Target *')}</span>
                {options ? (
                  <select
                    value={form.targetId}
                    onChange={(e) => setForm((f) => ({ ...f, targetId: e.target.value }))}
                    required
                  >
                    <option value="" disabled>{t('Select {type}', { type: nameOf('ruleTarget', form.targetType) })}</option>
                    {options.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
                  </select>
                ) : (
                  <input
                    value={form.targetId}
                    onChange={(e) => setForm((f) => ({ ...f, targetId: e.target.value }))}
                    placeholder={t('{type} id', { type: nameOf('ruleTarget', form.targetType) })}
                    required
                  />
                )}
              </label>
            )}
            <label className="ui-field">
              <span>{t('Condition')}</span>
              <select value={form.conditionType} onChange={(e) => setForm((f) => ({ ...f, conditionType: e.target.value }))}>
                {CONDITION_TYPES.map((type) => <option key={type} value={type}>{nameOf('ruleCondition', type)}</option>)}
              </select>
            </label>
            {form.conditionType === 'expression' && (
              <label className="ui-field">
                <span>{t('Blocks when *')}</span>
                <input
                  value={form.conditionExpression}
                  onChange={(e) => setForm((f) => ({ ...f, conditionExpression: e.target.value }))}
                  placeholder={t('plannedOutputQty > 1000')}
                  data-font="mono"
                  required
                />
                <span className="ui-hint">
                  {withCode(t('Comparisons {form} with ==, !=, >, >=, <, <=, combined with {andSign}/{and}, {orSign}/{or}, {notSign}/{not} and ( ).'), { form: 'fact op value', andSign: '&&', and: 'and', orSign: '||', or: 'or', notSign: '!', not: 'not' })}
                  {' '}{withCode(t('Quote text that contains spaces: {example}.'), { example: "status == 'on hold'" })}
                  <br />
                  {t('Facts: {facts}', { facts: factHints().join('; ') })}
                </span>
              </label>
            )}
            <div className="ui-pair">
              <label className="ui-field">
                <span>{t('Action')}</span>
                <select value={form.actionType} onChange={(e) => setForm((f) => ({ ...f, actionType: e.target.value }))}>
                  {ACTION_TYPES.map((type) => <option key={type} value={type}>{nameOf('ruleAction', type)}</option>)}
                  {!ACTION_TYPES.includes(form.actionType) && <option value={form.actionType}>{nameOf('ruleAction', form.actionType)}</option>}
                </select>
              </label>
              <label className="ui-field">
                <span>{t('Priority')}</span>
                <input
                  type="number"
                  value={form.priority}
                  onChange={(e) => setForm((f) => ({ ...f, priority: e.target.value }))}
                />
              </label>
            </div>
            <label className="ui-inline">
              <input
                type="checkbox"
                checked={form.enabled}
                onChange={(e) => setForm((f) => ({ ...f, enabled: e.target.checked }))}
              />
              <span>{t('Enabled')}</span>
            </label>
            <div className="ui-actions">
              <button type="submit" disabled={isPending}>
                {isPending ? t('Saving...') : editingRule ? t('Save') : t('Add')}
              </button>
              {editingRule && (
                <button type="button" onClick={resetForm} data-tone="ghost">
                  {t('Cancel')}
                </button>
              )}
            </div>
            {saveError && (
              <p className="ui-danger ui-caption ui-flush">{errorMessage(saveError, t('Failed to save rule.'))}</p>
            )}
          </form>
        </section>
      </div>
    </div>
  )
}
