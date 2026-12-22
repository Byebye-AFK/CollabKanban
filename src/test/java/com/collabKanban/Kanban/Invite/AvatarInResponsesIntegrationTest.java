package com.collabKanban.Kanban.Invite;

import com.collabKanban.Kanban.Boards.ColumService;
import com.collabKanban.Kanban.Boards.ColumnType;
import com.collabKanban.Kanban.Card.CardService;
import com.collabKanban.Kanban.DTO.CreateColumReq;
import com.collabKanban.Kanban.DTO.CreateCardReq;
import com.collabKanban.Kanban.Response.BoardResponse;
import com.collabKanban.Kanban.Response.CardResponse;
import com.collabKanban.Kanban.Response.TeamMemberResponse;
import com.collabKanban.Kanban.Response.WorkSpaceResponse;
import com.collabKanban.Kanban.Team.TeamRole;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

import java.util.List;
import java.util.Objects;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** Names and pictures reach cards, member lists, invite links and join requests. */
class AvatarInResponsesIntegrationTest extends InviteFixture {

    @Autowired CardService cardService;
    @Autowired ColumService columService;

    @Test
    void everyPersonAndAssigneeCarriesTheirPicturePath() {
        member.setAvatarToken(UUID.randomUUID());
        member = userRepo.save(member);
        String path = "/avatars/" + member.getAvatarToken();

        signIn(manager);
        CreateColumReq column = new CreateColumReq();
        column.setName("To do");
        column.setBoardId(boardId);
        column.setType(ColumnType.TODO);
        Long columnId = columService.createColum(column).getColumnId();
        CreateCardReq assigned = new CreateCardReq();
        assigned.setTitle("assigned");
        assigned.setColumnId(columnId);
        assigned.setAssignedTo(member.getUserId());
        CardResponse created = cardService.createCard(assigned);
        CreateCardReq free = new CreateCardReq();
        free.setTitle("free");
        free.setColumnId(columnId);
        CardResponse unassigned = cardService.createCard(free);

        assertThat(created.getAssignedToName()).isEqualTo("member");
        assertThat(created.getAssignedToAvatarPath()).isEqualTo(path);
        assertThat(unassigned.getAssignedToName()).isNull();
        assertThat(unassigned.getAssignedToAvatarPath()).isNull();
        assertThat(cardService.getCard(created.getCardId()).getAssignedToAvatarPath()).isEqualTo(path);

        BoardResponse board = boardService.findBoards(boardId);
        List<CardResponse> cards = board.getColumns().get(0).getCards();
        assertThat(cards).extracting(CardResponse::getAssignedToName).containsExactly("member", null);
        assertThat(cards).extracting(CardResponse::getAssignedToAvatarPath).containsExactly(path, null);

        WorkSpaceResponse ws = workspaceService.getMyWorkspaces().stream()
                .filter(w -> Objects.equals(w.getWorkSpaceId(), wsId)).findFirst().orElseThrow();
        assertThat(ws.getTeams().get(0).getMembers()).filteredOn(m -> m.getUserId().equals(member.getUserId()))
                .extracting(TeamMemberResponse::getAvatarPath).containsExactly(path);
        assertThat(ws.getMembers()).filteredOn(m -> m.getUserId().equals(member.getUserId()))
                .allSatisfy(m -> assertThat(m.getAvatarPath()).isEqualTo(path));

        String token = link(member, TeamRole.MEMBER).token();
        signIn(manager);
        assertThat(invites.listForTeam(teamId)).extracting(i -> i.createdBy().avatarPath()).containsExactly(path);
        accept(outsider, token);
        signIn(manager);
        assertThat(requests.listForTeam(teamId)).extracting(r -> r.invitedBy().avatarPath()).containsExactly(path);
    }
}
