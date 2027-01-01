package org.myweb.flowmat;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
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
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.myweb.flowmat.global.security.JwtProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.boot.webmvc.test.autoconfigure.MockMvcPrint;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.AbstractMockHttpServletRequestBuilder;

/** A drawing's underlay files: what is taken, and who may put and see them. */
@AutoConfigureMockMvc(print = MockMvcPrint.NONE)
class DrawingImageIntegrationTest extends IntegrationTestSupport {
    private static final Path ROOT = root();
    private static final byte[] PNG = {(byte) 137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3};
    private static final byte[] JPEG = {(byte) 255, (byte) 216, (byte) 255, 1, 2, 3};
    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired org.springframework.jdbc.core.JdbcTemplate jdbc;
    @Autowired JwtProvider jwt;

    @DynamicPropertySource
    static void storage(DynamicPropertyRegistry registry) {
        registry.add("app.storage.type", () -> "local");
        registry.add("app.storage.upload-dir", ROOT::toString);
        registry.add("app.storage.max-file-size-bytes", () -> 1024);
    }

    @ParameterizedTest
    @CsvSource({"plan.png, image/png", "plan.jpg, image/jpeg"})
    void aPictureIsKeptAndReadAsItWasByEveryDrawingOfTheProject(String name, String type) throws Exception {
        String project = project();
        String source = workflow(project);
        String other = workflow(project);
        byte[] bytes = type.endsWith("png") ? PNG : JPEG;
        String id = UUID.randomUUID().toString();

        JsonNode stored = data(upload(DEMO_OWNER, source, id, name, type, bytes));
        assertEquals(id, stored.path("imageId").asText());
        assertEquals(bytes.length, stored.path("sizeBytes").asInt());
        assertFalse(stored.has("storageKey"));
        // Asked again after a lost answer: the same row, and no second file.
        long files = fileCount();
        data(upload(DEMO_OWNER, source, id, name, type, bytes));
        assertEquals(files, fileCount());

        var response = call(DEMO_OWNER, get(file(other, id))).andExpect(status().isOk()).andReturn().getResponse();
        assertArrayEquals(bytes, response.getContentAsByteArray());
        assertEquals(type, response.getContentType());
        assertEquals("nosniff", response.getHeader("X-Content-Type-Options"));
        assertEquals("private, no-store", response.getHeader(HttpHeaders.CACHE_CONTROL));
        assertEquals("attachment", response.getHeader(HttpHeaders.CONTENT_DISPOSITION).split(";")[0]);
    }

    @ParameterizedTest
    @CsvSource(delimiter = '|', value = {
        "plan.svg|image/svg+xml|<svg xmlns='http://www.w3.org/2000/svg'/>",
        "plan.pdf|application/pdf|%PDF-1.7",
        "plan.txt|text/plain|words",
        "plan.png|image/png|<svg xmlns='http://www.w3.org/2000/svg'/>",
        "plan.jpg|image/jpeg|%PDF-1.7",
        "plan.png|image/jpeg|words",
    })
    void onlyPngAndJpegByTheirContentAreTaken(String name, String type, String content) throws Exception {
        String workflow = workflow(project());
        long files = fileCount();
        upload(DEMO_OWNER, workflow, UUID.randomUUID().toString(), name, type,
            content.getBytes(StandardCharsets.UTF_8)).andExpect(status().isBadRequest());
        assertEquals(files, fileCount());
        assertEquals(0, count(workflow));
    }

    @Test
    void aFileOverTheLimitAndAnIdThatIsNoUuidAreRefused() throws Exception {
        String workflow = workflow(project());
        byte[] large = new byte[1025];
        System.arraycopy(PNG, 0, large, 0, PNG.length);
        upload(DEMO_OWNER, workflow, UUID.randomUUID().toString(), "plan.png", "image/png", large)
            .andExpect(status().isBadRequest());
        upload(DEMO_OWNER, workflow, "plan-1", "plan.png", "image/png", PNG).andExpect(status().isBadRequest());
        call(DEMO_OWNER, get(file(workflow, "plan-1"))).andExpect(status().isBadRequest());
        assertEquals(0, count(workflow));
    }

    @Test
    void aViewerMaySeeAFileAndNotPutOne() throws Exception {
        String project = project();
        String workflow = workflow(project);
        String viewer = member(project, "viewer");
        String editor = member(project, "editor");
        String id = UUID.randomUUID().toString();
        upload(editor, workflow, id, "plan.png", "image/png", PNG).andExpect(status().isOk());
        long files = fileCount();

        call(viewer, get(file(workflow, id))).andExpect(status().isOk());
        upload(viewer, workflow, UUID.randomUUID().toString(), "plan.png", "image/png", PNG)
            .andExpect(status().isForbidden());
        jdbc.update("update project_member set member_status='removed' where project_id=? and user_id=?", project, viewer);
        call(viewer, get(file(workflow, id))).andExpect(status().isForbidden());
        assertEquals(files, fileCount());
        assertEquals(1, count(workflow));
    }

