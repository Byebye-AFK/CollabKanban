# CollabKanban

A Kanban app for teams. People share workspaces, teams and boards, and see each other's card moves as they happen.

**Live app:** https://collab-kanban-pi.vercel.app

| Part | Built with |
|---|---|
| Frontend | React 18, Vite 5, plain JavaScript and CSS |
| Backend | Java 21, Spring Boot 4, Spring Security, Spring Data JPA |
| Live updates | STOMP over WebSocket |
| Database | PostgreSQL, with Flyway migrations |
| Sign-in | Email and password, or Google. Sessions are signed tokens (JWT). |

## Architecture

The browser runs a single-page app. It sends every change to the backend over REST, and opens a WebSocket only to receive updates.

```mermaid
flowchart LR
    subgraph Browser
        SPA["React app"]
    end
    subgraph Vercel
        Static["Built frontend files"]
    end
    subgraph Render
        API["Spring Boot backend<br/>REST and WebSocket"]
    end
    DB[("PostgreSQL")]
    Google["Google sign-in"]

    Static -->|"loads the app"| SPA
    SPA -->|"REST with a token"| API
    API -->|"live board updates"| SPA
    SPA -.->|"sign in with Google"| Google
    Google -.->|"who the person is"| API
    API --> DB
```

### Inside the backend

A request passes the security filters, then a controller, then a service. Services hold the rules, and ask one place, `AccessPolicy`, who may do what. The WebSocket uses the same rules.

```mermaid
flowchart TB
    Req["REST request"] --> Filter["JwtFilter<br/>checks the token"]
    Filter --> Ctl["Controllers"]
    Ctl --> Svc["Services<br/>rules and transactions"]
    Svc --> Policy["AccessPolicy<br/>who may do what"]
    Svc --> Repo["JPA repositories"]
    Repo --> DB[("PostgreSQL")]
    Svc -->|"after the change is saved"| Cast["Broadcasters"]
    Cast --> Guard["BoardFrameGuard<br/>re-checks each receiver"]
    Guard --> Policy
    Guard --> Sock["Open WebSockets"]
```

Code lives in `src/main/java/com/collabKanban/Kanban`:

| Package | What it does |
|---|---|
| `authentication` | Tokens, Google sign-in, and which routes are public |
| `Access` | The permission rules, and the guards that keep a leader on every team |
| `WorkSpace`, `Team` | Workspaces, managers, teams and roles |
| `Boards`, `Card` | Boards, columns, cards and the Kanban limits |
| `Invite` | Share links and requests to join |
| `UserSpace` | Accounts, profiles and profile pictures |
| `Websockets` | Live connections and who may listen to a board |
| `Errors` | Turns failures into clear messages |

### Inside the frontend

There is no router or state library. `App.jsx` decides which page shows. Only `api/` talks to the server.

```mermaid
flowchart TB
    App["App.jsx<br/>session and current page"] --> Pages["pages/"]
    Pages --> Comp["components/"]
    Pages --> Hooks["hooks/<br/>board state, theme, guide"]
    Comp --> Hooks
    Comp --> Api["api/"]
    Hooks --> Api
    Api -->|"fetch"| Rest["Backend REST"]
    Api -->|"socket.js"| Ws["Backend WebSocket"]
    Api --> Store["localStorage<br/>session and preferences"]
```

### Moving a card

The card moves on screen at once. If the server refuses, it goes back. Each card has a version number, so two people moving the same card cannot silently overwrite each other.

```mermaid
sequenceDiagram
    actor Ann
    participant A as Ann's browser
    participant S as Backend
    participant D as PostgreSQL
    participant B as Ben's browser

    Ann->>A: Drags a card to Done
    A->>A: Shows it in Done straight away
    A->>S: PUT /card/move/{id} with position and version
    S->>S: Can Ann edit this board?
    alt The version is out of date
        S-->>A: 409, someone moved it first
        A->>S: Loads the board again
    else Saved
        S->>D: Stores the move
        S-->>A: The card with its new version
        S-)B: Update on /topic/board/{id}
        B->>S: Loads the board again
    end
```

Card moves, column type changes and Kanban mode changes are sent live. Other changes, such as a new card, show for others when their board next reloads.

### Signing in

