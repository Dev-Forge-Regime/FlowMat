package org.myweb.flowmat;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Pattern;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.myweb.flowmat.global.security.JwtProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.boot.webmvc.test.autoconfigure.MockMvcPrint;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.AbstractMockHttpServletRequestBuilder;

/**
 * P-7: a member of another project (another factory) cannot reach an attachment by guessing or swapping
 * IDs or paths, and hostile original file names never place bytes outside the configured storage root.
 *
 * <p>Storage layout under {@code app.storage.upload-dir}: {@code instructions/<instructionId>/<server UUID>.<ext>}.
 * The original file name is kept only as metadata. Every endpoint resolves the instruction first, checks
 * project access, then accepts the attachment only if its row belongs to that instruction.
 *
 * <p>Already covered elsewhere and not repeated here: a non-member or removed member gets 403 and an ID
 * used through another instruction of the same project gets 404/409
 * ({@link InstructionAttachmentAccessRegressionIntegrationTest}, {@link InstructionAttachmentIntegrationTest});
 * control characters, traversal in the directory argument and in storage keys
 * ({@code UploadSecurityRegressionTest}, {@code LocalStorageServiceTest}); links inside the storage root
 * ({@code AttachmentStorageLinkEscapeTest}).
 */
@AutoConfigureMockMvc(print = MockMvcPrint.NONE)
class InstructionAttachmentPathIsolationIntegrationTest extends IntegrationTestSupport {
    /** A parent this test owns, so a file written beside the storage root would be visible. */
    private static final Path SENTINEL = sentinel();
    private static final Path ROOT = SENTINEL.resolve("storage");
    private static final Pattern STORED_NAME = Pattern.compile("[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\.txt");
    private static final byte[] VICTIM = "Factory A private guide".getBytes(StandardCharsets.UTF_8);
    private static final byte[] OTHER = "Factory B guide".getBytes(StandardCharsets.UTF_8);

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired JdbcTemplate jdbc;
    @Autowired JwtProvider jwt;

    @DynamicPropertySource
    static void storage(DynamicPropertyRegistry registry) {
        registry.add("app.storage.type", () -> "local");
        registry.add("app.storage.upload-dir", ROOT::toString);
        registry.add("app.storage.max-file-size-bytes", () -> 1024);
    }

    @ParameterizedTest
    @ValueSource(strings = {"owner", "editor", "viewer"})
    void aMemberOfAnotherProjectCannotReadDeleteOrReplaceAnAttachmentById(String role) throws Exception {
        String victimInstruction = draft(project());
        String id = UUID.randomUUID().toString();
        upload(DEMO_OWNER, victimInstruction, id, "Guide.txt", VICTIM).andExpect(status().isOk());
        String key = storageKey(id);

        String outsiderProject = project();
        String outsiderInstruction = draft(outsiderProject);
        String outsider = member(outsiderProject, role);
        long filesBefore = fileCount();

        // Through the victim's instruction: project access is refused before the attachment is looked up.
        call(outsider, get(base(victimInstruction))).andExpect(status().isForbidden());
        call(outsider, get(download(victimInstruction, id))).andExpect(status().isForbidden());
        call(outsider, delete(base(victimInstruction) + "/" + id)).andExpect(status().isForbidden());
        upload(outsider, victimInstruction, id, "Guide.txt", OTHER).andExpect(status().isForbidden());

        // Through an instruction the outsider can open: the row does not belong to it.
        call(outsider, get(download(outsiderInstruction, id))).andExpect(status().isNotFound());
        if ("viewer".equals(role)) {
            call(outsider, delete(base(outsiderInstruction) + "/" + id)).andExpect(status().isForbidden());
            upload(outsider, outsiderInstruction, id, "Guide.txt", OTHER).andExpect(status().isForbidden());
        } else {
            call(outsider, delete(base(outsiderInstruction) + "/" + id)).andExpect(status().isNotFound());
            // Reusing a taken ID is refused without storing bytes; the original row is untouched.
            upload(outsider, outsiderInstruction, id, "Guide.txt", OTHER).andExpect(status().isConflict());
        }
        assertTrue(data(call(outsider, get(base(outsiderInstruction)))).isEmpty());

        // Guessing from the disk name instead of the ID: the stored file name is not an attachment ID,
        // and anything that is not a canonical UUID is refused before storage is consulted.
        String storedName = Path.of(key).getFileName().toString();
        String storedUuid = storedName.substring(0, storedName.length() - ".txt".length());
        call(outsider, get(download(outsiderInstruction, storedName))).andExpect(status().isBadRequest());
        call(outsider, get(download(outsiderInstruction, id.toUpperCase(java.util.Locale.ROOT)))).andExpect(status().isBadRequest());
        call(outsider, get(download(outsiderInstruction, storedUuid))).andExpect(status().isNotFound());
        call(outsider, get(download(victimInstruction, storedUuid))).andExpect(status().isForbidden());

        assertEquals(filesBefore, fileCount());
        assertEquals(key, storageKey(id));
        assertEquals(victimInstruction, jdbc.queryForObject(
            "select instruction_id from instruction_attachment where attachment_id=?", String.class, id));
        assertEquals("N", jdbc.queryForObject(
            "select deleted_yn from instruction_attachment where attachment_id=?", String.class, id));
        assertArrayEquals(VICTIM, Files.readAllBytes(ROOT.resolve(key)));
        assertArrayEquals(VICTIM, bytes(call(DEMO_OWNER, get(download(victimInstruction, id)))));
    }

