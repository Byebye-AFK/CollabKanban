package com.collabKanban.Kanban.Whiteboard;

import com.collabKanban.Kanban.Boards.ColumnType;
import com.collabKanban.Kanban.UserSpace.Users;
import com.collabKanban.Kanban.Whiteboard.WhiteboardDtos.*;
import org.junit.jupiter.api.Test;
import org.springframework.dao.OptimisticLockingFailureException;
import org.springframework.http.HttpStatus;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.Callable;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.stream.IntStream;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** Real threads against real row locks, for what the canvas added. */
class CanvasConcurrencyIntegrationTest extends WhiteboardFixture {

    private static final int ROUNDS = 8;

    /** Runs the actions at once as {@code who}; each result is null, or the status of its refusal. */
    private List<HttpStatus> race(Users who, List<Callable<?>> actions) throws Exception {
        ExecutorService pool = Executors.newFixedThreadPool(actions.size());
        try {
            CyclicBarrier start = new CyclicBarrier(actions.size());
            List<Future<HttpStatus>> futures = new ArrayList<>();
            for (Callable<?> action : actions) {
                futures.add(pool.submit(() -> {
                    signIn(who);
                    start.await();
                    return outcome(action);
                }));
            }
            List<HttpStatus> results = new ArrayList<>();
            for (Future<HttpStatus> f : futures) {
                results.add(f.get(30, TimeUnit.SECONDS)); // any other failure, a deadlock included, fails here
            }
            return results;
        } finally {
            pool.shutdownNow();
        }
    }

    private static HttpStatus outcome(Callable<?> action) throws Exception {
        try {
            action.call();
            return null;
        } catch (ResponseStatusException e) {
            return HttpStatus.valueOf(e.getStatusCode().value());
        } catch (OptimisticLockingFailureException e) {
            return HttpStatus.CONFLICT; // as GlobalExceptionHandler answers it
        }
    }

    /** Starts the action while {@code change} is made but not committed; it must wait, and then gets this answer. */
    private HttpStatus duringUncommitted(Runnable change, Callable<?> action) throws Exception {
        ExecutorService pool = Executors.newSingleThreadExecutor();
        try {
            Future<HttpStatus> result = new TransactionTemplate(transactions).execute(status -> {
                change.run();
                Future<HttpStatus> f = pool.submit(() -> {
                    signIn(member);
                    return outcome(action);
                });
                assertThatThrownBy(() -> f.get(500, TimeUnit.MILLISECONDS)).isInstanceOf(TimeoutException.class);
                return f;
            });
            return result.get(30, TimeUnit.SECONDS);
        } finally {
            pool.shutdownNow();
        }
    }

    private int stored(String table) {
        return count(table, "board_id = ?", boardId);
    }

    @Test
    void aCardPlacedTwiceAtOnceIsThereOnce() throws Exception {
        signIn(member);
        for (int round = 0; round < ROUNDS; round++) {
            Long card = newCard(todoId, "c" + round);

            List<HttpStatus> results = race(member,
                    List.of(() -> placeCard(boardId, card), () -> placeCard(boardId, card)));

            assertThat(results).containsExactlyInAnyOrder(null, HttpStatus.CONFLICT);
        }
        assertThat(stored("whiteboard_item")).isEqualTo(ROUNDS);
    }

    @Test
    void theSameArrowDrawnTwiceAtOnceIsThereOnce() throws Exception {
        signIn(member);
        Long a = addOne("a").id();
        Long shape = addShape(boardId);
        for (int round = 0; round < ROUNDS; round++) {
            List<HttpStatus> results = race(member, List.of(
                    () -> addArrow(boardId, atTask(a), atShape(shape)),
                    () -> addArrow(boardId, atTask(a), atShape(shape))));

            assertThat(results).containsExactlyInAnyOrder(null, HttpStatus.CONFLICT);
            jdbc.update("DELETE FROM ctx_test.whiteboard_arrow WHERE board_id = ?", boardId);
        }
    }

