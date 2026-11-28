package com.tsu2track.fitness_tracker.validation;

import java.time.Clock;
import java.time.LocalDate;

import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;

import jakarta.validation.ConstraintValidator;
import jakarta.validation.ConstraintValidatorContext;

// Spring builds this with the app's Clock; a plain validator (no Spring)
// gets the system clock.
public class InDateWindowValidator implements ConstraintValidator<InDateWindow, LocalDate> {
    private final DateWindow window;

    public InDateWindowValidator() {
        this.window = new DateWindow(Clock.systemDefaultZone());
    }

    @Autowired
    public InDateWindowValidator(ObjectProvider<Clock> clock) {
        this.window = new DateWindow(clock.getIfAvailable(Clock::systemDefaultZone));
    }

    @Override
    public boolean isValid(LocalDate value, ConstraintValidatorContext context) {
        return value == null || window.contains(value);
    }
}
