import { LEDGER_TYPES } from '../../pages/inventory/model/ledgerModel'
import { DOWNTIME_TYPES } from '../../pages/inventory/model/equipmentScheduleModel'
import { PURCHASE_STATUSES } from '../../pages/inventory/model/purchaseOrderModel'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { detectLanguage, setLanguageForTest } from './language'
import { ko } from './ko'
import { issueTitle, nameOf, severityWord, t } from './t'
import { ribbonConfig } from '../../widgets/canvas-toolbar/config/ribbonConfig'
import { getWorkflowPaletteDefinitions } from '../../entities/workflow/model/nodeCatalog'
import { ANNOTATION_TOOL_DEFINITIONS, EDITOR_TOOL_DEFINITIONS } from '../../pages/workspace/model/workspaceTools'
import {
  ITEM_STATUSES, ITEM_TYPE_SUGGESTIONS, RESOURCE_CATEGORIES, SEEDED_UNIT_NAMES, UNIT_TYPES,
} from '../../pages/inventory/model/itemOptions'

afterEach(() => setLanguageForTest('en'))

describe('detectLanguage', () => {
  it('takes a stored choice first, then the first browser language FlowMat speaks', () => {
    expect(detectLanguage('ko', ['en-US'])).toBe('ko')
    expect(detectLanguage(null, ['ko-KR', 'en-US'])).toBe('ko')
    expect(detectLanguage(null, ['fr-FR', 'ko'])).toBe('ko')
  })

  it('falls back to English: an English browser, an unknown choice or language, or none', () => {
    expect(detectLanguage(null, ['en-US', 'ko-KR'])).toBe('en')
    expect(detectLanguage('de', ['fr-FR'])).toBe('en')
    expect(detectLanguage(undefined, [])).toBe('en')
  })
})

describe('t', () => {
  it('keeps the English text in English and fills placeholders', () => {
    expect(t('Check workflow')).toBe('Check workflow')
    expect(t('{errors} errors, {warnings} warnings', { errors: 1, warnings: 0 })).toBe('1 errors, 0 warnings')
    expect(issueTitle('REQUIRED_INPUT_UNCONNECTED')).toBeNull()
    expect(severityWord('error')).toBe('error')
  })

  it('speaks Korean when chosen, and shows the English for text it has no Korean for', () => {
    setLanguageForTest('ko')
    expect(t('Check workflow')).toBe('검사')
    expect(t('{errors} errors, {warnings} warnings', { errors: 1, warnings: 0 })).toBe('오류 1개, 경고 0개')
    expect(t('No such text')).toBe('No such text')
    expect(issueTitle('REQUIRED_INPUT_UNCONNECTED')).toBe('필수 입력에 연결이 없음')
    expect(issueTitle('NO_SUCH_CODE')).toBeNull()
    expect(severityWord('warning')).toBe('경고')
  })

  it('names a seeded unit or a stored code in Korean, and leaves a name someone typed as it is', () => {
    expect(nameOf('unit', 'Kilogram')).toBe('Kilogram')
    setLanguageForTest('ko')
    expect(nameOf('unit', 'Kilogram')).toBe('킬로그램')
    expect(nameOf('category', 'material')).toBe('자재')
    expect(nameOf('unit', 'Bottle crate')).toBe('Bottle crate')
  })
})

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return sourceFiles(path)
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : []
  })
}

describe('Korean entries', () => {
  it('cover every text the code passes to t()', () => {
    const missing = new Set<string>()
    for (const file of sourceFiles(join(__dirname, '..', '..'))) {
      for (const match of readFileSync(file, 'utf8').matchAll(/\bt\(\s*'((?:[^'\\]|\\.)*)'/g)) {
        const text = match[1].replace(/\\'/g, "'")
        if (!(text in ko)) missing.add(`${file}: ${text}`)
      }
    }
    expect([...missing]).toEqual([])
  })
})

