package com.collabKanban.Kanban.Whiteboard;

import jakarta.persistence.EntityManagerFactory;
import org.hibernate.SessionFactory;
import org.hibernate.stat.Statistics;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;

import static org.junit.jupiter.api.Assertions.assertEquals;

/** GET /board/{id}/whiteboard must cost the same whatever is on the whiteboard. */
@SpringBootTest(properties = "spring.jpa.properties.hibernate.generate_statistics=true")
class WhiteboardListingStatementCountTest extends WhiteboardFixture {

    @Autowired EntityManagerFactory emf;

    private long statementsForListing(int expected) {
        signIn(member);
        Statistics stats = emf.unwrap(SessionFactory.class).getStatistics();
        stats.setStatisticsEnabled(true);
        stats.clear();
        var whole = whiteboard.list(boardId);
        assertEquals(2 * expected, whole.items().size());
        assertEquals(expected, whole.shapes().size());
        assertEquals(2 * expected, whole.arrows().size());
        return stats.getPrepareStatementCount();
    }

    /** One task with its own author and, pushed, its own card and column. */
    private void addTask(int n) {
        var author = newUser("author" + n);
        seed(teamId, author, com.collabKanban.Kanban.Team.TeamRole.MEMBER);
        signIn(author);
        Long id = addOne("t" + n).id();
        Long column = newColumn(boardId, "c" + n, com.collabKanban.Kanban.Boards.ColumnType.DONE);
        moveCard(whiteboard.push(id).card().getCardId(), column);
        // A placed card, a shape and arrows alongside.
        Long placed = placeCard(boardId, newCard(column, "placed" + n)).getFirst().id();
        Long shape = addShape(boardId);
        addArrow(boardId, atTask(id), atShape(shape));
        addArrow(boardId, atShape(shape), atTask(placed));
    }

    @Test
    void listingDoesNotQueryPerTask() {
        addTask(0);
        long one = statementsForListing(1);
        for (int n = 1; n < 12; n++) {
            addTask(n);
        }
        long many = statementsForListing(12);

        System.out.println("whiteboard listing statements: 1 task=" + one + ", 12 tasks=" + many);
        org.junit.jupiter.api.Assertions.assertTrue(many <= 8, "statements: " + many);
        assertEquals(one, many);
    }
}
