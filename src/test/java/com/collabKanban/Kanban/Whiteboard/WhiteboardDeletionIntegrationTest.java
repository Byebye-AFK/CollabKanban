package com.collabKanban.Kanban.Whiteboard;

import com.collabKanban.Kanban.Whiteboard.WhiteboardDtos.*;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.transaction.support.TransactionTemplate;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/** Whatever a whiteboard task points at can still be deleted, and the task ends up where V6 says. */
class WhiteboardDeletionIntegrationTest extends WhiteboardFixture {

    private Long waitingId, pushedId, cardId, shapeId, placedCardId, placedId;

    @BeforeEach
    void putTasksOnTheWhiteboard() {
        signIn(member);
        List<Item> items = add(boardId, "waiting", "pushed");
        waitingId = items.get(0).id();
        pushedId = items.get(1).id();
        cardId = whiteboard.push(pushedId).card().getCardId();
        // And the rest of a canvas: a shape, a placed card, and arrows between all of them.
        shapeId = addShape(boardId);
        placedCardId = newCard(doingId, "placed");
        placedId = placeCard(boardId, placedCardId).getFirst().id();
        addArrow(boardId, atTask(waitingId), atTask(pushedId));
        addArrow(boardId, atTask(pushedId), atShape(shapeId));
        addArrow(boardId, atShape(shapeId), atTask(placedId));
        signIn(manager);
    }

    private void assertBothWaiting() {
        assertThat(list()).extracting(Item::id).containsExactly(waitingId, pushedId, placedId);
        assertThat(list()).allSatisfy(i -> assertThat(i.card()).isNull());
    }

    private void assertTasksGone() {
        assertThat(count("whiteboard_item", "id IN (?, ?, ?)", waitingId, pushedId, placedId)).isZero();
        assertThat(count("card", "card_id IN (?, ?)", cardId, placedCardId)).isZero();
        assertThat(count("whiteboard_shape", "id = ?", shapeId)).isZero();
        assertThat(count("whiteboard_arrow", "board_id = ?", boardId)).isZero();
    }

    @Test
    void deletingTheCardReturnsItsTaskToWaiting() {
        cardService.deleteCard(cardId);
        cardService.deleteCard(placedCardId);

        assertBothWaiting();
        assertThat(count("whiteboard_arrow", "board_id = ?", boardId)).isEqualTo(3);
        // And it can be pushed again.
        assertThat(whiteboard.push(pushedId).item().card()).isNotNull();
    }

    @Test
    void deletingTheColumnReturnsItsTasksToWaiting() {
        columService.deleteColum(todoId);
        columService.deleteColum(doingId);

        assertBothWaiting();
        assertThat(count("whiteboard_arrow", "board_id = ?", boardId)).isEqualTo(3);
    }

    @Test
    void anEditInTheSameTransactionAsTheCardDeletionDoesNotBringTheCardBack() {
        new TransactionTemplate(transactions).executeWithoutResult(s -> {
            cardService.deleteCard(cardId);
            whiteboard.update(pushedId, new UpdateTaskReq(null, null, 5L, null));
        });

        assertThat(item(pushedId).card()).isNull();
        assertThat(item(pushedId).position()).isEqualTo(5);
    }

    @Test
    void deletingTheBoardTakesItsTasks() {
        boardService.deleteBoard(boardId);

        assertTasksGone();
    }

    @Test
    void deletingTheTeamTakesItsTasks() {
        teamService.deleteTeam(teamId, "Core");

        assertTasksGone();
    }

    @Test
    void deletingTheWorkspaceTakesItsTasks() {
        // A second board, so that more than one board is locked and deleted.
        Long second = newBoard();
        add(second, "elsewhere");

        workspaceService.deleteWorkspace(wsId);

        assertTasksGone();
        assertThat(count("whiteboard_item", "board_id = ?", second)).isZero();
    }

    @Test
    void deletingTheAuthorsAccountKeepsTheTasks() {
        signIn(member);
        userService.deleteUser(member.getUserId());

        signIn(manager);
        assertThat(list()).extracting(Item::id).containsExactly(waitingId, pushedId, placedId);
        assertThat(list()).allSatisfy(i -> assertThat(i.createdBy()).isNull());
        assertThat(item(pushedId).card().cardId()).isEqualTo(cardId);
    }
}
