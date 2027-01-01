# Civic cinema technical review

Run locally with Python 3.11+, FFmpeg and FFprobe. Use a fresh private folder with a trusted edited MP4 and matching sidecars. Do not add media, receipts, contributor information or private evidence to this repository.

    python3 -B -m unittest discover -s scripts/civic-cinema
    python3 -B scripts/civic-cinema/check.py hero example.mp4

The adjacent files are `example.vtt` (plain WEBVTT, no cue IDs, millisecond precision, LF, blank line between cues) and `example.edl.csv` (recordIn,recordOut,stockID,srcIn,srcOut; seconds, exclusive ends, additional columns allowed). Use at least two distinct source IDs. Output is a JSON receipt on stdout plus one adjacent PNG per cue, never overwriting existing samples. Use a fresh copy for another run.

Both profiles require silent H.264 1920×1080 YUV420p at 24 fps average. A hero has five six-second shots: question, dated civic evidence, limit of that evidence, practical check, invitation to contribute to an unofficial proposed Wise Autonomous Organization (WAO). A preview has two five-second shots: question and evidence. Alternate detail and context using real moving material. Label illustrative footage throughout; never imply verified geography or official endorsement.

The checker counts decoded frames, validates cue and edit timing, performs a strict decode and extracts review frames. It does not infer truth, camera identity, visual quality, usage rights or permission to publish. Compare the images to the captions and review dated evidence and rights separately. The release result stays HOLD.
