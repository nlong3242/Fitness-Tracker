package com.tsu2track.fitness_tracker.service;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/* Deleting an account for good (App Store guideline 5.1.1(v)): everything
   the account owns, then the account itself, in one transaction, children
   before the rows they point at. Its backed-up set videos are deleted in
   R2 first (SetVideoService.deleteAllOf), before that transaction starts:
   no transaction is open while R2 answers (up to 30 s a call if it's
   slow; Refactor Plan 2, S1-03). The request's open-in-view session may
   still keep the connection the password check used: turning that off
   changes other endpoints, so it was left. One that fails is left for the
   nightly sweep. Built-in exercises are shared and stay;
   only this account's notes and hidden marks on them go. Needs the
   password again, so an unlocked phone isn't enough. */
@Service
public class AccountService {

    /* Each statement deletes this account's rows (? = the user id), in an
       order the foreign keys allow. Sets and session copies belong to the
       account's sessions; workout links to its workouts. */
    public static final String[] DELETES = {
        "delete from set_video where user_id = ?",
        "delete from exercise_set where session_id in (select id from session where user_id = ?)",
        "delete from session_exercise where session_id in (select id from session where user_id = ?)",
        "delete from scheduled_workout where user_id = ?",
        "delete from repeat_day_cleared where user_id = ?",
        "delete from workout_repeat where user_id = ?",
        "delete from session where user_id = ?",
        "delete from workout_exercise where workout_id in (select id from workout where user_id = ?)",
        "delete from workout where user_id = ?",
        "delete from exercise_note where user_id = ?",
        "delete from exercise_hidden where user_id = ?",
        "delete from exercise where user_id = ?",
        "delete from body_weight where user_id = ?",
        "delete from weekly_goal_change where user_id = ?",
        "delete from step_goal_change where user_id = ?",
        "delete from profile_photo where user_id = ?",
        "delete from user_profile where user_id = ?",
        "delete from live_card where user_id = ?",
        "delete from auth_token where user_id = ?",
        "delete from app_user where id = ?",
    };

    private final AuthService authService;
    private final JdbcTemplate jdbc;
    private final SetVideoService setVideos;
    private final TransactionTemplate transaction;

    public AccountService(AuthService authService, JdbcTemplate jdbc, SetVideoService setVideos,
            PlatformTransactionManager transactions) {
        this.authService = authService;
        this.jdbc = jdbc;
        this.setVideos = setVideos;
        this.transaction = new TransactionTemplate(transactions);
    }

    public void deleteAccount(Long userId, String password) {
        authService.confirmPassword(userId, password, "password", "Password is incorrect.");
        setVideos.deleteAllOf(userId);
        transaction.executeWithoutResult(status -> {
            for (String sql : DELETES) jdbc.update(sql, userId);
        });
    }
}
