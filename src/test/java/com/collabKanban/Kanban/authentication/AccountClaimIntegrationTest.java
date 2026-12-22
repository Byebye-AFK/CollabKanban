package com.collabKanban.Kanban.authentication;

import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.collabKanban.Kanban.Boards.BoardService;
import com.collabKanban.Kanban.DTO.CreateBoardReq;
import com.collabKanban.Kanban.DTO.CreateTeamReq;
import com.collabKanban.Kanban.DTO.CreateWorkspaceReq;
import com.collabKanban.Kanban.Team.TeamService;
import com.collabKanban.Kanban.UserSpace.UserRepo;
import com.collabKanban.Kanban.UserSpace.Users;
import com.collabKanban.Kanban.WorkSpace.WorkspaceService;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.security.Keys;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.RepeatedTest;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.messaging.converter.StringMessageConverter;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.messaging.simp.stomp.StompFrameHandler;
import org.springframework.messaging.simp.stomp.StompHeaders;
import org.springframework.messaging.simp.stomp.StompSession;
import org.springframework.messaging.simp.stomp.StompSessionHandlerAdapter;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.authentication.TestingAuthenticationToken;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.core.user.DefaultOAuth2User;
import org.springframework.web.socket.WebSocketHttpHeaders;
import org.springframework.web.socket.client.standard.StandardWebSocketClient;
import org.springframework.web.socket.messaging.WebSocketStompClient;

import java.lang.reflect.Type;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.ArrayList;
import java.util.Base64;
import java.util.Date;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.Callable;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Account pre-hijacking: someone signs up with another person's email and waits for that person to sign in with
 * Google. Real HTTP and Postgres; only Google's side of the sign-in is replaced, by calling the success handler.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = "jwt.secret=" + AccountClaimIntegrationTest.SECRET)
class AccountClaimIntegrationTest {

    static final String SECRET = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=";
    private static final String PASSWORD = "attacker-pass";

    @LocalServerPort int port;
    @Autowired OauthService oauth;
    @Autowired UserRepo userRepo;
    @Autowired WorkspaceService workspaceService;
    @Autowired TeamService teamService;
    @Autowired BoardService boardService;
    @Autowired SimpMessagingTemplate broker;

    private final HttpClient http = HttpClient.newHttpClient();
    private final String email = "victim-" + UUID.randomUUID() + "@example.com";

    @AfterEach
    void clearContext() {
        SecurityContextHolder.clearContext();
    }

    // ── helpers ──────────────────────────────────────────────────
    private HttpResponse<String> call(String method, String path, String token, String json) throws Exception {
        HttpRequest.Builder request = HttpRequest.newBuilder(URI.create("http://localhost:" + port + path))
                .header("Content-Type", "application/json")
                .method(method, json == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(json));
        if (token != null) {
            request.header("Authorization", "Bearer " + token);
        }
        return http.send(request.build(), HttpResponse.BodyHandlers.ofString());
    }

    private HttpResponse<String> signup() throws Exception {
        return call("POST", "/user/add", null,
                "{\"name\":\"Mallory\",\"email\":\"" + email + "\",\"password\":\"" + PASSWORD + "\"}");
    }

    private HttpResponse<String> login() throws Exception {
        return call("POST", "/user/login", null, "{\"email\":\"" + email + "\",\"password\":\"" + PASSWORD + "\"}");
    }

    private static String withoutTime(String errorBody) {
        return errorBody.replaceAll("\"timestamp\":\"[^\"]*\"", "");
    }

    private int statusWith(String token) throws Exception {
        return call("GET", "/workspace/mine", token, null).statusCode();
    }

    private String googleSignIn() throws Exception {
        var principal = new DefaultOAuth2User(List.of(),
                Map.of("sub", "1", "email", email, "name", "Victim", "email_verified", true), "sub");
        MockHttpServletResponse response = new MockHttpServletResponse();
        oauth.onAuthenticationSuccess(new MockHttpServletRequest(), response, new TestingAuthenticationToken(principal, null));
        assertThat(response.getRedirectedUrl()).contains("#token=");
        return response.getRedirectedUrl().substring(response.getRedirectedUrl().indexOf("#token=") + 7);
    }