describe('Korean entries for names that come from configuration', () => {
  it('cover the ribbon, the kinds of step and the drawing tools, which are shown through t()', () => {
    const names = [
      ...ribbonConfig.flatMap((tab) => [tab.label, ...tab.groups.flatMap((group) => [group.label, ...group.buttons.map((button) => button.label)])]),
      ...getWorkflowPaletteDefinitions().flatMap((definition) => [definition.label, definition.description]),
      ...[...ANNOTATION_TOOL_DEFINITIONS, ...EDITOR_TOOL_DEFINITIONS].flatMap((definition) => [definition.label, definition.description]),
    ]
    expect(names.filter((name) => !(name in ko))).toEqual([])
  })

  it('cover the seeded units and the codes the item form stores, which are shown through nameOf()', () => {
    const keys = [
      ...SEEDED_UNIT_NAMES.map((name) => `unit:${name}`),
      ...UNIT_TYPES.map((type) => `unitType:${type}`),
      ...ITEM_TYPE_SUGGESTIONS.map((type) => `itemType:${type}`),
      ...RESOURCE_CATEGORIES.map((category) => `category:${category}`),
      ...ITEM_STATUSES.map((status) => `itemStatus:${status}`),
    ]
    expect(keys.filter((key) => !(key in ko))).toEqual([])
  })

  // Each list is the server's: a code added there needs a word here.
  it.each<[string, readonly string[]]>([
    ['lotStatus', ['available', 'reserved', 'quarantined', 'inspection pending', 'consumed', 'closed']],
    ['purchaseOrderStatus', PURCHASE_STATUSES],
    ['ledgerType', LEDGER_TYPES],
    ['downtimeType', DOWNTIME_TYPES],
    ['equipmentStatus', ['active', 'inactive', 'maintenance']],
    ['priority', ['low', 'normal', 'high', 'urgent']],
    ['runEvent', ['run_started', 'run_finished', 'run_failed', 'step_created', 'step_scheduled', 'step_started', 'step_completed',
      'step_failed', 'step_skipped', 'step_cancelled', 'step_retried', 'step_retry_scheduled', 'step_timed_out', 'step_overdue',
      'connection_delay', 'connection_filtered', 'gateway_routed', 'transfer_loss', 'run_cancelled', 'join_arrived', 'steps_unavailable']],
    ['ruleTarget', ['project', 'workflow', 'process', 'process_io', 'process_connection', 'item', 'inventory', 'run']],
    ['ruleCondition', ['expression', 'always', 'never']],
    ['ruleAction', ['validate', 'block', 'reject']],
    ['nodeType', ['process', 'equipment', 'storage', 'input', 'output', 'exclusive', 'join', 'split']],
    ['role', ['owner', 'admin', 'editor', 'viewer', 'member']],
    ['orgType', ['personal', 'team']],
    ['countPlanStatus', ['open', 'recount_required', 'submitted']],
    ['workflowStatus', ['active', 'deleted']],
    ['ncrActionStatus', ['open', 'done', 'cancelled']],
    ['ncrAction', ['correction', 'corrective', 'preventive']],
    ['warehouseTaskStatus', ['open', 'done', 'cancelled']],
    ['warehouseTaskType', ['putaway', 'pick']],
    ['instructionStatus', ['draft', 'released', 'retired']],
    ['allocationStatus', ['open', 'closed']],
    ['userStatus', ['active', 'dormant', 'locked', 'withdrawn']],
    ['projectStatus', ['active', 'deleted']],
    ['httpTransport', ['PENDING', 'SUCCEEDED', 'HTTP_REJECTED', 'RESPONSE_REJECTED', 'TRANSPORT_FAILED', 'OUTCOME_UNKNOWN']],
    ['httpApply', ['PENDING', 'APPLIED', 'APPLY_FAILED', 'LATE']],
    ['revisionStatus', ['published', 'retired']],
    ['inspectionResult', ['pass', 'fail']],
    ['ncrStatus', ['open', 'closed', 'cancelled']],
    ['runStatus', ['running', 'finished', 'cancelled', 'failed']],
    ['stepStatus', ['planned', 'running', 'completed', 'failed', 'cancelled', 'skipped']],
  ])('cover every %s code', (group, codes) => {
    expect(codes.filter((code) => !(`${group}:${code}` in ko))).toEqual([])
  })
})
