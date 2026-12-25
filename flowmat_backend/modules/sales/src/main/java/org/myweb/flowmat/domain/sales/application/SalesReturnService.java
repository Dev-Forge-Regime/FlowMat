package org.myweb.flowmat.domain.sales.application;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.OffsetDateTime;
import java.time.temporal.ChronoUnit;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.inventory.application.publicapi.StockMovementCommand;
import org.myweb.flowmat.domain.inventory.application.publicapi.StockReceiptCommand;
import org.myweb.flowmat.domain.inventory.application.publicapi.StockReceiptCommand.StockReceipt;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectAccess;
import org.myweb.flowmat.domain.sales.api.dto.request.SalesReturnRequest;
import org.myweb.flowmat.domain.sales.api.dto.request.SalesShipmentCancelRequest;
import org.myweb.flowmat.domain.sales.api.dto.response.SalesReturnResponse;
import org.myweb.flowmat.domain.sales.domain.entity.SalesOrder;
import org.myweb.flowmat.domain.sales.domain.entity.SalesOrderLine;
import org.myweb.flowmat.domain.sales.domain.entity.SalesReturn;
import org.myweb.flowmat.domain.sales.domain.entity.SalesShipment;
import org.myweb.flowmat.domain.sales.domain.entity.SalesShipmentLine;
import org.myweb.flowmat.domain.sales.repository.SalesOrderLineRepository;
import org.myweb.flowmat.domain.sales.repository.SalesOrderRepository;
import org.myweb.flowmat.domain.sales.repository.SalesReturnRepository;
import org.myweb.flowmat.domain.sales.repository.SalesShipmentLineRepository;
import org.myweb.flowmat.domain.sales.repository.SalesShipmentRepository;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.myweb.flowmat.global.id.IdGenerator;
import org.myweb.flowmat.global.util.DocumentNumbers;
import org.myweb.flowmat.global.util.StorableText;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Customer returns of shipped stock (docs/architecture/adr/ADR-069-sales-returns.md). A return takes part of one shipment line
 * back into stock through inventory's public receipt command, with the line's LOT number, in the same transaction and under the
 * order's row lock; a return for replacement makes that much left to ship again. A return is cancelled, never changed: inventory
 * reverses its receipt, checked against today's stock.
 */
@Service
@RequiredArgsConstructor
public class SalesReturnService {
    /** The ledger reference of the receipt each return makes. */
    public static final String REFERENCE = "sales_return";
    private static final String KEY = "sales-return|";
    private static final int MAX_NOTE = 500;
    private static final int MAX_REQUEST_ID = 100;
    private static final int MAX_LOCATION = 100;
    private static final int MAX_INTEGER_DIGITS = 10;
    private static final int SCALE = 4;

    private final SalesReturnRepository returns;
    private final SalesShipmentRepository shipments;
    private final SalesShipmentLineRepository shipmentLines;
    private final SalesOrderRepository orders;
    private final SalesOrderLineRepository orderLines;
    private final ShippedQuantities shipped;
    private final StockReceiptCommand receipts;
    private final StockMovementCommand movements;
    private final ProjectAccess access;
    private final IdGenerator ids;
    private final List<org.myweb.flowmat.domain.sales.application.publicapi.ReturnCancelGuard> cancelGuards;

    /** Newest number first; an order keeps only its own. */
    @Transactional(readOnly = true)
    public List<SalesReturnResponse> list(String projectId, String salesOrderId) {
        String project = required(projectId, "projectId");
        access.requireProjectReadAccess(project);
        List<SalesReturn> found = returns.findAllByProjectId(project).stream()
            .filter(one -> salesOrderId == null || salesOrderId.isBlank() || salesOrderId.trim().equals(one.getSalesOrderId()))
            .sorted(Comparator.comparing(SalesReturn::getReturnNumber, DocumentNumbers.ORDER).reversed())
            .toList();
        return responses(found);
    }

