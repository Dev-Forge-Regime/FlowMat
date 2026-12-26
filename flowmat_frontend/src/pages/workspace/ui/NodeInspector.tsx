import { useEffect, useMemo, useRef, useState } from 'react'
import { ExecutionPolicySection } from './ExecutionPolicySection'
import { RequirementsSection } from './RequirementsSection'
import { ProcessExecutionBindingSection } from './ProcessExecutionBindingSection'
import { WebhookExecutorSection } from './WebhookExecutorSection'
import { ExecutorSettingsSection } from './ExecutorSettingsSection'
import { askConfirm } from '../../../shared/ui/ask'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { keepEdits } from '../../../shared/lib/keepEdits'
import { useItemsQuery } from '../../../entities/catalog/api/useItemsQuery'
import { useUnitsQuery } from '../../../entities/catalog/api/useUnitsQuery'
import { getWorkflowNodeDefinition, getWorkflowPaletteDefinitions } from '../../../entities/workflow/model/nodeCatalog'
import {
  applyItemDefaults,
  createDefaultPortFormState,
  hasValidPortSelection,
  portNeedsMeasure,
  isValidSchemaJson,
  needsMorePortFields,
  toCreateProcessIoInput,
  toPortFormState,
  toUpdateProcessIoInput,
  type PortFormState,
} from '../../../entities/workflow/model/portPolicy'
import type {
  CanvasNodeViewModel,
  CanvasPortViewModel,
  FlowRuleViewModel,
  UpdateProcessInput,
  CreateProcessIoInput,
  UpdateProcessIoInput,
  RuleTargetInput,
} from '../../../entities/workflow/model/types'
import { declaredAttributes, useConditionCheck } from '../../../shared/lib/conditionLanguage'
import {
  forgetForm, formKey, formSaved, isChanged, keepForm, keptForm, same, trackSaving, unsavedParts, useUnsavedForms, type KeptForm,
} from '../model/unsavedForms'
import { UnsavedNotice } from './UnsavedNotice'
import { ConditionCheckNote, conditionProblem } from './ConditionCheckNote'
import { t, nameOf } from '../../../shared/i18n/t'

interface Props {
  node: CanvasNodeViewModel | null
  selectedPort: CanvasPortViewModel | null
  rules: FlowRuleViewModel[]
  onNodeSubmit(input: UpdateProcessInput): Promise<void>
  onNodeDelete(processId: string): Promise<void>
  /** Resolves with the port made. */
  onPortCreate(input: CreateProcessIoInput): Promise<{ processIoId: string }>
  onPortUpdate(input: UpdateProcessIoInput): Promise<void>
  onPortDelete(processIoId: string): Promise<void>
  /** How many connections go with a port when it is deleted. */
  connectionsOfPort(processIoId: string): number
  onOpenRuleBuilder(target: RuleTargetInput): void
  /** The process's connections, read only, shown under its fields (the one detail place, as archify keeps it). */
  connections?: React.ReactNode
}

const COLOR_OPTIONS = ['slate', 'sky', 'emerald', 'amber', 'violet', 'rose', 'gray']
const IO_TYPE_OPTIONS = ['material', 'signal', 'energy', 'labor', 'data']

const NO_NODE = { name: '', nodeType: 'process', colorScheme: 'slate', description: '' }

type NodeForm = typeof NO_NODE
type NodeField = keyof NodeForm

const nodeFieldsKey = (nodeId: string) => formKey(nodeId, 'fields')
/** A port's form, or the new port's of one direction, as each was opened. */
const portFormKey = (nodeId: string, portId: string | null, direction: 'input' | 'output' = 'input') =>
  formKey(nodeId, portId ? `port:${portId}` : `new-${direction}`)

function toNodeForm(node: CanvasNodeViewModel) {
  return { name: node.name, nodeType: node.nodeType, colorScheme: node.colorScheme, description: node.description ?? '' }
}

