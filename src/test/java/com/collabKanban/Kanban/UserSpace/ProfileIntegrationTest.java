package com.collabKanban.Kanban.UserSpace;

import com.collabKanban.Kanban.authentication.JwtService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.JdbcTemplate;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.awt.Color;
import java.io.ByteArrayOutputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** The profile endpoints over real HTTP against Postgres, security chain and multipart limits included. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
class ProfileIntegrationTest {

    @LocalServerPort
    int port;

    @Autowired UserRepo userRepo;
    @Autowired JwtService jwtService;
    @Autowired JdbcTemplate jdbc;

    private final HttpClient http = HttpClient.newHttpClient();
    private final JsonMapper mapper = JsonMapper.builder().build();
    private final List<Long> created = new ArrayList<>();

    @AfterEach
    void cleanup() {
        for (Long id : created) {
            userRepo.findById(id).ifPresent(userRepo::delete);
        }
    }

    private Users newUser(String name) {
        Users user = new Users();
        user.setName(name);
        user.setEmail(name + "-" + UUID.randomUUID() + "@example.com");
        user.setPassword("x");
        user = userRepo.save(user);
        created.add(user.getUserId());
        return user;
    }

    private HttpRequest.Builder request(String path, Users caller) {
        HttpRequest.Builder builder = HttpRequest.newBuilder(URI.create("http://localhost:" + port + path));
        if (caller != null) {
            builder.header("Authorization", "Bearer " + jwtService.generateToken(caller.getEmail()));
        }
        return builder;
    }

    private HttpResponse<String> send(String method, String path, Users caller, String json) throws Exception {
        HttpRequest.Builder builder = request(path, caller).method(method, json == null
                ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(json));
        if (json != null) {
            builder.header("Content-Type", "application/json");
        }
        return http.send(builder.build(), HttpResponse.BodyHandlers.ofString());
    }

    private HttpResponse<String> upload(Users caller, String partName, byte[] content) throws Exception {
        String boundary = "----test" + UUID.randomUUID();
        ByteArrayOutputStream body = new ByteArrayOutputStream();
        // A lying file name and type: only the content counts.
        body.writeBytes(("--" + boundary + "\r\nContent-Disposition: form-data; name=\"" + partName
                + "\"; filename=\"../../evil.svg\"\r\nContent-Type: image/svg+xml\r\n\r\n")
                .getBytes(StandardCharsets.UTF_8));
        body.writeBytes(content);
        body.writeBytes(("\r\n--" + boundary + "--\r\n").getBytes(StandardCharsets.UTF_8));
        HttpRequest request = request("/user/me/avatar", caller)
                .header("Content-Type", "multipart/form-data; boundary=" + boundary)
                .PUT(HttpRequest.BodyPublishers.ofByteArray(body.toByteArray()))
                .build();
        return http.send(request, HttpResponse.BodyHandlers.ofString());
    }

    private HttpResponse<byte[]> fetch(String path) throws Exception {
        return http.send(request(path, null).header("Origin", "http://localhost:5173").build(),
                HttpResponse.BodyHandlers.ofByteArray());
    }

    private JsonNode json(HttpResponse<String> response) {
        return mapper.readTree(response.body());
    }

    private int pictures(Users user) {
        return jdbc.queryForObject("SELECT count(*) FROM ctx_test.user_avatars WHERE user_id = ?",
                Integer.class, user.getUserId());
    }

    @Test
    void readsOnlyTheCallersProfile() throws Exception {
        newUser("other");
        Users ann = newUser("ann");

        HttpResponse<String> response = send("GET", "/user/me", ann, null);

        assertThat(response.statusCode()).isEqualTo(200);
        JsonNode body = json(response);
        assertThat(body.get("userId").asLong()).isEqualTo(ann.getUserId());
        assertThat(body.get("name").asText()).isEqualTo("ann");
        assertThat(body.get("email").asText()).isEqualTo(ann.getEmail());
        assertThat(body.get("avatarPath").isNull()).isTrue();
        assertThat(body.size()).isEqualTo(4);
    }

