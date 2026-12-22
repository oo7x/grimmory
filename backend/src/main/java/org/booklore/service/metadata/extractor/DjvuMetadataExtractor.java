package org.booklore.service.metadata.extractor;

import org.booklore.model.dto.BookMetadata;
import org.booklore.service.metadata.extractor.djvu.DjvuInfoReader;
import org.booklore.service.metadata.extractor.djvu.DjvuPageRenderer;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.lang3.StringUtils;
import org.springframework.stereotype.Component;

import java.io.File;
import java.time.LocalDate;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Extracts metadata from DjVu files ({@code .djvu}/{@code .djv}): page count and
 * the document metadata annotations written by tools like djvused and pdf2djvu.
 * DjVu files carry no separate cover image; like PDF, the cover is the rendered first page.
 * Both need the DjVuLibre command-line tools; without them there is no metadata or cover.
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class DjvuMetadataExtractor implements FileMetadataExtractor {

    private static final Pattern YEAR_PATTERN = Pattern.compile("\\d{4}");
    private static final Pattern ISBN_PATTERN = Pattern.compile("\\d{9}[\\dXx]");
    private static final Pattern ISBN_CLEANER_PATTERN = Pattern.compile("[^0-9Xx]");
    private static final Pattern ISO_DATE_PATTERN = Pattern.compile("\\d{4}-\\d{2}-\\d{2}");
    private static final Pattern AUTHOR_SEPARATOR_PATTERN = Pattern.compile("[,;&]");
    private static final Pattern KEYWORD_SEPARATOR_PATTERN = Pattern.compile("[,;]");

    private final DjvuInfoReader infoReader;
    private final DjvuPageRenderer pageRenderer;

    @Override
    public BookMetadata extractMetadata(File file) {
        try {
            DjvuInfoReader.DjvuInfo info = infoReader.read(file);
            if (info == null) {
                log.warn("Could not read DjVu file {}; it may be corrupt, or DjVuLibre is not installed", file.getName());
                return null;
            }
            Map<String, String> annotations = info.metadata();

            Set<String> categories = new HashSet<>(split(annotations.get("keywords"), KEYWORD_SEPARATOR_PATTERN));
            String subject = firstPresent(annotations, "subject");
            if (subject != null) {
                categories.add(subject);
            }

            BookMetadata.BookMetadataBuilder builder = BookMetadata.builder()
                    .title(firstPresent(annotations, "title", "booktitle"))
                    .authors(split(firstPresent(annotations, "author", "authors", "creator"), AUTHOR_SEPARATOR_PATTERN))
                    .description(firstPresent(annotations, "description", "annote", "abstract"))
                    .publisher(firstPresent(annotations, "publisher"))
                    .publishedDate(parseDate(firstPresent(annotations, "year", "date", "creationdate")))
                    .categories(categories)
                    .language(firstPresent(annotations, "language", "lang"));
            if (info.pageCount() > 0) {
                builder.pageCount(info.pageCount());
            }
            String isbn = firstPresent(annotations, "isbn");
            if (isbn != null) {
                applyIsbn(isbn, builder);
            }

            return builder.build();
        } catch (Exception e) {
            log.warn("Failed to extract metadata from DjVu: {}", file.getName(), e);
            return null;
        }
    }

    @Override
    public byte[] extractCover(File file) {
        return pageRenderer.renderFirstPageAsJpeg(file);
    }

    private String firstPresent(Map<String, String> annotations, String... keys) {
        for (String key : keys) {
            String value = annotations.get(key);
            if (StringUtils.isNotBlank(value)) {
                return value.trim();
            }
        }
        return null;
    }

    private static List<String> split(String value, Pattern separator) {
        if (value == null) {
            return List.of();
        }
        return separator.splitAsStream(value).map(String::trim).filter(StringUtils::isNotBlank).toList();
    }

    private void applyIsbn(String isbnText, BookMetadata.BookMetadataBuilder builder) {
        String cleaned = ISBN_CLEANER_PATTERN.matcher(isbnText).replaceAll("");
        if (cleaned.length() == 13) {
            builder.isbn13(cleaned);
        } else if (cleaned.length() == 10) {
            builder.isbn10(cleaned);
        } else {
            Matcher matcher = ISBN_PATTERN.matcher(cleaned);
            if (matcher.find()) {
                builder.isbn10(matcher.group());
            }
        }
    }

    private LocalDate parseDate(String dateString) {
        if (StringUtils.isBlank(dateString)) {
            return null;
        }
        try {
            Matcher isoMatcher = ISO_DATE_PATTERN.matcher(dateString);
            if (isoMatcher.find()) {
                return LocalDate.parse(isoMatcher.group());
            }
            Matcher yearMatcher = YEAR_PATTERN.matcher(dateString);
            if (yearMatcher.find()) {
                return LocalDate.of(Integer.parseInt(yearMatcher.group()), 1, 1);
            }
        } catch (Exception e) {
            log.debug("Failed to parse date: {}", dateString, e);
        }
        return null;
    }
}
