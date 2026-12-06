package com.tsu2track.fitness_tracker.security;

import jakarta.servlet.DispatcherType;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;
import org.springframework.security.web.header.writers.ReferrerPolicyHeaderWriter.ReferrerPolicy;

import tools.jackson.databind.ObjectMapper;

import com.tsu2track.fitness_tracker.security.RateLimitFilter.RateLimits;

/* Who may call what, the order the filters run in, and the security headers
   on every response.
   Filters, in order: CORS (Spring's) → body size cap (64 KB, 413) → login
   token (401) → rate limits (429) → the controller. */
@Configuration
public class SecurityConfig {

    /* Content-Security-Policy, enforced. The app loads only its own scripts,
       styles, fonts and images, and calls only its own address (same origin
       on the server; the iOS app has the same policy in a <meta> tag in
       index.html, minus frame-ancestors, which a meta tag can't set).
       No 'unsafe-inline': the page must not use inline scripts, <style> or
       style="" attributes (setting el.style.x from a script is fine). */
    static final String CONTENT_SECURITY_POLICY = String.join("; ",
        "default-src 'none'",
        "script-src 'self'",
        "style-src 'self'",
        "img-src 'self' data:",
        "font-src 'self'",
        "connect-src 'self'",
        "manifest-src 'self'",
        "base-uri 'none'",
        "form-action 'none'",
        "object-src 'none'",
        "frame-ancestors 'none'");

    static final String PERMISSIONS_POLICY = "camera=(), microphone=(), geolocation=(), payment=(), usb=()";

    // One year. Browsers keep to HTTPS for the site once they've seen it;
    // Spring sends it only on HTTPS requests.
    static final long HSTS_SECONDS = 365L * 24 * 60 * 60;

    private final TokenAuthFilter tokenAuthFilter;
    private final ObjectMapper objectMapper;
    private final RateLimits rateLimits;

    /* The rate limits (RateLimitFilter). The defaults are production's;
       set app.rate-limit.* (or APP_RATE_LIMIT_* in the environment) to
       change one. */
    public SecurityConfig(
            TokenAuthFilter tokenAuthFilter,
            ObjectMapper objectMapper,
            @Value("${app.rate-limit.signup-per-hour:5}") int signupPerHour,
            @Value("${app.rate-limit.login-per-minute:10}") int loginPerMinute,
            @Value("${app.rate-limit.requests-per-minute:300}") int requestsPerMinute,
            @Value("${app.rate-limit.writes-per-minute:60}") int writesPerMinute,
            @Value("${app.rate-limit.heavy-reads-per-minute:30}") int heavyReadsPerMinute) {
        this.tokenAuthFilter = tokenAuthFilter;
        this.objectMapper = objectMapper;
        this.rateLimits = new RateLimits(signupPerHour, loginPerMinute,
            requestsPerMinute, writesPerMinute, heavyReadsPerMinute);
    }

    @Bean
    SecurityFilterChain filterChain(HttpSecurity http) throws Exception {
        http
            .csrf(csrf -> csrf.disable())
            .cors(cors -> {})
            .formLogin(form -> form.disable())
            .httpBasic(basic -> basic.disable())
            .sessionManagement(s -> s.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
            .headers(headers -> headers
                .contentSecurityPolicy(csp -> csp.policyDirectives(CONTENT_SECURITY_POLICY))
                .contentTypeOptions(nosniff -> {})
                .referrerPolicy(referrer -> referrer.policy(ReferrerPolicy.NO_REFERRER))
                .permissionsPolicyHeader(permissions -> permissions.policy(PERMISSIONS_POLICY))
                .frameOptions(frames -> frames.deny())
                .httpStrictTransportSecurity(hsts -> hsts.maxAgeInSeconds(HSTS_SECONDS).includeSubDomains(false))
            )
            .authorizeHttpRequests(auth -> auth
                // sendError() re-enters the filter chain as an ERROR dispatch,
                // where the token filter doesn't run; without this, every
                // 4xx/5xx from a handler is replaced by an empty 403.
                .dispatcherTypeMatchers(DispatcherType.ERROR).permitAll()
                .requestMatchers(HttpMethod.OPTIONS, "/**").permitAll()
                .requestMatchers(HttpMethod.POST, TokenAuthFilter.OPEN_PATHS.toArray(String[]::new)).permitAll()
                .requestMatchers(TokenAuthFilter.PUBLIC_GETS).permitAll()
                .requestMatchers(TokenAuthFilter.CARD_KEY_PATHS).permitAll()
                .anyRequest().authenticated()
            )
            // Not beans: Spring Boot would also run a Filter bean on its own,
            // outside this chain.
            .addFilterBefore(new BodySizeLimitFilter(objectMapper), UsernamePasswordAuthenticationFilter.class)
            .addFilterAfter(tokenAuthFilter, BodySizeLimitFilter.class)
            .addFilterAfter(new RateLimitFilter(rateLimits, objectMapper), TokenAuthFilter.class);
        return http.build();
    }
}
