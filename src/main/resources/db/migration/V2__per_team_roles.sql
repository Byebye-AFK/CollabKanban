-- V2: per-team roles. One forward-only release.
--
-- Before: a person has one role per workspace (OWNER, ADMIN, MEMBER, VIEWER); team rows carry no role.
-- After:  the workspace keeps only managers (workspace_members.role = 'MANAGER'); every team_members row holds
--         TEAM_LEADER, MEMBER or VIEWER; every board belongs to a team; each workspace remembers its owner.
--
-- Run db/reports/V2_access_diff_report.sql against a copy of production BEFORE deploying: people who were plain
-- workspace MEMBER/VIEWER lose read access to boards of teams they are not on.
--
-- Guiding rule: nobody who is in a workspace today vanishes from it, and every workspace with any member ends
-- with a manager. Order differs from the design notes in one harmless way: the "General" team is built (step 6)
-- before the leaderless-team repair (step 5) so that one repair pass covers every team, General included.

-- ── 1. New columns ──────────────────────────────────────────────────────────────────────────────────────────────
ALTER TABLE team ADD COLUMN version bigint NOT NULL DEFAULT 0;
ALTER TABLE workspace ADD COLUMN version bigint NOT NULL DEFAULT 0;
ALTER TABLE workspace ADD COLUMN owner_id bigint NULL REFERENCES users (user_id) ON DELETE SET NULL;
ALTER TABLE team_members ADD COLUMN role varchar(255);
ALTER TABLE team_members ADD COLUMN added_by_id bigint NULL REFERENCES users (user_id) ON DELETE SET NULL;
ALTER TABLE team_members ADD COLUMN added_at timestamp with time zone NOT NULL DEFAULT now();

-- ── 2. The old role CHECK (OWNER/ADMIN/MEMBER/VIEWER) goes; a MANAGER-only one comes back in step 7 ─────────────
ALTER TABLE workspace_members DROP CONSTRAINT IF EXISTS workspace_members_role_check;

-- ── 2b. Repair team/board links so every board can get a team in ITS OWN workspace ──────────────────────────────
-- A team with no workspace whose boards all sit in one workspace is attached to that workspace.
UPDATE team t
SET workspace_id = b.workspace_id
FROM (SELECT team_id, min(workspace_id) AS workspace_id
      FROM board
      WHERE team_id IS NOT NULL
      GROUP BY team_id
      HAVING count(DISTINCT workspace_id) = 1) b
WHERE t.team_id = b.team_id
  AND t.workspace_id IS NULL;

-- A board whose team belongs to a DIFFERENT workspace would leak access across workspaces: it is detached here
-- and lands in its own workspace's General team in step 6.
UPDATE board b
SET team_id = NULL
FROM team t
WHERE t.team_id = b.team_id
  AND t.workspace_id IS NOT NULL
  AND t.workspace_id <> b.workspace_id;

-- ── 2c. A workspace that has members but no OWNER/ADMIN gets a manager ──────────────────────────────────────────
-- The lowest-id MEMBER row, else the lowest-id other row (VIEWER or NULL role), becomes an OWNER row, so steps 3
-- to 7 treat them like any owner (owner of the workspace, Team Leader of their teams, MANAGER at the end).
UPDATE workspace_members
SET role = 'OWNER'
WHERE workspac_member_id IN (SELECT DISTINCT ON (x.workspace_id) x.workspac_member_id
                             FROM workspace_members x
                             WHERE NOT EXISTS (SELECT 1
                                               FROM workspace_members m
                                               WHERE m.workspace_id = x.workspace_id AND m.role IN ('OWNER', 'ADMIN'))
                             ORDER BY x.workspace_id, CASE WHEN x.role = 'MEMBER' THEN 0 ELSE 1 END,
                                      x.workspac_member_id);

-- ── 3. Workspace owner: the lowest-id OWNER row, else the lowest-id ADMIN row ───────────────────────────────────
-- Also remember the first manager per workspace (same rule); steps 5 and 6 use it, and step 7 deletes the rows.
CREATE TEMP TABLE v2_first_manager AS
SELECT DISTINCT ON (workspace_id) workspace_id, user_id
FROM workspace_members
WHERE role IN ('OWNER', 'ADMIN')
ORDER BY workspace_id, CASE role WHEN 'OWNER' THEN 0 ELSE 1 END, workspac_member_id;

