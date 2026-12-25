import type { ReactFlowProps } from '@xyflow/react'
import { nameOf, t } from '../../../shared/i18n/t'

/** What React Flow tells a screen reader about the canvas, in the screens' language; its own English is the source text. */
export function canvasAriaLabels(): NonNullable<ReactFlowProps['ariaLabelConfig']> {
  return {
    'node.a11yDescription.default': t('Press enter or space to select a node. You can then use the arrow keys to move the node around. Press delete to remove it and escape to cancel.'),
    'node.a11yDescription.keyboardDisabled': t('Press enter or space to select a node. Press delete to remove it and escape to cancel.'),
    'node.a11yDescription.ariaLiveMessage': ({ direction, x, y }) =>
      t('Moved selected node {direction}. New position, x: {x}, y: {y}', { direction: nameOf('moveDirection', direction), x, y }),
    'edge.a11yDescription.default': t('Press enter or space to select an edge. You can then press delete to remove it or escape to cancel.'),
  }
}
