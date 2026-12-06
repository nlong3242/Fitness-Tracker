package com.tsu2track.fitness_tracker.security;

import java.io.IOException;
import java.util.List;
import java.util.Optional;
import java.util.Set;

import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.servlet.util.matcher.PathPatternRequestMatcher;
import org.springframework.security.web.util.matcher.OrRequestMatcher;
import org.springframework.security.web.util.matcher.RequestMatcher;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import tools.jackson.databind.ObjectMapper;

import com.tsu2track.fitness_tracker.service.AuthService;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;

/* Every request except sign-up, login, the health check and the app's own
   pages must carry a login token: "Authorization: Bearer <token>". A valid
   one puts its AuthUser in the security context; anything else gets a 401
   the client answers by showing the login page. */
@Component
public class TokenAuthFilter extends OncePerRequestFilter {

    public static final Set<String> OPEN_PATHS = Set.of("/auth/signup", "/auth/login");

    /* GETs open without a token: the health check, and the privacy policy
       page with the four files it loads (the App Store needs a public
       address for it; the Dockerfile puts only these in the jar). The app's
       own pages aren't served: the iPhone app carries them. Everything
       else, the whole API, needs a token. */
    public static final List<String> PUBLIC_GET_PATHS = List.of(
        "/health", "/privacy.html", "/icons/favicon.png",
        "/styles/base/variables.css", "/styles/privacy.css", "/fonts/jersey10-latin.woff2");
    public static final RequestMatcher PUBLIC_GETS = new OrRequestMatcher(PUBLIC_GET_PATHS.stream()
        .map(path -> (RequestMatcher) PathPatternRequestMatcher.withDefaults().matcher(HttpMethod.GET, path))
        .toList());

    /* The phone's Lock Screen card, updated by its native side with the
       card's own key in the path (LiveCardController), not a login: the
       card's buttons run while the web page and its login sleep. */
    public static final RequestMatcher CARD_KEY_PATHS = new OrRequestMatcher(
        PathPatternRequestMatcher.withDefaults().matcher(HttpMethod.PUT, "/live-card/*"),
        PathPatternRequestMatcher.withDefaults().matcher(HttpMethod.DELETE, "/live-card/*"));

    private static final String BEARER = "Bearer ";

    private final AuthService authService;
    private final ObjectMapper objectMapper;

    public TokenAuthFilter(AuthService authService, ObjectMapper objectMapper) {
        this.authService = authService;
        this.objectMapper = objectMapper;
    }

    // The token from an Authorization header, or null.
    public static String bearerToken(String authorization) {
        if (authorization == null || !authorization.startsWith(BEARER)) return null;
        return authorization.substring(BEARER.length()).trim();
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        return HttpMethod.OPTIONS.matches(request.getMethod())
            || OPEN_PATHS.contains(request.getRequestURI())
            || PUBLIC_GETS.matches(request)
            || CARD_KEY_PATHS.matches(request);
    }

    @Override
    protected void doFilterInternal(
            HttpServletRequest request,
            HttpServletResponse response,
            FilterChain chain) throws ServletException, IOException {

        Optional<AuthUser> user = authService.authenticate(
            bearerToken(request.getHeader(HttpHeaders.AUTHORIZATION)));
        if (user.isEmpty()) {
            ErrorBodies.write(request, response, objectMapper, HttpStatus.UNAUTHORIZED,
                "Authorization", "missing, invalid or expired login");
            return;
        }

        var auth = new UsernamePasswordAuthenticationToken(
            user.get(),
            null,
            List.of(new SimpleGrantedAuthority("ROLE_USER"))
        );
        SecurityContextHolder.getContext().setAuthentication(auth);
        try {
            chain.doFilter(request, response);
        } finally {
            SecurityContextHolder.clearContext();
        }
    }
}