    @Test
    void shapesAddedAtOnceCannotPassTheLimit() throws Exception {
        signIn(member);
        NewShape note = new NewShape("NOTE", 0, 0, 100, 100, null, null);
        for (int count : new int[]{100, 100, 95}) {
            shapeService.create(boardId, new CreateShapesReq(Collections.nCopies(count, note)));
        }

        List<HttpStatus> results = race(member,
                IntStream.range(0, 10).<Callable<?>>mapToObj(i -> () -> addShape(boardId)).toList());

        assertThat(results).filteredOn(r -> r == null).hasSize(5);
        assertThat(results).filteredOn(r -> r == HttpStatus.CONFLICT).hasSize(5);
        assertThat(stored("whiteboard_shape")).isEqualTo(300);
    }

    @Test
    void anArrowToSomethingBeingDeletedIsNotFound() throws Exception {
        signIn(member);
        Long a = addOne("a").id();
        Long b = addOne("b").id();
        Long shape = addShape(boardId);

        assertThat(duringUncommitted(() -> whiteboard.delete(b), () -> addArrow(boardId, atTask(a), atTask(b))))
                .isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(duringUncommitted(() -> shapeService.delete(shape),
                () -> addArrow(boardId, atShape(shape), atTask(a)))).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(stored("whiteboard_arrow")).isZero();
    }

    @Test
    void aCardBeingDeletedCannotBePlaced() throws Exception {
        signIn(member);
        Long card = newCard(todoId, "c");

        assertThat(duringUncommitted(
                () -> jdbc.update("DELETE FROM ctx_test.card WHERE card_id = ?", card), () -> placeCard(boardId, card)))
                .isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(stored("whiteboard_item")).isZero();
    }

    @Test
    void changingSomethingBeingDeletedIsNotFound() throws Exception {
        signIn(member);
        Long shape = addShape(boardId);
        Long a = addOne("a").id();
        Long arrow = addArrow(boardId, atTask(a), atShape(shape));

        // The statement itself, so that the arrow has already gone with the task when the other call looks.
        assertThat(duringUncommitted(() -> jdbc.update("DELETE FROM ctx_test.whiteboard_item WHERE id = ?", a), () -> {
            arrowService.delete(arrow);
            return null;
        })).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(duringUncommitted(() -> shapeService.delete(shape),
                () -> shapeService.update(shape, new UpdateShapeReq("late", null, null))))
                .isEqualTo(HttpStatus.NOT_FOUND);
    }

    @Test
    void ofTwoShapeEditsFromTheSameVersionOneWins() throws Exception {
        signIn(member);
        Long shape = addShape(boardId);
        for (int round = 0; round < ROUNDS; round++) {
            long version = shapeRepo.findById(shape).orElseThrow().getVersion();
            int r = round;

            assertThat(race(member, List.of(
                    () -> shapeService.update(shape, new UpdateShapeReq("a" + r, null, version)),
                    () -> shapeService.update(shape, new UpdateShapeReq("b" + r, null, version)))))
                    .containsExactlyInAnyOrder(null, HttpStatus.CONFLICT);
        }
    }

    @Test
    void movingAndDeletingAtOnceNeverDeadlocks() throws Exception {
        signIn(manager);
        for (int round = 0; round < ROUNDS; round++) {
            Long column = newColumn(boardId, "going", ColumnType.DONE);
            List<Long> ids = add(boardId, "a", "b", "c", "d").stream().map(Item::id).toList();
            Long finished = placeCard(boardId, newCard(doneId, "done")).getFirst().id();
            Long placed = placeCard(boardId, newCard(column, "placed")).getFirst().id();
            Long shape = addShape(boardId);
            Long other = addShape(boardId);
            addArrow(boardId, atTask(finished), atTask(ids.get(0)));
            addArrow(boardId, atTask(ids.get(1)), atShape(shape));
            int x = round + 1;
            List<ItemPlace> items = new ArrayList<>();
            List.of(placed, finished, ids.get(3), ids.get(2), ids.get(1), ids.get(0))
                    .forEach(id -> items.add(new ItemPlace(id, x, x)));
            LayoutReq move = new LayoutReq(items, List.of(new ShapePlace(other, x, x, 100, 100),
                    new ShapePlace(shape, x, x, 100, 100)));
            Callable<?> moving = () -> {
                layoutService.move(boardId, move);
                return null;
            };

            List<HttpStatus> results = race(manager, List.of(moving, moving,
                    () -> columService.deleteColum(column),
                    () -> whiteboard.removeFinished(boardId),
                    () -> {
                        whiteboard.delete(ids.get(0));
                        return null;
                    },
                    () -> {
                        shapeService.delete(shape);
                        return null;
                    },
                    () -> addArrow(boardId, atTask(ids.get(2)), atTask(ids.get(3)))));

            assertThat(results).containsOnlyNulls();
            assertThat(count("whiteboard_item", "id = ? AND x = ?", ids.get(1), x)).isEqualTo(1);
            assertThat(count("whiteboard_shape", "id = ? AND x = ?", other, x)).isEqualTo(1);
            jdbc.update("DELETE FROM ctx_test.whiteboard_item WHERE board_id = ?", boardId);
            jdbc.update("DELETE FROM ctx_test.whiteboard_shape WHERE board_id = ?", boardId);
        }
    }

