-- V2 access-diff report. READ-ONLY: SELECT statements only, nothing is changed.
-- Run it against a COPY of production, BEFORE deploying the release that contains
-- db/migration/V2__per_team_roles.sql. It reads the OLD schema (V1) and predicts what V2 will do.
-- (This file lives outside db/migration on purpose: Flyway must never run it.)
--
-- Shared definitions used below (repeated in each query so every query runs on its own):
--   team_ws   = a team's workspace after V2's backfill (a team with no workspace whose boards all sit in one
--               workspace gets that workspace)
--   promoted  = for a workspace with members but no OWNER/ADMIN row, the row V2 promotes to manager and owner
--               (lowest-id MEMBER, else lowest-id VIEWER/NULL-role row)

-- (a) People who were plain workspace MEMBER/VIEWER (or NULL role) and will LOSE read access to boards of teams
--     they are not on. Boards that have no team, or whose team is in another workspace, are not listed: V2 moves
--     them into the workspace's General team, which holds every member. Promoted managers lose nothing.
WITH team_ws AS (SELECT t.team_id,
                        COALESCE(t.workspace_id, (SELECT min(b.workspace_id) FROM board b WHERE b.team_id = t.team_id
                                                  HAVING count(DISTINCT b.workspace_id) = 1)) AS workspace_id
                 FROM team t),
     promoted AS (SELECT DISTINCT ON (x.workspace_id) x.workspace_id, x.user_id
                  FROM workspace_members x
                  WHERE NOT EXISTS (SELECT 1 FROM workspace_members m
                                    WHERE m.workspace_id = x.workspace_id AND m.role IN ('OWNER', 'ADMIN'))
                  ORDER BY x.workspace_id, CASE WHEN x.role = 'MEMBER' THEN 0 ELSE 1 END, x.workspac_member_id)
SELECT w.workspace_id,
       w.name                                    AS workspace,
       wm.user_id,
       wm.role                                   AS old_workspace_role,
       array_agg(b.board_id ORDER BY b.board_id) AS board_ids_no_longer_visible
FROM workspace_members wm
         JOIN workspace w ON w.workspace_id = wm.workspace_id
         JOIN board b ON b.workspace_id = wm.workspace_id AND b.team_id IS NOT NULL
         JOIN team_ws tw ON tw.team_id = b.team_id AND tw.workspace_id = b.workspace_id
WHERE (wm.role IS NULL OR wm.role NOT IN ('OWNER', 'ADMIN'))
  AND NOT EXISTS (SELECT 1 FROM promoted p WHERE p.workspace_id = wm.workspace_id AND p.user_id = wm.user_id)
  AND NOT EXISTS (SELECT 1 FROM team_members tm WHERE tm.team_id = b.team_id AND tm.user_id = wm.user_id)
GROUP BY w.workspace_id, w.name, wm.user_id, wm.role
ORDER BY w.workspace_id, wm.user_id;

-- (b) team_members rows V2 deletes: no usable user or team, or the person has no workspace row at all
--     (no access today). A NULL workspace role is NOT deleted: it is kept as VIEWER.
SELECT tm.team_member_id, tm.team_id, tm.user_id, t.workspace_id
FROM team_members tm
         LEFT JOIN team t ON t.team_id = tm.team_id
WHERE tm.user_id IS NULL
   OR tm.team_id IS NULL
   OR NOT EXISTS (SELECT 1
                  FROM workspace_members wm
                  WHERE wm.workspace_id = COALESCE(t.workspace_id,
                                                   (SELECT min(b.workspace_id) FROM board b WHERE b.team_id = t.team_id
                                                    HAVING count(DISTINCT b.workspace_id) = 1))
                    AND wm.user_id = tm.user_id)
ORDER BY tm.team_id, tm.user_id;

-- (c) Existing teams that will have no Team Leader after the role mapping and so get one assigned.
--     Teams that still have no workspace are not listed (see (g)). How the leader is chosen:
--       workspace has an OWNER/ADMIN row (or a promoted manager): the first manager leads;
--       otherwise: the lowest-id member of the team.
WITH team_ws AS (SELECT t.team_id, t.name,
                        COALESCE(t.workspace_id, (SELECT min(b.workspace_id) FROM board b WHERE b.team_id = t.team_id
                                                  HAVING count(DISTINCT b.workspace_id) = 1)) AS workspace_id
                 FROM team t),
     managers AS (SELECT DISTINCT workspace_id FROM workspace_members)
SELECT tw.team_id,
       tw.name AS team,
       tw.workspace_id,
       CASE WHEN EXISTS (SELECT 1 FROM managers m WHERE m.workspace_id = tw.workspace_id)
                THEN 'first manager of the workspace leads'
            ELSE 'lowest-id member of the team leads' END AS resolution
FROM team_ws tw
WHERE tw.workspace_id IS NOT NULL
  AND NOT EXISTS (SELECT 1
                  FROM team_members tm
                           JOIN workspace_members wm ON wm.workspace_id = tw.workspace_id AND wm.user_id = tm.user_id
                  WHERE tm.team_id = tw.team_id
                    AND wm.role IN ('OWNER', 'ADMIN'))
