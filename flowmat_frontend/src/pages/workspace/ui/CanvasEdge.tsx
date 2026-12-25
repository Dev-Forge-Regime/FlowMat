import {
  BaseEdge,
  EdgeLabelRenderer,
  EdgeToolbar,
  getBezierPath,
  getSmoothStepPath,
  getStraightPath,
  Position,
  type EdgeProps,
} from '@xyflow/react'
import type { CSSProperties } from 'react'
import type { CanvasEdgeViewModel } from '../../../entities/workflow/model/types'
import { useCanvasInteractionStore } from '../model/canvasInteractionStore'
import { issueMarkLabel, useIssueMarksStore } from '../model/issueMarks'
import { useLoopMarksStore } from '../model/loopMarks'
import { useTryFlowStore } from '../model/tryFlow'
import { t } from '../../../shared/i18n/t'
import { EdgeLoopMark } from './LoopMark'

type CanvasEdgeComponentProps = Omit<EdgeProps, 'data'> & {
  data: CanvasEdgeViewModel
}

/** Each kind of connection's colour and dash; the SVG export draws with the same ones. */
export const CONNECTION_TYPE_STYLE: Record<string, { stroke: string; strokeDasharray?: string }> = {
  material: { stroke: '#94a3b8' },
  material_flow: { stroke: '#94a3b8' },
  fluid_flow: { stroke: '#38bdf8' },
  energy_flow: { stroke: '#fbbf24', strokeDasharray: '6 3' },
  data_flow: { stroke: '#a78bfa' },
  event_flow: { stroke: '#a78bfa', strokeDasharray: '4 2' },
  control_flow: { stroke: '#f87171', strokeDasharray: '8 4' },
  human_flow: { stroke: '#34d399' },
  equipment_flow: { stroke: '#fb923c' },
}

function resolveEdgePath(
  connectionType: string,
  params: {
    sourceX: number
    sourceY: number
    sourcePosition: Position
    targetX: number
    targetY: number
    targetPosition: Position
  }
): ReturnType<typeof getBezierPath> {
  const { sourceX, sourceY, sourcePosition, targetX, targetY, targetPosition } = params

  if (connectionType === 'control_flow' || connectionType === 'energy_flow') {
    return getStraightPath({ sourceX, sourceY, targetX, targetY })
  }

  if (
    connectionType === 'material' ||
    connectionType === 'material_flow' ||
    connectionType === 'fluid_flow' ||
    connectionType === 'human_flow' ||
    connectionType === 'equipment_flow'
  ) {
    return getSmoothStepPath({
      sourceX,
      sourceY,
      sourcePosition,
      targetX,
      targetY,
      targetPosition,
      borderRadius: 8,
    })
  }

  return getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
  })
}

