package com.tsu2track.fitness_tracker.security;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.List;

import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;

import tools.jackson.databind.ObjectMapper;

import com.tsu2track.fitness_tracker.ValidationExceptionHandler.FieldErrorDetail;
import com.tsu2track.fitness_tracker.ValidationExceptionHandler.ValidationErrorResponse;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;

/* The usual {status, error, path, errors:[{field, message}]} error body,
   for the filters here that answer before a controller is reached. */
final class ErrorBodies {
    private ErrorBodies() {}

    static void write(HttpServletRequest request, HttpServletResponse response, ObjectMapper objectMapper,
            HttpStatus status, String field, String message) throws IOException {
        var body = new ValidationErrorResponse(
            Instant.now().toString(),
            status.value(),
            status.getReasonPhrase(),
            request.getRequestURI(),
            List.of(new FieldErrorDetail(field, message))
        );
        response.setStatus(status.value());
        response.setContentType(MediaType.APPLICATION_JSON_VALUE);
        response.setCharacterEncoding(StandardCharsets.UTF_8.name());
        response.getWriter().write(objectMapper.writeValueAsString(body));
    }
}