    private static List<Object> together(List<Callable<Object>> actions) throws Exception {
        CyclicBarrier go = new CyclicBarrier(actions.size());
        ExecutorService pool = Executors.newFixedThreadPool(actions.size());
        try {
            List<Future<Object>> futures = new ArrayList<>();
            for (Callable<Object> action : actions) {
                futures.add(pool.submit(() -> {
                    go.await(10, TimeUnit.SECONDS);
                    return action.call();
                }));
            }
            List<Object> out = new ArrayList<>();
            for (Future<Object> f : futures) {
                out.add(f.get(30, TimeUnit.SECONDS));
            }
            return out;
        } finally {
            pool.shutdownNow();
        }
    }

    // ── the attack ───────────────────────────────────────────────
    @Test
    void googleSignInLocksOutWhoeverRegisteredTheEmailFirst() throws Exception {
        assertThat(signup().statusCode()).isEqualTo(200);
        String attackerToken = login().body();
        assertThat(statusWith(attackerToken)).isEqualTo(200);
        HttpResponse<String> wrongPassword = call("POST", "/user/login", null,
                "{\"email\":\"" + email + "\",\"password\":\"not-it\"}");

        Logger root = (Logger) LoggerFactory.getLogger(org.slf4j.Logger.ROOT_LOGGER_NAME);
        ListAppender<ILoggingEvent> logs = new ListAppender<>();
        logs.start();
        root.addAppender(logs);
        String victimToken;
        try {
            victimToken = googleSignIn();
        } finally {
            root.detachAppender(logs);
        }

        assertThat(statusWith(attackerToken)).isEqualTo(401);
        // The same answer as for any wrong password: nothing says the account was claimed.
        HttpResponse<String> passwordLogin = login();
        assertThat(passwordLogin.statusCode()).isEqualTo(401);
        assertThat(withoutTime(passwordLogin.body())).isEqualTo(withoutTime(wrongPassword.body()));
        assertThat(signup().statusCode()).isEqualTo(409);

        assertThat(statusWith(victimToken)).isEqualTo(200);
        Users account = userRepo.findByemail(email);
        assertThat(account.getPassword()).isNull();
        assertThat(account.isEmailVerified()).isTrue();

        List<String> lines = logs.list.stream().map(ILoggingEvent::getFormattedMessage).toList();
        assertThat(lines).containsOnlyOnce("account_claimed user=" + account.getUserId());
        assertThat(lines).noneMatch(line -> line.contains(email));

        // The next Google sign-in is an ordinary one: earlier sessions of the victim go on.
        String second = googleSignIn();
        assertThat(statusWith(victimToken)).isEqualTo(200);
        assertThat(statusWith(second)).isEqualTo(200);
    }

    @Test
    void aTokenOfADeletedAccountDoesNotOpenTheOneTheVictimMakesLater() throws Exception {
        signup();
        String attackerToken = login().body();
        Long id = userRepo.findByemail(email).getUserId();
        assertThat(call("DELETE", "/user/delete/" + id, attackerToken, null).statusCode()).isEqualTo(200);

        String victimToken = googleSignIn();

        assertThat(statusWith(attackerToken)).isEqualTo(401);
        assertThat(statusWith(victimToken)).isEqualTo(200);
    }

    // ── nobody else is affected ──────────────────────────────────
    @Test
    void aTokenFromBeforeTheReleaseWorksUntilTheAccountIsClaimed() throws Exception {
        Users existing = new Users();
        existing.setName("Old");
        existing.setEmail(email);
        existing.setPassword("x");
        existing.setTokenVersion(0);   // as V4 leaves existing rows
        userRepo.save(existing);
        String legacy = Jwts.builder().subject(email)
                .expiration(new Date(System.currentTimeMillis() + 60_000))
                .signWith(Keys.hmacShaKeyFor(Base64.getDecoder().decode(SECRET)))
                .compact();
        assertThat(statusWith(legacy)).isEqualTo(200);

        String token = googleSignIn();

        assertThat(statusWith(legacy)).isEqualTo(401);
        assertThat(statusWith(token)).isEqualTo(200);
    }

    @Test
    void aVerifiedAccountIsUntouched() throws Exception {
        Users existing = new Users();
        existing.setName("Original");
        existing.setEmail(email);
        existing.setPassword("hash");
        existing.setEmailVerified(true);
        existing.setTokenVersion(6);
        userRepo.save(existing);

        googleSignIn();

        Users after = userRepo.findByemail(email);
        assertThat(after.getName()).isEqualTo("Original");
        assertThat(after.getPassword()).isEqualTo("hash");
        assertThat(after.getTokenVersion()).isEqualTo(6);
    }

