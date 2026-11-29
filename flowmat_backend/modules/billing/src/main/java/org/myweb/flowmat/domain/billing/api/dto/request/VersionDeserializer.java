package org.myweb.flowmat.domain.billing.api.dto.request;

import com.fasterxml.jackson.core.JsonParser;
import com.fasterxml.jackson.core.JsonToken;
import com.fasterxml.jackson.databind.DeserializationContext;
import com.fasterxml.jackson.databind.JsonDeserializer;
import java.io.IOException;

/** A version is a whole number; 1.5 is refused rather than read as 1. */
public final class VersionDeserializer extends JsonDeserializer<Long> {
    @Override
    public Long deserialize(JsonParser parser, DeserializationContext context) throws IOException {
        if (parser.currentToken() == JsonToken.VALUE_NUMBER_FLOAT) {
            try {
                return parser.getDecimalValue().longValueExact();
            } catch (ArithmeticException error) {
                return (Long) context.handleWeirdNumberValue(Long.class, parser.getDecimalValue(),
                    "expectedVersion must be a whole number.");
            }
        }
        return context.readValue(parser, Long.class);
    }
}
