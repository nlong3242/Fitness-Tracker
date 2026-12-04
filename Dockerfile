# One image: the API, plus the privacy policy page (the App Store needs a
# public address for it). The app itself is not served here: the iPhone app
# carries its own copy of frontend/ and only calls the API.
# Build from the repo root, which is what Railway does when it finds this
# file there:   docker build -t tsu2track .
# .dockerignore (next to this file) keeps everything else out of the build.

# ---- Build stage: the backend jar, with the privacy page inside it ----
FROM eclipse-temurin:25-jdk AS build
WORKDIR /app

# Dependencies first, so a code-only change reuses this cached layer.
COPY backend/fitness-tracker/.mvn .mvn
COPY backend/fitness-tracker/mvnw backend/fitness-tracker/pom.xml ./
RUN chmod +x mvnw && ./mvnw -q -B dependency:go-offline

COPY backend/fitness-tracker/src src
# Only the privacy page and the four files it loads go into Spring's static
# folder (classpath:/static/, a default location), so the jar serves
# /privacy.html and nothing else of the front end. They're the only static
# paths open without a login (TokenAuthFilter.PUBLIC_GET_PATHS).
COPY frontend/privacy.html src/main/resources/static/privacy.html
COPY frontend/icons/favicon.png src/main/resources/static/icons/favicon.png
COPY frontend/styles/base/variables.css src/main/resources/static/styles/base/variables.css
COPY frontend/styles/privacy.css src/main/resources/static/styles/privacy.css
COPY frontend/fonts/jersey10-latin.woff2 src/main/resources/static/fonts/jersey10-latin.woff2
RUN ./mvnw -q -B package -DskipTests

# ---- Run stage: just a Java runtime and the jar ----
FROM eclipse-temurin:25-jre

# A plain user with no login and no home, so the app doesn't run as root.
RUN groupadd --system app \
 && useradd --system --gid app --no-create-home --shell /usr/sbin/nologin app

WORKDIR /app
COPY --from=build /app/target/*.jar app.jar

# prod = Postgres (application-prod.properties), from the SPRING_DATASOURCE_*
# variables set on the server. TZ puts the server's clock (log times, and
# any "today" the server works out itself) on New Zealand time.
ENV SPRING_PROFILES_ACTIVE=prod \
    TZ=Pacific/Auckland

USER app

# Railway sets PORT and the app listens on it (server.port=${PORT:8080}).
EXPOSE 8080

# For Docker itself and other hosts; Railway uses its own check instead (the
# healthcheck path in the service's settings, see deploy/README.md). The
# image has no curl or wget, so bash's /dev/tcp sends a plain HTTP request.
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD ["bash", "-c", "exec 3<>/dev/tcp/127.0.0.1/${PORT:-8080} && printf 'GET /health HTTP/1.0\\r\\nHost: localhost\\r\\n\\r\\n' >&3 && head -n 1 <&3 | grep -q ' 200 '"]

# Memory is most of what Railway charges for (about $10 per GB a month),
# and a JVM keeps whatever heap it is allowed: with 75% of the container's
# limit it sat at 1-1.5 GB for one person's use. A fixed 256 MB heap is
# plenty for this app (the whole process is then about 350-400 MB); the
# serial collector suits one small heap and adds no threads of its own;
# 512 KB thread stacks are ample for Spring.
ENTRYPOINT ["java", "-Xmx256m", "-XX:+UseSerialGC", "-Xss512k", "-jar", "/app/app.jar"]
