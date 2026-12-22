package com.collabKanban.Kanban.Response;

import com.collabKanban.Kanban.Team.TeamRole;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.time.Instant;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/** The frontend reads these JSON names; a Lombok getter rename would silently break it. */
class ResponseShapeTest {

    private final JsonMapper mapper = JsonMapper.builder().build();

    private UserResponse user(long id) {
        UserResponse u = new UserResponse();
        u.setUserId(id);
        u.setUserName("Ada");
        u.setUserEmail("ada@example.com");
        u.setAvatarPath("/avatars/abc");
        return u;
    }

    @Test
    void workspaceResponseUsesTheContractNames() throws Exception {
        TeamMemberResponse member = new TeamMemberResponse();
        member.setUserId(1L);
        member.setUserName("Ada");
        member.setUserEmail("ada@example.com");
        member.setRole(TeamRole.TEAM_LEADER);
        member.setAddedAt(Instant.parse("2026-01-01T00:00:00Z"));

        TeamResponse team = new TeamResponse();
        team.setTeamId(2L);
        team.setTeamName("Core");
        team.setCount(1);
        team.setMyRole(TeamRole.TEAM_LEADER);
        team.setMembers(List.of(member));
        team.setCapabilities(new TeamCapabilities(true, true, false));

        BoardResponse board = new BoardResponse();
        board.setBoardId(3L);
        board.setTeamId(2L);
        board.setTeamName("Core");
        board.setMyRole(TeamRole.TEAM_LEADER);
        board.setIsManager(false);
        board.setCanEdit(true);
        board.setCanManage(true);
        board.setKanbanMode(true);

        WorkSpaceResponse ws = new WorkSpaceResponse();
        ws.setWorkSpaceId(5L);
        ws.setName("Product");
        ws.setIsManager(true);
        ws.setIsOwner(false);
        ws.setMe(user(1L));
        ws.setCapabilities(new WorkspaceCapabilities(true, false, true, true));
        ws.setMembers(List.of(user(1L)));
        ws.setManagers(List.of(user(1L)));
        ws.setTeams(List.of(team));
        ws.setBoards(List.of(board));

        JsonNode json = mapper.readTree(mapper.writeValueAsString(ws));

        assertThat(json.get("workSpaceId").asLong()).isEqualTo(5L);
        assertThat(json.get("isManager").asBoolean()).isTrue();
        assertThat(json.get("isOwner").asBoolean()).isFalse();
        assertThat(json.has("manager")).isFalse();
        assertThat(json.has("role")).isFalse();
        assertThat(json.get("me").get("userId").asLong()).isEqualTo(1L);
        assertThat(json.get("me").get("userName").asText()).isEqualTo("Ada");
        assertThat(json.get("me").get("userEmail").asText()).isEqualTo("ada@example.com");
        assertThat(json.get("me").get("avatarPath").asText()).isEqualTo("/avatars/abc");
        JsonNode caps = json.get("capabilities");
        assertThat(caps.get("canManageWorkspace").asBoolean()).isTrue();
        assertThat(caps.get("canDeleteWorkspace").asBoolean()).isFalse();
        assertThat(caps.get("canCreateTeam").asBoolean()).isTrue();
        assertThat(caps.get("canCreateBoardWithNewTeam").asBoolean()).isTrue();
        assertThat(json.get("members").get(0).get("userId").asLong()).isEqualTo(1L);
        assertThat(json.get("managers")).hasSize(1);

        JsonNode t = json.get("teams").get(0);
        assertThat(t.get("teamId").asLong()).isEqualTo(2L);
        assertThat(t.get("teamName").asText()).isEqualTo("Core");
        assertThat(t.get("count").asInt()).isEqualTo(1);
        assertThat(t.get("myRole").asText()).isEqualTo("TEAM_LEADER");
        assertThat(t.get("capabilities").get("canManageTeam").asBoolean()).isTrue();
        assertThat(t.get("capabilities").get("canCreateBoard").asBoolean()).isTrue();
        assertThat(t.get("capabilities").get("canDelete").asBoolean()).isFalse();
        JsonNode m = t.get("members").get(0);
        assertThat(m.get("userId").asLong()).isEqualTo(1L);
        assertThat(m.get("userName").asText()).isEqualTo("Ada");
        assertThat(m.get("userEmail").asText()).isEqualTo("ada@example.com");
        // No picture is sent as an explicit null, not left out.
        assertThat(m.has("avatarPath")).isTrue();
        assertThat(m.get("avatarPath").isNull()).isTrue();
        assertThat(m.get("role").asText()).isEqualTo("TEAM_LEADER");
        assertThat(m.get("addedAt").asText()).contains("2026-01-01");

        JsonNode b = json.get("boards").get(0);
        assertThat(b.get("boardId").asLong()).isEqualTo(3L);
        assertThat(b.get("teamId").asLong()).isEqualTo(2L);
        assertThat(b.get("teamName").asText()).isEqualTo("Core");
        assertThat(b.get("myRole").asText()).isEqualTo("TEAM_LEADER");
        assertThat(b.get("isManager").asBoolean()).isFalse();
        assertThat(b.get("canEdit").asBoolean()).isTrue();
        assertThat(b.get("canManage").asBoolean()).isTrue();
        assertThat(b.get("kanbanMode").asBoolean()).isTrue();
        assertThat(b.has("manager")).isFalse();
    }

    @Test
    void cardAndPersonCarryTheAssigneeNameAndPicture() throws Exception {
        CardResponse card = new CardResponse();
        card.setAssignedTo(7L);
        card.setAssignedToName("Ada");
        card.setAssignedToAvatarPath("/avatars/abc");
        JsonNode json = mapper.readTree(mapper.writeValueAsString(card));
        assertThat(json.get("assignedTo").asLong()).isEqualTo(7L);
        assertThat(json.get("assignedToName").asText()).isEqualTo("Ada");
        assertThat(json.get("assignedToAvatarPath").asText()).isEqualTo("/avatars/abc");

        JsonNode unassigned = mapper.readTree(mapper.writeValueAsString(new CardResponse()));
        assertThat(unassigned.get("assignedToName").isNull()).isTrue();
        assertThat(unassigned.get("assignedToAvatarPath").isNull()).isTrue();

        JsonNode person = mapper.readTree(mapper.writeValueAsString(
                new com.collabKanban.Kanban.Invite.InviteDtos.PersonRef(7L, "Ada", "/avatars/abc")));
        assertThat(person.get("avatarPath").asText()).isEqualTo("/avatars/abc");
    }

    @Test
    void aMissingRoleSerialisesAsNull() throws Exception {
        TeamResponse team = new TeamResponse();
        JsonNode json = mapper.readTree(mapper.writeValueAsString(team));
        assertThat(json.has("myRole")).isTrue();
        assertThat(json.get("myRole").isNull()).isTrue();
    }
}
