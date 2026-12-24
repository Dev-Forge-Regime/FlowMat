import ts from 'typescript'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// Words written straight into a screen (JSX text, a visible attribute, a literal shown in JSX) stay English on the
// Korean screen. New ones fail here. The files that still have some are listed below; a PR that translates one takes
// it off the list. Sentences built in model files are not seen by this check.

const pages = join(__dirname, '..', '..', 'pages')
/** Other work owns these screens. */
const elsewhere = ['billing/', 'drawing/', 'editor-demo/']
const NOT_YET: string[] = [
  'admin/ui/AdminRoute.tsx',
  'home/ui/HomeRoute.tsx',
  'inventory/ui/BomCostRollup.tsx',
  'inventory/ui/BomExplosion.tsx',
  'inventory/ui/BomWhereUsed.tsx',
  'inventory/ui/CountPlansPanel.tsx',
  'inventory/ui/InspectionStandardsPanel.tsx',
  'inventory/ui/ItemDetail.tsx',
  'inventory/ui/LocationsPanel.tsx',
  'inventory/ui/OpenOrderNeeds.tsx',
  'inventory/ui/QualityPanel.tsx',
  'inventory/ui/StockAlerts.tsx',
  'inventory/ui/StockValueTrend.tsx',
  'inventory/ui/UnitsPanel.tsx',
  'organizations/ui/OrganizationsRoute.tsx',
  'project-settings/ui/HTTPProfileReadinessCheck.tsx',
  'project-settings/ui/HTTPProfilesPanel.tsx',
  'project-settings/ui/IntegrationJobsPanel.tsx',
  'project-settings/ui/LaborPremiumsPanel.tsx',
  'project-settings/ui/NotificationSubscriptionsPanel.tsx',
  'project-settings/ui/PremiumRuleForm.tsx',
  'project-settings/ui/ProjectSettingsRoute.tsx',
  'project-settings/ui/ProjectTimeZonePanel.tsx',
  'project-settings/ui/WorkerAttendance.tsx',
  'project-settings/ui/WorkerAttendancePay.tsx',
  'project-settings/ui/WorkerCalendarsPanel.tsx',
  'project-settings/ui/WorkerLaborPremiums.tsx',
  'project-settings/ui/WorkerLaborRates.tsx',
  'project-settings/ui/WorkerLoadBoard.tsx',
  'rules/ui/RulesRoute.tsx',
  'runs/ui/AllocatedStockMove.tsx',
  'runs/ui/FlowRunEventLog.tsx',
  'runs/ui/FlowRunHttpExecutionPanel.tsx',
  'runs/ui/FlowRunJsonValue.tsx',
  'runs/ui/FlowRunsPanel.tsx',
  'runs/ui/HttpExecutionAttentionPanel.tsx',
  'runs/ui/RunByProductValuePanel.tsx',
  'runs/ui/RunCorrectionsPanel.tsx',
  'runs/ui/RunDetailRoute.tsx',
  'runs/ui/RunEquipmentTimePanel.tsx',
  'runs/ui/RunSetupPanel.tsx',
  'runs/ui/RunWasteDisposalPanel.tsx',
  'runs/ui/WorkOrderBatchPlan.tsx',
  'runs/ui/WorkOrderCrewPicker.tsx',
  'runs/ui/WorkOrderLaborComparison.tsx',
  'runs/ui/WorkOrderLaborCost.tsx',
  'runs/ui/WorkOrderPlanSuggestion.tsx',
  'runs/ui/WorkOrderReadiness.tsx',
  'runs/ui/WorkOrderReschedule.tsx',
  'runs/ui/WorkOrderRunningComparison.tsx',
  'runs/ui/WorkOrderSetupComparison.tsx',
  'runs/ui/WorkOrderWasteEstimate.tsx',
  'runs/ui/WorkOrdersPanel.tsx',
  'runs/ui/WorkflowRevisionComparisonPanel.tsx',
  'templates/ui/TemplatesRoute.tsx',
  'workspace/ui/CanvasEdge.tsx',
  'workspace/ui/CanvasNode.tsx',
  'workspace/ui/ConnectionInspector.tsx',
  'workspace/ui/DiagramGuide.tsx',
  'workspace/ui/EditorElementInspector.tsx',
  'workspace/ui/ExecutionPolicySection.tsx',
  'workspace/ui/GuidedViewsPanel.tsx',
  'workspace/ui/NodePickerPopup.tsx',
  'workspace/ui/PlanActuals.tsx',
  'workspace/ui/ProcessExecutionBindingSection.tsx',
  'workspace/ui/ProcessIndex.tsx',
  'workspace/ui/RequirementsSection.tsx',
  'workspace/ui/RouteProbe.tsx',
  'workspace/ui/SemanticLens.tsx',
  'workspace/ui/SemanticPassport.tsx',
  'workspace/ui/StylePresetMenu.tsx',
  'workspace/ui/TryFlowPanel.tsx',
  'workspace/ui/WorkspaceRoute.tsx',
  'workspace/ui/workspaceRibbon.tsx',
]

const files = (directory: string): string[] => readdirSync(directory, { withFileTypes: true }).flatMap((entry) =>
  entry.isDirectory() ? files(join(directory, entry.name)) : [join(directory, entry.name)])

const visibleAttributes = /^(aria-label|title|placeholder|alt|label|message|legend)$/
/** A word with small letters: LOT, BOM, CSV and HTTP alone read the same in both languages. */
const word = /[A-Z][a-z]+|[a-z]{2,}/

function untranslated(file: string): string[] {
  const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const found: string[] = []
  const shown = (node: ts.Expression | undefined) => {
    if (!node) return
    if (ts.isStringLiteralLike(node)) { if (word.test(node.text)) found.push(node.text) }
    else if (ts.isTemplateExpression(node)) {
      const text = [node.head.text, ...node.templateSpans.map((span) => span.literal.text)].join('{}')
      if (word.test(text)) found.push(text)
    } else if (ts.isConditionalExpression(node)) { shown(node.whenTrue); shown(node.whenFalse) }
    else if (ts.isParenthesizedExpression(node)) shown(node.expression)
    else if (ts.isBinaryExpression(node) && ['&&', '||', '??'].includes(node.operatorToken.getText(source))) shown(node.right)
  }
  const visit = (node: ts.Node) => {
    if (ts.isJsxText(node)) { if (word.test(node.text)) found.push(node.text.replace(/\s+/g, ' ').trim()) }
    else if (ts.isJsxExpression(node) && (ts.isJsxElement(node.parent) || ts.isJsxFragment(node.parent))) shown(node.expression)
    else if (ts.isJsxAttribute(node) && visibleAttributes.test(node.name.getText(source)) && node.initializer) {
      if (ts.isJsxExpression(node.initializer)) shown(node.initializer.expression)
      else if (ts.isStringLiteral(node.initializer)) shown(node.initializer)
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return found
}

describe('text on the screens', () => {
  const found = new Map(files(pages)
    .map((file) => file.slice(pages.length + 1))
    .filter((name) => name.endsWith('.tsx') && !name.includes('.test.') && !elsewhere.some((folder) => name.startsWith(folder)))
    .map((name) => [name, untranslated(join(pages, name))] as const))

  it('goes through t(), except in the files still to be translated', () => {
    const unexpected = [...found].filter(([name, words]) => words.length > 0 && !NOT_YET.includes(name))
      .map(([name, words]) => `${name}: ${words.slice(0, 5).join(' | ')}`)
    expect(unexpected).toEqual([])
  })

  it('lists no file that is already done', () => {
    expect(NOT_YET.filter((name) => !found.get(name)?.length)).toEqual([])
  })
})
