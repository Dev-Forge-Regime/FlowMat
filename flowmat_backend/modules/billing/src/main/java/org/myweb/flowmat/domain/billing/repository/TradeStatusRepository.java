package org.myweb.flowmat.domain.billing.repository;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import org.myweb.flowmat.domain.billing.domain.entity.SalesInvoice;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.Repository;
import org.springframework.data.repository.query.Param;

/**
 * What was sold and bought in a period, from the lines of invoices and credit notes (docs/architecture/adr/ADR-121-trade-status.md).
 * The same documents and dates as the month totals (InvoiceSearchService), so the supply amounts add up to them.
 */
public interface TradeStatusRepository extends Repository<SalesInvoice, String> {

    /** Issued invoices less issued credit notes, by customer, item and unit; an allowance takes off money and no quantity. */
    @Query(value = """
        select t.partner_id as "partnerId", t.partner_name as "partnerName", t.item_id as "itemId", t.item_code as "itemCode",
            t.item_name as "itemName", t.unit_code as "unitCode", max(t.issue_date) as "lastOn", sum(t.quantity) as "quantity",
            sum(t.supply_amount) as "supplyAmount"
        from (select i.invoice_id as document_id, i.invoice_id as source_id, i.invoice_number as number, 'invoice' as kind, i.issue_date,
                i.partner_id, i.partner_name, l.item_id, l.item_code, l.item_name, l.unit_code, l.quantity, l.supply_amount
              from sales_invoice i join sales_invoice_line l on l.invoice_id = i.invoice_id
              where i.project_id = :projectId and i.status = 'issued' and i.issue_date between :from and :to
              union all
              select c.credit_note_id, c.invoice_id, c.credit_number, 'credit', c.issue_date,
                c.partner_id, c.partner_name, l.item_id, l.item_code, l.item_name, l.unit_code, -l.quantity, -l.supply_amount
              from sales_credit_note c join sales_credit_note_line l on l.credit_note_id = c.credit_note_id
              where c.project_id = :projectId and c.status = 'issued' and c.issue_date between :from and :to
              union all
              select c.credit_note_id, c.invoice_id, c.credit_number, 'credit', c.issue_date,
                c.partner_id, c.partner_name, l.item_id, l.item_code, l.item_name, l.unit_code, 0, -l.supply_amount
              from sales_credit_note c join sales_credit_note_allowance l on l.credit_note_id = c.credit_note_id
              where c.project_id = :projectId and c.status = 'issued' and c.issue_date between :from and :to) t
        group by t.partner_id, t.partner_name, t.item_id, t.item_code, t.item_name, t.unit_code
        """, nativeQuery = true)
    List<Traded> sold(@Param("projectId") String projectId, @Param("from") LocalDate from, @Param("to") LocalDate to);

    /** The documents behind them, newest first, of one partner, item and unit when given; one more than asked when there are more. */
    @Query(value = """
        select t.document_id as "documentId", t.source_id as "invoiceId", t.number as "number", t.kind as "kind", t.issue_date as "issueDate",
            t.partner_name as "partnerName", sum(t.quantity) as "quantity", sum(t.supply_amount) as "supplyAmount"
        from (select i.invoice_id as document_id, i.invoice_id as source_id, i.invoice_number as number, 'invoice' as kind, i.issue_date,
                i.partner_id, i.partner_name, l.item_id, l.item_code, l.item_name, l.unit_code, l.quantity, l.supply_amount
              from sales_invoice i join sales_invoice_line l on l.invoice_id = i.invoice_id
              where i.project_id = :projectId and i.status = 'issued' and i.issue_date between :from and :to
              union all
              select c.credit_note_id, c.invoice_id, c.credit_number, 'credit', c.issue_date,
                c.partner_id, c.partner_name, l.item_id, l.item_code, l.item_name, l.unit_code, -l.quantity, -l.supply_amount
              from sales_credit_note c join sales_credit_note_line l on l.credit_note_id = c.credit_note_id
              where c.project_id = :projectId and c.status = 'issued' and c.issue_date between :from and :to
              union all
              select c.credit_note_id, c.invoice_id, c.credit_number, 'credit', c.issue_date,
                c.partner_id, c.partner_name, l.item_id, l.item_code, l.item_name, l.unit_code, 0, -l.supply_amount
              from sales_credit_note c join sales_credit_note_allowance l on l.credit_note_id = c.credit_note_id
              where c.project_id = :projectId and c.status = 'issued' and c.issue_date between :from and :to) t
        where (cast(:partnerId as varchar) is null or t.partner_id = :partnerId)
          and (cast(:itemId as varchar) is null or (t.item_id = :itemId and coalesce(t.unit_code, '') = coalesce(:unitCode, '')))
        group by t.document_id, t.source_id, t.number, t.kind, t.issue_date, t.partner_name
        order by t.issue_date desc, t.kind, t.number desc
        limit :most
        """, nativeQuery = true)
    List<Document> soldDocuments(@Param("projectId") String projectId, @Param("from") LocalDate from, @Param("to") LocalDate to,
        @Param("partnerId") String partnerId, @Param("itemId") String itemId, @Param("unitCode") String unitCode, @Param("most") int most);

