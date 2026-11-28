package com.tsu2track.fitness_tracker;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.util.List;
import java.util.Map;

import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.core.env.MapPropertySource;
import org.springframework.test.context.ContextConfigurationAttributes;
import org.springframework.test.context.ContextCustomizer;
import org.springframework.test.context.ContextCustomizerFactory;
import org.springframework.test.context.MergedContextConfiguration;

import io.zonky.test.db.postgres.embedded.EmbeddedPostgres;

/* Which database the tests run on. Normally the in-memory H2 from
   src/test/resources/config. With ./mvnw test -Ppostgres (test.database=
   postgres, set by the pom) every Spring test runs on a real Postgres
   instead, started here once for the whole run (embedded-postgres: no
   install needed) and shared the way the H2 one is. Registered for every
   test in META-INF/spring.factories. */
public class TestDatabase implements ContextCustomizerFactory {

    static boolean postgres() {
        return "postgres".equals(System.getProperty("test.database"));
    }

    @Override
    public ContextCustomizer createContextCustomizer(Class<?> testClass,
            List<ContextConfigurationAttributes> configAttributes) {
        return postgres() ? new OnPostgres() : null;
    }

    private static final class OnPostgres implements ContextCustomizer {
        private static EmbeddedPostgres server;

        private static synchronized EmbeddedPostgres server() {
            if (server == null) {
                try {
                    server = EmbeddedPostgres.builder().start();
                } catch (IOException e) {
                    throw new UncheckedIOException("Couldn't start the embedded Postgres", e);
                }
                EmbeddedPostgres started = server;
                Runtime.getRuntime().addShutdownHook(new Thread(() -> {
                    try {
                        started.close();
                    } catch (IOException ignored) {
                        // The JVM is exiting anyway.
                    }
                }));
            }
            return server;
        }

        @Override
        public void customizeContext(ConfigurableApplicationContext context, MergedContextConfiguration config) {
            context.getEnvironment().getPropertySources().addFirst(new MapPropertySource("testDatabase", Map.of(
                "spring.datasource.url", server().getJdbcUrl("postgres", "postgres"),
                "spring.datasource.username", "postgres",
                "spring.datasource.password", "postgres",
                // @DataJpaTest would otherwise swap in an embedded H2.
                "spring.test.database.replace", "none")));
        }

        // One context per test configuration, as on H2 (Spring caches by this).
        @Override
        public boolean equals(Object other) {
            return other instanceof OnPostgres;
        }

        @Override
        public int hashCode() {
            return OnPostgres.class.hashCode();
        }
    }
}
