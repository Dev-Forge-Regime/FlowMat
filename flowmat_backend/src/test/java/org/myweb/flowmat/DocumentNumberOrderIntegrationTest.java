package org.myweb.flowmat;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.myweb.flowmat.global.security.JwtProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;

/** Lists that answer the newest number first keep doing so past 9,999, where a number gets a fifth digit. */
@AutoConfigureMockMvc
class DocumentNumberOrderIntegrationTest extends IntegrationTestSupport {

    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper mapper;
    @Autowired private JwtProvider jwt;
    @Autowired private JdbcTemplate jdbc;

    private String project;

    @BeforeEach
    void project() {
        project = "prj-" + UUID.randomUUID().toString().substring(0, 12);
        jdbc.update("insert into project(project_id, project_name, owner_id) values (?, ?, ?)", project, project, DEMO_OWNER);
    }

    @Test
    void salesOrdersAndShipments() throws Exception {
        for (String number : new String[] {"9999", "10000", "0002"}) {
            jdbc.update("""
                insert into sales_order(sales_order_id, project_id, order_number, status, partner_id, partner_name, order_date, created_by, created_at)
                values (?, ?, ?, 'quote', 'p', 'Bakery', current_date, ?, now())
                """, project + number, project, "SO-" + number, DEMO_OWNER);
            jdbc.update("""
                insert into sales_shipment(shipment_id, project_id, sales_order_id, shipment_number, status, shipped_on, request_id, created_by, created_at)
                values (?, ?, ?, ?, 'shipped', current_date, ?, ?, now())
                """, project + number, project, project + number, "SH-" + number, number, DEMO_OWNER);
        }
        assertThat(numbers("/sales-orders", "orderNumber")).containsExactly("SO-10000", "SO-9999", "SO-0002");
        assertThat(numbers("/sales-shipments", "shipmentNumber")).containsExactly("SH-10000", "SH-9999", "SH-0002");
    }

    @Test
    void invoicesAndPayments() throws Exception {
        for (String number : new String[] {"9999", "10000", "0002"}) {
            jdbc.update("""
                insert into sales_invoice(invoice_id, project_id, invoice_number, status, tax_type, issue_date, due_date, partner_id, partner_name,
                    company_name, company_business_number, supply_amount, tax_amount, total_amount, request_id, created_by, created_at)
                values (?, ?, ?, 'issued', 'taxable', current_date, current_date, 'p', 'Bakery', 'Us', '1234567890', 100, 10, 110, ?, ?, now())
                """, project + number, project, "INV-" + number, number, DEMO_OWNER);
            jdbc.update("""
                insert into purchase_invoice(invoice_id, project_id, invoice_number, status, tax_type, issue_date, due_date, partner_id, partner_name,
                    supply_amount, tax_amount, total_amount, request_id, created_by, created_at)
                values (?, ?, ?, 'recorded', 'taxable', current_date, current_date, 'p', 'Mill', 100, 10, 110, ?, ?, now())
                """, project + number, project, "PIN-" + number, number, DEMO_OWNER);
            jdbc.update("""
                insert into customer_payment(payment_id, project_id, payment_number, status, partner_id, partner_name, received_on, amount, method,
                    request_id, created_by, created_at)
                values (?, ?, ?, 'recorded', 'p', 'Bakery', current_date, 10, 'cash', ?, ?, now())
                """, project + number, project, "RCV-" + number, number, DEMO_OWNER);
            jdbc.update("""
                insert into supplier_payment(payment_id, project_id, payment_number, status, partner_id, partner_name, paid_on, amount, method,
                    request_id, created_by, created_at)
                values (?, ?, ?, 'recorded', 'p', 'Mill', current_date, 10, 'cash', ?, ?, now())
                """, project + number, project, "PAY-" + number, number, DEMO_OWNER);
        }
        assertThat(numbers("/sales-invoices", "invoiceNumber")).containsExactly("INV-10000", "INV-9999", "INV-0002");
        assertThat(numbers("/purchase-invoices", "invoiceNumber")).containsExactly("PIN-10000", "PIN-9999", "PIN-0002");
        assertThat(numbers("/customer-payments", "paymentNumber")).containsExactly("RCV-10000", "RCV-9999", "RCV-0002");
        assertThat(numbers("/supplier-payments", "paymentNumber")).containsExactly("PAY-10000", "PAY-9999", "PAY-0002");
    }

    private Iterable<String> numbers(String path, String field) throws Exception {
        var response = mvc.perform(get(path).param("projectId", project)
            .header("Authorization", "Bearer " + jwt.generateAccessToken(DEMO_OWNER))).andReturn().getResponse();
        assertThat(response.getStatus()).as(response.getContentAsString()).isEqualTo(200);
        JsonNode rows = mapper.readTree(response.getContentAsString()).path("data");
        return rows.findValues(field).stream().map(JsonNode::asText).toList();
    }
}
