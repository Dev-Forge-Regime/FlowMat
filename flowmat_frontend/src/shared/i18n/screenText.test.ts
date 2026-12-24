import ts from 'typescript'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// Words written straight into a screen (JSX text, a visible attribute, a literal shown in JSX) stay English on the
// Korean screen. New ones fail here. The files that still have some are listed below; a PR that translates one takes
// it off the list. Sentences built in model files have their own check further down.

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

// Sentences the model files build for the screens are seen here: a string with a space and two English words or more
// that is not the text given to t(). Markup (SVG, print pages) is left out. Files still to be done are listed below.
const MODEL_NOT_YET: string[] = [
  'account/model/passwordChange.ts',
  'home/model/notificationModel.ts',
  'inventory/model/bomEffectivity.ts',
  'inventory/model/bomExplosionModel.ts',
  'inventory/model/bomLineTypeModel.ts',
  'inventory/model/bomModel.ts',
  'inventory/model/changeoverModel.ts',
  'inventory/model/countModel.ts',
  'inventory/model/countPlanModel.ts',
  'inventory/model/countSheetModel.ts',
  'inventory/model/disposalCostModel.ts',
  'inventory/model/equipmentHourlyCostModel.ts',
  'inventory/model/equipmentLoadModel.ts',
  'inventory/model/equipmentModel.ts',
  'inventory/model/equipmentScheduleModel.ts',
  'inventory/model/itemCsvModel.ts',
  'inventory/model/locationModel.ts',
  'inventory/model/needsTimingModel.ts',
  'inventory/model/nonconformityModel.ts',
  'inventory/model/qualityOverviewModel.ts',
  'inventory/model/setupAttributesModel.ts',
  'inventory/model/stockAlertModel.ts',
  'inventory/model/stockImportModel.ts',
  'inventory/model/stockModel.ts',
  'inventory/model/storageConditionModel.ts',
  'inventory/model/transferAnalysisModel.ts',
  'inventory/model/versionHistoryModel.ts',
  'inventory/model/warehouseTaskModel.ts',
  'inventory/model/workInstructionModel.ts',
  'organizations/model/organizationModel.ts',
  'project-settings/model/attendanceModel.ts',
  'project-settings/model/premiumModel.ts',
  'runs/model/allocationModel.ts',
  'runs/model/correctionModel.ts',
  'runs/model/crewModel.ts',
  'runs/model/delayText.ts',
  'runs/model/flowRunEventsJson.ts',
  'runs/model/flowRunJson.ts',
  'runs/model/laborCostModel.ts',
  'runs/model/revisionModel.ts',
  'runs/model/runPlan.ts',
  'runs/model/runStepsModel.ts',
  'runs/model/runTiming.ts',
  'runs/model/usageModel.ts',
  'runs/model/workOrderPlanModel.ts',
  'runs/model/workOrderReschedule.ts',
  'runs/model/zoneTime.ts',
  'sequence/model/sequenceModel.ts',
  'workspace/model/canvasActions.ts',
  'workspace/model/canvasDeletion.ts',
  'workspace/model/canvasReadingModel.ts',
  'workspace/model/canvasSave.ts',
  'workspace/model/issueMarks.ts',
  'workspace/model/layoutChecks.ts',
  'workspace/model/lossPercent.ts',
  'workspace/model/processRelations.ts',
  'workspace/model/revisionChanges.ts',
  'workspace/model/runOverlay.ts',
  'workspace/model/shareCard.ts',
  'workspace/model/splitShare.ts',
  'workspace/model/tryFlow.ts',
  'workspace/model/useEditorDocumentActions.ts',
  'workspace/model/useEditorLayerPersistence.ts',
  'workspace/model/useRevisionChanges.ts',
  'workspace/model/useRunOverlay.ts',
  'workspace/model/useWorkflowCanvasActions.ts',
  'workspace/model/useWorkspaceAnnotations.ts',
  'workspace/model/useWorkspaceExport.ts',
  'workspace/model/validationPanelModel.ts',
  'workspace/model/workspaceEditorElements.ts',
  'workspace/model/workspaceSelectionCommands.ts',
  'workspace/model/workspaceTools.ts',
]

/** Markup, a style rule, a media query or a list of class names. */
const notWords = /<|="|\{\s*[a-z-]+\s*:|^\(|^\s*([a-z]+-[a-z{}-]*(\s+|$))+$/

function modelSentences(file: string): string[] {
  const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true)
  const found: string[] = []
  const visit = (node: ts.Node) => {
    // Imports, types and patterns are never shown; neither is the text t() looks up (its values are).
    if (ts.isImportDeclaration(node) || ts.isTypeNode(node) || ts.isRegularExpressionLiteral(node)) return
    if (ts.isCallExpression(node) && ['t', 'nameOf'].includes(node.expression.getText(source))) {
      node.arguments.slice(1).forEach(visit)
      return
    }
    const text = ts.isStringLiteralLike(node) ? node.text
      : ts.isTemplateExpression(node) ? [node.head.text, ...node.templateSpans.map((span) => span.literal.text)].join('{}')
        : null
    if (text !== null && /\S \S/.test(text) && !notWords.test(text) && (text.match(/[A-Za-z]{2,}/g) ?? []).length >= 2) found.push(text)
    ts.forEachChild(node, visit)
  }
  visit(source)
  return found
}

describe('sentences in the model files', () => {
  const found = new Map(files(pages)
    .map((file) => file.slice(pages.length + 1))
    .filter((name) => name.includes('/model/') && name.endsWith('.ts') && !name.includes('.test.')
      && !elsewhere.some((folder) => name.startsWith(folder)))
    .map((name) => [name, modelSentences(join(pages, name))] as const))

  it('go through t(), except in the files still to be translated', () => {
    const unexpected = [...found].filter(([name, words]) => words.length > 0 && !MODEL_NOT_YET.includes(name))
      .map(([name, words]) => `${name}: ${words.slice(0, 5).join(' | ')}`)
    expect(unexpected).toEqual([])
  })

  it('lists no file that is already done', () => {
    expect(MODEL_NOT_YET.filter((name) => !found.get(name)?.length)).toEqual([])
  })
})