    /**
     * Takes part of a shipment line back into stock (ADR-069 decisions 1-4): at most what left on it less what came back already,
     * into the place it left from or another, with its LOT number. The same request id answers the return it already made.
     */
    @Transactional
    public SalesReturnResponse create(SalesReturnRequest request) {
        if (request == null) {
            throw bad("Send the return.");
        }
        SalesShipmentLine line = shipmentLines.findById(required(request.shipmentLineId(), "shipmentLineId"))
            .orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        SalesShipment shipment = shipments.findById(line.getShipmentId()).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        String projectId = shipment.getProjectId();
        access.requireProjectWriteAccess(projectId);
        SalesOrder order = orders.findForUpdate(shipment.getSalesOrderId()).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        String requestId = text(required(request.requestId(), "requestId"), "requestId", MAX_REQUEST_ID);
        SalesReturn earlier = returns.findByProjectIdAndRequestId(projectId, requestId).orElse(null);
        if (earlier != null) {
            if (!earlier.getShipmentLineId().equals(line.getLineId())) {
                throw new BusinessException(ErrorCode.CONFLICT, "This request id already made a return of another shipment line.");
            }
            return responses(List.of(earlier)).get(0);
        }
        // Read under the order's lock, which a shipment's cancellation also takes.
        shipment = shipments.findById(line.getShipmentId()).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        if (!SalesShipment.SHIPPED.equals(shipment.getStatus())) {
            throw new BusinessException(ErrorCode.CONFLICT, shipment.getShipmentNumber() + " is cancelled; nothing on it can come back.");
        }
        boolean replace = Boolean.TRUE.equals(request.replace());
        if (replace && !SalesOrder.CONFIRMED.equals(order.getStatus())) {
            throw new BusinessException(ErrorCode.CONFLICT, order.getOrderNumber() + " is " + order.getStatus()
                + "; only a confirmed order ships a replacement. Reopen it first.");
        }
        if (request.returnedOn() == null) {
            throw bad("returnedOn is required.");
        }
        if (request.returnedOn().isBefore(shipment.getShippedOn())) {
            throw bad("returnedOn cannot be before the shipment " + shipment.getShipmentNumber() + " on " + shipment.getShippedOn() + ".");
        }
        String reason = text(request.reason(), "reason", MAX_NOTE);
        if (reason == null) {
            throw bad("Say why it came back.");
        }
        BigDecimal quantity = quantity(request.quantity());
        BigDecimal back = returns.findAllByShipmentLineIdIn(List.of(line.getLineId())).stream().filter(SalesReturn::live)
            .map(SalesReturn::getQuantity).reduce(BigDecimal.ZERO, BigDecimal::add);
        BigDecimal open = line.getQuantity().subtract(back);
        if (quantity.compareTo(open) > 0) {
            throw new BusinessException(ErrorCode.CONFLICT, shipment.getShipmentNumber() + " line " + line.getLineNo() + " ("
                + line.getItemCode() + "): only " + plain(open) + " can come back.");
        }
        String location = text(request.location(), "location", MAX_LOCATION);
        if (location == null) {
            location = line.getLocation();
        }

        String actor = access.requireCurrentUserId();
        orders.lockKey(KEY + projectId);
        SalesReturn saved = new SalesReturn();
        saved.setReturnId(ids.generate());
        saved.setProjectId(projectId);
        saved.setSalesOrderId(order.getSalesOrderId());
        saved.setShipmentId(shipment.getShipmentId());
        saved.setShipmentLineId(line.getLineId());
        saved.setOrderLineId(line.getOrderLineId());
        saved.setReturnNumber(String.format(Locale.ROOT, "RT-%04d", returns.countByProjectId(projectId) + 1));
        saved.setStatus(SalesReturn.RETURNED);
        saved.setItemId(line.getItemId());
        saved.setLotNo(line.getLotNo());
        saved.setLocation(location);
        saved.setQuantity(quantity);
        saved.setReplaceYn(replace ? "Y" : "N");
        saved.setReturnedOn(request.returnedOn());
        saved.setReason(reason);
        saved.setRequestId(requestId);
        saved.setCreatedBy(actor);
        saved.setCreatedAt(now());
        // The receipt puts it into the record of the same item, place and LOT, or a new one, and names this return in the ledger.
        String inventoryId = receipts.receive(new StockReceipt(projectId, line.getItemId(), quantity, location == null ? "" : location,
            line.getLotNo(), null, REFERENCE, saved.getReturnId(), "Returned by " + order.getPartnerName() + " on "
                + saved.getReturnNumber() + " from " + shipment.getShipmentNumber() + ": " + reason));
        saved.setInventoryId(inventoryId);
        returns.saveAndFlush(saved);
        return responses(List.of(saved)).get(0);
    }

