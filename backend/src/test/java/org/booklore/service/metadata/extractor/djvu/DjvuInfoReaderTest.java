package org.booklore.service.metadata.extractor.djvu;

import org.booklore.service.metadata.extractor.djvu.DjvuInfoReader.DjvuInfo;
import org.booklore.util.FileService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.Base64;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.entry;
import static org.junit.jupiter.api.Assumptions.assumeTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class DjvuInfoReaderTest {

    /** One page, with metadata shared by the whole document. Made with DjVuLibre's c44 and djvused. */
    private static final byte[] SINGLE_PAGE = Base64.getDecoder().decode(
            "QVQmVEZPUk0AAAFOREpWTURJUk0AAAAvgQACAAAASAAAAK7//96/mSAhyGV0n/ONhuHQ/qw3tbZkix5FJWpMtn365qtnd38A" +
            "Rk9STQAAAF5ESlZVSU5GTwAAAAoAIAAgGABkABYBSU5DTAAAAA9zaGFyZWRfYW5uby5pZmYAQkc0NAAAABEASgECACAAIIrm" +
            "4bE32X8qiQBCRzQ0AAAABAEP+Z9CRzQ0AAAAAgIKRk9STQAAAKRESlZJQU5UegAAAJj//yr6hEJMlI6+TyekO3tFQ9re7DiK" +
            "HOsiG61KutRhPk1SU6cKpFEatIx0cajFxleoLmh17nbs0o6Y5NNhGHWpGdhvYO1oTbqFc9IOC7FvXKPe80FiJn+8y/x7ZtvO" +
            "emelmRPy1P1GpTsP/1d8q7BRNbH17VeOu5fWLbRBTU1nKe3YDUWVo1w876WBmUW9Ng3ZuE7eEGBYSw==");

    /** Two pages, with metadata shared by the whole document. Made with DjVuLibre's djvm and djvused. */
    private static final byte[] TWO_PAGES = Base64.getDecoder().decode(
            "QVQmVEZPUk0AAAFsREpWTURJUk0AAAA5gQADAAAAUgAAALgAAAES///Sv4ohxNOP719+At2ShKakogP/d/3BI9h4Mx1gDUNu" +
            "sIZaXEFuuP3bAEZPUk0AAABeREpWVUlORk8AAAAKACAAIBgAZAAWAUlOQ0wAAAAPc2hhcmVkX2Fubm8uaWZmAEJHNDQAAAAR" +
            "AEoBAgAgACCK5uGxN9l/KokAQkc0NAAAAAQBD/mfQkc0NAAAAAICCkZPUk0AAABSREpWSUFOVHoAAABG//+q+oKcTJSQClAm" +
            "9Z/X+bMzbYoiFr6ojOX0dtuiO0YLgScz/1rSLgCLPGcMnNmdqYsFcpGEievwUp3KGICgtTCtMa6Yg0ZPUk0AAABeREpWVUlO" +
            "Rk8AAAAKACAAIBgAZAAWAUlOQ0wAAAAPc2hhcmVkX2Fubm8uaWZmAEJHNDQAAAARAEoBAgAgACCK5uGxN9l/KokAQkc0NAAA" +
            "AAQBD/mfQkc0NAAAAAICCg==");

    /** Two pages: shared title "Shared" and year 1999, and title "Page" on page 1. */
    private static final byte[] PAGE_OVERRIDES_SHARED = Base64.getDecoder().decode(
            "QVQmVEZPUk0AAAFNREpWTURJUk0AAAA+gQADAAAAVgAAALQAAADy///Nv4ogXMOTP5xduMKAZPnj18FIoR+i/izYOOjxWR+ksJpN" +
            "qOvbSgjlGGUfs1dGT1JNAAAAVURKVlVJTkZPAAAACgBkAMgYAJYAFgFJTkNMAAAAD3NoYXJlZF9hbm5vLmlmZgBBTlR6AAAAH///" +
            "4vqP+ITKZFsPO4BGdncFrbYlt7CcDTernNWenQwARk9STQAAADZESlZJQU5UegAAACr//9H6ga8TFQfC9bc1E4kpEoFZF++AG8vJ" +
            "F/CHpe72WeIpElU7geRu4b9GT1JNAAAAX0RKVlVJTkZPAAAACgBkAMgYAJYAFgFJTkNMAAAAD3NoYXJlZF9hbm5vLmlmZgBBTlRh" +
            "AAAAKShtZXRhZGF0YSAodGl0bGUgIlBsYWluIikgKEF1dGhvciAiQ2FwIikp");

    /** A valid page whose compressed annotation chunk is garbage. */
    private static final byte[] CORRUPT_ANNOTATION = Base64.getDecoder().decode(
            "QVQmVEZPUk0AAAAkREpWVUlORk8AAAAKAGQAyBgAlgAWAUFOVHoAAAAGCztibFG/");

    @TempDir
    Path tempDir;

    private FileService fileService;
    private DjvuInfoReader reader;

    @BeforeEach
    void setUp() {
        fileService = mock(FileService.class);
        reader = new DjvuInfoReader(new DjvuLibreRunner(fileService));
    }

    private File writeFixture(String name, byte[] content) throws IOException {
        return Files.write(tempDir.resolve(name), content).toFile();
    }

    @Test
    void returnsNullWhenDjvusedIsNotInstalled() throws IOException {
        when(fileService.findSystemFile("djvused")).thenReturn(null);

        assertThat(reader.read(writeFixture("book.djvu", SINGLE_PAGE))).isNull();
    }

    /** Output captured from {@code djvused -u}. */
    @Nested
    class ParseOutput {

        @Test
        void readsPageCountAndMetadata() {
            DjvuInfo info = DjvuInfoReader.parse("""
                    401
                    author\t"Л. П. Сабанеев"
                    title\t"Рыбы России"
                    """);

            assertThat(info.pageCount()).isEqualTo(401);
            assertThat(info.metadata()).containsOnly(
                    entry("author", "Л. П. Сабанеев"),
                    entry("title", "Рыбы России"));
        }

        @Test
        void keysAreLowercasedAndLaterValuesWin() {
            DjvuInfo info = DjvuInfoReader.parse("2\ntitle\t\"Shared\"\nyear\t\"1999\"\nTitle\t\"Page\"\n");

            assertThat(info.metadata()).containsOnly(entry("title", "Page"), entry("year", "1999"));
        }

        @Test
        void unescapesValues() {
            DjvuInfo info = DjvuInfoReader.parse("""
                    1
                    title\t"The \\"Q\\" back\\\\slash"
                    note\t"a\\nb\\tc"
                    """);

            assertThat(info.metadata()).containsOnly(
                    entry("title", "The \"Q\" back\\slash"),
                    entry("note", "a\nb\tc"));
        }

        @Test
        void blankValuesAndUnexpectedLinesAreSkipped() {
            DjvuInfo info = DjvuInfoReader.parse("1\ntitle\t\"Kept\"\nTitle\t\" \"\nnoise\nyear\t1999\n");

            assertThat(info.metadata()).containsOnly(entry("title", "Kept"));
        }

        @Test
        void outputWithoutPageCountYieldsNull() {
            assertThat(DjvuInfoReader.parse("")).isNull();
            assertThat(DjvuInfoReader.parse("title\t\"No count\"\n")).isNull();
        }
    }

    /** Runs only where DjVuLibre is installed (it is in the Docker image). */
    @Nested
    class WithDjvused {

        @BeforeEach
        void requireDjvused() {
            String path = System.getenv().getOrDefault("PATH", "");
            Path djvused = Arrays.stream(path.split(File.pathSeparator))
                    .map(dir -> Path.of(dir, DjvuInfoReader.DJVUSED_BINARY))
                    .filter(Files::isExecutable)
                    .findFirst()
                    .orElse(null);
            assumeTrue(djvused != null, "djvused (DjVuLibre) is not installed");
            when(fileService.findSystemFile("djvused")).thenReturn(djvused);
        }

        @Test
        void readsSinglePageDocument() throws IOException {
            DjvuInfo info = reader.read(writeFixture("single.djvu", SINGLE_PAGE));

            assertThat(info.pageCount()).isEqualTo(1);
            assertThat(info.metadata())
                    .containsEntry("title", "Single Page Book")
                    .containsEntry("author", "Alice Author; Bob Builder")
                    .containsEntry("isbn", "978-0-201-03801-5");
        }

        @Test
        void readsMultiPageDocument() throws IOException {
            DjvuInfo info = reader.read(writeFixture("bundled.djv", TWO_PAGES));

            assertThat(info.pageCount()).isEqualTo(2);
            assertThat(info.metadata())
                    .containsEntry("title", "Bundled Book")
                    .containsEntry("author", "Carol Composer")
                    .containsEntry("date", "2001-05-17");
        }

        @Test
        void firstPageMetadataOverridesSharedMetadata() throws IOException {
            DjvuInfo info = reader.read(writeFixture("override.djvu", PAGE_OVERRIDES_SHARED));

            assertThat(info.metadata()).containsOnly(entry("title", "Page"), entry("year", "1999"));
        }

        @Test
        void corruptAnnotationStillYieldsPageCount() throws IOException {
            DjvuInfo info = reader.read(writeFixture("corrupt.djvu", CORRUPT_ANNOTATION));

            assertThat(info.pageCount()).isEqualTo(1);
            assertThat(info.metadata()).isEmpty();
        }

        @Test
        void unreadableFilesYieldNull() throws IOException {
            assertThat(reader.read(writeFixture("fake.djvu", "%PDF-1.4".getBytes(StandardCharsets.UTF_8)))).isNull();
            assertThat(reader.read(writeFixture("empty.djvu", new byte[0]))).isNull();
            assertThat(reader.read(writeFixture("truncated.djvu", Arrays.copyOf(SINGLE_PAGE, 40)))).isNull();
            assertThat(reader.read(tempDir.resolve("missing.djvu").toFile())).isNull();
        }
    }
}
