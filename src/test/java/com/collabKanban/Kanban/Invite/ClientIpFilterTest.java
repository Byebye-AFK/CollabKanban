package com.collabKanban.Kanban.Invite;

import jakarta.servlet.Filter;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.web.servlet.FilterRegistrationBean;
import org.springframework.mock.web.MockFilterChain;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.web.filter.ForwardedHeaderFilter;

import java.util.Comparator;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

/** Unit rules for the address choice, then the real filter order and an end-to-end spoofing check. */
@SpringBootTest
class ClientIpFilterTest {

    @Autowired List<FilterRegistrationBean<?>> registrations;

    private static MockHttpServletRequest request(String... forwardedFor) {
        MockHttpServletRequest r = new MockHttpServletRequest();
        r.setRemoteAddr("10.0.0.9");
        for (String line : forwardedFor) {
            r.addHeader("X-Forwarded-For", line);
        }
        return r;
    }

    @Test
    void withOneTrustedProxyTheRightmostEntryIsTheClient() {
        ClientIpFilter f = new ClientIpFilter(1);
        assertEquals("3.3.3.3", f.resolve(request("1.1.1.1, 2.2.2.2, 3.3.3.3")));
        assertEquals("3.3.3.3", f.resolve(request("1.1.1.1", "2.2.2.2, 3.3.3.3")));
        assertEquals("3.3.3.3", f.resolve(request("3.3.3.3")));
    }

    @Test
    void aSpoofedLeftmostEntryDoesNotChangeTheKey() {
        ClientIpFilter f = new ClientIpFilter(1);
        String honest = f.resolve(request("9.9.9.9"));
        assertEquals(honest, f.resolve(request("1.2.3.4, 9.9.9.9")));
        assertEquals(honest, f.resolve(request("evil, whatever, 9.9.9.9")));
    }

    @Test
    void moreTrustedHopsLookFurtherLeft() {
        assertEquals("2.2.2.2", new ClientIpFilter(2).resolve(request("1.1.1.1, 2.2.2.2, 3.3.3.3")));
    }

    @Test
    void noHeaderOrAShorterOneFallsBackToTheSocketAddress() {
        assertEquals("10.0.0.9", new ClientIpFilter(1).resolve(request()));
        assertEquals("10.0.0.9", new ClientIpFilter(2).resolve(request("3.3.3.3")));
        assertEquals("10.0.0.9", new ClientIpFilter(1).resolve(request("1.1.1.1,")));
        assertEquals("10.0.0.9", ClientIpFilter.of(request()));
    }

    @Test
    void itRunsBeforeSpringsForwardedHeaderFilter() {
        int mine = orderOf(ClientIpFilter.class);
        int springs = orderOf(ForwardedHeaderFilter.class);
        assertTrue(mine < springs, "client-ip filter " + mine + " must come before forwarded-header filter " + springs);
    }

    @Test
    void throughTheRealChainASpoofedLeftmostEntryStillDoesNotChangeTheKey() throws Exception {
        List<Filter> chain = registrations.stream()
                .sorted(Comparator.comparingInt(FilterRegistrationBean::getOrder))
                .map(r -> (Filter) r.getFilter())
                .filter(f -> f instanceof ClientIpFilter || f instanceof ForwardedHeaderFilter)
                .toList();
        assertEquals(2, chain.size());
        String a = keyThrough(chain, "1.1.1.1, 9.9.9.9");
        String b = keyThrough(chain, "6.6.6.6, 9.9.9.9");
        assertEquals("9.9.9.9", a);
        assertEquals(a, b);
    }

    private static String keyThrough(List<Filter> filters, String header) throws Exception {
        MockHttpServletRequest request = request(header);
        MockFilterChain chain = new MockFilterChain(new jakarta.servlet.http.HttpServlet() {
        }, filters.toArray(new Filter[0]));
        chain.doFilter(request, new MockHttpServletResponse());
        return ClientIpFilter.of((jakarta.servlet.http.HttpServletRequest) chain.getRequest());
    }

    private int orderOf(Class<? extends Filter> type) {
        return registrations.stream().filter(r -> type.isInstance(r.getFilter())).findFirst()
                .orElseThrow().getOrder();
    }
}