export function NodeInspector({
  node,
  selectedPort,
  onNodeSubmit,
  onNodeDelete,
  onPortCreate,
  onPortUpdate,
  onPortDelete,
  connectionsOfPort,
  connections,
}: Props) {
  const paletteDefinitions = useMemo(() => getWorkflowPaletteDefinitions(), [])
  const [nodeForm, setNodeForm] = useState(NO_NODE)
  const { name: processName, nodeType, colorScheme, description: processDesc } = nodeForm
  const [noPort] = useState(createDefaultPortFormState)
  const [portForm, setPortForm] = useState<PortFormState>(noPort)
  // The canvas gives a new `node` whenever anything on it is saved, by this user or another, often while these forms are
  // being filled. So each form remembers the saved values it started from, and takes in only what the user has not changed.
  const nodeSaved = useRef({ id: '', form: NO_NODE })
  const portSaved = useRef<PortFormState>(portForm)
  const portKey = useRef<string | null>(null)
  /** Which of these forms came back with what was typed before something else was selected. */
  const [cameBack, setCameBack] = useState({ node: false, port: false })
  const portShownFor = useRef<{ nodeId: string | null; portId: string | null }>({ nodeId: null, portId: null })
  /** Set while a new port is being written, and replaced at each change to it. */
  const newPort = useRef<object | null>(null)
  /** The port made last on this process: said above the form, which is empty again for the next one. */
  const [made, setMade] = useState<{ processIoId: string; name: string } | null>(null)
  const waitingForms = useUnsavedForms((state) => state.forms)
  /** Why a field that was left could not be saved. Kept with the form: the answer may come after the process was left. */
  const reasons = waitingForms[nodeFieldsKey(node?.id ?? '')]?.reasons ?? {}
  /** The value of each field on its way, by process and field, and the saves in the order they were asked for. */
  const sending = useRef(new Map<string, string>())
  /** One of the process form's own buttons is being pressed; it saves or deletes the whole process itself. */
  const pressingButton = useRef(false)
  const lastSave = useRef<Promise<unknown>>(Promise.resolve())
  // The less common fields open and fold with what the port needs until the person says otherwise: true once they opened
  // them, false once they folded ones the port needs. Another port or item is shown what it needs again.
  const [morePortChoice, setMorePortChoice] = useState<boolean | null>(null)
  const needsMoreFields = needsMorePortFields(portForm)
  const morePortFields = morePortChoice ?? needsMoreFields
  const editingPortId = portForm.processIoId
  const portSectionRef = useRef<HTMLElement>(null)
  const portItemRef = useRef<HTMLSelectElement>(null)
  const [portError, setPortError] = useState<string | null>(null)
  // The port's own draft schema names the attrs its rule may read; while the schema is not valid there is nothing to check.
  const ruleDeclared = useMemo(() => (isValidSchemaJson(portForm.schemaJson) ? declaredAttributes(portForm.schemaJson) : null),
    [portForm.schemaJson])
  const ruleReport = useConditionCheck(portForm.validationRule, ruleDeclared)

  const projectId = node?.projectId ?? ''
  const itemsQuery = useItemsQuery(projectId)
  // Inactive units too, so an item that still uses one gets its code.
  const units = useUnitsQuery(true).data ?? []
  const itemOptions = itemsQuery.data ?? []
  const allPorts = useMemo(() => (node ? [...node.inputs, ...node.outputs] : []), [node])

  useEffect(() => {
    if (!node) return
    const saved = toNodeForm(node)
    const before = nodeSaved.current
    nodeSaved.current = { id: node.id, form: saved }
    if (before.id === node.id) {
      setNodeForm((current) => keepEdits(before.form, current, saved))
      return
    }
    const kept = keptForm<NodeForm>(nodeFieldsKey(node.id))
    setNodeForm(kept ? keepEdits(kept.start, kept.form, saved) : saved)
    setCameBack((now) => ({ ...now, node: isChanged(kept) }))
  }, [node])

  // What differs from what is saved waits with its process when something else is selected.
  useEffect(() => {
    const { id, form } = nodeSaved.current
    if (!id || nodeForm === NO_NODE) return
    if (same(form, nodeForm)) forgetForm(nodeFieldsKey(id))
    else keepForm(nodeFieldsKey(id), { start: form, form: nodeForm, reasons: keptForm(nodeFieldsKey(id))?.reasons })
  }, [nodeForm])

  useEffect(() => {
    const nodeId = node?.id ?? null
    const ownPort = selectedPort && selectedPort.processId === nodeId ? selectedPort : null
    const portId = ownPort?.processIoId ?? null
    const shown = portShownFor.current
    portShownFor.current = { nodeId, portId }
    const asked = shown.nodeId !== nodeId || (portId !== null && portId !== shown.portId)
    // A new port has nothing saved to take in; it stays until it is created or something else is chosen.
    if (!asked && newPort.current) return
    newPort.current = null
    if (asked) setMade(null)

    const before = portSaved.current
    const kept = asked ? undefined : allPorts.find((port) => port.processIoId === before.processIoId)
    // The port asked for, else what was being typed here last, else the first port.
    const typed = asked && !ownPort && nodeId ? unsavedParts(nodeId).filter((part) => /^(port:|new-)/.test(part)).slice(-1)[0] : undefined
    const typedPort = allPorts.find((one) => `port:${one.processIoId}` === typed)
    const typedNew = typed?.startsWith('new-') ? (typed === 'new-output' ? 'output' : 'input') : null
    const port = kept ?? ownPort ?? (typedNew ? null : typedPort ?? allPorts[0] ?? null)
    const saved = port ? toPortFormState(port) : createDefaultPortFormState(typedNew ?? 'input')
    portSaved.current = saved
    portKey.current = nodeId ? portFormKey(nodeId, port?.processIoId ?? null, typedNew ?? 'input') : null
    if (kept) {
      setPortForm((current) => keepEdits(before, current, saved))
      return
    }
    const waiting = portKey.current ? keptForm<PortFormState>(portKey.current) : undefined
    if (typedNew) newPort.current = {}
    setPortForm(waiting ? keepEdits(waiting.start, waiting.form, saved) : saved)
    setCameBack((now) => ({ ...now, port: isChanged(waiting) }))
    setMorePortChoice((choice) => choice || null)
  }, [node, selectedPort, allPorts])

  useEffect(() => {
    if (!portKey.current || portForm === noPort) return
    if (same(portSaved.current, portForm)) forgetForm(portKey.current)
    else keepForm(portKey.current, { start: portSaved.current, form: portForm })
  }, [noPort, portForm])

  if (!node) return null

  const selectedDefinition = getWorkflowNodeDefinition(nodeType)

  /** One save at a time, in the order asked for: two at once could each put back what the other changed. */
  function saveNode(input: UpdateProcessInput): Promise<void> {
    const save = lastSave.current.then(() => onNodeSubmit(input))
    lastSave.current = save.catch(() => undefined)
    return trackSaving(save)
  }

  const fieldInput = (field: NodeField, value: string): UpdateProcessInput => {
    const processId = node!.id
    if (field === 'name') return { processId, processName: value }
    if (field === 'description') return { processId, processDesc: value }
    if (field === 'colorScheme') return { processId, colorScheme: value }
    const definition = getWorkflowNodeDefinition(value)
    return { processId, nodeType: definition.nodeType, processType: definition.processType }
  }

  /** Saves a field as soon as it is left, so what was typed is not lost by going on to something else. */
  async function saveField(field: NodeField) {
    const processId = node!.id
    const written = nodeForm[field]
    const value = field === 'name' || field === 'description' ? written.trim() : written
    const saved = nodeSaved.current.form[field]
    const sendKey = `${processId} ${field}`
    const answered = ({ [field]: _, ...rest }: Record<string, string>) => rest
    /** The form as it waits in the store, whichever process is shown by now. */
    const updateWaiting = (change: (waiting: KeptForm<NodeForm>) => KeptForm<NodeForm>) => {
      const waiting = keptForm<NodeForm>(nodeFieldsKey(processId))
      if (!waiting) return
      const next = change(waiting)
      if (isChanged(next)) keepForm(nodeFieldsKey(processId), next)
      else forgetForm(nodeFieldsKey(processId))
    }
    const clearReason = () => updateWaiting((waiting) => ({ ...waiting, reasons: answered(waiting.reasons ?? {}) }))
    if (field === 'name' && !value) {
      setNodeForm((current) => ({ ...current, name: saved }))
      clearReason()
      return
    }
    if (value !== written) setNodeForm((current) => (current[field] === written ? { ...current, [field]: value } : current))
    if (value === (sending.current.get(sendKey) ?? saved)) {
      if (value === saved) clearReason()
      return
    }
    sending.current.set(sendKey, value)
    try {
      await saveNode(fieldInput(field, value))
      updateWaiting((waiting) => ({ ...waiting, start: { ...waiting.start, [field]: value }, reasons: answered(waiting.reasons ?? {}) }))
      if (nodeSaved.current.id === processId) {
        nodeSaved.current.form = { ...nodeSaved.current.form, [field]: value }
        setNodeForm((current) => ({ ...current }))
      }
    } catch (error) {
      const reason = errorMessage(error, t('Failed to update node.'))
      updateWaiting((waiting) => ({ ...waiting, reasons: { ...waiting.reasons, [field]: reason } }))
    } finally {
      if (sending.current.get(sendKey) === value) sending.current.delete(sendKey)
    }
  }

  /** Leaving a field saves it, except by pressing one of the form's own buttons, which save or delete the whole process. */
  const saveOnLeave = (field: NodeField) => (event: React.FocusEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    if (pressingButton.current && event.relatedTarget instanceof HTMLButtonElement && event.currentTarget.form?.contains(event.relatedTarget)) return
    void saveField(field)
  }
  const notSaved = (field: NodeField) => reasons[field]
    ? { 'aria-invalid': true, 'aria-describedby': `node-${field}-error` } : {}
  const whyNotSaved = (field: NodeField) => reasons[field] && (
    <small id={`node-${field}-error`} role="alert" className="ui-danger">
      {field === 'name' ? t('The name is not saved: {reason}', { reason: reasons[field] }) : t('Not saved: {reason}', { reason: reasons[field] })}
    </small>
  )

  async function handleNodeSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()

    const processId = node!.id
    const sent = { ...nodeForm, name: processName.trim(), description: processDesc.trim() }
    setNodeForm(sent)
    try {
      await saveNode({
        processId,
        processName: sent.name,
        nodeType: selectedDefinition.nodeType,
        processType: selectedDefinition.processType,
        colorScheme: colorScheme.trim().toLowerCase(),
        processDesc: sent.description,
      })
    } catch {
      // Said above the canvas; what was typed stays here.
      return
    }
    formSaved(nodeFieldsKey(processId), sent)
    if (nodeSaved.current.id !== processId) return
    nodeSaved.current.form = sent
    setNodeForm((current) => ({ ...current }))
  }

  async function handlePortSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!hasValidPortSelection(portForm)) return
    setPortError(null)
    const sent = portForm
    const written = newPort.current
    const sentKey = portKey.current!
    const stillShown = () => portSaved.current.processIoId === sent.processIoId && (sent.processIoId !== null || newPort.current === written)
    try {
      if (sent.processIoId) {
        await trackSaving(onPortUpdate(toUpdateProcessIoInput(sent)))
        formSaved(sentKey, sent)
        if (stillShown()) portSaved.current = sent
      } else {
        const port = await trackSaving(onPortCreate(toCreateProcessIoInput(node!.id, sent)))
        if (keptForm<PortFormState>(sentKey)?.form === sent) forgetForm(sentKey)
        if (nodeSaved.current.id !== node!.id) return
        setMade({ processIoId: port.processIoId, name: sent.ioName || port.processIoId })
        // Ready for the next port, not for changing one that is there: whoever goes on typing adds a port. Unless the next
        // one is being written already.
        if (stillShown()) startNewPort(sent.direction)
      }
    } catch (error) {
      if (stillShown()) setPortError(errorMessage(error, t('Could not save port.')))
    }
  }

  /** Shows a port, or a new one, with what was typed for it before if that is not saved yet. */
  function showPort(saved: PortFormState) {
    const key = portFormKey(node!.id, saved.processIoId, saved.direction)
    const waiting = keptForm<PortFormState>(key)
    newPort.current = saved.processIoId ? null : {}
    portSaved.current = saved
    portKey.current = key
    setPortForm(waiting ? keepEdits(waiting.start, waiting.form, saved) : saved)
    setCameBack((now) => ({ ...now, port: isChanged(waiting) }))
    setMorePortChoice((choice) => choice || null)
  }

  function discardPort() {
    if (portKey.current) forgetForm(portKey.current)
    setPortError(null)
    showPort(portSaved.current)
  }

  async function handlePortDelete() {
    if (!editingPortId) return
    const name = portSaved.current.ioName || editingPortId
    const count = connectionsOfPort(editingPortId)
    const message = count === 0 ? t('Delete the port {name}? It cannot be undone.', { name })
      : count === 1 ? t('Delete the port {name} and its 1 connection? It cannot be undone.', { name })
        : t('Delete the port {name} and its {count} connections? It cannot be undone.', { name, count })
    if (!await askConfirm({ message, action: t('Delete Port'), danger: true })) return
    await onPortDelete(editingPortId)
    forgetForm(portFormKey(node!.id, editingPortId))
    if (portSaved.current.processIoId !== editingPortId) return
    showPort(createDefaultPortFormState())
    newPort.current = null
  }

  const portName = (processIoId: string) => allPorts.find((port) => port.processIoId === processIoId)?.name || processIoId

  function selectPortForEdit(port: CanvasPortViewModel) {
    setPortError(null)
    setMade(null)
    showPort(toPortFormState(port))
  }

  function startNewPort(direction: 'input' | 'output') {
    setPortError(null)
    showPort(createDefaultPortFormState(direction))
    // The form is below the node's own fields, often out of sight.
    requestAnimationFrame(() => {
      portSectionRef.current?.scrollIntoView({ block: 'start' })
      portItemRef.current?.focus({ preventScroll: true })
    })
  }

  function handleItemChange(itemId: string) {
    const nextItem = itemOptions.find((item) => item.itemId === itemId)
    const unitCode = units.find((unit) => unit.unitId === nextItem?.unitId)?.unitCode
    setPortForm((current) => applyItemDefaults({ ...current, itemId }, nextItem, unitCode))
    setMorePortChoice((choice) => choice || null)
  }

  return (
    <div className="inspector">
      <h3 className="inspector__title">{node.name}</h3>
      <dl className="inspector__fields">
        <dt>{t('Type')}</dt>
        <dd>{nameOf('nodeType', node.nodeType)}</dd>
        <dt>{t('Status')}</dt>
        <dd>{nameOf('processStatus', node.status)}</dd>
        <dt>{t('Color')}</dt>
        <dd>{nameOf('color', node.colorScheme)}</dd>
        <dt>{t('Position')}</dt>
        <dd>
          x {node.position.x.toFixed(0)} | y {node.position.y.toFixed(0)}
        </dd>
      </dl>
      {connections}

      <form
        onSubmit={handleNodeSubmit}
        className="ui-stack ui-detail ui-group"
      >
        {cameBack.node && !same(toNodeForm(node), nodeForm) && <UnsavedNotice onDiscard={() => setNodeForm(nodeSaved.current.form)} />}
        <label className="ui-field">
          <span>{t('Name')}</span>
          <input value={processName} {...notSaved('name')} onBlur={saveOnLeave('name')}
            onChange={(event) => setNodeForm((current) => ({ ...current, name: event.target.value }))} />
        </label>
        {whyNotSaved('name')}

        <label className="ui-field">
          <span>{t('Node Type')}</span>
          <select value={nodeType} {...notSaved('nodeType')} onBlur={saveOnLeave('nodeType')}
            onChange={(event) => setNodeForm((current) => ({ ...current, nodeType: event.target.value }))}>
            {paletteDefinitions.map((definition) => (
              <option key={definition.nodeType} value={definition.nodeType}>
                {t(definition.label)}
              </option>
            ))}
          </select>
        </label>
        {whyNotSaved('nodeType')}

        <label className="ui-field">
          <span>{t('Color')}</span>
          <select value={colorScheme} {...notSaved('colorScheme')} onBlur={saveOnLeave('colorScheme')}
            onChange={(event) => setNodeForm((current) => ({ ...current, colorScheme: event.target.value }))}>
            {COLOR_OPTIONS.map((option) => (
              <option key={option} value={option}>
                {nameOf('color', option)}
              </option>
            ))}
          </select>
        </label>
        {whyNotSaved('colorScheme')}

        <label className="ui-field">
          <span>{t('Description')}</span>
          <textarea
            rows={4}
            value={processDesc}
            {...notSaved('description')}
            onBlur={saveOnLeave('description')}
            onChange={(event) => setNodeForm((current) => ({ ...current, description: event.target.value }))}
          />
        </label>
        {whyNotSaved('description')}

        <div className="ui-control-row" onPointerDown={() => {
          pressingButton.current = true
          const over = () => { pressingButton.current = false }
          window.addEventListener('pointerup', over, { once: true })
          window.addEventListener('pointercancel', over, { once: true })
        }}>
          <button type="submit">{t('Save Node')}</button>
          <button
            type="button"
            onClick={() => void onNodeDelete(node.id)}
            data-tone="danger"
          >
            {t('Delete Node')}
          </button>
        </div>
      </form>

      <section className="inspector__section">
        <div className="ws-ports-head">
          <h4 className="ui-flush">{t('Ports')}</h4>
          <div className="ui-flex-row">
            <button type="button" onClick={() => startNewPort('input')}>
              {t('Add Input')}
            </button>
            <button type="button" onClick={() => startNewPort('output')}>
              {t('Add Output')}
            </button>
          </div>
        </div>

        {allPorts.length === 0 ? (
          <p className="panel-placeholder ui-fold-more">
            {t('No ports yet. Add one to create explicit connection handles.')}
          </p>
        ) : (
          <div className="ui-grid ui-fold-more">
            {allPorts.map((port) => (
              <button
                key={port.id}
                type="button"
                onClick={() => selectPortForEdit(port)}
                className={`inspector__port-row ${editingPortId === port.processIoId ? 'inspector__port-row--selected' : ''}`}
              >
                <span className="inspector__port-name">{port.name}</span>
                <span className="inspector__port-unit">{t(port.direction)}</span>
                {port.unit && <span className="inspector__port-unit">{port.unit}</span>}
                {editingPortId !== port.processIoId && isChanged(waitingForms[portFormKey(node.id, port.processIoId)])
                  && <span className="inspector__port-badge">{t('not saved yet')}</span>}
                {port.required && <span className="inspector__port-badge">{t('required')}</span>}
              </button>
            ))}
          </div>
        )}
      </section>

      <section ref={portSectionRef} className="inspector__section ui-detail">
        <h4 className="ui-bar--flush">{editingPortId ? t('Edit port {name}', { name: portName(editingPortId) }) : t('Create Port')}</h4>
        {made && (
          <div className="ui-para">
            <p role="status" className="inspector-hint">{t('Made the port {name}.', { name: made.name })}</p>
            <button type="button" disabled={!allPorts.some((port) => port.processIoId === made.processIoId)} onClick={() => {
              const port = allPorts.find((one) => one.processIoId === made.processIoId)
              if (port) selectPortForEdit(port)
            }}>{t('Change it')}</button>
          </div>
        )}
        {itemsQuery.isLoading ? (
          <p className="panel-placeholder">{t('Loading project items...')}</p>
        ) : (
          <form onSubmit={handlePortSubmit} className="ui-stack"
            onChangeCapture={() => { if (!editingPortId) newPort.current = {} }}>
            {cameBack.port && portKey.current && isChanged(waitingForms[portKey.current]) && <UnsavedNotice onDiscard={discardPort} />}
            <label className="ui-field">
              <span>{t('Direction')}</span>
              <select
                value={portForm.direction}
                onChange={(event) =>
                  setPortForm((current) => ({
                    ...current,
                    direction: event.target.value as 'input' | 'output',
                    colorScheme:
                      event.target.value === 'input'
                        ? current.colorScheme === 'emerald'
                          ? 'sky'
                          : current.colorScheme
                        : current.colorScheme === 'sky'
                          ? 'emerald'
                          : current.colorScheme,
                  }))
                }
              >
                <option value="input">{t('input')}</option>
                <option value="output">{t('output')}</option>
              </select>
            </label>

            <label className="ui-field">
              <span>{t('Item')}</span>
              <select ref={portItemRef} value={portForm.itemId} onChange={(event) => handleItemChange(event.target.value)}>
                <option value="">{t('No item (data, file, API…)')}</option>
                {itemOptions.map((item) => (
                  <option key={item.itemId} value={item.itemId}>
                    {item.itemName} ({item.itemCode})
                  </option>
                ))}
              </select>
              {itemOptions.length === 0 && (
                <span className="inspector-hint">{t('This project has no catalog items; the port describes what flows by resource type and schema.')}</span>
              )}
            </label>

            <label className="ui-field">
              <span>{t('Port Name')}</span>
              <input maxLength={100} value={portForm.ioName} onChange={(event) => setPortForm((current) => ({ ...current, ioName: event.target.value }))} />
            </label>

            <div className="ws-field-pair">
              <label className="ui-field">
                <span>{t('Quantity')}</span>
                <input
                  type="number"
                  min="0"
                  step="0.0001"
                  required={portNeedsMeasure(portForm)}
                  value={portForm.quantity}
                  onChange={(event) => setPortForm((current) => ({ ...current, quantity: event.target.value }))}
                />
              </label>

              <label className="ui-field">
                <span>{t('Unit')}</span>
                <input maxLength={20} required={portNeedsMeasure(portForm)} value={portForm.unit} onChange={(event) => setPortForm((current) => ({ ...current, unit: event.target.value }))} />
              </label>
            </div>

            <small className="inspector-hint">
              {portNeedsMeasure(portForm)
                ? t('Material, product and item ports need a quantity and unit.')
                : t('Quantity and unit are optional for this resource type; a quantity needs a unit.')}
            </small>

            <label className="ui-field">
              <span>{t('Required')}</span>
              <select value={portForm.requiredYn} onChange={(event) => setPortForm((current) => ({ ...current, requiredYn: event.target.value as 'Y' | 'N' }))}>
                <option value="Y">{t('Y — must be connected')}</option>
                <option value="N">{t('N — from stock, or not needed')}</option>
              </select>
            </label>

            {/* A plain material port with an item needs only the fields above; the rest open when the port uses them. */}
            <details className="inspector__more" open={morePortFields}>
              {/* A press (or Enter) is the person's choice. The toggle event is not: it also comes, late, when the port's needs open it. */}
              <summary onClick={(event) => {
                event.preventDefault()
                setMorePortChoice(!morePortFields || (needsMoreFields ? false : null))
              }}>{t('More settings')}</summary>
              <div className="ui-stack ui-fold-more">
                <label className="ui-field">
                  <span>{t('I/O Type')}</span>
                  <select value={portForm.ioType} onChange={(event) => setPortForm((current) => ({
                    ...current,
                    ioType: event.target.value,
                    resourceType: current.resourceType === current.ioType ? event.target.value : current.resourceType,
                  }))}>
                    {IO_TYPE_OPTIONS.map((option) => (
                      <option key={option} value={option}>
                        {nameOf('ioType', option)}
                      </option>
                    ))}
                  </select>
                </label>

                <div className="ws-field-pair">
                  <label className="ui-field">
                    <span>{t('Role')}</span>
                    <input maxLength={50} value={portForm.role} onChange={(event) => setPortForm((current) => ({ ...current, role: event.target.value }))} placeholder={t('feed, product...')} />
                  </label>
                  <label className="ui-field">
                    <span>{t('Resource Type')}</span>
                    <input maxLength={50} value={portForm.resourceType} onChange={(event) => setPortForm((current) => ({ ...current, resourceType: event.target.value }))} />
                  </label>
                </div>

                <label className="ui-field">
                  <span>{t('Formula')}</span>
                  <input value={portForm.formula} onChange={(event) => setPortForm((current) => ({ ...current, formula: event.target.value }))} />
                </label>

                <label className="ui-field">
                  <span>{t('Data schema (JSON object contract)')}</span>
                  <textarea value={portForm.schemaJson} onChange={(event) => setPortForm((current) => ({ ...current, schemaJson: event.target.value }))} rows={4} aria-invalid={!isValidSchemaJson(portForm.schemaJson)} />
                  {!isValidSchemaJson(portForm.schemaJson) && <small role="alert">{t('Enter an object schema with valid properties and required names.')}</small>}
                </label>

                <label className="ui-field">
                  <span>{t('Validation rule')}</span>
                  <input maxLength={2000} value={portForm.validationRule} onChange={(event) => setPortForm((current) => ({ ...current, validationRule: event.target.value }))}
                    aria-invalid={conditionProblem(ruleReport) ? true : undefined} aria-describedby="port-rule-check" />
                  <ConditionCheckNote id="port-rule-check" report={ruleReport} />
                </label>

                <label className="ui-field">
                  <span>{t('Color')}</span>
                  <select value={portForm.colorScheme} onChange={(event) => setPortForm((current) => ({ ...current, colorScheme: event.target.value }))}>
                    {COLOR_OPTIONS.map((option) => (
                      <option key={option} value={option}>
                        {nameOf('color', option)}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="ui-field">
                  <span>{t('Allow Shortage')}</span>
                  <select value={portForm.allowShortageYn} onChange={(event) => setPortForm((current) => ({ ...current, allowShortageYn: event.target.value as 'Y' | 'N' }))}>
                    <option value="N">N</option>
                    <option value="Y">Y</option>
                  </select>
                </label>
              </div>
            </details>

            <div className="ui-control-row">
              {portError && <p role="alert" className="ui-danger">{portError}</p>}
              <button type="submit" disabled={!hasValidPortSelection(portForm)}>
                {editingPortId ? t('Save Port') : t('Create Port')}
              </button>
              {editingPortId && (
                <button
                  type="button"
                  onClick={() => void handlePortDelete()}
                  data-tone="danger"
                >
                  {t('Delete Port')}
                </button>
              )}
            </div>
          </form>
        )}
      </section>

      {!['exclusive', 'join', 'split'].includes(node.nodeType.toLowerCase()) &&
        <RequirementsSection key={`req-${node.id}`} processId={node.id} projectId={node.projectId} />}
      <ExecutionPolicySection key={node.id} processId={node.id} />
      {!['exclusive', 'join', 'split'].includes(node.nodeType.toLowerCase()) && <ProcessExecutionBindingSection
        key={`http-${node.id}`} processId={node.id} projectId={node.projectId} outputs={node.outputs} />}
      {!['exclusive', 'join', 'split'].includes(node.nodeType.toLowerCase()) && <ExecutorSettingsSection
        key={`settings-${node.id}`} processId={node.id} projectId={node.projectId} />}
      {!['exclusive', 'join', 'split'].includes(node.nodeType.toLowerCase()) && <WebhookExecutorSection
        key={`webhook-${node.id}`} processId={node.id} projectId={node.projectId} />}
    </div>
  )
}
