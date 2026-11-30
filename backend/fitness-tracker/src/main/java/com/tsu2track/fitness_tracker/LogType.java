package com.tsu2track.fitness_tracker;

/* How an exercise's sets are logged, i.e. which numbers a set has (V13):
   WEIGHT_REPS  kg and reps (Bench Press)
   REPS         reps only (Push-up)
   TIME         a time (Plank)
   DISTANCE_TIME a time and, optionally, a distance in km (Treadmill run)
   WEIGHT_DISTANCE kg and a distance and, optionally, a time (Farmer's carry,
                sled push). The distance is kept in km like Distance & time's;
                the app shows and takes it in metres.
   WEIGHT_TIME  a time and, optionally, kg (weighted plank, plate pinch,
                isometric holds). No weight is kept as 0 kg (bodyweight).
   Cardio exercises are always DISTANCE_TIME. */
public enum LogType {
    WEIGHT_REPS, REPS, TIME, DISTANCE_TIME, WEIGHT_DISTANCE, WEIGHT_TIME
}
