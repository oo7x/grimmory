package org.booklore.service.metadata.extractor.djvu;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.lang3.StringUtils;
import org.apache.commons.text.StringEscapeUtils;
import org.springframework.stereotype.Component;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * Reads the page count and embedded metadata of a DjVu file with DjVuLibre's
 * {@code djvused}.
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class DjvuInfoReader {

    static final String DJVUSED_BINARY = "djvused";

    /** Prints the page count, the metadata shared by the whole document, then that of page 1. */
    private static final String SCRIPT = "n; print-meta; select 1; print-meta";

    private final DjvuLibreRunner djvuLibre;

    /** Page count and metadata values by lowercased key. */
    public record DjvuInfo(int pageCount, Map<String, String> metadata) {
    }

    /**
     * @return the document info, or {@code null} if the file is not a readable DjVu
     * document or {@code djvused} is not installed
     */
    public DjvuInfo read(File file) {
        // -u prints UTF-8 instead of escaping every non-ASCII byte
        DjvuLibreRunner.Result result = djvuLibre.run(DJVUSED_BINARY, file.getAbsolutePath(), "-u", "-e", SCRIPT);
        if (result == null) {
            return null;
        }
        if (result.exitCode() != 0) {
            // What was printed before the error, such as the page count, is still valid
            log.debug("djvused exited with code {} for {}", result.exitCode(), file.getName());
        }
        return parse(new String(result.output(), StandardCharsets.UTF_8));
    }

    /**
     * Parses the page count line and the {@code key<TAB>"value"} lines that follow it.
     * Line breaks inside values are escaped, so every entry is exactly one line.
     */
    static DjvuInfo parse(String output) {
        List<String> lines = output.lines().toList();
        if (lines.isEmpty() || !StringUtils.isNumeric(lines.getFirst())) {
            return null;
        }

        Map<String, String> metadata = new HashMap<>();
        for (String line : lines.subList(1, lines.size())) {
            String key = StringUtils.substringBefore(line, "\t");
            String quoted = StringUtils.substringAfter(line, "\t");
            if (quoted.length() < 2 || !quoted.startsWith("\"") || !quoted.endsWith("\"")) {
                continue;
            }
            String value = StringEscapeUtils.unescapeJava(quoted.substring(1, quoted.length() - 1)).trim();
            if (!value.isEmpty()) {
                // Page 1 is printed last, so its values replace the shared ones
                metadata.put(key.toLowerCase(Locale.ROOT), value);
            }
        }
        return new DjvuInfo(Integer.parseInt(lines.getFirst()), metadata);
    }
}
