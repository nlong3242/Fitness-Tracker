package com.tsu2track.fitness_tracker;

import java.time.Instant;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.stream.Collectors;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.MessageSourceResolvable;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.http.HttpStatusCode;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.AuthenticationException;
import org.springframework.validation.FieldError;
import org.springframework.web.ErrorResponse;
import org.springframework.web.HttpMediaTypeNotAcceptableException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.MissingServletRequestParameterException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.method.annotation.HandlerMethodValidationException;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;
import org.springframework.web.server.ResponseStatusException;

import tools.jackson.databind.DatabindException;
import tools.jackson.databind.exc.InvalidFormatException;

import jakarta.servlet.http.HttpServletRequest;

/* Every error the API answers has this one shape (3-12):
   {timestamp, status, error, path, errors: [{field, message}]}.
   Messages are ours, never an exception's own text: a field's rule, a
   ResponseStatusException's reason (written for the user), or for
   anything unexpected just "Something went wrong." (the details go to
   the log). field is "(request)" when no one field is to blame. */
@RestControllerAdvice
public class ValidationExceptionHandler {
    private static final Logger log = LoggerFactory.getLogger(ValidationExceptionHandler.class);
    private static final String NO_FIELD = "(request)";

    public record FieldErrorDetail(String field, String message) {}

    public record ValidationErrorResponse(
        String timestamp,
        int status,
        String error,
        String path,
        List<FieldErrorDetail> errors
    ) {}

    @ExceptionHandler(MethodArgumentNotValidException.class)
    public ResponseEntity<ValidationErrorResponse> handleValidation(
            MethodArgumentNotValidException ex,
            HttpServletRequest request) {
        List<FieldErrorDetail> details = ex.getBindingResult().getFieldErrors().stream()
            .map(fe -> new FieldErrorDetail(fe.getField(), fe.getDefaultMessage()))
            .toList();
        return validationFailed(request, details);
    }

    // Constraints on request parameters (and, with them, on the body).
    @ExceptionHandler(HandlerMethodValidationException.class)
    public ResponseEntity<ValidationErrorResponse> handleMethodValidation(
            HandlerMethodValidationException ex,
            HttpServletRequest request) {
        List<FieldErrorDetail> details = new ArrayList<>();
        ex.getParameterValidationResults().forEach(result -> {
            String name = result.getMethodParameter().getParameterName();
            for (MessageSourceResolvable error : result.getResolvableErrors()) {
                String field = error instanceof FieldError fe ? fe.getField() : name;
                details.add(new FieldErrorDetail(field != null ? field : NO_FIELD, error.getDefaultMessage()));
            }
        });
        return validationFailed(request, details);
    }

    @ExceptionHandler(MissingServletRequestParameterException.class)
    public ResponseEntity<ValidationErrorResponse> handleMissingParam(
            MissingServletRequestParameterException ex,
            HttpServletRequest request) {
        return validationFailed(request, List.of(new FieldErrorDetail(ex.getParameterName(), "is required")));
    }

    // A path or query value of the wrong kind: "abc" for an id, 2026-13-01 for a date.
    @ExceptionHandler(MethodArgumentTypeMismatchException.class)
    public ResponseEntity<ValidationErrorResponse> handleTypeMismatch(
            MethodArgumentTypeMismatchException ex,
            HttpServletRequest request) {
        return validationFailed(request, List.of(new FieldErrorDetail(ex.getName(), "invalid value")));
    }

    @ExceptionHandler(HttpMessageNotReadableException.class)
    public ResponseEntity<ValidationErrorResponse> handleUnreadable(
            HttpMessageNotReadableException ex,
            HttpServletRequest request) {
        String field = "(body)";
        String message = "malformed request body";

        if (ex.getCause() instanceof DatabindException jme) {
            String path = extractFieldPath(jme);
            if (!path.isEmpty()) field = path;

            if (jme instanceof InvalidFormatException ife
                    && ife.getTargetType() != null
                    && ife.getTargetType().isEnum()) {
                String allowed = Arrays.stream(ife.getTargetType().getEnumConstants())
                    .map(Object::toString)
                    .collect(Collectors.joining(", "));
                message = "must be one of [" + allowed + "]";
            } else {
                message = "invalid value";
            }
        }
        return validationFailed(request, List.of(new FieldErrorDetail(field, message)));
    }