    @ParameterizedTest
    @ValueSource(strings = {
        "../../escape.txt", "..\\..\\escape.txt", "/tmp/escape.txt", "C:\\Windows\\escape.txt",
        "....//....//escape.txt", "storage/../../escape.txt", "%2e%2e%2fescape.txt"})
    void pathsInTheOriginalNameAreDroppedAndBytesStayUnderTheInstructionDirectory(String name) throws Exception {
        String instruction = draft(project());
        String id = UUID.randomUUID().toString();
        JsonNode uploaded = data(upload(DEMO_OWNER, instruction, id, name, VICTIM));
        String basename = name.replace('\\', '/').substring(name.replace('\\', '/').lastIndexOf('/') + 1);
        assertEquals(basename, uploaded.path("fileName").asText());
        assertFalse(uploaded.has("storageKey"));

        Path stored = ROOT.resolve(storageKey(id)).normalize();
        assertEquals(ROOT.resolve("instructions").resolve(instruction), stored.getParent());
        assertTrue(STORED_NAME.matcher(stored.getFileName().toString()).matches(), stored.toString());
        assertArrayEquals(VICTIM, Files.readAllBytes(stored));
        assertOnlyStorageRootBesideIt();
    }

    @Test
    void controlCharactersAndOverlongNamesAreRefusedWithoutWritingAFile() throws Exception {
        String instruction = draft(project());
        long filesBefore = fileCount();
        for (String name : List.of("../../nul\0escape.txt", "guide\0.txt", "a".repeat(252) + ".txt", "../" + "b".repeat(300) + ".txt")) {
            upload(DEMO_OWNER, instruction, UUID.randomUUID().toString(), name, VICTIM).andExpect(status().isBadRequest());
        }
        // A NUL only in the dropped directory part never reaches the stored metadata or the disk name.
        String nulInPath = UUID.randomUUID().toString();
        assertEquals("escape.txt", data(upload(DEMO_OWNER, instruction, nulInPath, "nul\0../../escape.txt", VICTIM)).path("fileName").asText());
        assertEquals(ROOT.resolve("instructions").resolve(instruction), ROOT.resolve(storageKey(nulInPath)).normalize().getParent());
        // 255 characters is the documented upper bound and is still accepted.
        upload(DEMO_OWNER, instruction, UUID.randomUUID().toString(), "c".repeat(251) + ".txt", VICTIM).andExpect(status().isOk());
        assertEquals(filesBefore + 2, fileCount());
        assertEquals(2, jdbc.queryForObject(
            "select count(*) from instruction_attachment where instruction_id=?", Integer.class, instruction));
        assertOnlyStorageRootBesideIt();
    }

    @Test
    void theSameFileNameInTwoProjectsKeepsTwoSeparateFiles() throws Exception {
        String projectA = project();
        String projectB = project();
        String a = draft(projectA);
        String b = draft(projectB);
        String factoryA = member(projectA, "editor");
        String factoryB = member(projectB, "editor");
        String idA = UUID.randomUUID().toString();
        String idB = UUID.randomUUID().toString();
        upload(factoryA, a, idA, "Guide.txt", VICTIM).andExpect(status().isOk());
        upload(factoryB, b, idB, "Guide.txt", OTHER).andExpect(status().isOk());

        String keyA = storageKey(idA);
        String keyB = storageKey(idB);
        assertNotEquals(keyA, keyB);
        assertNotEquals(Path.of(keyA).getParent(), Path.of(keyB).getParent());
        assertArrayEquals(VICTIM, Files.readAllBytes(ROOT.resolve(keyA)));
        assertArrayEquals(OTHER, Files.readAllBytes(ROOT.resolve(keyB)));
        assertArrayEquals(VICTIM, bytes(call(factoryA, get(download(a, idA)))));
        assertArrayEquals(OTHER, bytes(call(factoryB, get(download(b, idB)))));
        call(factoryB, get(download(a, idA))).andExpect(status().isForbidden());
        call(factoryA, get(download(b, idB))).andExpect(status().isForbidden());
    }

