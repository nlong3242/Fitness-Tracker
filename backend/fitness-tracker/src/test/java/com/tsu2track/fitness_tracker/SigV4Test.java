package com.tsu2track.fitness_tracker;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.URI;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Map;

import org.junit.jupiter.api.Test;

import com.tsu2track.fitness_tracker.service.R2Storage;
import com.tsu2track.fitness_tracker.service.SigV4;

/* SigV4: presigned links as AWS documents them, checked against AWS's own
   worked example ("Authenticating Requests: Using Query Parameters", the
   GET of examplebucket/test.txt), and R2Storage's links built from it. */
class SigV4Test {
    private static final SigV4.Keys AWS_EXAMPLE =
        new SigV4.Keys("AKIAIOSFODNN7EXAMPLE", "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY", "us-east-1");
    private static final Instant EXAMPLE_TIME = Instant.parse("2013-05-24T00:00:00Z");

    @Test
    void matchesAwsWorkedExample() {
        URI link = SigV4.presign("GET", "examplebucket.s3.amazonaws.com", "/test.txt", Map.of(),
            AWS_EXAMPLE, EXAMPLE_TIME, Duration.ofDays(1));

        assertThat(link.toString()).isEqualTo("https://examplebucket.s3.amazonaws.com/test.txt"
            + "?X-Amz-Algorithm=AWS4-HMAC-SHA256"
            + "&X-Amz-Credential=AKIAIOSFODNN7EXAMPLE%2F20130524%2Fus-east-1%2Fs3%2Faws4_request"
            + "&X-Amz-Date=20130524T000000Z&X-Amz-Expires=86400&X-Amz-SignedHeaders=host"
            + "&X-Amz-Signature=aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404");
    }

    @Test
    void theRequestsOwnParametersAreSignedInOrder() {
        URI link = SigV4.presign("GET", "examplebucket.s3.amazonaws.com", "/examplebucket",
            Map.of("prefix", "set-videos/", "list-type", "2"), AWS_EXAMPLE, EXAMPLE_TIME, Duration.ofMinutes(5));

        String query = link.getRawQuery();
        assertThat(query).startsWith("X-Amz-Algorithm=");
        assertThat(query.indexOf("list-type=2")).isLessThan(query.indexOf("prefix=set-videos%2F"));
        assertThat(query).contains("X-Amz-Expires=300");
    }

    @Test
    void pathSegmentsAreEncodedButNotTheirSlashes() {
        URI link = SigV4.presign("PUT", "h.example", "/bucket/set videos/a+b.mov", Map.of(),
            AWS_EXAMPLE, EXAMPLE_TIME, Duration.ofMinutes(10));

        assertThat(link.getRawPath()).isEqualTo("/bucket/set%20videos/a%2Bb.mov");
    }

    @Test
    void r2LinksArePathStyleOnTheAccountsHostInRegionAuto() {
        Clock clock = Clock.fixed(EXAMPLE_TIME, ZoneOffset.UTC);
        R2Storage r2 = new R2Storage("acc123", "KEYID", "SECRET", "tsu2track-set-videos", clock);

        URI put = r2.uploadUrl("set-videos/u1/s2/x.mov", Duration.ofMinutes(10));
        URI get = r2.downloadUrl("set-videos/u1/s2/x.mov", Duration.ofMinutes(15));

        assertThat(put.getHost()).isEqualTo("acc123.r2.cloudflarestorage.com");
        assertThat(put.getRawPath()).isEqualTo("/tsu2track-set-videos/set-videos/u1/s2/x.mov");
        assertThat(put.getRawQuery()).contains("X-Amz-Credential=KEYID%2F20130524%2Fauto%2Fs3%2Faws4_request")
            .contains("X-Amz-Expires=600");
        assertThat(get.getRawQuery()).contains("X-Amz-Expires=900");
        assertThat(put.getRawQuery()).doesNotContain("SECRET");
        // PUT and GET of the same object sign differently.
        assertThat(signature(put)).isNotEqualTo(signature(get));
    }

    private static String signature(URI link) {
        return link.getRawQuery().replaceAll(".*X-Amz-Signature=", "");
    }
}