    @Test
    void changingTheCanvasWhileTheBoardIsDeletedNeverFailsBadly() throws Exception {
        signIn(manager);
        for (int round = 0; round < ROUNDS; round++) {
            Long board = newBoard();
            Long card = newCard(newColumn(board, "To do", ColumnType.TODO), "c");
            Long a = add(board, "a").getFirst().id();
            Long shape = addShape(board);
            Long arrow = addArrow(board, atTask(a), atShape(shape));

            List<HttpStatus> results = race(manager, List.of(
                    () -> boardService.deleteBoard(board),
                    () -> placeCard(board, card),
                    () -> addShape(board),
                    () -> addArrow(board, atShape(shape), atTask(a)),
                    () -> shapeService.update(shape, new UpdateShapeReq("t", null, null)),
                    () -> {
                        layoutService.move(board, new LayoutReq(List.of(new ItemPlace(a, 1, 1)), null));
                        return null;
                    },
                    () -> {
                        arrowService.delete(arrow);
                        return null;
                    }));

            assertThat(results.get(0)).isNull();
            assertThat(results.subList(1, results.size())).allSatisfy(r -> assertThat(r).isIn(null,
                    HttpStatus.NOT_FOUND));
            assertThat(count("board", "board_id = ?", board)).isZero();
        }
    }

    /**
     * Starts both while someone else holds the two arrows, then lets go of them together. Each call cascades to both
     * arrows, the two in opposite order, so unless one queues behind the other each gets one and waits for the other.
     */
    private List<HttpStatus> releasedTogether(Long arrow, Long reverse, Callable<?> first, Callable<?> second)
            throws Exception {
        ExecutorService pool = Executors.newFixedThreadPool(2);
        try {
            List<Future<HttpStatus>> futures = new TransactionTemplate(transactions).execute(status -> {
                jdbc.queryForList("SELECT id FROM ctx_test.whiteboard_arrow WHERE id IN (?, ?) FOR UPDATE",
                        arrow, reverse);
                List<Future<HttpStatus>> started = Stream.of(first, second).map(action -> pool.submit(() -> {
                    signIn(member);
                    return outcome(action);
                })).toList();
                assertThatThrownBy(() -> started.getFirst().get(700, TimeUnit.MILLISECONDS))
                        .isInstanceOf(TimeoutException.class);
                return started;
            });
            List<HttpStatus> results = new ArrayList<>();
            for (Future<HttpStatus> f : futures) {
                results.add(f.get(30, TimeUnit.SECONDS)); // a deadlock fails here
            }
            return results;
        } finally {
            pool.shutdownNow();
        }
    }

    private Callable<?> deletingTask(Long id) {
        return () -> {
            whiteboard.delete(id);
            return null;
        };
    }

    @Test
    void deletingBothTasksOfTwoOpposedArrowsAtOnceNeverDeadlocks() throws Exception {
        signIn(member);
        for (int round = 0; round < ROUNDS; round++) {
            Long a = addOne("a").id();
            Long b = addOne("b").id();
            Long arrow = addArrow(boardId, atTask(a), atTask(b));
            Long reverse = addArrow(boardId, atTask(b), atTask(a));

            assertThat(releasedTogether(arrow, reverse, deletingTask(a), deletingTask(b))).containsOnlyNulls();
            assertThat(stored("whiteboard_arrow")).isZero();
        }
    }

