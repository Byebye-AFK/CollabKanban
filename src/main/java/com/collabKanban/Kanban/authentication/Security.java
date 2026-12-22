package com.collabKanban.Kanban.authentication;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.authentication.AuthenticationProvider;
import org.springframework.security.authentication.dao.DaoAuthenticationProvider;
import org.springframework.security.config.Customizer;
import org.springframework.security.config.annotation.authentication.configuration.AuthenticationConfiguration;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;
import org.springframework.web.bind.annotation.CrossOrigin;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.CorsConfigurationSource;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;

import java.util.List;


@Configuration
@EnableWebSecurity
public class Security {

    private  final JwtFilter jwtFilter;

    private final MyuserDetailsService userDetails;

    private final OauthService oauthHandler;
    public Security(MyuserDetailsService userDetails,JwtFilter filter,OauthService oservice){
        this.userDetails=userDetails;
        jwtFilter=filter;
        oauthHandler=oservice;
    }

    @Bean
    public SecurityFilterChain filterChain(HttpSecurity security){

           security.csrf(csrfConfigurer-> csrfConfigurer.disable());
           security.cors(Customizer.withDefaults());

           security.authorizeHttpRequests(authorize-> authorize
                   // Only signup and login are public under /user. /user/delete/{id} and
                   // anything added later must require a token.
                   .requestMatchers("/user/add","/user/login","/oauth2/**","/login/oauth2/**","/ws/**","/error","/actuator/health","/actuator/health/**").permitAll()
                   // Uptime pingers; the response is only {"status":"UP"|"DOWN"}.
                   // Profile pictures: an <img> cannot send a token; the unguessable URL is the permission.
                   .requestMatchers(HttpMethod.GET, "/avatars/*").permitAll()

                   .anyRequest().authenticated());

            security.sessionManagement(session-> session.sessionCreationPolicy(SessionCreationPolicy.STATELESS));
            security.authenticationProvider(authenticationProvider());
            security.oauth2Login(oauth->oauth.successHandler(oauthHandler));
            // Without this, any unauthenticated request (including the internal
            // /error dispatch after a 404) is redirected to the Google OAuth
            // login page, which a fetch() from the SPA sees as a CORS failure
            // instead of the real status code. APIs answer with 401 (JSON, code SESSION_INVALID).
            security.exceptionHandling(ex -> ex.authenticationEntryPoint(
                    new SessionEntryPoint()));
            security.addFilterBefore(jwtFilter, UsernamePasswordAuthenticationFilter.class);
            return security.build();


    }

    @Bean
    public AuthenticationProvider authenticationProvider(){
        DaoAuthenticationProvider db=new DaoAuthenticationProvider(userDetails);
        db.setPasswordEncoder(new BCryptPasswordEncoder(12));

        return db;
    }


     @Bean
    public AuthenticationManager authenticationManager(AuthenticationConfiguration configuration){

        return configuration.getAuthenticationManager();
     }

    @Bean
    public CorsConfigurationSource corsConfigurationSource(
            @Value("${app.frontend-url}") String frontendUrl){
        CorsConfiguration config=new CorsConfiguration();
        config.setAllowedHeaders(List.of("*"));
        // Same origin the OAuth handler redirects back to (app.frontend-url).
        config.setAllowedOrigins(List.of(frontendUrl.replaceAll("/+$", "")));
        config.setAllowCredentials(true);
        config.setAllowedMethods(List.of("GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"));
        config.setExposedHeaders(List.of("Authorization", "X-Request-Id"));
        config.setMaxAge(3600L);

        UrlBasedCorsConfigurationSource source=new UrlBasedCorsConfigurationSource();
        source.registerCorsConfiguration("/**",config);
        return  source;


    }





}