    @Test
    void renamingIgnoresEmailAndIdsInTheBody() throws Exception {
        Users other = newUser("other");
        Users ann = newUser("ann");

        HttpResponse<String> response = send("PATCH", "/user/me", ann, "{\"name\":\"  Ann Lee \",\"userId\":"
                + other.getUserId() + ",\"id\":" + other.getUserId() + ",\"email\":\"" + other.getEmail()
                + "\",\"password\":\"p\",\"avatarPath\":\"/avatars/x\"}");

        assertThat(response.statusCode()).isEqualTo(200);
        assertThat(json(response).get("name").asText()).isEqualTo("Ann Lee");
        Users stored = userRepo.findById(ann.getUserId()).orElseThrow();
        assertThat(stored.getName()).isEqualTo("Ann Lee");
        assertThat(stored.getEmail()).isEqualTo(ann.getEmail());
        assertThat(stored.getPassword()).isEqualTo("x");
        assertThat(stored.getAvatarToken()).isNull();
        assertThat(userRepo.findById(other.getUserId()).orElseThrow().getName()).isEqualTo("other");
    }

    @Test
    void aBadNameIs400WithAMessage() throws Exception {
        Users ann = newUser("ann");

        for (String body : new String[]{"{\"name\":\"   \"}", "{}", "{\"name\":null}"}) {
            HttpResponse<String> response = send("PATCH", "/user/me", ann, body);
            assertThat(response.statusCode()).as(body).isEqualTo(400);
            assertThat(json(response).get("message").asText()).isEqualTo("Enter your name");
        }
        HttpResponse<String> bidi = send("PATCH", "/user/me", ann, "{\"name\":\"a\\u202Eb\"}");
        assertThat(bidi.statusCode()).isEqualTo(400);
        assertThat(userRepo.findById(ann.getUserId()).orElseThrow().getName()).isEqualTo("ann");
    }

    @Test
    void uploadThenFetchWithoutASignIn() throws Exception {
        Users ann = newUser("ann");

        HttpResponse<String> response = upload(ann, "file", TestImages.png(400, 300, Color.RED));

        assertThat(response.statusCode()).isEqualTo(200);
        String path = json(response).get("avatarPath").asText();
        assertThat(path).matches("/avatars/[0-9a-f-]{36}");
        assertThat(json(send("GET", "/user/me", ann, null)).get("avatarPath").asText()).isEqualTo(path);

        HttpResponse<byte[]> picture = fetch(path);
        assertThat(picture.statusCode()).isEqualTo(200);
        assertThat(picture.headers().firstValue("Content-Type")).hasValue("image/jpeg");
        assertThat(picture.headers().allValues("Cache-Control")).containsExactly("max-age=31536000, public, immutable");
        assertThat(picture.headers().firstValue("X-Content-Type-Options")).hasValue("nosniff");
        assertThat(picture.headers().firstValue("Cross-Origin-Resource-Policy")).isEmpty();
        assertThat(TestImages.decode(picture.body()).getWidth()).isEqualTo(256);
    }

    @Test
    void replacingAndRemovingRetireTheOldUrl() throws Exception {
        Users ann = newUser("ann");
        String first = json(upload(ann, "file", TestImages.png(50, 50, Color.RED))).get("avatarPath").asText();

        String second = json(upload(ann, "file", TestImages.png(50, 50, Color.BLUE))).get("avatarPath").asText();

        assertThat(second).isNotEqualTo(first);
        assertThat(fetch(first).statusCode()).isEqualTo(404);
        assertThat(fetch(second).statusCode()).isEqualTo(200);
        assertThat(pictures(ann)).isEqualTo(1);

        for (int i = 0; i < 2; i++) { // removing when there is none is fine
            HttpResponse<String> removed = send("DELETE", "/user/me/avatar", ann, null);
            assertThat(removed.statusCode()).isEqualTo(200);
            assertThat(json(removed).get("avatarPath").isNull()).isTrue();
        }
        assertThat(fetch(second).statusCode()).isEqualTo(404);
        assertThat(pictures(ann)).isZero();
    }

