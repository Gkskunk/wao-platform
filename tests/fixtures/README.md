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

## Why hosted film tests use Google Chrome

[Parity run 53322800850](https://github.com/Gkskunk/wao-platform/actions/runs/53322800850) reached the real media-error HOLD for all three positive widths and the wrong-duration check. The latter needs a decodable 10-second signal before the application can compare it to a 30-second declaration. The earlier test-time FFmpeg error was absent. The old config preferred CHROMIUM_PATH, then /usr/bin/chromium if present, otherwise Playwright's default headless browser. The log showed browser downloads but not the executable actually launched or the OS decoder. A missing specific codec library was not proven.

The [exact Ubuntu image inventory](https://github.com/actions/runner-images/blob/ubuntu26/20261220.41/images/ubuntu/Ubuntu2604-Readme.md) listed Google Chrome 159.0.8154.112 and Chromium 159.0.8154.0. [Playwright's browser guidance](https://playwright.dev/docs/browsers#media-codecs) recommends branded channels for codecs that vary by distribution and OS. Installed software alone is not evidence of decode support.

Parity requires preinstalled stable Chrome at Playwright's Linux channel path. Only civic-film.spec.mjs overrides the default launch options; an inherited executablePath must not silently select Chromium. The runner logs platform, architecture and browser version. The offline preflight uses the pinned bytes in a blob, requires play() to succeed and advancing presented frames at 1920 × 1080 over a 10-second duration. canPlayType is diagnostic only. Missing Chrome, media error, timeout or wrong metadata fails parity; there is no alternate codec, install, skip or fallback.

With project dependencies and stable Google Chrome installed, reproduce from the repository root:

    export WAO_FILM_BROWSER=chrome
    node tests/helpers/film-codec-preflight.mjs
    npm test
    npm run build
    CI=1 npm run test:e2e

Require the preflight and film suite to log the same Chrome version. Check all five film cases, including the malformed-byte HOLD with a matching manifest and the independent wrong-duration HOLD. A Mac pass does not certify the hosted Linux decoder.
