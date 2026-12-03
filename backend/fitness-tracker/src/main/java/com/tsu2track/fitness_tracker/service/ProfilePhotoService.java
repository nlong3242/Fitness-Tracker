package com.tsu2track.fitness_tracker.service;

import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.RenderingHints;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.Iterator;
import java.util.List;
import java.util.Optional;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;

import javax.imageio.IIOImage;
import javax.imageio.ImageIO;
import javax.imageio.ImageReadParam;
import javax.imageio.ImageReader;
import javax.imageio.ImageWriteParam;
import javax.imageio.ImageWriter;
import javax.imageio.stream.ImageInputStream;
import javax.imageio.stream.ImageOutputStream;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

import com.tsu2track.fitness_tracker.ApiFieldException;
import com.tsu2track.fitness_tracker.security.CurrentUser;

/* The logged-in account's profile photo (V29). An upload (a JPEG or PNG,
   under the server's 64 KB body limit: the app sends a 256 × 256 JPEG of a
   few tens of KB) is never kept as sent: it's decoded, centre-cropped to a
   square, scaled to 256 × 256 and written again as a plain JPEG. So what's
   stored is always small, always an image, and carries none of the
   photo's own data (location, camera, ...).
   Decoding takes memory (the heap is small), so a picture wider or taller
   than MAX_SIDE is refused, a big one is read with only every n-th pixel
   (DECODE_SIDE at most), and only DECODES uploads are decoded at a time:
   past that, after a short wait, a 429 like the rate limits'. */
@Service
public class ProfilePhotoService {

    public static final int SIZE = 256;
    // Bigger than this isn't decoded at all (a tiny file can claim a huge
    // picture and use up the memory decoding it). The app sends 256.
    static final int MAX_SIDE = 2048;
    // A bigger picture is read with every 2nd (3rd, ...) pixel, so what's
    // decoded is no more than this on its longer side.
    static final int DECODE_SIDE = 1024;
    static final int DECODES = 2;
    private static final long DECODE_WAIT_MS = 1000;
    private static final float QUALITY = 0.85f;
    static final String NOT_A_PHOTO = "That file isn't a photo the app can use.";
    static final String BUSY = "Too many requests. Try again in 1 second.";

    public record Photo(byte[] jpeg, long version) {}

    private final JdbcTemplate jdbc;
    private final TransactionTemplate transaction;
    private final Semaphore decodes = new Semaphore(DECODES);

    public ProfilePhotoService(JdbcTemplate jdbc, PlatformTransactionManager transactions) {
        this.jdbc = jdbc;
        this.transaction = new TransactionTemplate(transactions);
    }

    public Optional<Photo> mine() {
        List<Photo> rows = jdbc.query("select image, version from profile_photo where user_id = ?",
            (rs, i) -> new Photo(rs.getBytes("image"), rs.getLong("version")), CurrentUser.id());
        return rows.stream().findFirst();
    }

    /* Replaces the photo; returns the new version (always higher than the
       last). The decoding is done before the transaction, so a wait for a
       free decode doesn't hold a database connection. */
    public long save(byte[] upload) {
        byte[] jpeg = decodeOneAtATime(upload);
        Long userId = CurrentUser.id();
        Long saved = transaction.execute(status -> {
            Long last = jdbc.query("select version from profile_photo where user_id = ?",
                rs -> rs.next() ? rs.getLong(1) : null, userId);
            long version = Math.max(System.currentTimeMillis(), last == null ? 0 : last + 1);
            jdbc.update("delete from profile_photo where user_id = ?", userId);
            jdbc.update("insert into profile_photo (user_id, image, version) values (?, ?, ?)", userId, jpeg, version);
            return version;
        });
        return saved;
    }

