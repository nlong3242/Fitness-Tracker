package com.tsu2track.fitness_tracker;

import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

import com.tsu2track.fitness_tracker.dto.VideoCompleteRequest;
import com.tsu2track.fitness_tracker.dto.VideoUploadRequest;
import com.tsu2track.fitness_tracker.service.SetVideoService;

import jakarta.validation.Valid;

/* Set videos backed up to R2 (SetVideoService): links to upload and
   download a set's video, never the video itself. 503 on a server
   without R2 set up. */
@RestController
public class SetVideoController {
    private final SetVideoService service;

    public SetVideoController(SetVideoService service) {
        this.service = service;
    }

    // Then PUT the file to `url` (Content-Type video/quicktime) and call complete.
    @PostMapping("/sets/{setId}/video/upload-url")
    public SetVideoService.UploadLink uploadUrl(@PathVariable Long setId, @RequestBody @Valid VideoUploadRequest body) {
        return service.uploadUrl(setId, body.bytes(), body.durationSeconds());
    }

    @PostMapping("/sets/{setId}/video/complete")
    public SetVideoService.Video complete(@PathVariable Long setId, @RequestBody @Valid VideoCompleteRequest body) {
        return service.complete(setId, body.uploadId());
    }

    @GetMapping("/sets/{setId}/video/download-url")
    public SetVideoService.DownloadLink downloadUrl(@PathVariable Long setId) {
        return service.downloadUrl(setId);
    }

    @DeleteMapping("/sets/{setId}/video")
    public void delete(@PathVariable Long setId) {
        service.delete(setId);
    }

    // The account's backed-up videos and how much of its 3 GB they use.
    @GetMapping("/set-videos")
    public SetVideoService.Listing list() {
        return service.list();
    }
}
