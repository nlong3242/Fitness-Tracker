package com.tsu2track.fitness_tracker.service;

import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.Arrays;
import java.util.HexFormat;
import java.util.Map;
import java.util.TreeMap;
import java.util.stream.Collectors;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

/* A presigned link (AWS Signature Version 4, query-string form): the
   request's permission is in the link itself, valid for a while, so the
   phone can PUT or GET an object in R2 without the keys. Only the host
   header is signed and the payload isn't (UNSIGNED-PAYLOAD), as S3 and R2
   allow for presigned links.

   As AWS documents it ("Authenticating Requests: Using Query Parameters");
   SigV4Test checks it against AWS's own worked example. */
public final class SigV4 {
    private static final DateTimeFormatter AMZ_DATE =
        DateTimeFormatter.ofPattern("yyyyMMdd'T'HHmmss'Z'").withZone(ZoneOffset.UTC);

    private SigV4() {}

    public record Keys(String accessKeyId, String secretAccessKey, String region) {}

    /* method: GET, PUT, HEAD, DELETE. path: "/bucket/key" (each segment is
       encoded here). query: any of the request's own parameters (e.g.
       list-type=2), signed with the rest. */
    public static URI presign(String method, String host, String path, Map<String, String> query,
                              Keys keys, Instant now, Duration valid) {
        String amzDate = AMZ_DATE.format(now);
        String date = amzDate.substring(0, 8);
        String scope = date + "/" + keys.region() + "/s3/aws4_request";

        TreeMap<String, String> params = new TreeMap<>();
        query.forEach((k, v) -> params.put(encode(k), encode(v)));
        params.put("X-Amz-Algorithm", "AWS4-HMAC-SHA256");
        params.put("X-Amz-Credential", encode(keys.accessKeyId() + "/" + scope));
        params.put("X-Amz-Date", amzDate);
        params.put("X-Amz-Expires", Long.toString(valid.toSeconds()));
        params.put("X-Amz-SignedHeaders", "host");
        String canonicalQuery = params.entrySet().stream()
            .map(e -> e.getKey() + "=" + e.getValue()).collect(Collectors.joining("&"));
        String canonicalPath = encodePath(path);

        String canonicalRequest = String.join("\n",
            method, canonicalPath, canonicalQuery, "host:" + host + "\n", "host", "UNSIGNED-PAYLOAD");
        String stringToSign = String.join("\n",
            "AWS4-HMAC-SHA256", amzDate, scope, hex(sha256(canonicalRequest)));

        byte[] key = hmac(("AWS4" + keys.secretAccessKey()).getBytes(StandardCharsets.UTF_8), date);
        key = hmac(key, keys.region());
        key = hmac(key, "s3");
        key = hmac(key, "aws4_request");
        String signature = hex(hmac(key, stringToSign));

        return URI.create("https://" + host + canonicalPath + "?" + canonicalQuery + "&X-Amz-Signature=" + signature);
    }

    // RFC 3986: letters, digits and -_.~ stay; everything else is %XX (upper case).
    static String encode(String s) {
        StringBuilder out = new StringBuilder();
        for (byte b : s.getBytes(StandardCharsets.UTF_8)) {
            int c = b & 0xff;
            if ((c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9')
                || c == '-' || c == '_' || c == '.' || c == '~') {
                out.append((char) c);
            } else {
                out.append('%').append(Character.toUpperCase(Character.forDigit(c >> 4, 16)))
                    .append(Character.toUpperCase(Character.forDigit(c & 0xf, 16)));
            }
        }
        return out.toString();
    }

    // Each segment encoded, the slashes between them kept: "/b/a b" → "/b/a%20b".
    private static String encodePath(String path) {
        return Arrays.stream(path.split("/", -1)).map(SigV4::encode).collect(Collectors.joining("/"));
    }

    private static byte[] sha256(String s) {
        try {
            return MessageDigest.getInstance("SHA-256").digest(s.getBytes(StandardCharsets.UTF_8));
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException(e);
        }
    }

    private static byte[] hmac(byte[] key, String data) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(key, "HmacSHA256"));
            return mac.doFinal(data.getBytes(StandardCharsets.UTF_8));
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException(e);
        }
    }

    private static String hex(byte[] bytes) {
        return HexFormat.of().formatHex(bytes);
    }
}
