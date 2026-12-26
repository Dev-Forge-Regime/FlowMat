import { describe, expect, it } from 'vitest'
import type { DefectDto, QualityInspectionDto } from '../../../shared/types/api'
import { defectsCsv, inspectionsCsv } from './qualityExportModel'

const inspection = (inspectedAt: string, fields: Partial<QualityInspectionDto> = {}) =>
  ({
    inspectionId: inspectedAt, projectId: 'p', productionRunId: null, runNumber: 'R-1', itemId: 'f', itemCode: 'FLR', itemName: 'Flour',
    lotId: null, lotNo: 'L1', lotStatus: null, inspectionType: 'Moisture', resultStatus: 'fail', measuredValue: 14.2, standardMin: 10,
    standardMax: 12, unit: '%', note: 'too wet, re-dry', inspectedBy: 'qa', inspectedAt, ...fields,
  }) as QualityInspectionDto

describe('inspectionsCsv', () => {
  it('writes a line for each and quotes cells that need it', () => {
    const csv = inspectionsCsv([inspection('2026-09-25T10:00:00Z'), inspection('2026-08-01T10:00:00Z')])
    const lines = csv.split('\r\n')
    expect(lines[0]).toBe('\ufeffinspected_at,inspection_type,result,measured,min,max,unit,item_code,lot,run,inspected_by,note')
    expect(lines[1]).toBe('2026-09-25T10:00:00Z,Moisture,fail,14.2,10,12,%,FLR,L1,R-1,qa,"too wet, re-dry"')
    expect(lines).toHaveLength(4)
  })
})

describe('defectsCsv', () => {
  it('says whether each defect is open or resolved', () => {
    const defect = {
      defectLogId: 'd', projectId: 'p', inspectionId: null, productionRunId: null, runNumber: null, itemId: 'f', itemCode: 'FLR',
      itemName: 'Flour', lotId: null, lotNo: null, defectType: 'Crack', quantity: 2, unit: 'kg', severity: 'major', reason: null,
      resolved: true, actionTaken: 'Scrapped', loggedBy: 'qa', loggedAt: '2026-09-25T10:00:00Z', resolvedBy: 'lead',
      resolvedAt: '2026-09-25T11:00:00Z',
    } as DefectDto
    expect(defectsCsv([defect]).split('\r\n')[1]).toBe(
      '2026-09-25T10:00:00Z,Crack,major,2,kg,FLR,,,resolved,Scrapped,qa,lead,2026-09-25T11:00:00Z',
    )
  })
})