UPDATE workspace w
SET owner_id = fm.user_id
FROM v2_first_manager fm
WHERE fm.workspace_id = w.workspace_id;

-- ── 4. Team member roles come from the person's workspace role; people with no access today are removed ─────────
-- No workspace row at all means no access today: the team row goes. A workspace row with a NULL role is kept and
-- treated as VIEWER (least privilege) so nobody vanishes.
DELETE FROM team_members tm
WHERE tm.user_id IS NULL
   OR tm.team_id IS NULL
   OR NOT EXISTS (SELECT 1
                  FROM team t
                           JOIN workspace_members wm ON wm.workspace_id = t.workspace_id
                  WHERE t.team_id = tm.team_id
                    AND wm.user_id = tm.user_id);

UPDATE team_members tm
SET role = CASE wm.role
               WHEN 'OWNER' THEN 'TEAM_LEADER'
               WHEN 'ADMIN' THEN 'TEAM_LEADER'
               WHEN 'MEMBER' THEN 'MEMBER'
               ELSE 'VIEWER'
    END
FROM team t,
     workspace_members wm
WHERE t.team_id = tm.team_id
  AND wm.workspace_id = t.workspace_id
  AND wm.user_id = tm.user_id;

-- ── 6. A "General" team per workspace that needs one ───────────────────────────────────────────────────────────
-- Needed when the workspace has boards with no team, OR members (not managers) who are on no team of it. It holds
-- every current workspace member (roles mapped as in step 4; NULL role = VIEWER) and takes the team-less boards.
-- A workspace with no members at all still gets an (empty) General so its team-less boards satisfy NOT NULL;
-- the report lists those. An existing team called "General" is never reused (that would grant access to its
-- boards): the new one is called "General (unassigned)".
CREATE TEMP TABLE v2_general (workspace_id bigint PRIMARY KEY, team_id bigint NOT NULL);

WITH needed AS (SELECT workspace_id
                FROM board
                WHERE team_id IS NULL
                UNION
                SELECT wm.workspace_id
                FROM workspace_members wm
                WHERE (wm.role IS NULL OR wm.role NOT IN ('OWNER', 'ADMIN'))
                  AND NOT EXISTS (SELECT 1
                                  FROM team_members tm
                                           JOIN team t ON t.team_id = tm.team_id
                                  WHERE tm.user_id = wm.user_id AND t.workspace_id = wm.workspace_id)),
     created AS (
         INSERT INTO team (name, count, workspace_id, version)
             SELECT CASE
                        WHEN EXISTS (SELECT 1 FROM team e WHERE e.workspace_id = n.workspace_id AND e.name = 'General')
                            THEN 'General (unassigned)'
                        ELSE 'General' END,
                    0, n.workspace_id, 0
             FROM needed n
             RETURNING team_id, workspace_id)
INSERT
INTO v2_general (workspace_id, team_id)
SELECT workspace_id, team_id
FROM created;

UPDATE board b
SET team_id = g.team_id
FROM v2_general g
WHERE b.team_id IS NULL
  AND b.workspace_id = g.workspace_id;

INSERT INTO team_members (user_id, team_id, role)
SELECT wm.user_id,
       g.team_id,
       CASE wm.role
           WHEN 'OWNER' THEN 'TEAM_LEADER'
           WHEN 'ADMIN' THEN 'TEAM_LEADER'
           WHEN 'MEMBER' THEN 'MEMBER'
           ELSE 'VIEWER'
           END
FROM workspace_members wm
         JOIN v2_general g ON g.workspace_id = wm.workspace_id
ORDER BY wm.workspac_member_id;

-- ── 5. Every team needs a Team Leader ───────────────────────────────────────────────────────────────────────────
-- 5a. The workspace's first manager (lowest-id OWNER, else ADMIN) leads: upgrade their row ...
UPDATE team_members tm
SET role = 'TEAM_LEADER'
FROM team t
         JOIN v2_first_manager fm ON fm.workspace_id = t.workspace_id