export function CanvasEdge({
  id,
  sourceX,
  sourceY,
  sourcePosition,
  targetX,
  targetY,
  targetPosition,
  selected,
  data: edge,
}: CanvasEdgeComponentProps) {
  const [edgePath, labelX, labelY] = resolveEdgePath(edge.connectionType, {
    sourceX,
    sourceY,
    sourcePosition: sourcePosition ?? Position.Right,
    targetX,
    targetY,
    targetPosition: targetPosition ?? Position.Left,
  })

  const typeStyle = CONNECTION_TYPE_STYLE[edge.connectionType] ?? { stroke: '#94a3b8' }
  const hovered = useCanvasInteractionStore((s) => s.hoveredEdgeId === id)
  const openNodePicker = useCanvasInteractionStore((s) => s.openNodePicker)
  const requestDeleteEdge = useCanvasInteractionStore((s) => s.requestDeleteEdge)
  const issueMark = useIssueMarksStore((s) => s.marks.connections[edge.connectionId])
  const onLoop = useLoopMarksStore((s) => s.marks.connections[edge.connectionId] === true)
  const tried = useTryFlowStore((s) => s.flows[edge.connectionId])

  const arrowColor = selected ? '#6366f1' : typeStyle.stroke
  const controlsVisible = hovered || selected
  // The kind's own look, so an exported picture can draw a selected line as it is (CanvasViewport's plainSelectedLines).
  const typeLook = { '--edge-type-stroke': typeStyle.stroke, '--edge-type-dash': typeStyle.strokeDasharray ?? 'none' } as CSSProperties

  return (
    <>
      <defs>
        <marker id={`${id}-arrow`} markerWidth="16" markerHeight="16" refX="8" refY="4" orient="auto">
          <path d="M0,0 L0,8 L8,4 z" fill={arrowColor} style={typeLook} />
        </marker>
      </defs>

      <BaseEdge
        id={id}
        path={edgePath}
        markerEnd={`url(#${id}-arrow)`}
        style={{
          ...typeLook,
          stroke: arrowColor,
          strokeWidth: selected ? 2.5 : 1.5,
          strokeDasharray: selected ? undefined : typeStyle.strokeDasharray,
        }}
      />

      {/* Above the processes, so the delete button stays in reach where a line runs under one. */}
      <EdgeToolbar edgeId={id} x={labelX} y={labelY} isVisible={controlsVisible} alignY="top" style={{ zIndex: 1 }}>
        <div className="edge-toolbar__group nodrag nopan">
          <button
            type="button"
            className="edge-delete-button"
            title={t('Delete connection (Delete)')}
            aria-label={t('Delete connection')}
            onClick={(event) => {
              event.stopPropagation()
              requestDeleteEdge(id)
            }}
          >
            {t('Del')}
          </button>
        </div>
      </EdgeToolbar>

      {controlsVisible && (
        <EdgeLabelRenderer>
          <div
            className="nodrag nopan"
            style={{
              position: 'absolute',
              transform: `translate(-50%, -50%) translate(${labelX}px,${labelY}px)`,
              display: 'flex',
              gap: '4px',
              pointerEvents: 'all',
            }}
          >
            <button
              type="button"
              className="edge-insert-button"
              title={t('Insert node into connection')}
              aria-label={t('Insert node into connection')}
              onClick={(event) => {
                event.stopPropagation()
                openNodePicker({
                  kind: 'insert-on-edge',
                  edgeId: id,
                  flowPosition: { x: labelX, y: labelY },
                  screenPosition: { x: event.clientX, y: event.clientY },
                })
              }}
            >
              +
            </button>
          </div>
        </EdgeLabelRenderer>
      )}

      {onLoop && (
        <EdgeLabelRenderer>
          <EdgeLoopMark x={labelX} y={labelY} />
        </EdgeLabelRenderer>
      )}

      {issueMark && (
        <EdgeLabelRenderer>
          <span role="img" aria-label={issueMarkLabel(issueMark)} title={issueMarkLabel(issueMark)}
            className={`canvas-issue-mark canvas-issue-mark--edge nodrag nopan ${issueMark.errors > 0 ? 'canvas-issue-mark--error' : 'canvas-issue-mark--warning'}`}
            style={{ position: 'absolute', transform: `translate(-50%, -150%) translate(${labelX}px,${labelY}px)` }}>
            {issueMark.errors > 0 ? issueMark.errors : issueMark.warnings}
          </span>
        </EdgeLabelRenderer>
      )}

      {tried && (
        <EdgeLabelRenderer>
          <span className="canvas-flow-chip nodrag nopan" aria-label={t('Tried: {tried}', { tried })}
            style={{ position: 'absolute', transform: `translate(-50%, 60%) translate(${labelX}px,${labelY}px)` }}>
            {tried}
          </span>
        </EdgeLabelRenderer>
      )}

      {edge.label && (
        <EdgeLabelRenderer>
          <div
            className="edge-label nodrag nopan"
            style={{
              position: 'absolute',
              transform: `translate(-50%, -50%) translate(${labelX}px,${labelY}px)`,
              pointerEvents: 'all',
            }}
          >
            {edge.label}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  )
}
