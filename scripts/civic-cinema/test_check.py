import unittest
from check import validate


class Cinema(unittest.TestCase):
    def setUp(self):
        self.stream = dict(codec_type="video", codec_name="h264", width=1920,
                           height=1080, avg_frame_rate="24/1", pix_fmt="yuv420p")

    def fixture(self, count=2, span=5):
        video = dict(self.stream, duration=count * span, nb_read_frames=count * span * 24)
        cues, rows = [], []
        for i in range(count):
            a, b = i * span, (i + 1) * span
            cues.append(f"00:00:{a:02}.000 --> 00:00:{b:02}.000\nExample")
            rows.append(dict(recordIn=a, recordOut=b, srcIn=0, srcOut=span, stockID=str(i)))
        return [video], cues, rows

    def test_profiles(self):
        self.assertEqual(validate("preview", *self.fixture()), [48, 168])
        self.assertEqual(validate("hero", *self.fixture(5, 6)), [72, 216, 360, 504, 648])

    def test_reject(self):
        for case in ("audio", "frames", "duration", "width", "empty", "gap",
                     "short", "source", "missing", "offset", "negative"):
            with self.subTest(case=case), self.assertRaises(ValueError):
                streams, cues, rows = self.fixture()
                if case == "audio":
                    streams.append(dict(codec_type="audio"))
                elif case == "frames":
                    streams[0]["nb_read_frames"] -= 1
                elif case == "duration":
                    streams[0]["duration"] = 10.1
                elif case == "width":
                    streams[0]["width"] = 1280
                elif case == "empty":
                    cues[0] = cues[0].replace("Example", "")
                elif case == "gap":
                    rows[1]["recordIn"] += 1
                elif case == "short":
                    rows[0]["srcOut"] -= 1
                elif case == "source":
                    rows[1]["stockID"] = "0"
                elif case == "missing":
                    cues.pop()
                elif case == "offset":
                    cues.reverse()
                elif case == "negative":
                    rows[0].update(srcIn=-1, srcOut=4)
                validate("preview", streams, cues, rows)
