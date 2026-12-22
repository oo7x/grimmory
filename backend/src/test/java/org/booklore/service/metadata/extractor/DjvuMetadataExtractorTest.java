package org.booklore.service.metadata.extractor;

import org.booklore.model.dto.BookMetadata;
import org.booklore.service.metadata.extractor.djvu.DjvuInfoReader;
import org.booklore.service.metadata.extractor.djvu.DjvuInfoReader.DjvuInfo;
import org.booklore.service.metadata.extractor.djvu.DjvuPageRenderer;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.io.File;
import java.time.LocalDate;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class DjvuMetadataExtractorTest {

    private static final File FILE = new File("book.djvu");

    @Mock
    private DjvuInfoReader infoReader;
    @Mock
    private DjvuPageRenderer pageRenderer;

    private DjvuMetadataExtractor extractor;

    @BeforeEach
    void setUp() {
        extractor = new DjvuMetadataExtractor(infoReader, pageRenderer);
    }

    private BookMetadata extract(int pageCount, Map<String, String> metadata) {
        when(infoReader.read(FILE)).thenReturn(new DjvuInfo(pageCount, metadata));
        return extractor.extractMetadata(FILE);
    }

    @Test
    void mapsAllFields() {
        BookMetadata metadata = extract(401, Map.of(
                "title", "Single Page Book",
                "author", "Alice Author; Bob Builder",
                "publisher", "Test Press",
                "description", "A test file",
                "year", "1968",
                "isbn", "978-0-201-03801-5",
                "keywords", "computing, algorithms",
                "subject", "Reference",
                "language", "en"));

        assertThat(metadata.getTitle()).isEqualTo("Single Page Book");
        assertThat(metadata.getAuthors()).containsExactly("Alice Author", "Bob Builder");
        assertThat(metadata.getPublisher()).isEqualTo("Test Press");
        assertThat(metadata.getDescription()).isEqualTo("A test file");
        assertThat(metadata.getPublishedDate()).isEqualTo(LocalDate.of(1968, 1, 1));
        assertThat(metadata.getIsbn13()).isEqualTo("9780201038015");
        assertThat(metadata.getCategories()).containsExactlyInAnyOrder("computing", "algorithms", "Reference");
        assertThat(metadata.getLanguage()).isEqualTo("en");
        assertThat(metadata.getPageCount()).isEqualTo(401);
    }

    @Test
    void readsIsbn10AndFullDates() {
        BookMetadata metadata = extract(1, Map.of(
                "isbn", "0-201-03801-3",
                "creationdate", "2010-06-01T12:00:00Z"));

        assertThat(metadata.getIsbn10()).isEqualTo("0201038013");
        assertThat(metadata.getPublishedDate()).isEqualTo(LocalDate.of(2010, 6, 1));
    }

    @Test
    void fileWithoutMetadataStillYieldsPageCount() {
        BookMetadata metadata = extract(12, Map.of());

        assertThat(metadata.getTitle()).isNull();
        assertThat(metadata.getAuthors()).isEmpty();
        assertThat(metadata.getPageCount()).isEqualTo(12);
    }

    @Test
    void unreadableFileYieldsNull() {
        when(infoReader.read(FILE)).thenReturn(null);

        assertThat(extractor.extractMetadata(FILE)).isNull();
    }

    @Test
    void coverIsTheRenderedFirstPage() {
        byte[] jpeg = {(byte) 0xFF, (byte) 0xD8, 1, 2};
        when(pageRenderer.renderFirstPageAsJpeg(FILE)).thenReturn(jpeg);

        assertThat(extractor.extractCover(FILE)).isSameAs(jpeg);
    }

    @Test
    void noCoverWhenPageCannotBeRendered() {
        when(pageRenderer.renderFirstPageAsJpeg(FILE)).thenReturn(null);

        assertThat(extractor.extractCover(FILE)).isNull();
    }
}
