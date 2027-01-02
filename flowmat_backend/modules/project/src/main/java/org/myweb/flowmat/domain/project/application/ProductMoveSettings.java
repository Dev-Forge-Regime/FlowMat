package org.myweb.flowmat.domain.project.application;

import java.util.Map;
import org.springframework.boot.context.properties.ConfigurationProperties;

/** Where the products that moved out are now, by product ({@code app.product-moves.urls.erp}); a wrong address stops the start (ADR-124). */
@ConfigurationProperties(prefix = "app.product-moves")
record ProductMoveSettings(Map<String, String> urls) {

    ProductMoveSettings {
        urls = urls == null ? Map.of() : Map.copyOf(urls);
        urls.forEach((product, url) -> {
            if (!url.isBlank() && !url.matches("https?://\\S+")) {
                throw new IllegalArgumentException("app.product-moves.urls." + product + " must start with http:// or https://.");
            }
        });
    }

    /** Empty when the server was not told. */
    String urlOf(String product) {
        String url = urls.get(product);
        return url == null || url.isBlank() ? null : url;
    }
}
