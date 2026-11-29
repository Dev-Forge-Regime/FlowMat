package org.myweb.flowmat.domain.partner;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
import org.myweb.flowmat.domain.partner.application.publicapi.BusinessNumber;

/** The check digit of Korean business registration numbers (docs/architecture/adr/ADR-051-partner.md decision 2). */
class BusinessNumberTest {

    @Test
    void aNumberPassesWhenItsLastDigitIsTheCheckDigit() {
        // 2,2,0,8,1,6,2,5,1 weighted 1,3,7,1,3,7,1,3,5 is 83, plus 1 × 5 / 10 = 0: (10 - 3) % 10 = 7.
        assertThat(BusinessNumber.valid(BusinessNumber.digits("220-81-62517"))).isTrue();
        assertThat(BusinessNumber.digits(" 220 81 62517 ")).isEqualTo("2208162517");
        assertThat(BusinessNumber.formatted("2208162517")).isEqualTo("220-81-62517");
    }

    @Test
    void aWrongCheckDigitOrShapeIsRefused() {
        assertThat(BusinessNumber.valid("2208162518")).isFalse();
        assertThat(BusinessNumber.digits("220-81-6251")).isNull();
        assertThat(BusinessNumber.digits("22O-81-62517")).isNull();
        assertThat(BusinessNumber.valid(null)).isFalse();
    }
}