    private void assertOnlyStorageRootBesideIt() throws IOException {
        try (var siblings = Files.list(SENTINEL)) {
            assertEquals(List.of(ROOT), siblings.toList());
        }
        try (var paths = Files.walk(ROOT)) {
            for (Path file : paths.filter(Files::isRegularFile).toList()) {
                Path relative = ROOT.relativize(file);
                assertEquals(3, relative.getNameCount(), relative.toString());
                assertEquals("instructions", relative.getName(0).toString());
                assertTrue(STORED_NAME.matcher(relative.getFileName().toString()).matches(), relative.toString());
            }
        }
    }

    private String project() {
        String project = UUID.randomUUID().toString();
        jdbc.update("insert into project(project_id,project_name,owner_id,organization_id) "
            + "select ?,?,owner_id,organization_id from project where project_id=?", project, "P-7 isolation fixture", DEMO_PROJECT);
        return project;
    }

    /** A user who is an active member of {@code project} only. */
    private String member(String project, String role) {
        String id = "p7-" + UUID.randomUUID();
        jdbc.update("insert into users(user_id,user_name,user_email,user_pwd,user_birth,user_tel) "
            + "select ?,user_name,?,user_pwd,user_birth,user_tel from users where user_id=?", id, id + "@test.local", DEMO_OWNER);
        jdbc.update("insert into project_member(project_member_id,project_id,user_id,project_role,member_status) "
            + "values(?,?,?,?,'active')", UUID.randomUUID().toString(), project, id, role);
        return id;
    }

    private String draft(String project) throws Exception {
        String item = data(call(DEMO_OWNER, post("/items").contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(
            Map.of("projectId", project, "itemCode", "P7-" + UUID.randomUUID(), "itemName", "Guard", "unitId", "unit_ea")))))
            .path("itemId").asText();
        return data(call(DEMO_OWNER, post("/work-instructions").contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(
            Map.of("projectId", project, "itemId", item, "title", "Attachment isolation guard")))))
            .path("instructionId").asText();
    }

    private ResultActions upload(String actor, String instruction, String id, String filename, byte[] content) throws Exception {
        return call(actor, multipart(base(instruction) + "/" + id)
            .file(new MockMultipartFile("file", filename, MediaType.TEXT_PLAIN_VALUE, content))
            .with(request -> { request.setMethod("PUT"); return request; }));
    }

    private ResultActions call(String actor, AbstractMockHttpServletRequestBuilder<?> request) throws Exception {
        return mvc.perform(request.header(HttpHeaders.AUTHORIZATION, "Bearer " + jwt.generateAccessToken(actor)));
    }

    private JsonNode data(ResultActions result) throws Exception {
        return json.readTree(result.andExpect(status().isOk()).andReturn().getResponse().getContentAsString()).path("data");
    }

    private static byte[] bytes(ResultActions result) throws Exception {
        return result.andExpect(status().isOk()).andReturn().getResponse().getContentAsByteArray();
    }

    private String storageKey(String id) {
        return jdbc.queryForObject("select storage_key from instruction_attachment where attachment_id=?", String.class, id);
    }

    private long fileCount() throws IOException {
        try (var paths = Files.walk(SENTINEL)) {
            return paths.filter(Files::isRegularFile).count();
        }
    }

    private static String base(String instruction) { return "/work-instructions/" + instruction + "/attachments"; }
    private static String download(String instruction, String id) { return base(instruction) + "/" + id + "/download"; }

    private static Path sentinel() {
        try {
            Path parent = Files.createTempDirectory("flowmat-attachment-isolation-").toRealPath();
            Files.createDirectories(parent.resolve("storage"));
            return parent;
        } catch (IOException failure) {
            throw new IllegalStateException(failure);
        }
    }

    @AfterAll
    static void removeOwnTemporaryStorage() throws IOException {
        // SENTINEL was created by this test; validate every resolved path before deleting anything.
        List<Path> owned;
        try (var paths = Files.walk(SENTINEL)) {
            owned = paths.sorted(Comparator.reverseOrder()).toList();
        }
        for (Path path : owned) assertTrue(path.toAbsolutePath().normalize().startsWith(SENTINEL));
        for (Path path : owned) Files.deleteIfExists(path);
    }
}