    private byte[] decodeOneAtATime(byte[] upload) {
        boolean got;
        try {
            got = decodes.tryAcquire(DECODE_WAIT_MS, TimeUnit.MILLISECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            got = false;
        }
        if (!got) throw new ApiFieldException(HttpStatus.TOO_MANY_REQUESTS, "(rate)", BUSY);
        try {
            return toSquareJpeg(upload);
        } finally {
            decodes.release();
        }
    }

    @Transactional
    public void delete() {
        jdbc.update("delete from profile_photo where user_id = ?", CurrentUser.id());
    }

    /* Decoded (JPEG or PNG; anything else, or a broken file, is a 400),
       centre-cropped, scaled down in halves for a smooth result, and
       written as a SIZE × SIZE JPEG. Transparent parts come out white. */
    static byte[] toSquareJpeg(byte[] upload) {
        BufferedImage source = decode(upload);
        int side = Math.min(source.getWidth(), source.getHeight());
        BufferedImage square = source.getSubimage(
            (source.getWidth() - side) / 2, (source.getHeight() - side) / 2, side, side);
        BufferedImage scaled = square;
        int current = side;
        while (current / 2 >= SIZE) {
            current /= 2;
            scaled = draw(scaled, current);
        }
        return writeJpeg(draw(scaled, SIZE));
    }

    private static BufferedImage decode(byte[] upload) {
        if (upload == null || upload.length == 0) throw notAPhoto();
        try (ImageInputStream in = ImageIO.createImageInputStream(new ByteArrayInputStream(upload))) {
            Iterator<ImageReader> readers = in == null ? null : ImageIO.getImageReaders(in);
            if (readers == null || !readers.hasNext()) throw notAPhoto();
            ImageReader reader = readers.next();
            try {
                String format = reader.getFormatName().toLowerCase();
                if (!format.equals("jpeg") && !format.equals("png")) throw notAPhoto();
                reader.setInput(in, true, true);
                int width = reader.getWidth(0);
                int height = reader.getHeight(0);
                if (width < 1 || height < 1 || width > MAX_SIDE || height > MAX_SIDE) throw notAPhoto();
                ImageReadParam param = reader.getDefaultReadParam();
                int step = (Math.max(width, height) + DECODE_SIDE - 1) / DECODE_SIDE;
                if (step > 1) param.setSourceSubsampling(step, step, 0, 0);
                return reader.read(0, param);
            } finally {
                reader.dispose();
            }
        } catch (IOException | RuntimeException e) {
            if (e instanceof ApiFieldException api) throw api;
            throw notAPhoto();
        }
    }

    // The whole of `from`, drawn at side × side on white.
    private static BufferedImage draw(BufferedImage from, int side) {
        BufferedImage to = new BufferedImage(side, side, BufferedImage.TYPE_INT_RGB);
        Graphics2D g = to.createGraphics();
        try {
            g.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BICUBIC);
            g.setRenderingHint(RenderingHints.KEY_RENDERING, RenderingHints.VALUE_RENDER_QUALITY);
            g.setColor(Color.WHITE);
            g.fillRect(0, 0, side, side);
            g.drawImage(from, 0, 0, side, side, null);
        } finally {
            g.dispose();
        }
        return to;
    }

    private static byte[] writeJpeg(BufferedImage image) {
        ImageWriter writer = ImageIO.getImageWritersByFormatName("jpeg").next();
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        try (ImageOutputStream out = ImageIO.createImageOutputStream(bytes)) {
            ImageWriteParam param = writer.getDefaultWriteParam();
            param.setCompressionMode(ImageWriteParam.MODE_EXPLICIT);
            param.setCompressionQuality(QUALITY);
            writer.setOutput(out);
            writer.write(null, new IIOImage(image, null, null), param);
        } catch (IOException e) {
            throw new IllegalStateException("Couldn't write the photo", e);
        } finally {
            writer.dispose();
        }
        return bytes.toByteArray();
    }

    private static ApiFieldException notAPhoto() {
        return new ApiFieldException(HttpStatus.BAD_REQUEST, "photo", NOT_A_PHOTO);
    }
}
