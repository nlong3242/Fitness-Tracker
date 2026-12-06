package com.tsu2track.fitness_tracker.service;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.KeyFactory;
import java.security.PrivateKey;
import java.security.Signature;
import java.security.spec.PKCS8EncodedKeySpec;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ObjectNode;

/* Sends Apple (APNs) an update for an iPhone's Lock Screen card (Live
   Activity): the card's new look, which iOS shows even with the app asleep
   (LiveCardService, at a rest's end).

   Set by environment (Railway), from an APNs key made on
   developer.apple.com (Keys › Apple Push Notifications service):
     APNS_KEY      the .p8 file's contents (PEM; "\n" for line breaks is fine)
     APNS_KEY_ID   its Key ID
     APNS_TEAM_ID  the developer account's Team ID
     APNS_TOPIC    the app's bundle id (default com.tsu2track.app)
     APNS_HOST     api.push.apple.com (TestFlight and the App Store; the
                   default), or api.sandbox.push.apple.com for an app run
                   from Xcode
   Without the key, id and team, nothing is sent (enabled() is false).

   Apple's login is a short JWT (ES256) signed with the key, made again
   every 40 minutes (Apple wants 20 to 60). */
@Component
public class ApnsSender {
    public enum Result { SENT, GONE, FAILED, OFF }

    private static final Logger log = LoggerFactory.getLogger(ApnsSender.class);
    private static final Duration JWT_LIFE = Duration.ofMinutes(40);

    private final ObjectMapper objectMapper;
    private final Clock clock;
    private final PrivateKey key;
    private final String keyId;
    private final String teamId;
    private final String topic;
    private final String host;
    private final HttpClient http;

    private String jwt;
    private Instant jwtMadeAt;

    public ApnsSender(ObjectMapper objectMapper, Clock clock,
            @Value("${app.apns.key:}") String keyPem,
            @Value("${app.apns.key-id:}") String keyId,
            @Value("${app.apns.team-id:}") String teamId,
            @Value("${app.apns.topic:com.tsu2track.app}") String topic,
            @Value("${app.apns.host:api.push.apple.com}") String host) {
        this.objectMapper = objectMapper;
        this.clock = clock;
        this.keyId = keyId.trim();
        this.teamId = teamId.trim();
        this.topic = topic.trim();
        this.host = host.trim();
        this.key = readKey(keyPem);
        this.http = HttpClient.newBuilder().version(HttpClient.Version.HTTP_2)
            .connectTimeout(Duration.ofSeconds(10)).build();
        if (!enabled()) log.info("APNs is off: no APNS_KEY / APNS_KEY_ID / APNS_TEAM_ID (Lock Screen cards update only from the app)");
    }

    public boolean enabled() {
        return key != null && !keyId.isEmpty() && !teamId.isEmpty();
    }

    /* The card at pushToken shows contentState (the app's own JSON for the
       card's look). GONE: that address is no longer the card's. */
    public Result update(String pushToken, String contentState) {
        if (!enabled()) return Result.OFF;
        try {
            HttpRequest request = HttpRequest.newBuilder(URI.create("https://" + host + "/3/device/" + pushToken))
                .timeout(Duration.ofSeconds(15))
                .header("authorization", "bearer " + jwt())
                .header("apns-topic", topic + ".push-type.liveactivity")
                .header("apns-push-type", "liveactivity")
                .header("apns-priority", "10")
                .POST(HttpRequest.BodyPublishers.ofString(body(contentState, clock.instant())))
                .build();
            HttpResponse<String> response = http.send(request, HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() == 200) return Result.SENT;
            // 410: the card ended; 400 BadDeviceToken: not a card of this app.
            if (response.statusCode() == 410 || response.body().contains("BadDeviceToken")) return Result.GONE;
            log.warn("APNs answered {}: {}", response.statusCode(), response.body());
            return Result.FAILED;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return Result.FAILED;
        } catch (Exception e) {
            log.warn("APNs couldn't be reached: {}", e.toString());
            return Result.FAILED;
        }
    }

    // What Apple is sent: the card's new look, as of now.
    public String body(String contentState, Instant now) {
        JsonNode state = objectMapper.readTree(contentState);
        ObjectNode aps = objectMapper.createObjectNode();
        aps.put("timestamp", now.getEpochSecond());
        aps.put("event", "update");
        aps.set("content-state", state);
        ObjectNode root = objectMapper.createObjectNode();
        root.set("aps", aps);
        return objectMapper.writeValueAsString(root);
    }

    private synchronized String jwt() throws Exception {
        Instant now = clock.instant();
        if (jwt == null || jwtMadeAt.plus(JWT_LIFE).isBefore(now)) {
            jwt = makeJwt(key, keyId, teamId, now);
            jwtMadeAt = now;
        }
        return jwt;
    }

    // Apple's login: header.claims.signature, ES256 (the signature as R‖S).
    public static String makeJwt(PrivateKey key, String keyId, String teamId, Instant now) throws Exception {
        Base64.Encoder b64 = Base64.getUrlEncoder().withoutPadding();
        String header = b64.encodeToString(("{\"alg\":\"ES256\",\"kid\":\"" + keyId + "\"}").getBytes(StandardCharsets.UTF_8));
        String claims = b64.encodeToString(("{\"iss\":\"" + teamId + "\",\"iat\":" + now.getEpochSecond() + "}").getBytes(StandardCharsets.UTF_8));
        Signature signer = Signature.getInstance("SHA256withECDSAinP1363Format");
        signer.initSign(key);
        signer.update((header + "." + claims).getBytes(StandardCharsets.US_ASCII));
        return header + "." + claims + "." + b64.encodeToString(signer.sign());
    }

    // The .p8's key, or null if none or unreadable (then APNs is off).
    static PrivateKey readKey(String pem) {
        if (pem == null || pem.isBlank()) return null;
        String base64 = pem.replace("\\n", "\n")
            .replaceAll("-----(BEGIN|END) PRIVATE KEY-----", "")
            .replaceAll("\\s", "");
        try {
            return KeyFactory.getInstance("EC").generatePrivate(new PKCS8EncodedKeySpec(Base64.getDecoder().decode(base64)));
        } catch (Exception e) {
            log.warn("APNS_KEY couldn't be read as a .p8 key; APNs is off");
            return null;
        }
    }
}
