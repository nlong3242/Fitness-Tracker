package com.tsu2track.fitness_tracker;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.atomic.AtomicInteger;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;

import com.tsu2track.fitness_tracker.service.AuthService;

/* Parallel requests against the lockout (M3) and sign-up (1-05), each on
   its own thread and transaction, as on the server. Not @Transactional,
   so the accounts made here are deleted after each test. */
@SpringBootTest
@Import(AuthRaceTest.Config.class)
class AuthRaceTest {

    private static final String PASSWORD = "correct horse";
    private static final String IP = "203.0.113.9";

    @Autowired AuthService auth;
    @Autowired CountingEncoder encoder;
    @Autowired AppUserRepository userRepository;
    @Autowired AuthTokenRepository tokenRepository;

    private final List<String> emails = new ArrayList<>();

    @AfterEach
    void deleteAccounts() {
        for (String email : emails) {
            userRepository.findByEmail(email).ifPresent(u -> {
                tokenRepository.deleteAll(tokenRepository.findAll().stream()
                    .filter(t -> t.getUserId().equals(u.getId())).toList());
                userRepository.delete(u);
            });
        }
    }

    // Before: 30 parallel wrong logins got ~18 password checks, and the
    // right password straight after was let in (the lock was overwritten).
    @Test
    void thirtyParallelWrongLoginsGetAtMostFivePasswordChecksAndLeaveItLocked() throws Exception {
        for (int round = 0; round < 3; round++) {
            String email = newAccount("burst" + round);
            encoder.checks.set(0);

            List<Object> outcomes = inParallel(30, () -> auth.login(email, "wrong horse", IP));

            assertThat(encoder.checks.get()).isLessThanOrEqualTo(5);
            assertThat(outcomes).allSatisfy(o -> assertThat(o).isInstanceOf(ApiFieldException.class));
            assertThat(outcomes.stream().filter(o -> status(o) == HttpStatus.UNAUTHORIZED)).hasSizeLessThanOrEqualTo(5);
            Object after = attempt(() -> auth.login(email, PASSWORD, IP));
            assertThat(status(after)).isEqualTo(HttpStatus.TOO_MANY_REQUESTS);
        }
    }

    @Test
    void parallelWrongConfirmsGetAtMostFiveChecks() throws Exception {
        String email = newAccount("confirm");
        Long userId = userRepository.findByEmail(email).orElseThrow().getId();
        encoder.checks.set(0);

        inParallel(30, () -> auth.confirmPassword(userId, "wrong horse", "password", "Password is incorrect."));

        assertThat(encoder.checks.get()).isLessThanOrEqualTo(5);
        assertThat(status(attempt(() -> auth.confirmPassword(userId, PASSWORD, "password", "x"))))
            .isEqualTo(HttpStatus.TOO_MANY_REQUESTS);
    }

    // Before: 8 parallel sign-ups with one email gave one 201 and seven 500s.
    @Test
    void parallelDuplicateSignupsGetOneAccountAndConflicts() throws Exception {
        for (int round = 0; round < 3; round++) {
            String email = "dup" + round + "_" + System.nanoTime() + "@example.com";
            emails.add(email);

            List<Object> outcomes = inParallel(8, () -> auth.signup(email, PASSWORD, TestAuth.INVITE_CODE));

            assertThat(outcomes.stream().filter(o -> o instanceof AuthService.LoginResult)).hasSize(1);
            assertThat(outcomes.stream().filter(o -> !(o instanceof AuthService.LoginResult)))
                .hasSize(7)
                .allSatisfy(o -> assertThat(status(o)).isEqualTo(HttpStatus.CONFLICT));
        }
    }

    private String newAccount(String tag) {
        String email = tag + "_" + System.nanoTime() + "@example.com";
        emails.add(email);
        auth.signup(email, PASSWORD, TestAuth.INVITE_CODE);
        return email;
    }

    private static HttpStatus status(Object outcome) {
        return outcome instanceof ApiFieldException e ? e.getStatus() : null;
    }

    private static Object attempt(Callable<?> call) {
        try {
            return call.call();
        } catch (Exception e) {
            return e;
        }
    }

    // Starts n calls at once; each one's result or exception.
    private static List<Object> inParallel(int n, Callable<?> call) throws Exception {
        ExecutorService pool = Executors.newFixedThreadPool(n);
        try {
            CountDownLatch go = new CountDownLatch(1);
            List<Future<Object>> futures = new ArrayList<>();
            for (int i = 0; i < n; i++) {
                futures.add(pool.submit(() -> {
                    go.await();
                    return attempt(call);
                }));
            }
            go.countDown();
            List<Object> outcomes = new ArrayList<>();
            for (Future<Object> f : futures) outcomes.add(f.get());
            return outcomes;
        } finally {
            pool.shutdownNow();
        }
    }

    // BCrypt that counts its password checks.
    static class CountingEncoder implements PasswordEncoder {
        final AtomicInteger checks = new AtomicInteger();
        private final PasswordEncoder bcrypt = new BCryptPasswordEncoder(4);

        @Override
        public String encode(CharSequence raw) {
            return bcrypt.encode(raw);
        }

        @Override
        public boolean matches(CharSequence raw, String encoded) {
            checks.incrementAndGet();
            return bcrypt.matches(raw, encoded);
        }
    }

    @TestConfiguration
    static class Config {
        @Bean @Primary CountingEncoder countingEncoder() { return new CountingEncoder(); }
    }

}
