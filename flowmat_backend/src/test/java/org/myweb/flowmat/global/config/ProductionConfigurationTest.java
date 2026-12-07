package org.myweb.flowmat.global.config;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.boot.env.YamlPropertySourceLoader;
import org.springframework.core.env.PropertySource;
import org.springframework.core.io.ClassPathResource;

/** The committed defaults behind ADR-029 (management port), ADR-030 (face login off) and no API documents in production. */
class ProductionConfigurationTest {

    @Test
    void prodProfileMovesTheActuatorToItsOwnPortAndExposesOnlyHealthAndMetrics() throws IOException {
        PropertySource<?> prod = prod();
        assertThat(String.valueOf(prod.getProperty("management.server.port"))).isEqualTo("${MANAGEMENT_SERVER_PORT:8081}");
        assertThat(String.valueOf(prod.getProperty("management.endpoints.web.exposure.include"))).isEqualTo("health,prometheus");
    }

    @Test
    void prodProfileServesNoApiDocuments() throws IOException {
        PropertySource<?> prod = prod();
        assertThat(String.valueOf(prod.getProperty("springdoc.api-docs.enabled"))).isEqualTo("false");
        assertThat(String.valueOf(prod.getProperty("springdoc.swagger-ui.enabled"))).isEqualTo("false");
        assertThat(documents().get(0).getProperty("springdoc.swagger-ui.enabled")).as("on outside production").isNull();
    }

    @Test
    void faceLoginIsOffUnlessEnabled() throws IOException {
        assertThat(String.valueOf(documents().get(0).getProperty("app.auth.face-login.enabled")))
            .isEqualTo("${APP_AUTH_FACE_LOGIN_ENABLED:false}");
    }

    private static PropertySource<?> prod() throws IOException {
        return documents().stream()
            .filter(document -> "prod".equals(String.valueOf(document.getProperty("spring.config.activate.on-profile"))))
            .findFirst()
            .orElseThrow();
    }

    private static List<PropertySource<?>> documents() throws IOException {
        return new YamlPropertySourceLoader().load("application.yml", new ClassPathResource("application.yml"));
    }
}