    /**
     * Cancels a return, saying why: inventory reverses its receipt against today's stock. A return for replacement is not cancelled
     * once more has shipped since than the order allows. A repeat answers it as it is (ADR-069 decision 5).
     */
    @Transactional
    public SalesReturnResponse cancel(String returnId, SalesShipmentCancelRequest request) {
        String orderId = returns.findOrderIdOf(returnId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        SalesOrder order = orders.findForUpdate(orderId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        access.requireProjectWriteAccess(order.getProjectId());
        SalesReturn found = returns.findById(returnId).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
        if (!found.live()) {
            return responses(List.of(found)).get(0);
        }
        String reason = request == null ? null : text(request.reason(), "reason", MAX_NOTE);
        if (reason == null) {
            throw bad("Say why the return is cancelled.");
        }
        // A module holding something made from the return, such as a credit note, refuses first (ADR-070 decision 6).
        cancelGuards.forEach(guard -> guard.checkCancel(found.getProjectId(), found.getReturnId()));
        if (found.replace()) {
            SalesOrderLine orderLine = orderLines.findById(found.getOrderLineId()).orElseThrow(() -> new BusinessException(ErrorCode.NOT_FOUND));
            BigDecimal sent = shipped.byOrderLine(List.of(order.getSalesOrderId())).getOrDefault(orderLine.getLineId(), BigDecimal.ZERO);
            if (sent.add(found.getQuantity()).compareTo(orderLine.getQuantity()) > 0) {
                throw new BusinessException(ErrorCode.CONFLICT, "The replacement for " + found.getReturnNumber()
                    + " has shipped already; cancel that shipment first.");
            }
        }
        String actor = access.requireCurrentUserId();
        movements.reverseMovementsOf(REFERENCE, found.getReturnId(), "Return " + found.getReturnNumber() + " cancelled: " + reason, actor);
        found.setStatus(SalesReturn.CANCELLED);
        found.setCancelledBy(actor);
        found.setCancelledAt(now());
        found.setCancelReason(reason);
        returns.saveAndFlush(found);
        return responses(List.of(found)).get(0);
    }

    private List<SalesReturnResponse> responses(List<SalesReturn> found) {
        if (found.isEmpty()) {
            return List.of();
        }
        Map<String, SalesOrder> orderOf = orders.findAllById(found.stream().map(SalesReturn::getSalesOrderId).distinct().toList()).stream()
            .collect(Collectors.toMap(SalesOrder::getSalesOrderId, Function.identity()));
        Map<String, SalesShipment> shipmentOf = shipments.findAllById(found.stream().map(SalesReturn::getShipmentId).distinct().toList())
            .stream().collect(Collectors.toMap(SalesShipment::getShipmentId, Function.identity()));
        Map<String, SalesShipmentLine> lineOf = shipmentLines.findAllById(found.stream().map(SalesReturn::getShipmentLineId).distinct()
            .toList()).stream().collect(Collectors.toMap(SalesShipmentLine::getLineId, Function.identity()));
        return found.stream().map(one -> {
            SalesOrder order = orderOf.get(one.getSalesOrderId());
            SalesShipment shipment = shipmentOf.get(one.getShipmentId());
            SalesShipmentLine line = lineOf.get(one.getShipmentLineId());
            return new SalesReturnResponse(one.getReturnId(), one.getProjectId(), one.getReturnNumber(), one.getStatus(),
                one.getSalesOrderId(), order == null ? null : order.getOrderNumber(), one.getShipmentId(),
                shipment == null ? null : shipment.getShipmentNumber(), one.getShipmentLineId(), one.getOrderLineId(), one.getItemId(),
                line == null ? null : line.getItemCode(), line == null ? null : line.getItemName(), line == null ? null : line.getUnitCode(),
                one.getInventoryId(), one.getLotNo(), one.getLocation(), one.getQuantity(), one.replace(), one.getReturnedOn(),
                one.getReason(), one.getCreatedBy(), one.getCreatedAt(), one.getCancelledBy(), one.getCancelledAt(), one.getCancelReason());
        }).toList();
    }

    private static BigDecimal quantity(BigDecimal value) {
        if (value == null) {
            throw bad("quantity is required.");
        }
        if (value.signum() <= 0) {
            throw bad("quantity must be more than 0.");
        }
        BigDecimal plain = value.stripTrailingZeros();
        if (plain.scale() > SCALE) {
            throw bad("quantity has more than four decimals.");
        }
        if (plain.precision() - plain.scale() > MAX_INTEGER_DIGITS) {
            throw bad("quantity has more than " + MAX_INTEGER_DIGITS + " digits before the decimal point.");
        }
        return value.setScale(SCALE, RoundingMode.UNNECESSARY);
    }

    private static String plain(BigDecimal value) {
        return value.stripTrailingZeros().toPlainString();
    }

    private static OffsetDateTime now() {
        return OffsetDateTime.now().truncatedTo(ChronoUnit.MICROS);
    }

    private static String required(String value, String field) {
        if (value == null || value.isBlank()) {
            throw bad(field + " is required.");
        }
        return value.trim();
    }

    private static String text(String value, String field, int max) {
        StorableText.require(value, field);
        String trimmed = value == null || value.isBlank() ? null : value.trim();
        if (trimmed != null && trimmed.length() > max) {
            throw bad(field + " must be at most " + max + " characters.");
        }
        return trimmed;
    }

    private static BusinessException bad(String message) {
        return new BusinessException(ErrorCode.BAD_REQUEST, message);
    }
}
