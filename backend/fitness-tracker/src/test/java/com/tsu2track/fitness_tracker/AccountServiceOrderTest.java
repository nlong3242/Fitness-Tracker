package com.tsu2track.fitness_tracker;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;

import org.junit.jupiter.api.Test;
import org.mockito.InOrder;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.PlatformTransactionManager;

import com.tsu2track.fitness_tracker.service.AccountService;
import com.tsu2track.fitness_tracker.service.AuthService;
import com.tsu2track.fitness_tracker.service.SetVideoService;

/* Deleting an account: the password first, then its backed-up videos in
   R2 (one call each, up to 30 s if R2 is slow), and only then the
   transaction that deletes its rows, so no database connection is held
   while R2 is called (Refactor Plan 2, S1-03). The rows' deletes
   themselves are DeleteAccountWebTest's. */
class AccountServiceOrderTest {

    @Test
    void videosGoBeforeTheTransactionStarts() {
        AuthService auth = mock(AuthService.class);
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        SetVideoService videos = mock(SetVideoService.class);
        PlatformTransactionManager transactions = mock(PlatformTransactionManager.class);

        new AccountService(auth, jdbc, videos, transactions).deleteAccount(7L, "secret");

        InOrder order = inOrder(auth, videos, transactions, jdbc);
        order.verify(auth).confirmPassword(eq(7L), eq("secret"), anyString(), anyString());
        order.verify(videos).deleteAllOf(7L);
        order.verify(transactions).getTransaction(any());
        order.verify(jdbc, times(AccountService.DELETES.length)).update(anyString(), eq(7L));
        order.verify(transactions).commit(any());
    }
}
