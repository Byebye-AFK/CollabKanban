package com.collabKanban.Kanban.Whiteboard;

import com.collabKanban.Kanban.Boards.ColumnType;
import com.collabKanban.Kanban.DTO.UpdateCardReq;
import com.collabKanban.Kanban.UserSpace.Users;
import com.collabKanban.Kanban.Whiteboard.WhiteboardDtos.*;
import org.junit.jupiter.api.Test;
import org.springframework.dao.OptimisticLockingFailureException;
import org.springframework.http.HttpStatus;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.Callable;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** Real threads against real row locks. */
class WhiteboardConcurrencyIntegrationTest extends WhiteboardFixture {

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
                    try {
                        action.call();
                        return null;
                    } catch (ResponseStatusException e) {
                        return HttpStatus.valueOf(e.getStatusCode().value());
                    } catch (OptimisticLockingFailureException e) {
                        return HttpStatus.CONFLICT; // as GlobalExceptionHandler answers it
                    }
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

    @Test
    void simultaneousPushesGiveExactlyOneCard() throws Exception {
        signIn(member);
        for (int round = 0; round < ROUNDS; round++) {
            Long id = addOne("t" + round).id();
            int before = count("card", "column_id = ?", todoId);

            List<HttpStatus> results = race(member, List.of(() -> whiteboard.push(id), () -> whiteboard.push(id)));

            assertThat(results).containsExactlyInAnyOrder(null, HttpStatus.CONFLICT);
            assertThat(count("card", "column_id = ?", todoId)).isEqualTo(before + 1);
        }
    }

    @Test
    void simultaneousAddsCannotPassTheLimit() throws Exception {
        signIn(member);
        String[] hundred = IntStream.range(0, 100).mapToObj(i -> "t" + i).toArray(String[]::new);
        add(boardId, hundred);
        add(boardId, java.util.Arrays.copyOf(hundred, 95));

        List<HttpStatus> results = race(member,
                IntStream.range(0, 10).<Callable<?>>mapToObj(i -> () -> add(boardId, "late" + i)).toList());

        assertThat(results).filteredOn(r -> r == null).hasSize(5);
        assertThat(results).filteredOn(r -> r == HttpStatus.CONFLICT).hasSize(5);
        assertThat(list()).hasSize(200).extracting(Item::position).doesNotHaveDuplicates();
    }

    @Test
    void ofTwoEditsFromTheSameVersionOneWins() throws Exception {
        signIn(member);
        Item item = addOne("t");
        Long cardId = newCard(todoId, "c");
        for (int round = 0; round < ROUNDS; round++) {
            long version = item(item.id()).version();
            int r = round;
            assertThat(race(member, List.of(
                    () -> whiteboard.update(item.id(), new UpdateTaskReq("a" + r, null, null, version)),
                    () -> whiteboard.update(item.id(), new UpdateTaskReq("b" + r, null, null, version)))))
                    .containsExactlyInAnyOrder(null, HttpStatus.CONFLICT);

            long cardVersion = cardService.getCard(cardId).getVersion();
            assertThat(race(member, List.of(editCard(cardId, "a" + r, cardVersion),
                    editCard(cardId, "b" + r, cardVersion))))
                    .containsExactlyInAnyOrder(null, HttpStatus.CONFLICT);
        }
    }

    private Callable<?> editCard(Long cardId, String title, long version) {
        UpdateCardReq req = new UpdateCardReq();
        req.setTitle(title);
        req.setVersion(version);
        return () -> cardService.updateCard(cardId, req);
    }

    @Test
    void deletingACardWaitsForAnEditOfItsTask() throws Exception {
        signIn(member);
        Long id = addOne("t").id();
        Long cardId = whiteboard.push(id).card().getCardId();
        ExecutorService pool = Executors.newSingleThreadExecutor();
        try {
            Future<?> deletion = new TransactionTemplate(transactions).execute(status -> {
                WhiteboardItem locked = itemRepo.lock(id).orElseThrow();
                Future<?> f = pool.submit(() -> {
                    signIn(member);
                    cardService.deleteCard(cardId);
                });
                assertThatThrownBy(() -> f.get(500, TimeUnit.MILLISECONDS)).isInstanceOf(TimeoutException.class);
                locked.setPosition(5L);
                return f;
            });
            deletion.get(30, TimeUnit.SECONDS);
        } finally {
            pool.shutdownNow();
        }
        assertThat(item(id).card()).isNull();
        assertThat(item(id).position()).isEqualTo(5);
    }

    @Test
    void pushingWhileColumnsAndCardsComeAndGoNeverDeadlocks() throws Exception {
        signIn(manager);
        for (int round = 0; round < ROUNDS; round++) {
            Long column = newColumn(boardId, "first", ColumnType.TODO);
            jdbc.update("UPDATE ctx_test.colum SET position = 0 WHERE column_id = ?", column);
            Long finished = addOne("finished").id();
            moveCard(whiteboard.push(finished).card().getCardId(), doneId);
            Long pushed = addOne("pushed").id();
            Long pushedCard = whiteboard.push(pushed).card().getCardId();
            Long waiting = addOne("waiting").id();

            List<HttpStatus> results = race(manager, List.of(
                    () -> columService.deleteColum(column),
                    () -> whiteboard.push(waiting),
                    () -> newCard(column, "plain"),
                    () -> whiteboard.removeFinished(boardId),
                    () -> whiteboard.update(pushed, new UpdateTaskReq(null, null, 1L, null)),
                    () -> cardService.deleteCard(pushedCard)));

            // The plain card and the card deletion may find the column or card gone. The column deletion may meet the
            // card deletion on the same card (409, try again); a lock-order deadlock would fail in race().
            assertThat(results.get(0)).isIn(null, HttpStatus.CONFLICT);
            if (results.get(0) != null) {
                columService.deleteColum(column);
            }
            assertThat(results.get(1)).isNull();
            assertThat(results.get(3)).isNull();
            assertThat(results.get(4)).isNull();
            assertThat(item(pushed).card()).isNull();
            Item after = item(waiting);
            if (after.card() != null) {
                assertThat(after.card().columnId()).isEqualTo(todoId);
            }
            list().forEach(i -> whiteboard.delete(i.id()));
        }
    }

    @Test
    void pushingWhileTheBoardIsDeletedNeverFailsBadly() throws Exception {
        signIn(manager);
        for (int round = 0; round < ROUNDS; round++) {
            Long board = newBoard();
            newColumn(board, "To do", ColumnType.TODO);
            Long id = add(board, "t").getFirst().id();

            List<HttpStatus> results = race(manager, List.of(
                    () -> boardService.deleteBoard(board),
                    () -> whiteboard.push(id),
                    () -> add(board, "late")));

            assertThat(results.get(0)).isNull();
            assertThat(results.get(1)).isIn(null, HttpStatus.NOT_FOUND);
            assertThat(results.get(2)).isIn(null, HttpStatus.NOT_FOUND);
            assertThat(count("board", "board_id = ?", board)).isZero();
        }
    }
}
