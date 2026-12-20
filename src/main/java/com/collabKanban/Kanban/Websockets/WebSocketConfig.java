package com.collabKanban.Kanban.Websockets;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Configuration;
import org.springframework.messaging.simp.config.ChannelRegistration;
import org.springframework.messaging.simp.config.MessageBrokerRegistry;
import org.springframework.web.socket.config.annotation.EnableWebSocketMessageBroker;
import org.springframework.web.socket.config.annotation.StompEndpointRegistry;
import org.springframework.web.socket.config.annotation.WebSocketMessageBrokerConfigurer;

/**
 * Receive-only STOMP: the server broadcasts to /topic, clients never send.
 * There is no application destination prefix because there are no
 * @MessageMapping handlers; every write goes over REST.
 */
@Configuration
@EnableWebSocketMessageBroker
public class WebSocketConfig implements WebSocketMessageBrokerConfigurer {

    // Same single origin that the REST CORS config allows (app.frontend-url).
    private final String frontendOrigin;

    private final StompAuthInterceptor stompAuthInterceptor;
    private final BoardFrameGuard boardFrameGuard;

    public WebSocketConfig(StompAuthInterceptor stompAuthInterceptor, BoardFrameGuard boardFrameGuard,
                           @Value("${app.frontend-url}") String frontendUrl) {
        this.stompAuthInterceptor = stompAuthInterceptor;
        this.boardFrameGuard = boardFrameGuard;
        this.frontendOrigin = frontendUrl.replaceAll("/+$", "");
    }

    @Override
    public void registerStompEndpoints(StompEndpointRegistry registry) {
        registry.addEndpoint("/ws").setAllowedOrigins(frontendOrigin);
    }

    @Override
    public void configureMessageBroker(MessageBrokerRegistry registry) {
        registry.enableSimpleBroker("/topic");
    }

    @Override
    public void configureClientInboundChannel(ChannelRegistration registration) {
        registration.interceptors(stompAuthInterceptor);
    }

    /** Every frame to a board topic is re-checked against the subscriber's current access. */
    @Override
    public void configureClientOutboundChannel(ChannelRegistration registration) {
        registration.interceptors(boardFrameGuard);
    }
}