    /**
     * Recorded invoices less recorded credit notes, by supplier, item and unit. A credit note takes off money; the quantity of its
     * invoice comes off only when it let the receipts go to be billed again (ADR-107), or they would count twice. What it takes off
     * for goods sent back is not here, as purchasing keeps that quantity: {@link #creditedReturns}.
     */
    @Query(value = """
        select t.partner_id as "partnerId", t.partner_name as "partnerName", t.item_id as "itemId", t.item_code as "itemCode",
            t.item_name as "itemName", t.unit_code as "unitCode", max(t.issue_date) as "lastOn", sum(t.quantity) as "quantity",
            sum(t.supply_amount) as "supplyAmount"
        from (select i.invoice_id as document_id, i.invoice_id as source_id, i.invoice_number as number, 'invoice' as kind, i.issue_date,
                i.partner_id, i.partner_name, l.item_id, l.item_code, l.item_name, l.unit_code, l.quantity, l.supply_amount
              from purchase_invoice i join purchase_invoice_line l on l.invoice_id = i.invoice_id
              where i.project_id = :projectId and i.status = 'recorded' and i.issue_date between :from and :to
              union all
              select c.credit_note_id, c.invoice_id, c.credit_number, 'credit', c.issue_date,
                c.partner_id, c.partner_name, b.item_id, b.item_code, b.item_name, b.unit_code, 0, -l.supply_amount
              from purchase_credit_note c join purchase_credit_note_line l on l.credit_note_id = c.credit_note_id
                join purchase_invoice_line b on b.line_id = l.invoice_line_id
              where c.project_id = :projectId and c.status = 'recorded' and c.issue_date between :from and :to
              union all
              select c.credit_note_id, c.invoice_id, c.credit_number, 'credit', c.issue_date,
                c.partner_id, c.partner_name, b.item_id, b.item_code, b.item_name, b.unit_code, -b.quantity, 0
              from purchase_credit_note c join purchase_invoice_line b on b.invoice_id = c.invoice_id
              where c.project_id = :projectId and c.status = 'recorded' and c.frees_receipts and c.issue_date between :from and :to) t
        group by t.partner_id, t.partner_name, t.item_id, t.item_code, t.item_name, t.unit_code
        """, nativeQuery = true)
    List<Traded> bought(@Param("projectId") String projectId, @Param("from") LocalDate from, @Param("to") LocalDate to);

