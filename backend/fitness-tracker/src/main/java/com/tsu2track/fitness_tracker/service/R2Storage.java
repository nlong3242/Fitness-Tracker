package com.tsu2track.fitness_tracker.service;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.OptionalLong;

import javax.xml.XMLConstants;
import javax.xml.parsers.DocumentBuilderFactory;

import org.w3c.dom.Document;
import org.w3c.dom.Element;
import org.w3c.dom.NodeList;

/* Cloudflare R2 (S3-compatible object storage), through presigned links
   only (SigV4): the phone's PUT and GET, and the server's own HEAD,
   DELETE and listing alike, so no AWS SDK is needed. The bucket is
   private; nothing in it can be read without a link from here.

   R2's S3 address is https://<account id>.r2.cloudflarestorage.com,
   path-style (/<bucket>/<key>), region "auto". */
public class R2Storage implements VideoStorage {
    private static final Duration SERVER_CALL = Duration.ofMinutes(5);

    private final String host;
    private final String bucket;
    private final SigV4.Keys keys;
    private final Clock clock;
    private final HttpClient http;

    public R2Storage(String accountId, String accessKeyId, String secretAccessKey, String bucket, Clock clock) {
        this.host = accountId + ".r2.cloudflarestorage.com";
        this.bucket = bucket;
        this.keys = new SigV4.Keys(accessKeyId, secretAccessKey, "auto");
        this.clock = clock;
        this.http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build();
    }

    @Override public boolean ready() { return true; }

    @Override
    public URI uploadUrl(String key, Duration valid) {
        return link("PUT", key, Map.of(), valid);
    }

    @Override
    public URI downloadUrl(String key, Duration valid) {
        return link("GET", key, Map.of(), valid);
    }

    @Override
    public OptionalLong size(String key) {
        HttpResponse<Void> response = send(HttpRequest.newBuilder(link("HEAD", key, Map.of(), SERVER_CALL))
            .method("HEAD", HttpRequest.BodyPublishers.noBody()), HttpResponse.BodyHandlers.discarding());
        if (response.statusCode() == 404) return OptionalLong.empty();
        expectOk(response.statusCode(), "HEAD " + key);
        return response.headers().firstValueAsLong("Content-Length");
    }

    @Override
    public void delete(String key) {
        HttpResponse<Void> response = send(HttpRequest.newBuilder(link("DELETE", key, Map.of(), SERVER_CALL)).DELETE(),
            HttpResponse.BodyHandlers.discarding());
        if (response.statusCode() != 404) expectOk(response.statusCode(), "DELETE " + key);
    }

    @Override
    public List<Stored> list(String prefix) {
        List<Stored> all = new ArrayList<>();
        String token = null;
        do {
            Map<String, String> query = new LinkedHashMap<>();
            query.put("list-type", "2");
            query.put("prefix", prefix);
            if (token != null) query.put("continuation-token", token);
            URI uri = SigV4.presign("GET", host, "/" + bucket, query, keys, clock.instant(), SERVER_CALL);
            HttpResponse<byte[]> response = send(HttpRequest.newBuilder(uri).GET(), HttpResponse.BodyHandlers.ofByteArray());
            expectOk(response.statusCode(), "list " + prefix);
            Element root = parse(response.body()).getDocumentElement();
            NodeList contents = root.getElementsByTagName("Contents");
            for (int i = 0; i < contents.getLength(); i++) {
                Element item = (Element) contents.item(i);
                all.add(new Stored(text(item, "Key"), Long.parseLong(text(item, "Size")),
                    Instant.parse(text(item, "LastModified"))));
            }
            token = "true".equals(text(root, "IsTruncated")) ? text(root, "NextContinuationToken") : null;
        } while (token != null);
        return all;
    }

    private URI link(String method, String key, Map<String, String> query, Duration valid) {
        return SigV4.presign(method, host, "/" + bucket + "/" + key, query, keys, clock.instant(), valid);
    }

    private <T> HttpResponse<T> send(HttpRequest.Builder request, HttpResponse.BodyHandler<T> body) {
        try {
            return http.send(request.timeout(Duration.ofSeconds(30)).build(), body);
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException(e);
        }
    }

    private static void expectOk(int status, String what) {
        if (status < 200 || status >= 300) throw new IllegalStateException("R2 " + what + ": HTTP " + status);
    }

    // R2's answer, parsed with DTDs and outside files off.
    private static Document parse(byte[] xml) {
        try {
            DocumentBuilderFactory factory = DocumentBuilderFactory.newInstance();
            factory.setFeature("http://apache.org/xml/features/disallow-doctype-decl", true);
            factory.setFeature(XMLConstants.FEATURE_SECURE_PROCESSING, true);
            factory.setExpandEntityReferences(false);
            return factory.newDocumentBuilder().parse(new ByteArrayInputStream(xml));
        } catch (Exception e) {
            throw new IllegalStateException("R2 listing couldn't be read", e);
        }
    }

    private static String text(Element parent, String tag) {
        NodeList nodes = parent.getElementsByTagName(tag);
        return nodes.getLength() == 0 ? null : nodes.item(0).getTextContent();
    }
}
