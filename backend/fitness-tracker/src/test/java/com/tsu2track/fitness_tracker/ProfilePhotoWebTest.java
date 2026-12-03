package com.tsu2track.fitness_tracker;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Random;
import java.util.concurrent.Semaphore;

import javax.imageio.ImageIO;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.util.AopTestUtils;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.transaction.annotation.Transactional;

import com.jayway.jsonpath.JsonPath;
import com.tsu2track.fitness_tracker.service.ProfilePhotoService;

/* GET / PUT / DELETE /profile/photo (ProfilePhotoService): an upload is
   kept as the server's own 256 × 256 JPEG, re-encoded (nothing of the
   original's data kept); a version ETag for the app's check; 400 for what
   isn't a JPEG or PNG or is over 2048 a side; 429 while every decode is
   taken; only the account's own. Full stack. */
@SpringBootTest
@AutoConfigureMockMvc
@Transactional
class ProfilePhotoWebTest {

    @Autowired MockMvc mvc;
    @Autowired ProfilePhotoService photos;

    private String a;
    private String b;

    @BeforeEach
    void accounts() throws Exception {
        a = signup("photo-a@example.com");
        b = signup("photo-b@example.com");
    }

    @Test
    void noPhotoIsA404() throws Exception {
        call(a, get("/profile/photo")).andExpect(status().isNotFound());
    }

    @Test
    void anUploadIsKeptAsA256SquareJpeg() throws Exception {
        String etag = upload(a, png(600, 400), MediaType.IMAGE_PNG)
            .andExpect(status().isNoContent())
            .andReturn().getResponse().getHeader("ETag");
        assertThat(etag).matches("\"\\d+\"");

        MvcResult got = call(a, get("/profile/photo"))
            .andExpect(status().isOk())
            .andExpect(header().string("Content-Type", "image/jpeg"))
            .andExpect(header().string("ETag", etag))
            .andReturn();
        assertThat(got.getResponse().getHeader("Cache-Control")).contains("no-cache").contains("private");
        BufferedImage image = ImageIO.read(new ByteArrayInputStream(got.getResponse().getContentAsByteArray()));
        assertThat(image.getWidth()).isEqualTo(256);
        assertThat(image.getHeight()).isEqualTo(256);
        // Centre-cropped: the 600 × 400 picture's middle square (red) fills
        // it, its blue sides cut off.
        Color corner = new Color(image.getRGB(4, 4));
        assertThat(corner.getRed()).isGreaterThan(200);
        assertThat(corner.getBlue()).isLessThan(60);
    }

    @Test
    void theSameVersionIsA304AndANewPhotoChangesIt() throws Exception {
        String first = upload(a, png(300, 300), MediaType.IMAGE_PNG).andReturn().getResponse().getHeader("ETag");
        call(a, get("/profile/photo").header("If-None-Match", first)).andExpect(status().isNotModified());
        String second = upload(a, jpeg(300, 300, null), MediaType.IMAGE_JPEG).andReturn().getResponse().getHeader("ETag");
        assertThat(second).isNotEqualTo(first);
        call(a, get("/profile/photo").header("If-None-Match", first)).andExpect(status().isOk());
    }

    @Test
    void nothingOfTheOriginalFileIsKept() throws Exception {
        upload(a, jpeg(300, 300, "GPS 51.5072 -0.1276 secret"), MediaType.IMAGE_JPEG).andExpect(status().isNoContent());
        byte[] kept = call(a, get("/profile/photo")).andReturn().getResponse().getContentAsByteArray();
        assertThat(new String(kept, StandardCharsets.ISO_8859_1)).doesNotContain("secret").doesNotContain("GPS");
    }

    @Test
    void whatIsntAPhotoIsRefused() throws Exception {
        upload(a, "not an image at all".getBytes(StandardCharsets.UTF_8), MediaType.IMAGE_JPEG)
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.errors[0].field").value("photo"));
        // A GIF, even when it says it's a PNG.
        ByteArrayOutputStream gif = new ByteArrayOutputStream();
        ImageIO.write(new BufferedImage(20, 20, BufferedImage.TYPE_INT_RGB), "gif", gif);
        upload(a, gif.toByteArray(), MediaType.IMAGE_PNG).andExpect(status().isBadRequest());
        // A picture too big to decode, in a tiny file.
        upload(a, png(5000, 4), MediaType.IMAGE_PNG).andExpect(status().isBadRequest());
        // Not an image type at all.
        upload(a, png(50, 50), MediaType.APPLICATION_JSON).andExpect(status().isUnsupportedMediaType());
        call(a, get("/profile/photo")).andExpect(status().isNotFound());
    }

    @Test
    void aPictureOver2048ASideIsRefused() throws Exception {
        byte[] big = png(2049, 2049);
        assertThat(big.length).isLessThan(64 * 1024);   // small file, big picture
        upload(a, big, MediaType.IMAGE_PNG)
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.errors[0].field").value("photo"));
        upload(a, png(300, 2049), MediaType.IMAGE_PNG).andExpect(status().isBadRequest());
        call(a, get("/profile/photo")).andExpect(status().isNotFound());
    }