    /** The documents behind them, newest first, of one partner, item and unit when given; one more than asked when there are more. */
    @Query(value = """
        select t.document_id as "documentId", t.source_id as "invoiceId", t.number as "number", t.kind as "kind", t.issue_date as "issueDate",
            t.partner_name as "partnerName", sum(t.quantity) as "quantity", sum(t.supply_amount) as "supplyAmount"
        from (select i.invoice_id as document_id, i.invoice_id as source_id, i.invoice_number as number, 'invoice' as kind, i.issue_date,
                i.partner_id, i.partner_name, l.item_id, l.item_code, l.item_name, l.unit_code, l.quantity, l.supply_amount
              from purchase_invoice i join purchase_invoice_line l on l.invoice_id = i.invoice_id
              where i.project_id = :projectId and i.status = 'recorded' and i.issue_date between :from and :to
              union all
              select c.credit_note_id, c.invoice_id, c.credit_number, 'credit', c.issue_date,
                c.partner_id, c.partner_name, b.item_id, b.item_code, b.item_name, b.unit_code, 0, -l.supply_amount
              from purchase_credit_note c join purchase_credit_note_line l on l.credit_note_id = c.credit_note_id
                join purchase_invoice_line b on b.line_id = l.invoice_line_id
              where c.project_id = :projectId and c.status = 'recorded' and c.issue_date between :from and :to
              union all
              select c.credit_note_id, c.invoice_id, c.credit_number, 'credit', c.issue_date,
                c.partner_id, c.partner_name, b.item_id, b.item_code, b.item_name, b.unit_code, -b.quantity, 0
              from purchase_credit_note c join purchase_invoice_line b on b.invoice_id = c.invoice_id
              where c.project_id = :projectId and c.status = 'recorded' and c.frees_receipts and c.issue_date between :from and :to) t
        where (cast(:partnerId as varchar) is null or t.partner_id = :partnerId)
          and (cast(:itemId as varchar) is null or (t.item_id = :itemId and coalesce(t.unit_code, '') = coalesce(:unitCode, '')))
        group by t.document_id, t.source_id, t.number, t.kind, t.issue_date, t.partner_name
        order by t.issue_date desc, t.kind, t.number desc
        limit :most
        """, nativeQuery = true)
    List<Document> boughtDocuments(@Param("projectId") String projectId, @Param("from") LocalDate from, @Param("to") LocalDate to,
        @Param("partnerId") String partnerId, @Param("itemId") String itemId, @Param("unitCode") String unitCode, @Param("most") int most);

    /**
     * The returns the project's recorded credit notes were given for, on the lines they take money off, the first note first; a
     * return is on a line only when the caller finds it is of the same order and item. Every day, as a return split over two notes
     * counts on the first.
     */
    @Query(value = """
        select k.return_id as "returnId", c.credit_note_id as "creditNoteId", c.invoice_id as "invoiceId", c.frees_receipts as "freesReceipts",
            c.issue_date as "lastOn", c.partner_id as "partnerId", c.partner_name as "partnerName",
            b.purchase_order_id as "purchaseOrderId", b.item_id as "itemId", b.item_code as "itemCode", b.item_name as "itemName",
            b.unit_code as "unitCode"
        from purchase_credit_note_credit k join purchase_credit_note c on c.credit_note_id = k.credit_note_id
          join purchase_credit_note_line l on l.credit_note_id = c.credit_note_id
          join purchase_invoice_line b on b.line_id = l.invoice_line_id
        where k.project_id = :projectId and k.released_at is null and c.status = 'recorded'
        order by c.issue_date, c.created_at, c.credit_note_id, l.line_no
        """, nativeQuery = true)
    List<CreditedReturn> creditedReturns(@Param("projectId") String projectId);

    /** The recorded credit notes that let their invoice's receipts go; at most one an invoice. */
    @Query(value = """
        select c.credit_note_id as "creditNoteId", c.invoice_id as "invoiceId", c.issue_date as "issueDate"
        from purchase_credit_note c
        where c.project_id = :projectId and c.status = 'recorded' and c.frees_receipts
        """, nativeQuery = true)
    List<FreeingNote> freeingNotes(@Param("projectId") String projectId);

    interface CreditedReturn {
        String getReturnId();
        String getCreditNoteId();
        String getInvoiceId();
        boolean getFreesReceipts();
        LocalDate getLastOn();
        String getPartnerId();
        String getPartnerName();
        String getPurchaseOrderId();
        String getItemId();
        String getItemCode();
        String getItemName();
        String getUnitCode();
    }

    interface FreeingNote {
        String getCreditNoteId();
        String getInvoiceId();
        LocalDate getIssueDate();
    }

    interface Traded {
        String getPartnerId();
        String getPartnerName();
        String getItemId();
        String getItemCode();
        String getItemName();
        String getUnitCode();
        LocalDate getLastOn();
        BigDecimal getQuantity();
        BigDecimal getSupplyAmount();
    }

    interface Document {
        /** The invoice or the credit note itself. */
        String getDocumentId();
        /** The invoice, or the one a credit note is for. */
        String getInvoiceId();
        String getNumber();
        String getKind();
        LocalDate getIssueDate();
        String getPartnerName();
        BigDecimal getQuantity();
        BigDecimal getSupplyAmount();
    }
}
