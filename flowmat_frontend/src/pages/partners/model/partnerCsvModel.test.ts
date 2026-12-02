import { describe, expect, it } from 'vitest'
import type { PartnerDto } from '../../../entities/partner/api/usePartners'
import { partnerRowsFromCsv, partnersCsv } from './partnerCsvModel'

describe('partnerCsvModel', () => {
  it('reads a list saved from another program by its Korean headers', () => {
    const read = partnerRowsFromCsv('﻿거래처코드,거래처명,구분,사업자등록번호,대표자명,담당자,연락처,비고,업태\r\nC-1,"Dairy, Co",고객,220-81-62517,Kim,Lee,02-1,"two\nlines",제조\r\n')
    expect(read).toEqual({
      ok: true,
      ignored: ['업태'],
      rows: [{ partnerCode: 'C-1', partnerName: 'Dairy, Co', role: '고객', businessNumber: '220-81-62517', representative: 'Kim',
        contactName: 'Lee', phone: '02-1', note: 'two\nlines' }],
    })
  })

  it('writes what it reads back, and refuses a file without a code or a name column', () => {
    const partner = { partnerCode: null, partnerName: 'Bottle Works', customer: false, supplier: true, businessNumber: null,
      representative: null, contactName: null, phone: '+82-2-1', email: null, address: null, paymentTermsDays: 30, note: null,
      active: false } as PartnerDto
    const read = partnerRowsFromCsv(partnersCsv([partner]))
    expect(read.ok && read.rows[0]).toEqual({ partnerCode: '', partnerName: 'Bottle Works', role: 'supplier', businessNumber: '',
      representative: '', contactName: '', phone: '+82-2-1', email: '', address: '', paymentTermsDays: '30', note: '', active: 'N' })
    expect(partnerRowsFromCsv('phone,email\r\n1,a@b.co\r\n')).toEqual({ ok: false, error: 'noKey' })
    expect(partnerRowsFromCsv('name,거래처명\r\nA,B\r\n')).toEqual({ ok: false, error: 'duplicate', column: '거래처명' })
  })
})
