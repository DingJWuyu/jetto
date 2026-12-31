"""Synthetic inputs only. No package is launched or installed."""
import json
import os
import struct
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from package import check_ui, inventory, package


class ThisRepository(unittest.TestCase):
    def test_the_interface_list_is_that_of_the_lock_file(self):
        root = Path(__file__).resolve().parents[2]
        reviewed = inventory((root / 'THIRD_PARTY.md').read_text(encoding='utf8'))
        check_ui(root, reviewed['Interface'])
        self.assertIn('pdfjs-dist', [name for name, _ in reviewed['Interface']])


class DirectoryTests(unittest.TestCase):
    def setUp(self):
        area = tempfile.TemporaryDirectory(dir=Path(__file__).resolve().parent)
        self.addCleanup(area.cleanup)
        self.root = root = Path(area.name)
        self.out = root / 'Équipe 4' / 'Jetto beta'
        self.out.parent.mkdir()
        self.bin = root / 'release'
        self.bin.mkdir()
        (root / 'LICENSE').write_text('app licence', encoding='utf8')
        (root / 'THIRD_PARTY.md').write_text('### Rust\n\n**In the Linux app: 1**\n'
            + '| [transcribe-cpp-sys](example) 1.0.0 | MIT |\n'
            + '### Interface\n**In the Windows app: 1**\n| [react](example) 2.0.0 | MIT |\n', encoding='utf8')
        (root / 'ui').mkdir()
        (root / 'ui/package-lock.json').write_text(json.dumps({'packages': {
            '': {}, 'node_modules/react': {'version': '2.0.0', 'license': 'MIT'},
            'node_modules/dev': {'version': '1.0.0', 'license': 'MIT', 'dev': True},
        }}), encoding='utf8')
        self.icon = root / 'apps/window/icons/icon.png'
        self.icon.parent.mkdir(parents=True)
        self.icon.write_bytes((Path(__file__).resolve().parents[2] / 'apps/window/icons/icon.png').read_bytes())
        self.speech = root / 'jetto-dictation'
        for name in ('jetto', 'jetto-engine', 'jetto-dictation', 'chrome-sandbox', 'chrome_crashpad_handler'):
            h = bytearray(64)
            h[:7] = b'\x7fELF\x02\x01\x01'
            h[16:20] = b'\x03\0\x3e\0'
            struct.pack_into('<IQQ', h, 20, 1, 0x400000 + 120, 64)
            struct.pack_into('<HHH', h, 52, 64, 56, 1)
            size = 120 + len(name)
            segment = struct.pack('<IIQQQQQQ', 1, 5, 0, 0x400000, 0, size, size, 4096)
            file = self.speech if name == 'jetto-dictation' else self.bin / name
            file.write_bytes(h + segment + name.encode())
            file.chmod(0o755)
        (root / 'private.txt').write_text('unrelated')
        for name in ('locales/en-US.pak', 'resources/app.asar', 'resources/dictionaries/en-US.bdic',
                     'resources/dictionaries/LICENSE', 'resources/dictionaries/COPYING',
                     'libffmpeg.so', 'icudtl.dat', 'resources.pak', 'LICENSE', 'LICENSES.chromium.html'):
            file = self.bin / name
            file.parent.mkdir(parents=True, exist_ok=True)
            file.write_bytes(name.encode())

    def build(self):
        package(self.root, self.bin, self.speech, self.out)

    def test_electron_keeps_the_build_tree_and_adds_only_speech_and_the_notices(self):
        def notices(args, check):
            self.assertTrue(check)
            self.assertIn('--linux', args)
            file = Path(args[args.index('--texts') + 1])
            self.assertTrue((file.parent / 'resources/dictionaries/LICENSE').is_file())
            file.write_text('Linux notices', encoding='utf8')

        with patch('subprocess.run', side_effect=notices) as generate:
            self.build()
        generate.assert_called_once()
        for file in self.bin.rglob('*'):
            if file.is_file():
                copy = self.out / file.relative_to(self.bin)
                self.assertEqual(copy.read_bytes(), file.read_bytes())
                if os.name == 'posix':
                    self.assertEqual(copy.stat().st_mode & 0o7777, 0o755 if file.stat().st_mode & 0o111 else 0o644)
        self.assertEqual((self.out / 'jetto-dictation').read_bytes(), self.speech.read_bytes())
        self.assertEqual((self.out / 'third-party.txt').read_text(), 'Linux notices')
        self.assertFalse((self.out / 'private.txt').exists())
        entry = (self.out / 'dev.jetto.desktop').read_text(encoding='utf8').splitlines()
        self.assertIn(f'Exec="{self.out.as_posix()}/jetto"', entry)
        self.assertIn(f'Icon={self.out.as_posix()}/jetto.png', entry)
        self.assertIn('Terminal=false', entry)
        self.assertEqual((self.out / 'jetto.png').read_bytes(), self.icon.read_bytes())
        self.assertEqual((self.out / 'LICENSE.txt').read_text(), 'app licence')

    def test_electron_needs_its_programs_resources_and_both_licences(self):
        for name in ('jetto-engine', 'chrome-sandbox', 'resources/app.asar', 'locales/en-US.pak',
                     'LICENSE', 'LICENSES.chromium.html', 'libffmpeg.so'):
            with self.subTest(name=name):
                path = self.bin / name
                path.rename(self.root / 'missing')
                with self.assertRaises((FileNotFoundError, ValueError)):
                    self.build()
                self.assertFalse(self.out.exists())
                (self.root / 'missing').rename(path)

    @unittest.skipUnless(os.name == 'posix', 'needs file links')
    def test_electron_refuses_links_empty_files_and_collisions_in_the_build_tree(self):
        for name, target in [('resources/link', self.root), ('link', self.speech),
                             ('resources/empty', None), ('jetto-dictation', None), ('third-party.txt', None)]:
            with self.subTest(name=name):
                path = self.bin / name
                if target:
                    path.symlink_to(target)
                else:
                    path.write_bytes(b'' if name == 'resources/empty' else b'other')
                with self.assertRaises(ValueError):
                    self.build()
                self.assertFalse(self.out.exists())
                path.unlink()

    def test_engine_must_not_be_another_copy_of_the_window(self):
        (self.bin / 'jetto-engine').write_bytes((self.bin / 'jetto').read_bytes())
        with self.assertRaisesRegex(ValueError, 'identical'):
            self.build()
        self.assertFalse(self.out.exists())

    def test_speech_program_must_be_there_and_be_its_own(self):
        speech = self.speech
        speech.write_bytes((self.bin / 'jetto-engine').read_bytes())
        with self.assertRaisesRegex(ValueError, 'identical'):
            self.build()
        speech.unlink()
        with self.assertRaises(FileNotFoundError):
            self.build()
        self.assertFalse(self.out.exists())

    def test_existing_folder_untouched(self):
        self.out.mkdir()
        marker = self.out / 'jetto'
        marker.write_text('leave me')
        with self.assertRaises(FileExistsError):
            self.build()
        self.assertEqual(marker.read_text(), 'leave me')
        self.assertEqual(len(list(self.out.iterdir())), 1)

    def test_reject_unsafe_desktop_paths(self):
        for leaf in ('bad\nExec=other', 'bad%f', 'bad=path', '$HOME', '`cmd`', 'a"b'):
            self.out = self.root / leaf
            with self.assertRaises(ValueError):
                self.build()

    def test_truncated_engine_cannot_be_packaged(self):
        engine = self.bin / 'jetto-engine'
        body = engine.read_bytes()
        for length in (64, 119, len(body) - 1):
            with self.subTest(length=length):
                engine.write_bytes(body[:length])
                with self.assertRaisesRegex(ValueError, 'x86-64'):
                    self.build()
                self.assertFalse(self.out.exists())

    def test_truncated_data_segment_after_valid_entry(self):
        desktop = self.bin / 'jetto'
        body = bytearray(desktop.read_bytes())
        struct.pack_into('<H', body, 56, 2)
        struct.pack_into('<Q', body, 24, 0x400000 + 176)
        struct.pack_into('<QQ', body, 96, len(body) + 56, len(body) + 56)
        data = struct.pack('<IIQQQQQQ', 1, 6, 4096, 0x401000, 0, 8, 8, 4096)
        desktop.write_bytes(body[:120] + data + body[120:])
        with self.assertRaisesRegex(ValueError, 'x86-64'):
            self.build()
        self.assertFalse(self.out.exists())

    def test_engine_needs_executable_file_bytes_at_entry(self):
        engine = self.bin / 'jetto-engine'
        body = engine.read_bytes()
        for offset, value in ((68, 4), (24, len(body)), (56, 0)):
            with self.subTest(offset=offset):
                engine.write_bytes(body[:offset] + bytes([value]) + body[offset + 1:])
                with self.assertRaisesRegex(ValueError, 'x86-64'):
                    self.build()
                self.assertFalse(self.out.exists())

    def test_wrong_platform_or_missing_engine(self):
        engine = self.bin / 'jetto-engine'
        for body in (b'MZ', b'\x7fELF', engine.read_bytes().replace(b'\x3e\x00', b'\xb7\x00')):
            engine.write_bytes(body)
            with self.assertRaises(ValueError):
                self.build()
            self.assertFalse(self.out.exists())
        engine.unlink()
        with self.assertRaises(FileNotFoundError):
            self.build()
        self.assertFalse(self.out.exists())

    def test_reject_incomplete_package_inventory(self):
        manifest = self.root / 'THIRD_PARTY.md'
        manifest.write_text(manifest.read_text().replace('Windows app: 1', 'Windows app: 2'))
        with self.assertRaisesRegex(ValueError, 'inventory'):
            self.build()
        self.assertFalse(self.out.exists())

    def test_reject_mismatch_between_ui_lock_and_reviewed_list(self):
        (self.root / 'ui/package-lock.json').write_text(json.dumps({'packages': {
            '': {}, 'node_modules/react': {'version': '2.0.0', 'license': 'MIT'},
            'node_modules/react-dom': {'version': '2.0.0', 'license': 'MIT'},
        }}), encoding='utf8')
        with self.assertRaisesRegex(ValueError, 'lock'):
            self.build()
        self.assertFalse(self.out.exists())

    def test_reject_broken_icon_before_creating_folder(self):
        png = self.icon.read_bytes()
        damaged = bytearray(png)
        damaged[damaged.index(b'IDAT') + 4] ^= 1
        for sample in (png[:26], png[:-12], damaged):
            with self.subTest(length=len(sample)):
                self.out = self.out.with_name(f'bad-icon-{len(sample)}')
                self.icon.write_bytes(sample)
                with self.assertRaisesRegex(ValueError, 'PNG'):
                    self.build()
                self.assertFalse(self.out.exists())

    def test_reject_missing_icon(self):
        self.icon.unlink()
        with self.assertRaises(FileNotFoundError):
            self.build()
        self.assertFalse(self.out.exists())


if __name__ == '__main__':
    unittest.main()
