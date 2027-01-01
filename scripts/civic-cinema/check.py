"""Offline technical review. No network, publishing or approval operation."""
import argparse
import csv
import hashlib
import json
from pathlib import Path
import subprocess


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def validate(kind, streams, cues, rows):
    count, span = {"hero": (5, 6), "preview": (2, 5)}[kind]
    require(len(streams) == 1, "expected one silent video stream")
    video = streams[0]
    expected = dict(codec_type="video", codec_name="h264", width=1920,
                    height=1080, avg_frame_rate="24/1", pix_fmt="yuv420p")
    require(all(video.get(k) == v for k, v in expected.items()), "video profile")
    require(float(video["duration"]) == count * span, "duration")
    require(int(video["nb_read_frames"]) == count * span * 24, "frame count")
    require(len(rows) == len(cues) == count, "beat count")
    for i, (cue, row) in enumerate(zip(cues, rows)):
        a, b = i * span, (i + 1) * span
        stamp = f"00:00:{a:02}.000 --> 00:00:{b:02}.000"
        require(cue.startswith(stamp + "\n") and cue[len(stamp):].strip(), "cue")
        require((int(row["recordIn"]), int(row["recordOut"])) == (a, b), "timeline")
        start = float(row["srcIn"])
        require(start >= 0 and float(row["srcOut"]) - start == span, "source range")
        require(row["stockID"].strip(), "missing stock reference")
    require(len({r["stockID"] for r in rows}) >= 2, "one source only")
    return [24 * (i * span + span // 2) for i in range(count)]


def digest(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def check(path, kind):
    path = path.resolve(strict=True)
    require(path.is_file() and path.suffix == ".mp4", "local MP4 required")
    probe = subprocess.check_output([
        "ffprobe", "-v", "error", "-protocol_whitelist", "file", "-f", "mov",
        "-count_frames", "-show_streams", "-of", "json", str(path)])
    streams = json.loads(probe)["streams"]
    vtt = path.with_suffix(".vtt").read_text(encoding="utf-8").strip().split("\n\n")
    require(vtt[0] == "WEBVTT", "caption header")
    with path.with_suffix(".edl.csv").open(encoding="utf-8") as f:
        frames = validate(kind, streams, vtt[1:], list(csv.DictReader(f)))
    base = ["ffmpeg", "-nostdin", "-v", "error", "-xerror", "-protocol_whitelist",
            "file", "-f", "mov", "-i", str(path)]
    subprocess.run(base + ["-f", "null", "-"], check=True)
    samples = []
    for frame in frames:
        image = subprocess.check_output(base + [
            "-vf", f"select=eq(n\\,{frame}),scale=640:360", "-frames:v", "1",
            "-f", "image2pipe", "-c:v", "png", "-"])
        require(image.startswith(b"\x89PNG"), "sample missing")
        sample = path.with_suffix(f".f{frame:03}.png")
        with sample.open("xb") as f:
            f.write(image)
        samples.append(dict(frame=frame, file=sample.name, sha256=digest(sample)))
    return dict(file=path.name, sha256=digest(path), profile=kind, decode="pass",
                seconds=float(streams[0]["duration"]), frames=int(streams[0]["nb_read_frames"]),
                size=[1920, 1080], fps=24, audio=False, samples=samples, release="HOLD")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("kind", choices=["hero", "preview"])
    parser.add_argument("file", type=Path)
    args = parser.parse_args()
    print(json.dumps(check(args.file, args.kind), indent=2))