    // ── races ────────────────────────────────────────────────────
    @RepeatedTest(5)
    void twoGoogleSignInsClaimingAtOnceBothGetAWorkingToken() throws Exception {
        signup();
        int before = userRepo.findByemail(email).getTokenVersion();

        List<Object> tokens = together(List.of(this::googleSignIn, this::googleSignIn));

        assertThat(userRepo.findByemail(email).getTokenVersion()).isEqualTo(before + 1);
        for (Object token : tokens) {
            assertThat(statusWith((String) token)).isEqualTo(200);
        }
    }

    @RepeatedTest(5)
    void twoFirstGoogleSignInsAtOnceBothGetAWorkingToken() throws Exception {
        for (Object token : together(List.of(this::googleSignIn, this::googleSignIn))) {
            assertThat(statusWith((String) token)).isEqualTo(200);
        }
    }

    @RepeatedTest(5)
    void aSignupRacingAGoogleSignInNeverKeepsPasswordAccess() throws Exception {
        List<Object> results = together(List.of(() -> signup().statusCode(), this::googleSignIn));

        assertThat((Integer) results.get(0)).isIn(200, 409);
        assertThat(statusWith((String) results.get(1))).isEqualTo(200);
        assertThat(login().statusCode()).isEqualTo(401);
    }

    // ── open sockets ─────────────────────────────────────────────
    @Test
    void aSocketTheAttackerAlreadyHasOpenGoesSilent() throws Exception {
        signup();
        String attackerToken = login().body();
        Users account = userRepo.findByemail(email);
        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken(new DetailsOfUser(account), null, List.of()));
        CreateWorkspaceReq w = new CreateWorkspaceReq();
        w.setName("Claimed " + UUID.randomUUID());
        Long wsId = workspaceService.createWorkspace(w).getWorkSpaceId();
        CreateTeamReq t = new CreateTeamReq();
        t.setTeamName("Core");
        t.setWorkSpaceId(wsId);
        Long teamId = teamService.createTeam(t).getTeamId();
        CreateBoardReq b = new CreateBoardReq();
        b.setName("Board");
        b.setWorkspaceId(wsId);
        b.setTeamId(teamId);
        String topic = "/topic/board/" + boardService.createBoard(b).getBoardId();

        WebSocketStompClient client = new WebSocketStompClient(new StandardWebSocketClient());
        client.setMessageConverter(new StringMessageConverter());
        client.start();
        try {
            BlockingQueue<String> attackerFrames = new LinkedBlockingQueue<>();
            subscribe(client, attackerToken, topic, attackerFrames);
            assertThat(attackerFrames.poll(10, TimeUnit.SECONDS)).isEqualTo("ping");

            String victimToken = googleSignIn();

            BlockingQueue<String> victimFrames = new LinkedBlockingQueue<>();
            attackerFrames.clear();
            subscribe(client, victimToken, topic, victimFrames);
            assertThat(victimFrames.poll(10, TimeUnit.SECONDS)).isEqualTo("ping");
            // Every ping the victim got went to both subscriptions; give a wrongly sent one time to arrive.
            assertThat(attackerFrames.poll(500, TimeUnit.MILLISECONDS)).isNull();
        } finally {
            client.stop();
            workspaceService.deleteWorkspace(wsId);
        }
    }

    /** Connects, subscribes and sends pings to the topic until this subscriber has one (SUBSCRIBE is asynchronous). */
    private void subscribe(WebSocketStompClient client, String token, String topic, BlockingQueue<String> frames)
            throws Exception {
        StompHeaders connect = new StompHeaders();
        connect.add("Authorization", "Bearer " + token);
        StompSession session = client.connectAsync("ws://localhost:" + port + "/ws", new WebSocketHttpHeaders(),
                connect, new StompSessionHandlerAdapter() { }).get(10, TimeUnit.SECONDS);
        session.subscribe(topic, new StompFrameHandler() {
            @Override
            public Type getPayloadType(StompHeaders headers) {
                return String.class;
            }

            @Override
            public void handleFrame(StompHeaders headers, Object payload) {
                frames.add((String) payload);
            }
        });
        for (int i = 0; i < 100 && frames.isEmpty(); i++) {
            broker.send(topic, org.springframework.messaging.support.MessageBuilder.withPayload("ping".getBytes()).build());
            Thread.sleep(50);
        }
    }
}
