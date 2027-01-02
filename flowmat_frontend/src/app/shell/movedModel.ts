import type { ProductMoveDto, ProjectEditionDto } from '../../entities/project/api/useProjectEdition'

/** The screens that show ERP records: stock, partners, orders, invoices and money, bringing data in, and the overview of them. */
const ERP_SCREEN = /^\/projects\/[^/]+\/(inventory|partners|sales|billing|start|overview)(\/|$)/

export function isErpScreen(pathname: string): boolean {
  return ERP_SCREEN.test(pathname)
}

/** The project's ERP move to tell about on this screen, if its ERP has moved (ADR-124). */
export function erpMoveOn(pathname: string, edition: Pick<ProjectEditionDto, 'moves'> | undefined): ProductMoveDto | undefined {
  return isErpScreen(pathname) ? edition?.moves?.find((move) => move.product === 'erp') : undefined
}
