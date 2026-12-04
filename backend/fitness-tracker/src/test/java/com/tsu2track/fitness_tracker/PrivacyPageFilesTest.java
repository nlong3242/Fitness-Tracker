package com.tsu2track.fitness_tracker;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Set;
import java.util.TreeSet;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import org.junit.jupiter.api.Test;

import com.tsu2track.fitness_tracker.security.TokenAuthFilter;

/* The server serves only the privacy page (the iPhone app carries its own
   pages). Three lists must agree, or the public page breaks or more is
   served than meant: the files privacy.html loads (and the font its CSS
   loads), the files the Dockerfile copies into the jar, and the paths
   TokenAuthFilter opens without a login. Reads the repo's own files (Maven
   runs tests from backend/fitness-tracker). */
class PrivacyPageFilesTest {

    private static final Path REPO = Path.of("../..");
    private static final Path FRONTEND = REPO.resolve("frontend");

    // privacy.html's own files, and those its CSS loads, as served paths.
    private static Set<String> filesThePageLoads() throws Exception {
        Set<String> paths = new TreeSet<>();
        paths.add("/privacy.html");
        String html = Files.readString(FRONTEND.resolve("privacy.html"));
        Matcher m = Pattern.compile("(?:href|src)=\"([^\"#:]+)\"").matcher(html);
        while (m.find()) {
            String file = m.group(1);
            paths.add("/" + file);
            if (file.endsWith(".css")) paths.addAll(urlsIn(file));
        }
        return paths;
    }

    private static Set<String> urlsIn(String cssFile) throws Exception {
        Set<String> paths = new TreeSet<>();
        Path css = FRONTEND.resolve(cssFile);
        Matcher m = Pattern.compile("url\\(\"(?!data:)([^\"]+)\"\\)").matcher(Files.readString(css));
        while (m.find()) {
            Path target = css.getParent().resolve(m.group(1)).normalize();
            paths.add("/" + FRONTEND.normalize().relativize(target).toString().replace('\\', '/'));
        }
        return paths;
    }

    private static Set<String> filesTheDockerfileCopies() throws Exception {
        Set<String> paths = new TreeSet<>();
        Matcher m = Pattern.compile("(?m)^COPY frontend/(\\S+) src/main/resources/static/(\\S+)$")
            .matcher(Files.readString(REPO.resolve("Dockerfile")));
        while (m.find()) {
            assertThat(m.group(2)).as("copied to the same path").isEqualTo(m.group(1));
            paths.add("/" + m.group(1));
        }
        assertThat(Files.readString(REPO.resolve("Dockerfile")))
            .as("no copy of the whole front end").doesNotContainPattern("(?m)^COPY frontend\\s");
        return paths;
    }

    @Test
    void theDockerfileCopiesExactlyWhatThePrivacyPageLoads() throws Exception {
        Set<String> loads = filesThePageLoads();
        assertThat(loads).contains("/styles/privacy.css", "/fonts/jersey10-latin.woff2");
        assertThat(filesTheDockerfileCopies()).isEqualTo(loads);
    }

    @Test
    void exactlyThoseFilesAndTheHealthCheckAreOpenWithoutALogin() throws Exception {
        Set<String> open = new TreeSet<>(TokenAuthFilter.PUBLIC_GET_PATHS);
        open.remove("/health");
        assertThat(open).isEqualTo(filesThePageLoads());
    }
}
