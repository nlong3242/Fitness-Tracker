package com.tsu2track.fitness_tracker.service;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.LocalDateTime;
import java.util.Base64;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.Optional;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.data.domain.Example;
import org.springframework.data.domain.ExampleMatcher;
import org.springframework.data.domain.Sort;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.tsu2track.fitness_tracker.ApiFieldException;
import com.tsu2track.fitness_tracker.AppUser;
import com.tsu2track.fitness_tracker.AppUserRepository;
import com.tsu2track.fitness_tracker.AuthToken;
import com.tsu2track.fitness_tracker.AuthTokenRepository;
import com.tsu2track.fitness_tracker.security.AuthUser;
import com.tsu2track.fitness_tracker.security.FailedAttempts;

/* Accounts and login tokens.
   - Sign-up needs the invite code (app.signup.invite-code); blank closes it.
     The first account takes any data from before accounts (UnownedData).
   - Logging in (or signing up) issues a random token. The client sends it
     as "Authorization: Bearer <token>"; only its SHA-256 is stored. An
     account keeps at most MAX_TOKENS; a new one replaces the least
     recently used.
   - A token lapses after 90 days without use. Using it pushes that out,
     recorded at most hourly so requests don't each write to the database.
   - Lockout (FailedAttempts, kept in memory: a restart clears it):
       login: 5 wrong passwords for an email from one IP lock that pair for
         15 minutes, and 20 from any IPs lock the email;
       password change / delete account: 5 wrong passwords lock those for
         the signed-in account only, on their own counter, so someone
         locking the email's login can't stop its owner changing it.
   - BCrypt reads only a password's first 72 bytes, so a longer one is
     wrong without being checked (sign-up never allows one). */
@Service
public class AuthService {
    static final Duration STAY_LOGGED_IN = Duration.ofDays(90);
    static final Duration RECORD_USE_EVERY = Duration.ofHours(1);
    static final int MAX_FAILED_LOGINS = 5;
    static final int MAX_FAILED_LOGINS_PER_EMAIL = 20;
    static final Duration LOCKOUT = Duration.ofMinutes(15);
    static final int MAX_TOKENS = 20;
    static final int MAX_PASSWORD_BYTES = 72;
    static final String WRONG_LOGIN = "Wrong email or password.";

    public record LoginResult(String token, AuthUser user) {}

    private final AppUserRepository userRepository;
    private final AuthTokenRepository tokenRepository;
    private final UnownedData unownedData;
    private final PasswordEncoder passwordEncoder;
    private final Clock clock;
    private final byte[] inviteCode;
    private final SecureRandom random = new SecureRandom();
    private final FailedAttempts loginsByEmailAndIp = new FailedAttempts(MAX_FAILED_LOGINS, LOCKOUT);
    private final FailedAttempts loginsByEmail = new FailedAttempts(MAX_FAILED_LOGINS_PER_EMAIL, LOCKOUT);
    private final FailedAttempts confirmsByUser = new FailedAttempts(MAX_FAILED_LOGINS, LOCKOUT);
    // Compared against when the email is unknown, so a wrong email takes as
    // long as a wrong password and response times don't reveal accounts.
    private final String dummyHash;

    public AuthService(
            AppUserRepository userRepository,
            AuthTokenRepository tokenRepository,
            PasswordEncoder passwordEncoder,
            UnownedData unownedData,
            Clock clock,
            @Value("${app.signup.invite-code:}") String inviteCode) {
        this.userRepository = userRepository;
        this.tokenRepository = tokenRepository;
        this.unownedData = unownedData;
        this.passwordEncoder = passwordEncoder;
        this.clock = clock;
        this.inviteCode = inviteCode.trim().getBytes(StandardCharsets.UTF_8);
        this.dummyHash = passwordEncoder.encode("not-a-real-password");
    }

