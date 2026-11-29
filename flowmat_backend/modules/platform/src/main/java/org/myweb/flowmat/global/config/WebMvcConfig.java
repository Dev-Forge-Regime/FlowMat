package org.myweb.flowmat.global.config;

import org.myweb.flowmat.global.web.EntryContext;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

@Configuration
public class WebMvcConfig implements WebMvcConfigurer {

    /** Notes which bounded context took each request, for the project's edition (docs/architecture/adr/ADR-059-editions.md). */
    @Override
    public void addInterceptors(InterceptorRegistry registry) {
        registry.addInterceptor(new EntryContext());
    }
}