    @Test
    void whatTheAppSendsAndABigPictureUnderTheCapAreKept() throws Exception {
        // The app's own: a 256 × 256 JPEG.
        upload(a, jpeg(256, 256, null), MediaType.IMAGE_JPEG).andExpect(status().isNoContent());
        // 2048 × 1536 is read with every 2nd pixel, and still comes out
        // centre-cropped at 256 × 256.
        upload(a, png(2048, 1536), MediaType.IMAGE_PNG).andExpect(status().isNoContent());
        byte[] kept = call(a, get("/profile/photo")).andReturn().getResponse().getContentAsByteArray();
        BufferedImage image = ImageIO.read(new ByteArrayInputStream(kept));
        assertThat(image.getWidth()).isEqualTo(256);
        assertThat(image.getHeight()).isEqualTo(256);
        Color corner = new Color(image.getRGB(4, 4));
        assertThat(corner.getRed()).isGreaterThan(200);
        assertThat(corner.getBlue()).isLessThan(60);
    }

    @Test
    void whileEveryDecodeIsTakenAnUploadIsA429() throws Exception {
        ProfilePhotoService target = AopTestUtils.getTargetObject(photos);
        Semaphore decodes = (Semaphore) ReflectionTestUtils.getField(target, "decodes");
        int all = decodes.availablePermits();
        decodes.acquire(all);
        try {
            upload(a, png(300, 300), MediaType.IMAGE_PNG)
                .andExpect(status().isTooManyRequests())
                .andExpect(jsonPath("$.errors[0].field").value("(rate)"));
        } finally {
            decodes.release(all);
        }
        call(a, get("/profile/photo")).andExpect(status().isNotFound());
        upload(a, png(300, 300), MediaType.IMAGE_PNG).andExpect(status().isNoContent());
    }

    @Test
    void anUploadOver64KbIsRefused() throws Exception {
        byte[] noisy = noise(400, 400);
        assertThat(noisy.length).isGreaterThan(64 * 1024);
        upload(a, noisy, MediaType.IMAGE_PNG).andExpect(status().isPayloadTooLarge());
    }

    @Test
    void onlyTheAccountsOwnAndRemoveTakesItAway() throws Exception {
        upload(a, png(300, 300), MediaType.IMAGE_PNG).andExpect(status().isNoContent());
        call(b, get("/profile/photo")).andExpect(status().isNotFound());
        call(b, delete("/profile/photo")).andExpect(status().isNoContent());
        call(a, get("/profile/photo")).andExpect(status().isOk());

        call(a, delete("/profile/photo")).andExpect(status().isNoContent());
        call(a, get("/profile/photo")).andExpect(status().isNotFound());
    }

    @Test
    void needsALogin() throws Exception {
        mvc.perform(get("/profile/photo")).andExpect(status().isUnauthorized());
        mvc.perform(put("/profile/photo").contentType(MediaType.IMAGE_PNG).content(png(50, 50)))
            .andExpect(status().isUnauthorized());
    }

    // A picture: red in its centre square, blue on the rest (the sides of a wide one).
    static byte[] png(int width, int height) throws Exception {
        return write(picture(width, height), "png");
    }

    // The same as a JPEG; comment: a COM segment put in after the start, as
    // a phone's photo carries its own data.
    private static byte[] jpeg(int width, int height, String comment) throws Exception {
        byte[] plain = write(picture(width, height), "jpeg");
        if (comment == null) return plain;
        byte[] text = comment.getBytes(StandardCharsets.ISO_8859_1);
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        out.write(plain, 0, 2);   // SOI
        out.write(0xFF);
        out.write(0xFE);          // COM
        out.write((text.length + 2) >> 8);
        out.write((text.length + 2) & 0xFF);
        out.write(text);
        out.write(plain, 2, plain.length - 2);
        return out.toByteArray();
    }

    private static BufferedImage picture(int width, int height) {
        BufferedImage image = new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB);
        Graphics2D g = image.createGraphics();
        g.setColor(Color.BLUE);
        g.fillRect(0, 0, width, height);
        int side = Math.min(width, height);
        g.setColor(Color.RED);
        g.fillRect((width - side) / 2, (height - side) / 2, side, side);
        g.dispose();
        return image;
    }

    private static byte[] noise(int width, int height) throws Exception {
        BufferedImage image = new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB);
        Random random = new Random(1);
        for (int y = 0; y < height; y++) {
            for (int x = 0; x < width; x++) image.setRGB(x, y, random.nextInt(0xFFFFFF));
        }
        return write(image, "png");
    }

    private static byte[] write(BufferedImage image, String format) throws Exception {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        ImageIO.write(image, format, out);
        return out.toByteArray();
    }

    private ResultActions upload(String bearer, byte[] body, MediaType type) throws Exception {
        return mvc.perform(put("/profile/photo").header("Authorization", bearer).contentType(type).content(body));
    }

    private ResultActions call(String bearer, org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder request)
            throws Exception {
        return mvc.perform(request.header("Authorization", bearer));
    }

    private String signup(String email) throws Exception {
        String json = mvc.perform(post("/auth/signup").contentType(MediaType.APPLICATION_JSON)
                .content("{\"email\": \"" + email + "\", \"password\": \"password123\", \"inviteCode\": \""
                    + TestAuth.INVITE_CODE + "\"}"))
            .andExpect(status().isCreated())
            .andReturn().getResponse().getContentAsString();
        return "Bearer " + JsonPath.read(json, "$.token");
    }
}