    @Transactional
    public LoginResult signup(String email, String password, String inviteCode) {
        if (this.inviteCode.length == 0) {
            throw new ApiFieldException(HttpStatus.FORBIDDEN, "inviteCode", "Sign-up is closed.");
        }
        if (!MessageDigest.isEqual(inviteCode.trim().getBytes(StandardCharsets.UTF_8), this.inviteCode)) {
            throw new ApiFieldException(HttpStatus.FORBIDDEN, "inviteCode", "Invalid invite code.");
        }
        if (tooLong(password)) {
            throw new ApiFieldException(HttpStatus.BAD_REQUEST, "password", "Password is too long.");
        }
        String normalized = normalize(email);
        if (userRepository.existsByEmail(normalized)) throw emailTaken();
        boolean firstAccount = userRepository.count() == 0;
        AppUser user;
        try {
            user = userRepository.saveAndFlush(
                new AppUser(normalized, passwordEncoder.encode(password), now()));
        } catch (DataIntegrityViolationException e) {
            // The same email signing up twice at once: the unique key caught
            // the second after the check above let both through.
            throw emailTaken();
        }
        if (firstAccount) unownedData.claimFor(user.getId());
        return issueToken(user);
    }

    /* clientIp: request.getRemoteAddr(), which is the real client behind a
       proxy only with server.forward-headers-strategy set. */
    @Transactional
    public LoginResult login(String email, String password, String clientIp) {
        String normalized = normalize(email);
        String pair = normalized + "|" + clientIp;
        LocalDateTime now = now();
        rejectIfRefused(loginsByEmailAndIp.tryStart(pair, now), "(credentials)");
        Optional<Duration> emailRefused = loginsByEmail.tryStart(normalized, now);
        if (emailRefused.isPresent()) {
            loginsByEmailAndIp.abandoned(pair);
            rejectIfRefused(emailRefused, "(credentials)");
        }

        Optional<AppUser> user;
        boolean ok;
        try {
            user = userRepository.findByEmail(normalized);
            ok = !tooLong(password)
                && passwordEncoder.matches(password, user.map(AppUser::getPasswordHash).orElse(dummyHash))
                && user.isPresent();
        } catch (RuntimeException e) {
            loginsByEmailAndIp.abandoned(pair);
            loginsByEmail.abandoned(normalized);
            throw e;
        }
        if (!ok) {
            loginsByEmailAndIp.failed(pair, now);
            loginsByEmail.failed(normalized, now);
            throw new ApiFieldException(HttpStatus.UNAUTHORIZED, "(credentials)", WRONG_LOGIN);
        }
        loginsByEmailAndIp.succeeded(pair);
        loginsByEmail.succeeded(normalized);
        tokenRepository.deleteByUserIdAndLastUsedAtBefore(user.get().getId(), now.minus(STAY_LOGGED_IN));
        return issueToken(user.get());
    }

    // The token's user, or empty when it's unknown or has lapsed.
    @Transactional
    public Optional<AuthUser> authenticate(String rawToken) {
        if (rawToken == null || rawToken.isBlank()) return Optional.empty();
        String hash = hash(rawToken);
        Optional<AuthToken> found = tokenRepository.findByTokenHash(hash);
        if (found.isEmpty()) return Optional.empty();
        AuthToken token = found.get();
        LocalDateTime now = now();
        if (token.getLastUsedAt().plus(STAY_LOGGED_IN).isBefore(now)) {
            tokenRepository.delete(token);
            return Optional.empty();
        }
        if (token.getLastUsedAt().plus(RECORD_USE_EVERY).isBefore(now)) {
            token.setLastUsedAt(now);
        }
        return userRepository.findById(token.getUserId())
            .map(u -> new AuthUser(u.getId(), u.getEmail()));
    }

    @Transactional
    public void logout(String rawToken) {
        if (rawToken != null && !rawToken.isBlank()) tokenRepository.deleteByTokenHash(hash(rawToken));
    }

