package org.booklore.service.metadata.extractor.djvu;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;

import javax.imageio.ImageIO;
import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;

/**
 * Renders a DjVu page to an image by running DjVuLibre's {@code ddjvu} command-line
 * tool.
 * <p>
 * The page is written to stdout as PNM (PBM/PGM/PPM, depending on the page type) and
 * decoded with ImageIO through the TwelveMonkeys PNM plugin. TIFF cannot be used
 * because {@code ddjvu} needs a seekable output for it.
 * <p>
 * Every failure (missing binary, corrupt file, timeout, oversized output) yields
 * {@code null}, so callers can fall back to other cover sources.
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class DjvuPageRenderer {

    static final String DDJVU_BINARY = "ddjvu";

    /** Bounding box for the rendered page; matches the maximum stored cover size. */
    private static final int MAX_WIDTH = 1000;
    private static final int MAX_HEIGHT = 1500;

    private final DjvuLibreRunner djvuLibre;

    /**
     * Renders the first page of a DjVu document.
     *
     * @param file the {@code .djvu}/{@code .djv} file
     * @return the rendered page, or {@code null} if it could not be rendered
     */
    public BufferedImage renderFirstPage(File file) {
        DjvuLibreRunner.Result result = djvuLibre.run(DDJVU_BINARY,
                "-format=pnm",
                "-page=1",
                "-size=" + MAX_WIDTH + "x" + MAX_HEIGHT,
                file.getAbsolutePath(),
                "-");
        if (result == null || result.exitCode() != 0) {
            log.debug("ddjvu could not render {}", file.getName());
            return null;
        }

        try {
            BufferedImage image = ImageIO.read(new ByteArrayInputStream(result.output()));
            if (image == null) {
                log.debug("No ImageIO reader could decode ddjvu output for {}", file.getName());
            }
            return image;
        } catch (IOException e) {
            log.debug("Failed to decode ddjvu output for {}: {}", file.getName(), e.getMessage());
            return null;
        }
    }

    /**
     * Renders the first page of a DjVu document and encodes it as JPEG.
     *
     * @return JPEG bytes, or {@code null} if the page could not be rendered
     */
    public byte[] renderFirstPageAsJpeg(File file) {
        BufferedImage image = renderFirstPage(file);
        if (image == null) {
            return null;
        }
        try {
            BufferedImage rgb = toRgb(image);
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            if (!ImageIO.write(rgb, "jpeg", out)) {
                log.debug("No JPEG writer available to encode DjVu cover for {}", file.getName());
                return null;
            }
            if (rgb != image) {
                rgb.flush();
            }
            return out.toByteArray();
        } catch (IOException e) {
            log.debug("Failed to encode DjVu cover for {}: {}", file.getName(), e.getMessage());
            return null;
        } finally {
            image.flush();
        }
    }

    /** JPEG cannot hold 1-bit or indexed images, so bitonal pages are converted first. */
    private static BufferedImage toRgb(BufferedImage image) {
        if (image.getType() == BufferedImage.TYPE_INT_RGB) {
            return image;
        }
        BufferedImage rgb = new BufferedImage(image.getWidth(), image.getHeight(), BufferedImage.TYPE_INT_RGB);
        Graphics2D g = rgb.createGraphics();
        try {
            g.drawImage(image, 0, 0, Color.WHITE, null);
        } finally {
            g.dispose();
        }
        return rgb;
    }
}
