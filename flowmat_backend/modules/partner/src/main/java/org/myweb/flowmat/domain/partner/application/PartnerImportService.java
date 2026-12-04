package org.myweb.flowmat.domain.partner.application;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.function.Function;
import lombok.RequiredArgsConstructor;
import org.myweb.flowmat.domain.partner.api.dto.request.PartnerImportRequest;
import org.myweb.flowmat.domain.partner.api.dto.request.PartnerRequest;
import org.myweb.flowmat.domain.partner.api.dto.response.PartnerImportResponse;
import org.myweb.flowmat.domain.partner.api.dto.response.PartnerResponse;
import org.myweb.flowmat.domain.partner.domain.entity.Partner;
import org.myweb.flowmat.domain.partner.repository.PartnerRepository;
import org.myweb.flowmat.domain.project.application.publicapi.ProjectAccess;
import org.myweb.flowmat.global.exception.BusinessException;
import org.myweb.flowmat.global.exception.ErrorCode;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Adds and changes partners from a spreadsheet (docs/architecture/adr/ADR-063-partner-import.md). A row finds its partner by
 * code, or by name when it has no code. Every row is checked first, against the same rules as the partner form; when any row
 * is wrong, or it is a dry run, nothing is saved. Otherwise all rows go through the ordinary add and change in one transaction.
 */
@Service
@RequiredArgsConstructor
public class PartnerImportService {

    public static final int MAX_ROWS = 1000;
    private static final Set<String> YES = Set.of("y", "yes", "true", "1", "예", "사용");
    private static final Set<String> NO = Set.of("n", "no", "false", "0", "아니오", "미사용");
    private static final Map<String, boolean[]> ROLES = roles();

    private final PartnerRepository partners;
    private final PartnerService service;
    private final ProjectAccess access;

    /** A checked row: the partner it changes (none for a new one), and the request to send, or neither when nothing changes. */
    private record Plan(Partner existing, PartnerRequest request, Boolean active) {
    }

    @Transactional
    public PartnerImportResponse importPartners(PartnerImportRequest request) {
        if (request == null || request.projectId() == null || request.projectId().isBlank()) {
            throw bad("projectId is required.");
        }
        String projectId = request.projectId().trim();
        access.requireProjectWriteAccess(projectId);
        List<PartnerImportRequest.PartnerRow> rows = request.rows() == null ? List.of() : request.rows();
        if (rows.isEmpty()) {
            throw bad("The file has no partners.");
        }
        if (rows.size() > MAX_ROWS) {
            throw bad("Import at most " + MAX_ROWS + " partners at a time.");
        }
        Set<Integer> leftOut = request.skipRows() == null ? Set.of() : new HashSet<>(request.skipRows());
        for (int row : leftOut) {
            if (row < 1 || row > rows.size()) {
                throw bad("skipRows names row " + row + "; the file has rows 1 to " + rows.size() + ".");
            }
        }
        if (leftOut.size() == rows.size()) {
            throw bad("Every row is left out; there is nothing to import.");
        }
        if (!request.dryRun()) {
            // Names and codes of a project change one at a time, so what is checked here still holds when it is saved.
            partners.lockKey(PartnerService.KEY + projectId);
        }
        List<Partner> loaded = partners.findAllByProjectId(projectId);
        Map<String, Partner> byName = index(loaded, Partner::getPartnerName);
        Map<String, Partner> byCode = index(loaded, Partner::getPartnerCode);

        List<PartnerImportResponse.PartnerRowResult> results = new ArrayList<>();
        List<Plan> plans = new ArrayList<>();
        Set<String> touched = new HashSet<>();
        Map<String, Integer> namesTaken = new HashMap<>();
        Map<String, Integer> codesTaken = new HashMap<>();
        int created = 0;
        int updated = 0;
        int unchanged = 0;
        int errors = 0;
        for (int index = 0; index < rows.size(); index++) {
            int number = index + 1;
            PartnerImportRequest.PartnerRow row = rows.get(index);
            String code = trim(row.partnerCode());
            String name = trim(row.partnerName());
            if (leftOut.contains(number)) {
                results.add(new PartnerImportResponse.PartnerRowResult(number, code, name, "skipped", null));
                continue;
            }
            List<String> changes = new ArrayList<>();
            Plan plan;
            try {
                plan = check(projectId, row, code, name, byName, byCode, touched, namesTaken, codesTaken, number, changes);
            } catch (BusinessException problem) {
                errors++;
                results.add(new PartnerImportResponse.PartnerRowResult(number, code, name, "error", problem.getMessage()));
                continue;
            }
            String shownName = plan.request() != null ? plan.request().partnerName() : name;
            if (plan.request() == null) {
                unchanged++;
                results.add(new PartnerImportResponse.PartnerRowResult(number, code, shownName, "unchanged", null));
            } else if (plan.existing() == null) {
                created++;
                plans.add(plan);
                results.add(new PartnerImportResponse.PartnerRowResult(number, code, shownName, "create", null));
            } else {
                updated++;
                plans.add(plan);
                results.add(new PartnerImportResponse.PartnerRowResult(number, code, shownName, "update", String.join(", ", changes)));
            }
        }

        boolean apply = errors == 0 && !request.dryRun();
        if (apply) {
            for (Plan plan : plans) {
                if (plan.existing() == null) {
                    PartnerResponse added = service.create(plan.request());
                    if (Boolean.FALSE.equals(plan.active())) {
                        service.update(added.partnerId(), with(plan.request(), false, added.version()));
                    }
                } else {
                    Partner partner = plan.existing();
                    boolean active = plan.active() == null ? partner.isActive() : plan.active();
                    service.update(partner.getPartnerId(), with(plan.request(), active, partner.getVersion()));
                }
            }
        }
        return new PartnerImportResponse(request.dryRun(), apply, created, updated, unchanged, errors, leftOut.size(), results);
    }

