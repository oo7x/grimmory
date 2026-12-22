package org.booklore.service.metadata.extractor.djvu;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.booklore.util.FileService;
import org.springframework.stereotype.Component;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;

/**
 * Runs the DjVuLibre command-line tools ({@code ddjvu}, {@code djvused}), the same way
 * audiobook chapters use {@code ffprobe}. Run time and output size are both limited.
 */
@Slf4j
@Component
@RequiredArgsConstructor
class DjvuLibreRunner {

    /** A 1000x1500 colour cover is about 4.5 MB; anything far larger is not sane output. */
    private static final int MAX_OUTPUT_BYTES = 32 * 1024 * 1024;
    private static final long TIMEOUT_SECONDS = 30;

    private final FileService fileService;

    /** Exit code and stdout of a finished tool; the output may be partial if the exit code is not 0. */
    record Result(int exitCode, byte[] output) {
    }

    /**
     * Runs a tool and collects its stdout.
     *
     * @return the result, or {@code null} if the tool is not installed, timed out or
     * produced too much output
     */
    Result run(String tool, String... arguments) {
        Path binary = fileService.findSystemFile(tool);
        if (binary == null) {
            log.debug("{} (DjVuLibre) is not installed", tool);
            return null;
        }

        List<String> command = new ArrayList<>();
        command.add(binary.toAbsolutePath().toString());
        command.addAll(List.of(arguments));

        Process process = null;
        try {
            process = new ProcessBuilder(command)
                    .redirectError(ProcessBuilder.Redirect.DISCARD)
                    .start();
            process.getOutputStream().close();

            // Read stdout on a virtual thread (blocking I/O) so a stuck process can be timed out
            Process running = process;
            CompletableFuture<byte[]> output = CompletableFuture.supplyAsync(
                    () -> readCapped(running, tool),
                    task -> Thread.ofVirtual().name(tool + "-output").start(task));

            if (!process.waitFor(TIMEOUT_SECONDS, TimeUnit.SECONDS)) {
                log.warn("{} timed out after {}s", tool, TIMEOUT_SECONDS);
                return null;
            }
            byte[] bytes = output.get(TIMEOUT_SECONDS, TimeUnit.SECONDS);
            return bytes == null ? null : new Result(process.exitValue(), bytes);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return null;
        } catch (IOException | ExecutionException | TimeoutException e) {
            log.debug("Failed to run {}: {}", tool, e.getMessage());
            return null;
        } finally {
            if (process != null && process.isAlive()) {
                process.destroyForcibly();
            }
        }
    }

    private static byte[] readCapped(Process process, String tool) {
        try (InputStream in = process.getInputStream()) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[64 * 1024];
            int read;
            while ((read = in.read(buffer)) != -1) {
                if (out.size() + read > MAX_OUTPUT_BYTES) {
                    log.debug("{} output exceeded {} bytes; discarding", tool, MAX_OUTPUT_BYTES);
                    // Stop the process; otherwise it blocks on a full pipe until the timeout
                    process.destroyForcibly();
                    return null;
                }
                out.write(buffer, 0, read);
            }
            return out.toByteArray();
        } catch (IOException e) {
            return null;
        }
    }
}