    @Test
    void deletingATaskAndAShapeThatPointAtEachOtherNeverDeadlocks() throws Exception {
        signIn(member);
        for (int round = 0; round < ROUNDS; round++) {
            Long task = addOne("t").id();
            Long shape = addShape(boardId);
            Long arrow = addArrow(boardId, atTask(task), atShape(shape));
            Long reverse = addArrow(boardId, atShape(shape), atTask(task));

            assertThat(releasedTogether(arrow, reverse, deletingTask(task), () -> {
                shapeService.delete(shape);
                return null;
            })).containsOnlyNulls();
            assertThat(stored("whiteboard_arrow")).isZero();
        }
    }

    @Test
    void clearingFinishedTasksWhileDeletingTheOtherEndNeverDeadlocks() throws Exception {
        signIn(member);
        for (int round = 0; round < ROUNDS; round++) {
            Long finished = placeCard(boardId, newCard(doneId, "done" + round)).getFirst().id();
            Long other = addOne("other").id();
            Long arrow = addArrow(boardId, atTask(finished), atTask(other));
            Long reverse = addArrow(boardId, atTask(other), atTask(finished));

            assertThat(releasedTogether(arrow, reverse, () -> whiteboard.removeFinished(boardId), deletingTask(other)))
                    .containsOnlyNulls();
            assertThat(stored("whiteboard_item")).isZero();
        }
    }

    private Callable<?> removing(List<Long> items, List<Long> shapes, List<Long> arrows) {
        return () -> {
            removalService.remove(boardId, new RemoveReq(items, shapes, arrows));
            return null;
        };
    }

    @Test
    void removingInBulkWhileDeletingTheOtherEndNeverDeadlocks() throws Exception {
        signIn(member);
        for (int round = 0; round < ROUNDS; round++) {
            Long task = addOne("t").id();
            Long shape = addShape(boardId);
            Long arrow = addArrow(boardId, atTask(task), atShape(shape));
            Long reverse = addArrow(boardId, atShape(shape), atTask(task));

            assertThat(releasedTogether(arrow, reverse, removing(List.of(task), null, null), () -> {
                shapeService.delete(shape);
                return null;
            })).containsOnlyNulls();
            assertThat(stored("whiteboard_arrow")).isZero();
        }
    }

    @Test
    void removingWhileMovingAndDeletingOneByOneNeverDeadlocks() throws Exception {
        signIn(member);
        for (int round = 0; round < ROUNDS; round++) {
            List<Long> ids = add(boardId, "a", "b", "c", "d").stream().map(Item::id).toList();
            Long shape = addShape(boardId);
            Long other = addShape(boardId);
            Long arrow = addArrow(boardId, atTask(ids.get(0)), atTask(ids.get(1)));
            addArrow(boardId, atTask(ids.get(1)), atTask(ids.get(0)));
            addArrow(boardId, atShape(shape), atTask(ids.get(2)));
            LayoutReq move = new LayoutReq(ids.reversed().stream().map(id -> new ItemPlace(id, 5, 5)).toList(),
                    List.of(new ShapePlace(other, 5, 5, 100, 100), new ShapePlace(shape, 5, 5, 100, 100)));

            List<HttpStatus> results = race(member, List.of(
                    () -> {
                        layoutService.move(boardId, move);
                        return null;
                    },
                    removing(List.of(ids.get(2), ids.get(0)), List.of(shape), List.of(arrow)),
                    deletingTask(ids.get(1)),
                    () -> {
                        arrowService.delete(arrow);
                        return null;
                    }));

            // The arrow on its own may already have gone with the others.
            assertThat(results.subList(0, 3)).containsOnlyNulls();
            assertThat(results.get(3)).isIn(null, HttpStatus.NOT_FOUND);
            assertThat(stored("whiteboard_arrow")).isZero();
            assertThat(stored("whiteboard_item")).isEqualTo(1);
            jdbc.update("DELETE FROM ctx_test.whiteboard_item WHERE board_id = ?", boardId);
            jdbc.update("DELETE FROM ctx_test.whiteboard_shape WHERE board_id = ?", boardId);
        }
    }
}