    private Plan check(String projectId, PartnerImportRequest.PartnerRow row, String code, String name, Map<String, Partner> byName, Map<String, Partner> byCode,
                       Set<String> touched, Map<String, Integer> namesTaken, Map<String, Integer> codesTaken, int number,
                       List<String> changes) {
        if (code == null && name == null) {
            throw bad("Give the partner's code or name.");
        }
        Partner existing = null;
        if (code != null) {
            existing = byCode.get(key(code));
            if (existing == null && name != null) {
                Partner named = byName.get(key(name));
                if (named != null && named.getPartnerCode() != null) {
                    throw bad(named.getPartnerName() + " has code " + named.getPartnerCode() + "; use that code, or another name.");
                }
                existing = named;
            }
        } else {
            existing = byName.get(key(name));
        }
        if (existing != null && touched.contains(existing.getPartnerId())) {
            throw bad(existing.getPartnerName() + " is already changed by an earlier row.");
        }
        Boolean active = yesNo(row.active());
        String role = trim(row.role());
        boolean[] roles = role == null ? null : ROLES.get(role.toLowerCase(Locale.ROOT).replaceAll("\\s+", ""));
        if (role != null && roles == null) {
            throw bad("role is customer, supplier or both, not " + role + ".");
        }
        if (existing == null && name == null) {
            throw bad("Name the new partner.");
        }
        if (existing == null && roles == null) {
            throw bad("Give the new partner's role: customer, supplier or both.");
        }
        PartnerRequest wanted = new PartnerRequest(projectId,
            same(code, existing == null ? null : existing.getPartnerCode()),
            same(name, existing == null ? null : existing.getPartnerName()),
            roles != null ? roles[0] : existing.isCustomer(),
            roles != null ? roles[1] : existing.isSupplier(),
            keep(row.businessNumber(), existing == null ? null : existing.getBusinessNumber()),
            keep(row.representative(), existing == null ? null : existing.getRepresentative()),
            keep(row.contactName(), existing == null ? null : existing.getContactName()),
            keep(row.phone(), existing == null ? null : existing.getPhone()),
            keep(row.email(), existing == null ? null : existing.getEmail()),
            keep(row.address(), existing == null ? null : existing.getAddress()),
            days(row.paymentTermsDays(), existing == null ? null : existing.getPaymentTermsDays()),
            // The file has no credit limit column; an update keeps the one set on the screen (ADR-071).
            existing == null ? null : existing.getCreditLimit(),
            keep(row.note(), existing == null ? null : existing.getNote()),
            null, null);
        Partner checked = new Partner();
        PartnerService.fill(checked, wanted);
        // Only a row that passes every check holds its partner, name and code, so a wrong row does not block later ones.
        String nameKey = key(checked.getPartnerName());
        String codeKey = checked.getPartnerCode() == null ? null : key(checked.getPartnerCode());
        claim(namesTaken, checked.getPartnerName(), byName, existing, "name");
        if (codeKey != null) {
            claim(codesTaken, checked.getPartnerCode(), byCode, existing, "code");
        }
        namesTaken.put(nameKey, number);
        if (codeKey != null) {
            codesTaken.put(codeKey, number);
        }
        if (existing != null) {
            touched.add(existing.getPartnerId());
        }
        if (existing == null) {
            return new Plan(null, wanted, active);
        }
        differ(changes, "name", existing.getPartnerName(), checked.getPartnerName());
        differ(changes, "code", existing.getPartnerCode(), checked.getPartnerCode());
        differ(changes, "role", roleOf(existing.isCustomer(), existing.isSupplier()), roleOf(checked.isCustomer(), checked.isSupplier()));
        differ(changes, "business number", existing.getBusinessNumber(), checked.getBusinessNumber());
        differ(changes, "representative", existing.getRepresentative(), checked.getRepresentative());
        differ(changes, "contact", existing.getContactName(), checked.getContactName());
        differ(changes, "phone", existing.getPhone(), checked.getPhone());
        differ(changes, "e-mail", existing.getEmail(), checked.getEmail());
        differ(changes, "address", existing.getAddress(), checked.getAddress());
        differ(changes, "payment terms", existing.getPaymentTermsDays(), checked.getPaymentTermsDays());
        differ(changes, "note", existing.getNote(), checked.getNote());
        if (active != null && active != existing.isActive()) {
            changes.add(active ? "switched on" : "switched off");
        }
        return changes.isEmpty() ? new Plan(existing, null, null) : new Plan(existing, wanted, active);
    }

