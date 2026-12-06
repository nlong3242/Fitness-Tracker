package com.tsu2track.fitness_tracker;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.charset.StandardCharsets;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.Signature;
import java.security.spec.ECGenParameterSpec;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Base64;

import org.junit.jupiter.api.Test;

import com.tsu2track.fitness_tracker.service.ApnsSender;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.json.JsonMapper;

/* Apple's push service, without Apple: the .p8 key read as Railway holds
   it, the ES256 login Apple checks, and what a card update says. */
class ApnsSenderTest {
    private static final Instant NOW = Instant.parse("2026-12-07T10:00:00Z");
    private final ObjectMapper json = JsonMapper.builder().build();
    private final Clock clock = Clock.fixed(NOW, ZoneOffset.UTC);

    private static KeyPair newKey() throws Exception {
        KeyPairGenerator generator = KeyPairGenerator.getInstance("EC");
        generator.initialize(new ECGenParameterSpec("secp256r1"));
        return generator.generateKeyPair();
    }

    // As a .p8 file is: PEM, 64 characters a line.
    private static String pem(KeyPair pair) {
        String body = Base64.getMimeEncoder(64, "\n".getBytes()).encodeToString(pair.getPrivate().getEncoded());
        return "-----BEGIN PRIVATE KEY-----\n" + body + "\n-----END PRIVATE KEY-----\n";
    }

    private ApnsSender sender(String pem, String keyId, String teamId) {
        return new ApnsSender(json, clock, pem, keyId, teamId, "com.tsu2track.app", "api.push.apple.com");
    }

    @Test
    void offWithoutTheKeyIdOrTeam() throws Exception {
        String pem = pem(newKey());
        assertThat(sender("", "KEY123", "TEAM456").enabled()).isFalse();
        assertThat(sender(pem, "", "TEAM456").enabled()).isFalse();
        assertThat(sender(pem, "KEY123", "").enabled()).isFalse();
        assertThat(sender("not a key", "KEY123", "TEAM456").enabled()).isFalse();
        assertThat(sender("", "", "").update("ab12", "{}")).isEqualTo(ApnsSender.Result.OFF);
    }

    @Test
    void theKeyIsReadAsPastedWithLineBreaksOrAsBackslashN() throws Exception {
        String pem = pem(newKey());
        assertThat(sender(pem, "KEY123", "TEAM456").enabled()).isTrue();
        assertThat(sender(pem.replace("\n", "\\n"), "KEY123", "TEAM456").enabled()).as("one line, \\n").isTrue();
    }

    @Test
    void theLoginIsAnEs256JwtAppleCanCheck() throws Exception {
        KeyPair pair = newKey();
        String jwt = ApnsSender.makeJwt(pair.getPrivate(), "KEY123", "TEAM456", NOW);
        String[] parts = jwt.split("\\.");
        assertThat(parts).hasSize(3);
        Base64.Decoder b64 = Base64.getUrlDecoder();
        JsonNode header = json.readTree(new String(b64.decode(parts[0]), StandardCharsets.UTF_8));
        JsonNode claims = json.readTree(new String(b64.decode(parts[1]), StandardCharsets.UTF_8));
        assertThat(header.get("alg").asString()).isEqualTo("ES256");
        assertThat(header.get("kid").asString()).isEqualTo("KEY123");
        assertThat(claims.get("iss").asString()).isEqualTo("TEAM456");
        assertThat(claims.get("iat").asLong()).isEqualTo(NOW.getEpochSecond());

        byte[] signature = b64.decode(parts[2]);
        assertThat(signature).as("R and S, 32 bytes each").hasSize(64);
        Signature check = Signature.getInstance("SHA256withECDSAinP1363Format");
        check.initVerify(pair.getPublic());
        check.update((parts[0] + "." + parts[1]).getBytes(StandardCharsets.US_ASCII));
        assertThat(check.verify(signature)).isTrue();
    }

    @Test
    void anUpdateCarriesTheCardsLookAsOfNow() throws Exception {
        String state = "{\"exerciseName\":\"Bench\",\"setLabel\":\"L2\",\"setsDone\":1}";
        JsonNode body = json.readTree(sender("", "", "").body(state, NOW));
        JsonNode aps = body.get("aps");
        assertThat(aps.get("event").asString()).isEqualTo("update");
        assertThat(aps.get("timestamp").asLong()).isEqualTo(NOW.getEpochSecond());
        assertThat(aps.get("content-state")).isEqualTo(json.readTree(state));
    }
}