    @ExceptionHandler(ApiFieldException.class)
    public ResponseEntity<ValidationErrorResponse> handleApiField(
            ApiFieldException ex,
            HttpServletRequest request) {
        return error(ex.getStatus(), request, List.of(new FieldErrorDetail(ex.getField(), ex.getMessage())));
    }

    // "Workout not found", "This workout is already scheduled for that date"...
    @ExceptionHandler(ResponseStatusException.class)
    public ResponseEntity<ValidationErrorResponse> handleStatus(
            ResponseStatusException ex,
            HttpServletRequest request) {
        HttpStatusCode status = ex.getStatusCode();
        String message = ex.getReason() != null ? ex.getReason() : phrase(status);
        return error(status, request, List.of(new FieldErrorDetail(NO_FIELD, message)));
    }

    /* A save the database turned down because of what's already there: a
       second row where one is allowed (two taps adding the same exercise
       to a workout at once, a session already on another calendar entry).
       409, as a conflict with saved data. Places that expect one (sign-up,
       starting a workout) catch it themselves first. Only a duplicate
       (SQL state 23505, the same on H2 and Postgres): any other refusal (a
       missing value, a broken link) is a bug, so a 500 as before. */
    @ExceptionHandler(DataIntegrityViolationException.class)
    public ResponseEntity<ValidationErrorResponse> handleDataIntegrity(
            DataIntegrityViolationException ex,
            HttpServletRequest request) throws Exception {
        if (!isDuplicate(ex)) return handleOther(ex, request);
        log.warn("Conflicting save on {} {}: {}", request.getMethod(), request.getRequestURI(),
            ex.getMostSpecificCause().getMessage());
        return error(HttpStatus.CONFLICT, request,
            List.of(new FieldErrorDetail(NO_FIELD, "That's already saved.")));
    }

    private static boolean isDuplicate(Throwable ex) {
        for (Throwable t = ex; t != null; t = t.getCause()) {
            if (t instanceof java.sql.SQLException sql && "23505".equals(sql.getSQLState())) return true;
        }
        return false;
    }

    /* Everything else. Spring's own errors (unknown path 404, wrong method
       405, wrong content type 415...) keep their status with its standard
       phrase; anything unexpected is a 500 with no detail. Security's and
       "can't answer in that format" go on to their usual handling. */
    @ExceptionHandler(Exception.class)
    public ResponseEntity<ValidationErrorResponse> handleOther(
            Exception ex,
            HttpServletRequest request) throws Exception {
        if (ex instanceof AccessDeniedException || ex instanceof AuthenticationException
                || ex instanceof HttpMediaTypeNotAcceptableException) {
            throw ex;
        }
        if (ex instanceof ErrorResponse known) {
            HttpStatusCode status = known.getStatusCode();
            return error(status, request, List.of(new FieldErrorDetail(NO_FIELD, phrase(status))));
        }
        log.error("Unexpected error on {} {}", request.getMethod(), request.getRequestURI(), ex);
        return error(HttpStatus.INTERNAL_SERVER_ERROR, request,
            List.of(new FieldErrorDetail(NO_FIELD, "Something went wrong.")));
    }

    private static ResponseEntity<ValidationErrorResponse> validationFailed(
            HttpServletRequest request, List<FieldErrorDetail> details) {
        ValidationErrorResponse body = new ValidationErrorResponse(
            Instant.now().toString(), 400, "Validation failed", request.getRequestURI(), details);
        return ResponseEntity.badRequest().body(body);
    }

    private static ResponseEntity<ValidationErrorResponse> error(
            HttpStatusCode status, HttpServletRequest request, List<FieldErrorDetail> details) {
        ValidationErrorResponse body = new ValidationErrorResponse(
            Instant.now().toString(), status.value(), phrase(status), request.getRequestURI(), details);
        return ResponseEntity.status(status).body(body);
    }

    private static String phrase(HttpStatusCode status) {
        HttpStatus known = HttpStatus.resolve(status.value());
        return known != null ? known.getReasonPhrase() : "Error";
    }

    private static String extractFieldPath(DatabindException jme) {
        StringBuilder sb = new StringBuilder();
        for (DatabindException.Reference ref : jme.getPath()) {
            if (ref.getPropertyName() != null) {
                if (sb.length() > 0) sb.append('.');
                sb.append(ref.getPropertyName());
            } else if (ref.getIndex() >= 0) {
                sb.append('[').append(ref.getIndex()).append(']');
            }
        }
        return sb.toString();
    }
}
