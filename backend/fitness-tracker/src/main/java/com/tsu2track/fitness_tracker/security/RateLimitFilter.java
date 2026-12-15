package com.tsu2track.fitness_tracker.security;

import java.io.IOException;
import java.time.Duration;
import java.util.regex.Pattern;

import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.filter.OncePerRequestFilter;

import tools.jackson.databind.ObjectMapper;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;

/* Rate limits: past one, a 429 with Retry-After (seconds) and the usual
   error body. Runs after TokenAuthFilter, so a signed-in request's account
   is known. The numbers are RateLimits (app.rate-limit.* properties).
     sign-up                      per IP       (default 5 an hour)
     login                        per IP       (default 10 a minute)
     every signed-in request      per account  (default 300 a minute)
       of which writes            per account  (default 60 a minute)
     /sessions/overview,
     /exercises/{id}/history,
     /workouts/{id}/start-data and
     /workouts/{id}/last-videos   per account  (default 30 a minute)
     the Lock Screen card's       per IP       (the writes limit, 60 a minute)
       PUT / DELETE /live-card/{key} (no login: TokenAuthFilter.CARD_KEY_PATHS)
   The IP is request.getRemoteAddr(). Behind Railway's proxy that's the
   real client only with server.forward-headers-strategy=native; the
   X-Forwarded-For header is never read here, or anyone could fake it. */
public class RateLimitFilter extends OncePerRequestFilter {

    /* The limits, each a count per period. Production defaults are in
       SecurityConfig; tests raise them in src/test/resources/config. */
    public record RateLimits(int signupPerHour, int loginPerMinute,
            int requestsPerMinute, int writesPerMinute, int heavyReadsPerMinute) {}

    private static final Pattern EXERCISE_HISTORY = Pattern.compile("/exercises/[^/]+/history");
    // A few queries per exercise each (Refactor Plan 2, S1-02).
    private static final Pattern START_DATA = Pattern.compile("/workouts/[^/]+/start-data");
    private static final Pattern LAST_VIDEOS = Pattern.compile("/workouts/[^/]+/last-videos");

    private final ObjectMapper objectMapper;
    private final RateLimiter signups;
    private final RateLimiter logins;
    private final RateLimiter requests;
    private final RateLimiter writes;
    private final RateLimiter heavyReads;
    private final RateLimiter cards;

    public RateLimitFilter(RateLimits limits, ObjectMapper objectMapper) {
        this.objectMapper = objectMapper;
        this.signups = new RateLimiter(limits.signupPerHour(), Duration.ofHours(1));
        this.logins = new RateLimiter(limits.loginPerMinute(), Duration.ofMinutes(1));
        this.requests = new RateLimiter(limits.requestsPerMinute(), Duration.ofMinutes(1));
        this.writes = new RateLimiter(limits.writesPerMinute(), Duration.ofMinutes(1));
        this.heavyReads = new RateLimiter(limits.heavyReadsPerMinute(), Duration.ofMinutes(1));
        this.cards = new RateLimiter(limits.writesPerMinute(), Duration.ofMinutes(1));
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        Duration wait = check(request);
        if (wait.isZero()) {
            chain.doFilter(request, response);
            return;
        }
        long seconds = Math.max(1, (wait.toMillis() + 999) / 1000);
        response.setHeader("Retry-After", String.valueOf(seconds));
        ErrorBodies.write(request, response, objectMapper, HttpStatus.TOO_MANY_REQUESTS,
            "(rate)", "Too many requests. Try again in " + inWords(seconds) + ".");
    }

    // Zero when the request may go ahead, else how long until it could.
    private Duration check(HttpServletRequest request) {
        String path = request.getRequestURI();
        boolean post = HttpMethod.POST.matches(request.getMethod());
        if (post && path.equals("/auth/signup")) return signups.tryTake(request.getRemoteAddr());
        if (post && path.equals("/auth/login")) return logins.tryTake(request.getRemoteAddr());
        if (TokenAuthFilter.CARD_KEY_PATHS.matches(request)) return cards.tryTake(request.getRemoteAddr());

        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth == null || !(auth.getPrincipal() instanceof AuthUser user)) return Duration.ZERO;
        String account = String.valueOf(user.id());
        Duration wait = requests.tryTake(account);
        if (!wait.isZero()) return wait;
        // Before writes: last-videos is a read sent as a POST (its id list).
        if (path.equals("/sessions/overview") || EXERCISE_HISTORY.matcher(path).matches()
                || START_DATA.matcher(path).matches() || (post && LAST_VIDEOS.matcher(path).matches())) {
            return heavyReads.tryTake(account);
        }
        if (isWrite(request.getMethod())) return writes.tryTake(account);
        return Duration.ZERO;
    }

    private static boolean isWrite(String method) {
        return !(HttpMethod.GET.matches(method) || HttpMethod.HEAD.matches(method)
            || HttpMethod.OPTIONS.matches(method));
    }

    // 45 → "45 seconds", 61 → "2 minutes".
    static String inWords(long seconds) {
        if (seconds < 60) return seconds + (seconds == 1 ? " second" : " seconds");
        long minutes = (seconds + 59) / 60;
        return minutes + (minutes == 1 ? " minute" : " minutes");
    }
}