```mermaid
sequenceDiagram
    actor P as Person
    participant F as React app
    participant S as Backend
    participant G as Google

    alt Email and password
        P->>F: Enters both
        F->>S: POST /user/login
        S-->>F: Token
    else Google
        P->>F: Continue with Google
        F->>S: /oauth2/authorization/google
        S->>G: Asks Google to sign the person in
        G-->>S: Verified email and name
        S-->>F: Sends the person back with a token
    end
    F->>S: Every later request carries the token
```

- Tokens last 24 hours. Passwords are stored only as BCrypt hashes.
- Password sign-up does not check who owns the email. The first Google sign-in does, so it removes that account's password and ends its earlier sessions.

### Data model

```mermaid
erDiagram
    users ||--o| user_avatars : "has picture"
    users ||--o{ workspace_members : "manages through"
    workspace ||--o{ workspace_members : "has managers"
    workspace ||--o{ team : "has"
    team ||--o{ team_members : "has people"
    users ||--o{ team_members : "joins through"
    workspace ||--o{ board : "has"
    team ||--o{ board : "works on"
    board ||--o{ colum : "has"
    colum ||--o{ card : "holds"
    users |o--o{ card : "is assigned"
    board ||--o{ board_invite : "is shared by"
    team ||--o{ join_request : "receives"
    users ||--o{ join_request : "asks"

    users {
        bigint user_id PK
        string email UK
        string name
        string password "null for Google only"
        boolean email_verified
        int token_version "raising it ends sessions"
        uuid avatar_token UK
    }
    team_members {
        string role "TEAM_LEADER, MEMBER or VIEWER"
    }
    card {
        string title
        bigint position
        bigint version "catches clashing moves"
    }
    board_invite {
        string token_hash UK "the link itself is never stored"
        int max_uses
        timestamp expires_at
    }
```

`colum` is the real table name. The schema is defined by the migrations in `src/main/resources/db/migration`, which run when the backend starts.

### Who can do what

Roles belong to a team, not to the whole workspace.

| Action | Manager of the workspace | Team Leader | Member | Viewer |
|---|:---:|:---:|:---:|:---:|
| See the team's boards | ✓ | ✓ | ✓ | ✓ |
| Edit cards and columns | ✓ | ✓ | ✓ | |
| Create and delete boards for the team | ✓ | ✓ | | |
| Add people and change their roles | ✓ | ✓ | | |
| Create and delete teams | ✓ | | | |

Only the owner can delete a workspace. The full rules are in [Access](src/main/java/com/collabKanban/Kanban/Access/README.md).

## Run it on your computer

You need Java 21, Maven, Node.js and PostgreSQL with an empty database named `KanbanProject`.

**1. Backend**, from the top folder:

```bash
export username=postgres pass=your_db_password
export googleclient=your_google_client_id googlepass=your_google_client_secret
mvn spring-boot:run
```

It starts on http://localhost:8080 and creates its tables. Without real Google credentials, put any text in those two: email sign-in still works.

**2. Frontend**, in a second terminal:

```bash
cd frontend
npm install
npm run dev
```

Open http://localhost:5173.

### Settings

| Backend variable | Needed | What it is |
|---|:---:|---|
| `username`, `pass` | ✓ | Database sign-in |
| `googleclient`, `googlepass` | ✓ | Google OAuth client |
| `dburl` | in production | JDBC address of the database |
| `jwtsecret` | in production | Base64 key of at least 32 bytes. Without it, everyone is signed out at each restart. |
| `frontendurl` | in production | The one address allowed to call the backend |
| `PORT` | | Defaults to 8080 |

The frontend reads `VITE_API_URL` when it is built. On Vercel it is set in `frontend/vercel.json`.

### Tests

```bash
mvn test                      # backend; needs PostgreSQL running
cd frontend && npm test       # frontend
```

## Read more

- [Sign-in and tokens](src/main/java/com/collabKanban/Kanban/authentication/README.md)
- [Live updates](src/main/java/com/collabKanban/Kanban/Websockets/README.md)
- [Invites and join requests](src/main/java/com/collabKanban/Kanban/Invite/README.md)
- [Frontend](frontend/README.md) and its [API layer](frontend/src/api/README.md)
