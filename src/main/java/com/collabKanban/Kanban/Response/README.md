# Response

## Overview
Response classes that controllers serialize to JSON. They are Lombok
`@Getter`/`@Setter` POJOs, not records. The board view nests three levels
(`BoardResponse` → `ColumResponse` → `CardResponse`). `WorkSpaceResponse` is
returned by `POST /workspace/create` and, as a list, by `GET /workspace/mine`.
It nests members, boards and teams. Boards, columns and cards are mapped in
one place, `Boards/BoardMapper`; cards are also mapped by
`Card/CardService.toResponse`.

## Interface
| Class | Fields |
|---|---|
| `BoardResponse` | `Long teamId`, `String teamName`, `TeamRole myRole`, `Boolean isManager`, `Boolean canEdit`, `Boolean canManage`, `Long boardId`, `Long position`, `String name`, `List<ColumResponse> columns`, kanban fields |
| `ColumResponse` | `Long position`, `Long columnId`, `String name`, `List<CardResponse> cards` |
| `CardResponse` | `Long cardId`, `Long columnId`, `String title`, `String description`, `Long position`, `Long assignedTo`, `String assignedToName`, `String assignedToAvatarPath`, `Long version` |
| `TeamMemberResponse` | `userId`, `userName`, `userEmail`, `avatarPath`, `TeamRole role`, `Instant addedAt` |
| `TeamCapabilities` | `canManageTeam`, `canCreateBoard`, `canDelete` |
| `WorkspaceCapabilities` | `canManageWorkspace`, `canDeleteWorkspace`, `canCreateTeam`, `canCreateBoardWithNewTeam` |
| `TeamMemberRes` | `Long userId`, `Long teamId` |
| `TeamResponse` | `Long teamId`, `String teamName`, `int count`, `TeamRole myRole`, `List<TeamMemberResponse> members`, `TeamCapabilities capabilities` |
| `UserResponse` | `Long userId`, `String userName`, `String userEmail`, `String avatarPath` |
| `WorkSpaceResponse` | `workSpaceId`, `name`, `Boolean isManager`, `Boolean isOwner`, `UserResponse me`, `capabilities`, `members`, `managers`, `teams`, `boards` (boxed Booleans keep the JSON names `isManager`/`isOwner`) |

## Invariants
- `columns` and `cards` are always sorted by `position` (nulls last, then id).
  `BoardResponse.position` and `ColumResponse.position` are filled.
- `CardResponse.assignedTo`, `assignedToName` and `assignedToAvatarPath` are
  null for an unassigned card.
- `avatarPath` is a path on this API (`/avatars/{token}`), or null without a
  picture.
  `CardResponse.version` is the card's `@Version`; clients send it back on
  move so stale copies get 409.
- No response carries a password or a JPA entity.

## Side Effects
- None. These are pure data holders.

## Verification
- Run: `mvn test` (from the repository root)
