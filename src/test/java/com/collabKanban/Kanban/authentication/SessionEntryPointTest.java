package com.collabKanban.Kanban.authentication;

import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.authentication.BadCredentialsException;

import static org.assertj.core.api.Assertions.assertThat;

class SessionEntryPointTest {

    @Test
    void commence_writes401JsonWithSessionInvalidCodeAndNoPath() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/invite/SECRET-TOKEN");
        MockHttpServletResponse response = new MockHttpServletResponse();

        new SessionEntryPoint().commence(request, response, new BadCredentialsException("x"));

        assertThat(response.getStatus()).isEqualTo(401);
        assertThat(response.getContentType()).startsWith("application/json");
        String body = response.getContentAsString();
        assertThat(body)
                .contains("\"status\":401")
                .contains("\"error\":\"Unauthorized\"")
                .contains("\"message\":\"Please sign in again\"")
                .contains("\"code\":\"SESSION_INVALID\"")
                .contains("\"path\":null")
                .contains("\"timestamp\":\"")
                .doesNotContain("SECRET-TOKEN")
                .doesNotContain("/invite");
    }
}