ORDER BY tw.team_id;

-- (d) Workspaces that get a General team, and why. unreachable = no member rows at all: the team-less boards need
--     a team, so an empty General is created, but nobody can open them until someone fixes it by hand.
SELECT w.workspace_id,
       w.name AS workspace,
       (SELECT count(*) FROM board b WHERE b.workspace_id = w.workspace_id AND b.team_id IS NULL) AS boards_without_team,
       (SELECT count(*) FROM board b JOIN team t ON t.team_id = b.team_id
        WHERE b.workspace_id = w.workspace_id AND t.workspace_id IS NOT NULL
          AND t.workspace_id <> b.workspace_id)                                                 AS boards_with_foreign_team,
       (SELECT count(*) FROM workspace_members wm
        WHERE wm.workspace_id = w.workspace_id
          AND (wm.role IS NULL OR wm.role NOT IN ('OWNER', 'ADMIN'))
          AND NOT EXISTS (SELECT 1 FROM team_members tm JOIN team t ON t.team_id = tm.team_id
                          WHERE tm.user_id = wm.user_id AND t.workspace_id = wm.workspace_id)) AS members_on_no_team,
       NOT EXISTS (SELECT 1 FROM workspace_members wm WHERE wm.workspace_id = w.workspace_id) AS unreachable_needs_manual_fix
FROM workspace w
WHERE EXISTS (SELECT 1 FROM board b WHERE b.workspace_id = w.workspace_id
                                      AND (b.team_id IS NULL
                                           OR EXISTS (SELECT 1 FROM team t WHERE t.team_id = b.team_id
                                                      AND t.workspace_id IS NOT NULL AND t.workspace_id <> b.workspace_id)))
   OR EXISTS (SELECT 1 FROM workspace_members wm
              WHERE wm.workspace_id = w.workspace_id
                AND (wm.role IS NULL OR wm.role NOT IN ('OWNER', 'ADMIN'))
                AND NOT EXISTS (SELECT 1 FROM team_members tm JOIN team t ON t.team_id = tm.team_id
                                WHERE tm.user_id = wm.user_id AND t.workspace_id = wm.workspace_id))
ORDER BY w.workspace_id;

-- (e) Workspaces with members but no OWNER/ADMIN row, and who V2 promotes to manager and owner.
SELECT DISTINCT ON (x.workspace_id) x.workspace_id,
                                    x.user_id AS promoted_user_id,
                                    x.role    AS old_role
FROM workspace_members x
WHERE NOT EXISTS (SELECT 1 FROM workspace_members m
                  WHERE m.workspace_id = x.workspace_id AND m.role IN ('OWNER', 'ADMIN'))
ORDER BY x.workspace_id, CASE WHEN x.role = 'MEMBER' THEN 0 ELSE 1 END, x.workspac_member_id;

-- (f) Members who are on no team of their workspace and get added to its General team (role mapped; NULL = VIEWER).
SELECT wm.workspace_id, wm.user_id, COALESCE(wm.role, 'NULL (treated as VIEWER)') AS old_role
FROM workspace_members wm
WHERE (wm.role IS NULL OR wm.role NOT IN ('OWNER', 'ADMIN'))
  AND NOT EXISTS (SELECT 1 FROM team_members tm JOIN team t ON t.team_id = tm.team_id
                  WHERE tm.user_id = wm.user_id AND t.workspace_id = wm.workspace_id)
ORDER BY wm.workspace_id, wm.user_id;

-- (g) Teams that still have no workspace after the backfill (V2 leaves them as they are; they have no members left).
SELECT t.team_id, t.name,
       (SELECT array_agg(DISTINCT b.workspace_id) FROM board b WHERE b.team_id = t.team_id) AS board_workspaces
FROM team t
WHERE t.workspace_id IS NULL
  AND NOT EXISTS (SELECT 1 FROM board b WHERE b.team_id = t.team_id
                  HAVING count(DISTINCT b.workspace_id) = 1)
ORDER BY t.team_id;

-- (h) Workspaces that already have a team called "General": V2 never reuses it (that would grant access to its
--     boards); the new team is called "General (unassigned)". Only matters for workspaces listed in (d).
SELECT t.workspace_id, t.team_id AS existing_general_team_id
FROM team t
WHERE t.name = 'General'
  AND t.workspace_id IS NOT NULL
ORDER BY t.workspace_id;

-- (i) Boards whose team belongs to a DIFFERENT workspace: V2 detaches them and puts them in their own
--     workspace's General team.
SELECT b.board_id, b.workspace_id AS board_workspace, t.team_id, t.workspace_id AS team_workspace
FROM board b
         JOIN team t ON t.team_id = b.team_id
WHERE t.workspace_id IS NOT NULL
  AND t.workspace_id <> b.workspace_id
ORDER BY b.board_id;