    /** A name or code is one partner's: another partner of the project, or an earlier row, must not hold it. */
    private static void claim(Map<String, Integer> taken, String value, Map<String, Partner> held, Partner self, String what) {
        Partner holder = held.get(key(value));
        if (holder != null && (self == null || !holder.getPartnerId().equals(self.getPartnerId()))) {
            throw new BusinessException(ErrorCode.BAD_REQUEST, "The " + what + " " + value + " is " + holder.getPartnerName() + "'s.");
        }
        Integer earlier = taken.get(key(value));
        if (earlier != null) {
            throw bad("The " + what + " " + value + " is also on row " + earlier + ".");
        }
    }

    private static PartnerRequest with(PartnerRequest wanted, boolean active, long version) {
        return new PartnerRequest(null, wanted.partnerCode(), wanted.partnerName(), wanted.customer(), wanted.supplier(),
            wanted.businessNumber(), wanted.representative(), wanted.contactName(), wanted.phone(), wanted.email(), wanted.address(),
            wanted.paymentTermsDays(), wanted.creditLimit(), wanted.note(), active, version);
    }

    private static void differ(List<String> changes, String field, Object before, Object after) {
        if (!Objects.equals(before, after)) {
            changes.add(field);
        }
    }

    private static String roleOf(boolean customer, boolean supplier) {
        return customer && supplier ? "both" : customer ? "customer" : "supplier";
    }

    private static Map<String, Partner> index(List<Partner> loaded, Function<Partner, String> value) {
        Map<String, Partner> index = new HashMap<>();
        for (Partner partner : loaded) {
            if (value.apply(partner) != null) {
                index.put(key(value.apply(partner)), partner);
            }
        }
        return index;
    }

    private static String key(String value) {
        return value.trim().toLowerCase(Locale.ROOT);
    }

    private static String keep(String cell, String stored) {
        String value = trim(cell);
        return value != null ? value : stored;
    }

    /** A code or name is found ignoring case, so one that differs only in case is the stored one, not a rename. */
    private static String same(String cell, String stored) {
        return cell != null && stored != null && cell.equalsIgnoreCase(stored) ? stored : keep(cell, stored);
    }

    private static BigDecimal days(String cell, Integer stored) {
        String value = trim(cell);
        if (value == null) {
            return stored == null ? null : BigDecimal.valueOf(stored);
        }
        try {
            return new BigDecimal(value);
        } catch (NumberFormatException notANumber) {
            throw bad("paymentTermsDays is a whole number of days, not " + value + ".");
        }
    }

    private static Boolean yesNo(String cell) {
        String value = trim(cell);
        if (value == null) {
            return null;
        }
        String lower = value.toLowerCase(Locale.ROOT);
        if (YES.contains(lower)) {
            return true;
        }
        if (NO.contains(lower)) {
            return false;
        }
        throw bad("active is Y or N, not " + value + ".");
    }

    private static String trim(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }

    private static Map<String, boolean[]> roles() {
        Map<String, boolean[]> roles = new HashMap<>();
        for (String word : List.of("customer", "고객", "매출처", "판매처")) {
            roles.put(word, new boolean[] {true, false});
        }
        for (String word : List.of("supplier", "공급처", "매입처", "구매처")) {
            roles.put(word, new boolean[] {false, true});
        }
        for (String word : List.of("both", "둘다", "모두", "고객·공급처", "고객/공급처", "매출·매입", "매출/매입")) {
            roles.put(word, new boolean[] {true, true});
        }
        return roles;
    }

    private static BusinessException bad(String message) {
        return new BusinessException(ErrorCode.BAD_REQUEST, message);
    }
}