    @Test
    void renamingKeepsThePicture() throws Exception {
        Users ann = newUser("ann");
        String path = json(upload(ann, "file", TestImages.png(50, 50, Color.RED))).get("avatarPath").asText();

        assertThat(json(send("PATCH", "/user/me", ann, "{\"name\":\"Ann\"}")).get("avatarPath").asText())
                .isEqualTo(path);
    }

    @Test
    void deletingTheAccountRemovesThePicture() throws Exception {
        Users ann = newUser("ann");
        String path = json(upload(ann, "file", TestImages.png(50, 50, Color.RED))).get("avatarPath").asText();

        assertThat(send("DELETE", "/user/delete/" + ann.getUserId(), ann, null).statusCode()).isEqualTo(200);

        assertThat(pictures(ann)).isZero();
        assertThat(fetch(path).statusCode()).isEqualTo(404);
    }

    @Test
    void unknownAndMalformedTokensAre404() throws Exception {
        for (String token : new String[]{UUID.randomUUID().toString(), "nope", "123", "a-b-c-d-e-f"}) {
            assertThat(fetch("/avatars/" + token).statusCode()).as(token).isEqualTo(404);
        }
    }

    @Test
    void everythingElseNeedsASignIn() throws Exception {
        assertThat(send("GET", "/user/me", null, null).statusCode()).isEqualTo(401);
        assertThat(send("PATCH", "/user/me", null, "{\"name\":\"x\"}").statusCode()).isEqualTo(401);
        assertThat(send("DELETE", "/user/me/avatar", null, null).statusCode()).isEqualTo(401);
        assertThat(upload(null, "file", TestImages.png(5, 5, Color.RED)).statusCode()).isEqualTo(401);
        // Only GET is public under /avatars.
        assertThat(send("DELETE", "/avatars/" + UUID.randomUUID(), null, null).statusCode()).isEqualTo(401);
    }

    @Test
    void unusableUploadsAre400() throws Exception {
        Users ann = newUser("ann");

        HttpResponse<String> junk = upload(ann, "file", "<svg/>".getBytes(StandardCharsets.UTF_8));
        assertThat(junk.statusCode()).isEqualTo(400);
        assertThat(json(junk).get("message").asText()).isEqualTo(AvatarImages.NOT_AN_IMAGE);
        assertThat(upload(ann, "picture", TestImages.png(5, 5, Color.RED)).statusCode()).isEqualTo(400);
        assertThat(upload(ann, "file", new byte[0]).statusCode()).isEqualTo(400);
        assertThat(send("PUT", "/user/me/avatar", ann, "{}").statusCode()).isEqualTo(400);
        assertThat(pictures(ann)).isZero();
    }

    // Just over the file limit, over the request limit, and well over Tomcat's default 2 MB swallow size: each
    // must arrive as a readable 413, not a reset connection.
    @Test
    void oversizedUploadsGetA413InTheUsualErrorShape() throws Exception {
        Users ann = newUser("ann");

        for (int size : new int[]{2 * 1024 * 1024 + 1, 3 * 1024 * 1024, 8 * 1024 * 1024}) {
            HttpResponse<String> response = upload(ann, "file", new byte[size]);
            assertThat(response.statusCode()).as("%d bytes", size).isEqualTo(413);
            JsonNode body = json(response);
            assertThat(body.get("status").asInt()).isEqualTo(413);
            assertThat(body.get("message").asText()).isEqualTo("That picture is too large. The limit is 2 MB.");
            assertThat(body.has("timestamp") && body.has("error") && body.has("path")).isTrue();
        }
    }

    @Test
    void uploadsAreRateLimitedPerPerson() throws Exception {
        Users ann = newUser("ann");
        for (int i = 0; i < AvatarRateLimiter.UPLOADS_PER_USER; i++) {
            upload(ann, "file", new byte[]{1});
        }

        HttpResponse<String> response = upload(ann, "file", TestImages.png(5, 5, Color.RED));

        assertThat(response.statusCode()).isEqualTo(429);
        assertThat(json(response).get("message").asText()).isEqualTo(AvatarRateLimiter.TOO_MANY);
        assertThat(upload(newUser("bob"), "file", TestImages.png(5, 5, Color.RED)).statusCode()).isEqualTo(200);
    }
}
