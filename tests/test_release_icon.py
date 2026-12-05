"""Verify the checked-in Windows icon and the launcher that Go links from it."""
import io
import os
import subprocess
import tempfile
import unittest
from pathlib import Path

from PIL import Image

from scripts.package_release import ICON_PATH, ICON_SIZES, ROOT, generate_icon, read_ico_frames, read_pe_icon_frames


class ReleaseIconTest(unittest.TestCase):
    @unittest.skipUnless(os.name == "nt", "PE resources are read using Windows APIs")
    def test_launcher_embeds_default_theme_ico(self):
        sizes = set(ICON_SIZES)
        with tempfile.TemporaryDirectory() as directory:
            generated = Path(directory) / "generated.ico"
            metadata = generate_icon(generated, "1.6.7")
            generated_bytes = generated.read_bytes()
            launcher = Path(directory) / "datagrab.exe"
            subprocess.run(
                ["go", "build", "-o", str(launcher), "./cmd/groxy-desk"],
                cwd=ROOT,
                env={**os.environ, "CGO_ENABLED": "0", "GOOS": "windows", "GOARCH": "amd64"},
                check=True,
            )
            embedded = read_pe_icon_frames(launcher, group_id=metadata["resource_id"])

        self.assertEqual(set(embedded), sizes)
        self.assertEqual(embedded, read_ico_frames(generated_bytes))
        self.assertEqual(ICON_PATH.read_bytes(), generated_bytes)
        self.assertEqual(ICON_PATH.with_name("groxy-desk.ico").read_bytes(), generated_bytes)
        accent = bytes.fromhex(metadata["accent"][1:])
        with Image.open(ICON_PATH) as ico:
            self.assertEqual(ico.ico.sizes(), {(size, size) for size in sizes})
            for size, png in embedded.items():
                with self.subTest(size=size), Image.open(io.BytesIO(png), formats=["PNG"]) as frame:
                    self.assertEqual(frame.size, (size, size))
                    self.assertEqual(frame.mode, "RGBA")
                    self.assertIn((*accent, 255), {rgba for _, rgba in frame.getcolors(size * size)})
                    self.assertEqual(ico.ico.getimage(frame.size).tobytes(), frame.tobytes())


if __name__ == "__main__":
    unittest.main()
