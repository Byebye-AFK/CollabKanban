package com.collabKanban.Kanban.authentication;

import jakarta.servlet.FilterChain;
import org.junit.jupiter.api.Test;
import org.slf4j.MDC;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class RequestIdFilterTest {

    private final RequestIdFilter filter = new RequestIdFilter();

    private String run(String incoming, MockHttpServletResponse response) throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest();
        if (incoming != null) {
            request.addHeader("X-Request-Id", incoming);
        }
        AtomicReference<String> seen = new AtomicReference<>();
        FilterChain chain = (req, res) -> seen.set(MDC.get("requestId"));
        filter.doFilter(request, response, chain);
        return seen.get();
    }

    @Test
    void safeIncomingIdIsReusedEchoedAndMdcCleared() throws Exception {
        MockHttpServletResponse response = new MockHttpServletResponse();
        String seen = run("abc-123_XYZ", response);

        assertThat(seen).isEqualTo("abc-123_XYZ");
        assertThat(response.getHeader("X-Request-Id")).isEqualTo("abc-123_XYZ");
        assertThat(MDC.get("requestId")).isNull();
    }

    @Test
    void missingHeaderGetsGeneratedUuid() throws Exception {
        MockHttpServletResponse response = new MockHttpServletResponse();
        String seen = run(null, response);

        assertThat(seen).matches("[0-9a-f-]{36}");
        assertThat(response.getHeader("X-Request-Id")).isEqualTo(seen);
    }

    @Test
    void unsafeOrTooLongIdsAreReplaced() throws Exception {
        for (String bad : new String[]{"has space", "a<script>", "x".repeat(65), "", "line\tbreak"}) {
            MockHttpServletResponse response = new MockHttpServletResponse();
            String seen = run(bad, response);
            assertThat(seen).isNotEqualTo(bad).matches("[0-9a-f-]{36}");
        }
    }

    @Test
    void mdcClearedEvenWhenChainThrows() {
        MockHttpServletResponse response = new MockHttpServletResponse();
        FilterChain boom = (req, res) -> { throw new IllegalStateException("boom"); };

        assertThatThrownBy(() -> filter.doFilter(new MockHttpServletRequest(), response, boom))
                .isInstanceOf(IllegalStateException.class);
        assertThat(MDC.get("requestId")).isNull();
    }

    @Test
    void errorDispatchIsFilteredAndReusesTheFirstId() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.addHeader("X-Request-Id", "first-pass");
        filter.doFilter(request, new MockHttpServletResponse(), (req, res) -> { });

        request.setDispatcherType(jakarta.servlet.DispatcherType.ERROR);
        request.removeHeader("X-Request-Id");
        MockHttpServletResponse errorResponse = new MockHttpServletResponse();
        AtomicReference<String> seen = new AtomicReference<>();
        filter.doFilter(request, errorResponse, (req, res) -> seen.set(MDC.get("requestId")));

        assertThat(seen.get()).isEqualTo("first-pass");
        assertThat(errorResponse.getHeader("X-Request-Id")).isEqualTo("first-pass");
        assertThat(MDC.get("requestId")).isNull();
    }
}
