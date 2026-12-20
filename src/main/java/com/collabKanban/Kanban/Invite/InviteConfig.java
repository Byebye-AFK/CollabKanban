package com.collabKanban.Kanban.Invite;

import org.springframework.beans.factory.config.BeanPostProcessor;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.web.servlet.FilterRegistrationBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.Ordered;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.web.filter.ForwardedHeaderFilter;

import java.time.Clock;

/** The clock (so tests can fix time), the weekly cleanup switch, and the client-IP filter's place in the chain. */
@Configuration
@EnableScheduling
public class InviteConfig {

    @Bean
    public Clock clock() {
        return Clock.systemUTC();
    }

    /**
     * Must run BEFORE Spring's ForwardedHeaderFilter, which hides the X-Forwarded-* headers it consumes.
     * Spring Boot registers that one at the very highest precedence, so the post-processor below moves it back
     * by one and this one takes the top place; no tie is left to chance (checked in ClientIpFilterTest).
     */
    @Bean
    public FilterRegistrationBean<ClientIpFilter> clientIpFilter(
            @Value("${invite.trusted-proxy-hops:1}") int trustedProxyHops) {
        FilterRegistrationBean<ClientIpFilter> registration =
                new FilterRegistrationBean<>(new ClientIpFilter(trustedProxyHops));
        registration.setOrder(Ordered.HIGHEST_PRECEDENCE);
        return registration;
    }

    @Bean
    public static BeanPostProcessor forwardedHeaderFilterGoesSecond() {
        return new BeanPostProcessor() {
            @Override
            @SuppressWarnings("rawtypes")
            public Object postProcessAfterInitialization(Object bean, String beanName) {
                if (bean instanceof FilterRegistrationBean registration
                        && registration.getFilter() instanceof ForwardedHeaderFilter) {
                    registration.setOrder(Ordered.HIGHEST_PRECEDENCE + 1);
                }
                return bean;
            }
        };
    }
}
