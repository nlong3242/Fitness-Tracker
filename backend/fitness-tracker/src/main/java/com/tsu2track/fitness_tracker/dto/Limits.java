package com.tsu2track.fitness_tracker.dto;

/* The limits more than one request checks (annotation values, so plain
   constants). The app checks weight, distance and RIR against the same
   numbers (frontend config.js). */
public final class Limits {
    private Limits() {}

    // A set (CreateSetRequest, UpdateSetRequest): up to 2000 kg and 9999
    // reps (3-04); time up to 999:59, what the min and sec boxes can hold;
    // up to 1000 km; RIR (reps in reserve) 0 to 10.
    public static final String MAX_WEIGHT_KG = "2000";
    public static final int MAX_REPS = 9999;
    public static final int MAX_DURATION_SECONDS = 59999;
    public static final String MAX_DISTANCE_KM = "1000";
    public static final int MAX_RIR = 10;

    // A rest time (RestSecondsRequest, SideRestRequest): 0:15 to 10:00.
    public static final int MIN_REST_SECONDS = 15;
    public static final int MAX_REST_SECONDS = 600;
    public static final String REST_MESSAGE = "Rest time must be between 0:15 and 10:00.";

    // Most ids one list may carry (a workout's exercises, a finish's, the
    // sets to check, last time's videos' exercises): far more than any
    // real workout, few enough to load in one query.
    public static final int MAX_IDS = 200;

    // The highest page asked for (History, Past sessions): far past any
    // real history (3-07); the services work the offset out as a long.
    public static final int MAX_PAGE = 10_000;
}
