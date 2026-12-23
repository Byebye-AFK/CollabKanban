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
        assertEquals(expected, list().size());
        return stats.getPrepareStatementCount();
    }

    /** One task with its own author and, pushed, its own card and column. */
    private void addTask(int n) {
        var author = newUser("author" + n);
        seed(teamId, author, com.collabKanban.Kanban.Team.TeamRole.MEMBER);
        signIn(author);
        Long id = addOne("t" + n).id();
        moveCard(whiteboard.push(id).card().getCardId(),
                newColumn(boardId, "c" + n, com.collabKanban.Kanban.Boards.ColumnType.DONE));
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
        assertEquals(one, many);
    }
}