    @Test
    void anotherProjectsFileIsNotFoundThroughOnesOwnDrawing() throws Exception {
        String theirs = project();
        String theirWorkflow = workflow(theirs);
        String id = UUID.randomUUID().toString();
        upload(DEMO_OWNER, theirWorkflow, id, "plan.png", "image/png", PNG).andExpect(status().isOk());
        String mine = project();
        String myWorkflow = workflow(mine);
        String outsider = member(mine, "editor");
        long files = fileCount();

        call(outsider, get(file(myWorkflow, id))).andExpect(status().isNotFound());
        call(outsider, get(file(theirWorkflow, id))).andExpect(status().isForbidden());
        upload(outsider, myWorkflow, id, "plan.png", "image/png", PNG).andExpect(status().isConflict());
        upload(outsider, theirWorkflow, UUID.randomUUID().toString(), "plan.png", "image/png", PNG)
            .andExpect(status().isForbidden());
        // One who may see both still reaches it only through its own project.
        call(DEMO_OWNER, get(file(myWorkflow, id))).andExpect(status().isNotFound());
        assertEquals(files, fileCount());
        assertEquals(0, count(myWorkflow));
    }

    @Test
    void theFileStaysWhenItsDrawingIsDeletedAndThatDrawingOpensNothing() throws Exception {
        String project = project();
        String workflow = workflow(project);
        String other = workflow(project);
        String id = UUID.randomUUID().toString();
        upload(DEMO_OWNER, workflow, id, "plan.png", "image/png", PNG).andExpect(status().isOk());
        call(DEMO_OWNER, delete("/workflows/" + workflow)).andExpect(status().isOk());

        call(DEMO_OWNER, get(file(workflow, id))).andExpect(status().isNotFound());
        call(DEMO_OWNER, get(file(other, id))).andExpect(status().isOk());
    }

    private String project() {
        String project = UUID.randomUUID().toString();
        jdbc.update("insert into project(project_id,project_name,owner_id,organization_id) "
            + "select ?,?,owner_id,organization_id from project where project_id=?", project, "Underlay fixture", DEMO_PROJECT);
        return project;
    }

    private String member(String project, String role) {
        String id = UUID.randomUUID().toString();
        jdbc.update("insert into users(user_id,user_name,user_email,user_pwd,user_birth,user_tel) "
            + "select ?,user_name,?,user_pwd,user_birth,user_tel from users where user_id=?", id, id + "@test.local", DEMO_OWNER);
        jdbc.update("insert into project_member(project_member_id,project_id,user_id,project_role,member_status) "
            + "values(?,?,?,?,'active')", UUID.randomUUID().toString(), project, id, role);
        return id;
    }

    private String workflow(String project) throws Exception {
        return data(call(DEMO_OWNER, post("/workflows").contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(
            Map.of("projectId", project, "workflowName", "Underlay " + UUID.randomUUID())))))
            .path("workflowId").asText();
    }

    private ResultActions upload(String actor, String workflow, String id, String name, String type, byte[] bytes)
        throws Exception {
        return call(actor, multipart(file(workflow, id)).file(new MockMultipartFile("file", name, type, bytes))
            .with(request -> {
                request.setMethod("PUT");
                return request;
            }));
    }

    private ResultActions call(String actor, AbstractMockHttpServletRequestBuilder<?> request) throws Exception {
        return mvc.perform(request.header(HttpHeaders.AUTHORIZATION, "Bearer " + jwt.generateAccessToken(actor)));
    }

    private JsonNode data(ResultActions result) throws Exception {
        return json.readTree(result.andExpect(status().isOk()).andReturn().getResponse().getContentAsString()).path("data");
    }

    private int count(String workflow) {
        return jdbc.queryForObject("select count(*) from drawing_image where workflow_id=?", Integer.class, workflow);
    }

    private long fileCount() throws IOException {
        try (var paths = Files.walk(ROOT)) {
            return paths.filter(Files::isRegularFile).count();
        }
    }

    private static String file(String workflow, String id) {
        return "/workflows/" + workflow + "/drawing-images/" + id;
    }

    private static Path root() {
        try {
            return Files.createTempDirectory("flowmat-underlay-").toAbsolutePath().normalize();
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
    }
}
