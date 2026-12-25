package org.myweb.flowmat;

import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

import com.fasterxml.jackson.databind.JsonNode;
import java.math.BigDecimal;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;

/** One return is taken off once, by an offset or a credit note (docs/architecture/adr/ADR-107-purchase-credit-notes.md 7-8). */
class PurchaseCreditNoteCreditsIntegrationTest extends PurchaseCreditFixture {

    @Test
    void anOffsetAndACreditNoteShareWhatIsLeftOfACredit() throws Exception {
        Received order = receive(10, 1000);
        JsonNode bought = bill(today, null);
        String returned = returnFour(order);
        credit(order, returned, "4400");

        // Naming no credit while one on the same order and item is unused is asked about.
        Map<String, Object> body = note(bought, "2000");
        call(post("/purchase-credit-notes"), body, 409);
        body.put("credits", List.of(Map.of("returnId", returned, "amount", 2201)));
        call(post("/purchase-credit-notes"), body, 400);
        body.put("credits", List.of(Map.of("returnId", returned, "amount", 2200)));
        JsonNode reduced = ok(post("/purchase-credit-notes"), body);
        assertDecimal("2200", left(returned));

        Map<String, Object> offset = payment("2201", "offset");
        offset.put("credits", List.of(Map.of("returnId", returned, "amount", 2201)));
        call(post("/supplier-payments"), offset, 409);
        offset = payment("1200", "offset");
        offset.put("credits", List.of(Map.of("returnId", returned, "amount", 1200)));
        ok(post("/supplier-payments"), offset);
        assertDecimal("1000", left(returned));

        // Purchasing cannot lower the credit under what both used.
        String path = order.path() + "/returns/" + returned + "/credit";
        assertTrue(call(put(path), Map.of("amount", new BigDecimal("3399"), "reason", "Recounted"), 409).asText().contains("credit notes"));
        ok(post("/purchase-credit-notes/" + reduced.path("creditNoteId").asText() + "/cancel"), because("Wrong"));
        assertDecimal("3200", left(returned));
        ok(put(path), Map.of("amount", new BigDecimal("1200"), "reason", "Recounted"));
    }

    @Test
    void anOffsetAfterAnUnlinkedCreditNoteIsAskedAbout() throws Exception {
        Received order = receive(10, 1000);
        JsonNode bought = bill(today, null);
        String returned = returnFour(order);
        // The paper came before the credit was typed in.
        ok(post("/purchase-credit-notes"), note(bought, "4000"));
        credit(order, returned, "4400");
        Map<String, Object> offset = payment("4400", "offset");
        offset.put("credits", List.of(Map.of("returnId", returned, "amount", 4400)));
        assertTrue(call(post("/supplier-payments"), offset, 409).asText().contains("PCN-0001"));
        offset.put("confirmSeparate", true);
        ok(post("/supplier-payments"), offset);
    }

    private String returnFour(Received order) throws Exception {
        return ok(post(order.path() + "/returns"), Map.of("requestId", UUID.randomUUID().toString(), "lineId", order.lineId(),
            "inventoryId", order.stockId(), "quantity", 4, "reason", "Wet bags", "replacement", false))
            .path("returns").get(0).path("returnId").asText();
    }

    private void credit(Received order, String returned, String amount) throws Exception {
        ok(post(order.path() + "/returns/" + returned + "/credit"), Map.of("amount", new BigDecimal(amount), "creditNote", "RC-1"));
    }

    private JsonNode left(String returned) throws Exception {
        return ok(get("/supplier-credits").param("projectId", project).param("partnerId", mill), null).get(0).path("leftAmount");
    }
}
