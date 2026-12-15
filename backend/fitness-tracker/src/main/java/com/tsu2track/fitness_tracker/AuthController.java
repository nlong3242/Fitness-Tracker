package com.tsu2track.fitness_tracker;

import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.tsu2track.fitness_tracker.dto.ChangePasswordRequest;
import com.tsu2track.fitness_tracker.dto.DeleteAccountRequest;
import com.tsu2track.fitness_tracker.dto.LoginRequest;
import com.tsu2track.fitness_tracker.dto.SignupRequest;
import com.tsu2track.fitness_tracker.security.AuthUser;
import com.tsu2track.fitness_tracker.security.TokenAuthFilter;
import com.tsu2track.fitness_tracker.service.AccountService;
import com.tsu2track.fitness_tracker.service.AuthService;
import com.tsu2track.fitness_tracker.service.LiveCardService;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;

// signup and login are the only endpoints open without a token (SecurityConfig).
@RestController
@RequestMapping("/auth")
public class AuthController {
    private final AuthService authService;
    private final AccountService accountService;
    private final LiveCardService liveCards;

    public AuthController(AuthService authService, AccountService accountService, LiveCardService liveCards) {
        this.authService = authService;
        this.accountService = accountService;
        this.liveCards = liveCards;
    }

    @PostMapping("/signup")
    public ResponseEntity<AuthService.LoginResult> signup(@Valid @RequestBody SignupRequest body) {
        return ResponseEntity.status(HttpStatus.CREATED)
            .body(authService.signup(body.email(), body.password(), body.inviteCode()));
    }

    @PostMapping("/login")
    public AuthService.LoginResult login(@Valid @RequestBody LoginRequest body, HttpServletRequest request) {
        // The client IP for the lockout: see AuthService.login.
        return authService.login(body.email(), body.password(), request.getRemoteAddr());
    }

    // Ends this device's login only.
    @PostMapping("/logout")
    public ResponseEntity<Void> logout(@RequestHeader(HttpHeaders.AUTHORIZATION) String authorization) {
        authService.logout(TokenAuthFilter.bearerToken(authorization));
        return ResponseEntity.noContent().build();
    }

    // Every device, this one included, and the Lock Screen card's key.
    @PostMapping("/logout-all")
    public ResponseEntity<Void> logoutEverywhere(@AuthenticationPrincipal AuthUser user) {
        authService.logoutEverywhere(user.id());
        liveCards.forget(user.id());
        return ResponseEntity.noContent().build();
    }

    // Keeps this device logged in and logs out the others.
    @PostMapping("/password")
    public ResponseEntity<Void> changePassword(
            @AuthenticationPrincipal AuthUser user,
            @RequestHeader(HttpHeaders.AUTHORIZATION) String authorization,
            @Valid @RequestBody ChangePasswordRequest body) {
        authService.changePassword(user.id(), TokenAuthFilter.bearerToken(authorization),
            body.currentPassword(), body.newPassword());
        return ResponseEntity.noContent().build();
    }

    // Deletes the account and everything it owns, for good (AccountService).
    @PostMapping("/delete-account")
    public ResponseEntity<Void> deleteAccount(
            @AuthenticationPrincipal AuthUser user,
            @Valid @RequestBody DeleteAccountRequest body) {
        accountService.deleteAccount(user.id(), body.password());
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/me")
    public AuthUser me(@AuthenticationPrincipal AuthUser user) {
        return user;
    }
}