WHERE tm.team_id = t.team_id
  AND tm.user_id = fm.user_id
  AND NOT EXISTS (SELECT 1 FROM team_members x WHERE x.team_id = t.team_id AND x.role = 'TEAM_LEADER');

-- ... or insert it when that manager is not on the team yet.
INSERT INTO team_members (user_id, team_id, role)
SELECT fm.user_id, t.team_id, 'TEAM_LEADER'
FROM team t
         JOIN v2_first_manager fm ON fm.workspace_id = t.workspace_id
WHERE NOT EXISTS (SELECT 1 FROM team_members x WHERE x.team_id = t.team_id AND x.role = 'TEAM_LEADER');

-- 5b. A workspace with no OWNER/ADMIN at all: the lowest-id member of the team leads.
UPDATE team_members tm
SET role = 'TEAM_LEADER'
WHERE tm.team_member_id IN (SELECT DISTINCT ON (x.team_id) x.team_member_id
                            FROM team_members x
                            WHERE NOT EXISTS (SELECT 1
                                              FROM team_members l
                                              WHERE l.team_id = x.team_id AND l.role = 'TEAM_LEADER')
                            ORDER BY x.team_id, x.team_member_id);

-- The cached head count of every team, recomputed from the real rows.
UPDATE team t
SET count = (SELECT count(*) FROM team_members tm WHERE tm.team_id = t.team_id);

-- ── 7. The workspace keeps only managers ────────────────────────────────────────────────────────────────────────
DELETE FROM workspace_members WHERE role IS NULL OR role IN ('MEMBER', 'VIEWER');
UPDATE workspace_members SET role = 'MANAGER' WHERE role IN ('OWNER', 'ADMIN');
ALTER TABLE workspace_members ALTER COLUMN role SET NOT NULL;
ALTER TABLE workspace_members ADD CONSTRAINT workspace_members_role_check CHECK (role IN ('MANAGER'));

-- ── 8. Constraints for the new shape ────────────────────────────────────────────────────────────────────────────
ALTER TABLE team_members ALTER COLUMN role SET NOT NULL;
ALTER TABLE team_members ADD CONSTRAINT team_members_role_check CHECK (role IN ('TEAM_LEADER', 'MEMBER', 'VIEWER'));
ALTER TABLE team_members ALTER COLUMN user_id SET NOT NULL;
ALTER TABLE team_members ALTER COLUMN team_id SET NOT NULL;
ALTER TABLE board ALTER COLUMN team_id SET NOT NULL;

-- Drop whatever foreign key sits on these columns (looked up, so a differently named constraint on a baselined
-- production database can neither break nor duplicate the new ones), then recreate them.
DO
$$
    DECLARE
        r record;
    BEGIN
        FOR r IN
            SELECT c.conname, c.conrelid::regclass AS tbl
            FROM pg_constraint c
                     JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
            WHERE c.contype = 'f'
              AND c.conrelid IN ('team_members'::regclass, 'board'::regclass, 'card'::regclass)
              AND ((c.conrelid = 'team_members'::regclass AND a.attname = 'team_id')
                OR (c.conrelid = 'board'::regclass AND a.attname = 'team_id')
                OR (c.conrelid = 'card'::regclass AND a.attname IN ('assigned_to', 'assigned_by')))
            LOOP
                EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', r.tbl, r.conname);
            END LOOP;
    END
$$;

ALTER TABLE team_members
    ADD CONSTRAINT team_members_team_id_fkey FOREIGN KEY (team_id) REFERENCES team (team_id) ON DELETE CASCADE;
ALTER TABLE board
    ADD CONSTRAINT board_team_id_fkey FOREIGN KEY (team_id) REFERENCES team (team_id) ON DELETE CASCADE;
-- Deleting an account keeps the card history: the card stays, its assignee/assigner becomes empty.
ALTER TABLE card
    ADD CONSTRAINT card_assigned_to_fkey FOREIGN KEY (assigned_to) REFERENCES users (user_id) ON DELETE SET NULL;
ALTER TABLE card
    ADD CONSTRAINT card_assigned_by_fkey FOREIGN KEY (assigned_by) REFERENCES users (user_id) ON DELETE SET NULL;

DROP TABLE v2_general;
DROP TABLE v2_first_manager;
