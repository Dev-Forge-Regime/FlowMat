package org.myweb.flowmat.domain.project.application;

import jakarta.persistence.EntityManagerFactory;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import lombok.extern.slf4j.Slf4j;
import org.hibernate.engine.spi.SessionFactoryImplementor;
import org.hibernate.event.service.spi.EventListenerRegistry;
import org.hibernate.event.spi.EventType;
import org.hibernate.event.spi.PreDeleteEvent;
import org.hibernate.event.spi.PreDeleteEventListener;
import org.hibernate.event.spi.PreInsertEvent;
import org.hibernate.event.spi.PreInsertEventListener;
import org.hibernate.event.spi.PreUpdateEvent;
import org.hibernate.event.spi.PreUpdateEventListener;
import org.hibernate.persister.entity.EntityPersister;
import org.hibernate.resource.jdbc.spi.StatementInspector;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.SmartInitializingSingleton;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.hibernate.autoconfigure.HibernatePropertiesCustomizer;
import org.springframework.stereotype.Component;

/**
 * Catches the ERP writes that did not come through an ERP module's access check, such as a production run that moves stock
 * (docs/architecture/adr/ADR-124-erp-moved-mark.md decision 2). Just before Hibernate writes a record of an ERP module, its project
 * passes {@link ErpWriteGate}. A record or a bulk statement that names no project must come in a transaction that already passed it.
 *
 * <p>One that did not is a mistake in the code. Tests fail on it ({@code app.product-moves.strict}); a running server refuses it
 * once any project's ERP has moved, because it cannot tell whose record it is, and until then logs it and goes on.
 */
@Slf4j
@Component
class ErpWriteNet implements HibernatePropertiesCustomizer, StatementInspector, SmartInitializingSingleton, PreInsertEventListener,
    PreUpdateEventListener, PreDeleteEventListener {
    /** Units belong to every project at once, so no project's move can close them (ADR-124 decision 2). */
    static final Set<String> OF_NO_PROJECT = Set.of("unit_master");
    private static final Pattern WRITE = Pattern.compile("^\\s*(?:insert\\s+into|update|delete\\s+from|merge\\s+into)\\s+(?:only\\s+)?\"?(\\w+)",
        Pattern.CASE_INSENSITIVE);

    private final ObjectProvider<EntityManagerFactory> factory;
    private final ObjectProvider<ErpWriteGate> gate;
    private final boolean strict;
    private volatile Set<String> tables = Set.of();

    ErpWriteNet(ObjectProvider<EntityManagerFactory> factory, ObjectProvider<ErpWriteGate> gate,
                @Value("${app.product-moves.strict:false}") boolean strict) {
        this.factory = factory;
        this.gate = gate;
        this.strict = strict;
    }

    @Override
    public void customize(Map<String, Object> properties) {
        properties.put("hibernate.session_factory.statement_inspector", this);
    }

    @Override
    public void afterSingletonsInstantiated() {
        SessionFactoryImplementor sessions = factory.getObject().unwrap(SessionFactoryImplementor.class);
        Set<String> found = new TreeSet<>();
        sessions.getMappingMetamodel().forEachEntityDescriptor(entity -> {
            if (isErp(entity)) {
                String table = entity.getIdentifierTableName().toLowerCase(Locale.ROOT);
                found.add(table.substring(table.lastIndexOf('.') + 1));
            }
        });
        found.removeAll(OF_NO_PROJECT);
        tables = Set.copyOf(found);
        EventListenerRegistry listeners = sessions.getEventListenerRegistry();
        listeners.appendListeners(EventType.PRE_INSERT, this);
        listeners.appendListeners(EventType.PRE_UPDATE, this);
        listeners.appendListeners(EventType.PRE_DELETE, this);
    }

    /** The tables whose rows are ERP records of a project. */
    Set<String> tables() {
        return tables;
    }

    @Override
    public boolean onPreInsert(PreInsertEvent event) {
        return pass(event.getPersister(), event.getId(), event.getState());
    }

    @Override
    public boolean onPreUpdate(PreUpdateEvent event) {
        return pass(event.getPersister(), event.getId(), event.getState());
    }

    @Override
    public boolean onPreDelete(PreDeleteEvent event) {
        return pass(event.getPersister(), event.getId(), event.getDeletedState());
    }

    /** Never vetoes: a refusal is thrown. A record without a project is left to {@link #inspect}. */
    private boolean pass(EntityPersister entity, Object id, Object[] state) {
        if (!isErp(entity)) {
            return false;
        }
        if ("projectId".equals(entity.getIdentifierPropertyName())) {
            gate.getObject().requireErpHere((String) id);
        } else if (state != null) {
            String[] names = entity.getPropertyNames();
            for (int i = 0; i < names.length; i++) {
                if (names[i].equals("projectId") && state[i] instanceof String projectId) {
                    gate.getObject().requireErpHere(projectId);
                }
            }
        }
        return false;
    }

    private static boolean isErp(EntityPersister entity) {
        return ErpModules.has(entity.getEntityName());
    }

    @Override
    public String inspect(String sql) {
        Matcher write = WRITE.matcher(sql);
        if (write.find() && tables.contains(write.group(1).toLowerCase(Locale.ROOT)) && !ErpWriteGate.passed()) {
            String what = "An ERP write (" + write.group(1) + ") did not pass ErpMoves.requireErpHere first";
            if (strict || gate.getObject().anyMoved()) {
                throw new IllegalStateException(what + ".");
            }
            log.error("{}; it goes on because no project's ERP has moved.", what);
        }
        return sql;
    }
}
