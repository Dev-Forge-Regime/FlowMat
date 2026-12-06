package org.myweb.flowmat.domain.sales.application;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.List;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.notification.application.publicapi.NotificationCommand;
import org.myweb.flowmat.domain.project.application.publicapi.EditionModule;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectDirectory;
import org.myweb.flowmat.domain.sales.api.dto.response.PlanSuggestionResponse;
import org.myweb.flowmat.global.outbox.OutboxHandler;
import org.myweb.flowmat.global.outbox.OutboxMessage;
import org.springframework.stereotype.Component;

/**
 * Plan suggestions (ADR-065) take a confirmed order from the outbox (docs/architecture/adr/ADR-080-outbox-events.md decision 7):
 * when some of its lines still need production, the person who confirmed it is told which, once per event. A project with MES
 * off is not told, as its screens show no plan suggestions.
 */
@Component
@RequiredArgsConstructor
public class OrderConfirmedPlanNotice implements OutboxHandler {
    static final String TYPE = "order_plan";
    private static final int SHOWN = 3;

    private final PlanSuggestionService suggestions;
    private final ProjectDirectory directory;
    private final NotificationCommand notifications;

    @Override
    public String consumer() {
        return "sales.plan-suggestion";
    }

    @Override
    public String eventType() {
        return SalesEvents.ORDER_CONFIRMED;
    }

    @Override
    public void handle(OutboxMessage message) {
        String projectId = message.projectId();
        JsonNode payload = message.payload();
        String confirmedBy = payload.path("confirmedBy").asText(null);
        if (projectId == null || confirmedBy == null || !directory.moduleOn(projectId, EditionModule.MES)) {
            return;
        }
        List<PlanSuggestionResponse> toPlan = suggestions.suggestions(projectId, message.aggregateId()).stream()
            .filter(line -> line.toPlan().signum() > 0).toList();
        if (toPlan.isEmpty()) {
            return;
        }
        String orderNumber = payload.path("orderNumber").asText(message.aggregateId());
        String lines = toPlan.stream().limit(SHOWN)
            .map(line -> line.itemName() + " " + line.toPlan().stripTrailingZeros().toPlainString()
                + (line.unitCode() == null ? "" : " " + line.unitCode()))
            .collect(Collectors.joining(", "));
        String more = toPlan.size() > SHOWN ? " …" : "";
        notifications.tellOnce(confirmedBy, projectId, TYPE, orderNumber + ": plan " + toPlan.size() + " line(s)",
            lines + more, "sales_order", message.aggregateId(), "outbox|" + message.eventId());
    }
}
