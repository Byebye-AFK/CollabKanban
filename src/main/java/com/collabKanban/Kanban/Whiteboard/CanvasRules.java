package com.collabKanban.Kanban.Whiteboard;

import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.Objects;

/**
 * The limits of the canvas and the checks every request against it shares. Coordinates are whole canvas units and
 * name the top left corner of a thing. The database checks the same ranges (V7); checking here tells the person what
 * is wrong.
 */
final class CanvasRules {

    static final int MAX_COORDINATE = 100_000;
    static final int MIN_SIZE = 40;
    static final int MAX_SIZE = 4000;

    private CanvasRules() {
    }

    static int coordinate(Integer value) {
        if (value == null || value < -MAX_COORDINATE || value > MAX_COORDINATE) {
            throw badRequest("Places on the whiteboard run from -" + MAX_COORDINATE + " to " + MAX_COORDINATE);
        }
        return value;
    }

    static int size(Integer value) {
        if (value == null || value < MIN_SIZE || value > MAX_SIZE) {
            throw badRequest("Widths and heights run from " + MIN_SIZE + " to " + MAX_SIZE);
        }
        return value;
    }

    /** The constant with this exact name, or 400. Names are taken as text, so that a number is not one. */
    static <E extends Enum<E>> E choice(Class<E> type, String name, String message) {
        for (E constant : type.getEnumConstants()) {
            if (constant.name().equals(name)) {
                return constant;
            }
        }
        throw badRequest(message);
    }

    /** A request's list with at least one and at most {@code max} entries, none of them null. */
    static <T> List<T> entries(List<T> list, int max, String emptyMessage, String tooManyMessage) {
        if (list == null || list.isEmpty()) {
            throw badRequest(emptyMessage);
        }
        if (list.size() > max) {
            throw badRequest(tooManyMessage);
        }
        if (list.stream().anyMatch(Objects::isNull)) {
            throw badRequest(emptyMessage);
        }
        return list;
    }

    static ResponseStatusException badRequest(String message) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, message);
    }

    static ResponseStatusException notFound(String message) {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, message);
    }

    static ResponseStatusException conflict(String message) {
        return new ResponseStatusException(HttpStatus.CONFLICT, message);
    }
}
