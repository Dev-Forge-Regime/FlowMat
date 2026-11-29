package org.myweb.flowmat.global.web;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.util.Optional;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.springframework.web.context.request.RequestAttributes;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.method.HandlerMethod;
import org.springframework.web.servlet.HandlerInterceptor;

/**
 * The bounded context whose web layer took the current request, such as "sales" for
 * {@code org.myweb.flowmat.domain.sales.api.SalesOrderController} (docs/architecture/adr/ADR-059-editions.md decision 3). The
 * project's access check uses it to keep a project to the modules its edition turns on. Empty outside a request, and for handlers
 * that are not a context's controller.
 */
public final class EntryContext implements HandlerInterceptor {
    public static final String ATTRIBUTE = EntryContext.class.getName() + ".context";
    private static final Pattern CONTEXT = Pattern.compile("^org\\.myweb\\.flowmat\\.domain\\.(\\w+)\\.api(\\..*)?$");

    @Override
    public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) {
        if (handler instanceof HandlerMethod method) {
            Matcher matcher = CONTEXT.matcher(method.getBeanType().getPackageName());
            if (matcher.matches()) {
                request.setAttribute(ATTRIBUTE, matcher.group(1));
            }
        }
        return true;
    }

    /** The context that took the current request, if any. */
    public static Optional<String> current() {
        RequestAttributes attributes = RequestContextHolder.getRequestAttributes();
        Object context = attributes == null ? null : attributes.getAttribute(ATTRIBUTE, RequestAttributes.SCOPE_REQUEST);
        return context instanceof String name ? Optional.of(name) : Optional.empty();
    }

    /** A value kept for the rest of the current request, such as a project's edition read once; empty outside a request. */
    public static Optional<Object> remembered(String key) {
        RequestAttributes attributes = RequestContextHolder.getRequestAttributes();
        return attributes == null ? Optional.empty() : Optional.ofNullable(attributes.getAttribute(key, RequestAttributes.SCOPE_REQUEST));
    }

    public static void remember(String key, Object value) {
        RequestAttributes attributes = RequestContextHolder.getRequestAttributes();
        if (attributes != null) {
            attributes.setAttribute(key, value, RequestAttributes.SCOPE_REQUEST);
        }
    }
}
