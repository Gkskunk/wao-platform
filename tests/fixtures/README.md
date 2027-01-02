# Civic browser test signal

The only input is FFmpeg's solid navy color generator. No camera, user material, audio, source files or third-party footage. This is test data, not a civic cut, rights record or public asset. Do not copy it into the generator, public directory or a real review. The helper reads the tracked bytes relative to its module, checks length and SHA-256 before use and fails on mismatch. Test execution needs no FFmpeg executable or network.

- File: civic-blank-10s.mp4, 36,103 bytes.
- SHA-256: 5fa60d073ca22613df8ce548c74a103a592920192bdbc23f61e9217239409dbc
- One H.264 Constrained Baseline video stream, 1920 × 1080, 24 fps, YUV420p, 240 identical frames, 10 seconds. No audio or subtitles.

## Regenerate for audit only

In a fresh empty directory with FFmpeg 9.1 and libx264, use:

    ffmpeg -hide_banner -nostdin -loglevel error -n \
      -f lavfi -i 'color=c=navy:s=1920x1080:r=24' -frames:v 240 \
      -map 0:v:0 -an -sn -dn -map_metadata -1 -c:v libx264 \
      -profile:v baseline -level:v 4.0 -pix_fmt yuv420p -threads 1 \
      -preset medium -crf 28 -g 48 -flags:v +bitexact -fflags +bitexact \
      -movflags +faststart civic-blank-10s.mp4
    shasum -a 256 civic-blank-10s.mp4
    ffprobe -v error -count_frames -show_streams civic-blank-10s.mp4
    ffmpeg -v error -i civic-blank-10s.mp4 -f framemd5 - | awk -F', ' '!/^#/ {print $NF}' | sort | uniq -c

The reference encode repeated byte-for-byte on the same Mac toolchain. Other encoder builds may differ. All 240 decoded frame checksums must equal the generated navy reference, d73f810650381d3af60f6bdf17657187. Do not automatically replace the checked-in bytes or update the pin after a mismatch.