    // Ends every login of this account, on every device.
    @Transactional
    public void logoutEverywhere(Long userId) {
        tokenRepository.deleteByUserId(userId);
    }

    /* Needs the current password, so an unlocked phone isn't enough to take
       the account over. Every other device is logged out; the one making the
       change stays in. 400, not 401, for a wrong password: the app treats
       401 as "logged out". */
    @Transactional
    public void changePassword(Long userId, String rawToken, String currentPassword, String newPassword) {
        AppUser user = confirmPassword(userId, currentPassword, "currentPassword", "Current password is incorrect.");
        if (tooLong(newPassword)) {
            throw new ApiFieldException(HttpStatus.BAD_REQUEST, "newPassword", "Password is too long.");
        }
        user.setPasswordHash(passwordEncoder.encode(newPassword));
        tokenRepository.deleteByUserIdAndTokenHashNot(userId, hash(rawToken));
    }

    /* The account, once its password is confirmed: for changing the password
       and deleting the account. Wrong ones count on the account's own
       counter (not the login one), and are a 400 on field. */
    public AppUser confirmPassword(Long userId, String password, String field, String wrongMessage) {
        AppUser user = userRepository.findById(userId).orElseThrow();
        String key = String.valueOf(userId);
        LocalDateTime now = now();
        rejectIfRefused(confirmsByUser.tryStart(key, now), field);
        boolean ok;
        try {
            ok = !tooLong(password) && passwordEncoder.matches(password, user.getPasswordHash());
        } catch (RuntimeException e) {
            confirmsByUser.abandoned(key);
            throw e;
        }
        if (!ok) {
            confirmsByUser.failed(key, now);
            throw new ApiFieldException(HttpStatus.BAD_REQUEST, field, wrongMessage);
        }
        confirmsByUser.succeeded(key);
        return user;
    }

    private static void rejectIfRefused(Optional<Duration> refused, String field) {
        if (refused.isEmpty()) return;
        // Whole minutes left, rounded up: 15:00 → 15, 14:01 → 15, 0:20 → 1.
        long minutes = Math.max(1, (refused.get().toSeconds() + 59) / 60);
        throw new ApiFieldException(HttpStatus.TOO_MANY_REQUESTS, field,
            "Too many attempts. Try again in " + minutes + " minute" + (minutes == 1 ? "" : "s") + ".");
    }

    private LoginResult issueToken(AppUser user) {
        // Keep the newest MAX_TOKENS - 1, making room for this one.
        // (By example: AuthTokenRepository has no "this user's tokens" query.)
        var mine = Example.of(new AuthToken(user.getId(), null, null),
            ExampleMatcher.matching().withIgnorePaths("id", "tokenHash", "createdAt", "lastUsedAt"));
        List<AuthToken> tokens = tokenRepository.findAll(mine,
            Sort.by(Sort.Order.desc("lastUsedAt"), Sort.Order.desc("id")));
        if (tokens.size() >= MAX_TOKENS) {
            tokenRepository.deleteAllInBatch(tokens.subList(MAX_TOKENS - 1, tokens.size()));
        }

        byte[] bytes = new byte[32];
        random.nextBytes(bytes);
        String raw = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
        tokenRepository.save(new AuthToken(user.getId(), hash(raw), now()));
        return new LoginResult(raw, new AuthUser(user.getId(), user.getEmail()));
    }

    private static ApiFieldException emailTaken() {
        return new ApiFieldException(HttpStatus.CONFLICT, "email", "An account with this email already exists.");
    }

    private static boolean tooLong(String password) {
        return password.getBytes(StandardCharsets.UTF_8).length > MAX_PASSWORD_BYTES;
    }

    private LocalDateTime now() {
        return LocalDateTime.now(clock);
    }

    static String normalize(String email) {
        return email.trim().toLowerCase(Locale.ROOT);
    }

    static String hash(String rawToken) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256")
                .digest(rawToken.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }
}
