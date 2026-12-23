package org.myweb.flowmat.global.config;

import io.swagger.v3.core.jackson.ModelResolver;
import org.springdoc.core.properties.SpringDocConfigProperties;
import org.springdoc.core.providers.ObjectMapperProvider;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/** Puts {@link SchemaNames} where springdoc names schemas; only where the document is served at all. */
@Configuration(proxyBeanMethods = false)
@ConditionalOnProperty(name = "springdoc.api-docs.enabled", matchIfMissing = true)
public class SchemaNamingConfig {

    @Bean
    public SchemaNames schemaNames() {
        return new SchemaNames();
    }

    /** springdoc replaces swagger's own resolver with a bean of the same class. */
    @Bean
    public ModelResolver modelResolver(ObjectMapperProvider mappers, SpringDocConfigProperties properties, SchemaNames names) {
        return new ModelResolver(mappers.jsonMapper(), names).openapi31(properties.isOpenapi31());
    }
}
