"""The menu entry that the AppImage and the unpacked archive make for one user."""
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import unittest

HERE = Path(__file__).resolve().parent


def started(entry):
    """The program an entry starts, read as the desktop entry standard says: first the text, then the quotes."""
    line = next(x[5:] for x in entry.splitlines() if x.startswith('Exec='))
    value = re.sub(r'\\(.)', lambda m: {'s': ' ', 'n': '\n', 't': '\t', 'r': '\r'}.get(m[1], m[1]), line)
    assert value[0] == value[-1] == '"' and not re.search(r'(?<!\\)(?:\\\\)*["`$]', value[1:-1]), value
    return re.sub(r'\\(["`$\\])', r'\1', value[1:-1]).replace('%%', '%')


@unittest.skipUnless(os.name == 'posix' and shutil.which('readlink'), 'needs a Unix shell')
class Menu(unittest.TestCase):
    def setUp(self):
        self.top = Path(tempfile.mkdtemp(prefix='jetto menu '))
        self.addCleanup(shutil.rmtree, self.top)
        self.home = self.top / 'home'
        self.home.mkdir()
        self.entry = self.home / '.local/share/applications/dev.jetto.desktop'
        self.icon = self.home / '.local/share/icons/hicolor/256x256/apps/dev.jetto.png'

    def run_it(self, *command, **more):
        return subprocess.run(command, env={'HOME': str(self.home), 'PATH': os.environ['PATH'], **more},
                              stdin=subprocess.DEVNULL, capture_output=True, text=True)

    def folder(self, name):
        place = self.top / name
        place.mkdir()
        shutil.copyfile(HERE / 'menu.sh', place / 'add-to-menu')
        (place / 'jetto').write_text('#!/bin/sh\n')
        (place / 'jetto').chmod(0o755)
        (place / 'jetto.png').write_bytes(b'picture')
        return place

    def test_a_folder_with_any_name_starts_from_the_menu_and_leaves_it_again(self):
        for name in ['Jetto', 'My apps', 'a "b" $HOME `id` 100% \\ done']:
            place = self.folder(name)
            done = self.run_it('sh', str(place / 'add-to-menu'))
            self.assertEqual(done.returncode, 0, done.stderr)
            self.assertEqual(started(self.entry.read_text()), str(place / 'jetto'))
            self.assertEqual(self.icon.read_bytes(), b'picture')
            if shutil.which('desktop-file-validate'):
                self.assertEqual(self.run_it('desktop-file-validate', str(self.entry)).stdout, '')
            self.assertEqual(self.run_it('sh', str(place / 'add-to-menu'), '--remove').returncode, 0)
            self.assertFalse(self.entry.exists() or self.icon.exists())

    def test_it_writes_nothing_without_the_program_or_with_a_word_it_does_not_know(self):
        place = self.folder('Jetto')
        self.assertEqual(self.run_it('sh', str(place / 'add-to-menu'), '--help').returncode, 2)
        (place / 'jetto').unlink()
        self.assertEqual(self.run_it('sh', str(place / 'add-to-menu')).returncode, 1)
        self.assertEqual(list(self.home.iterdir()), [])

    def archive(self):
        place = self.folder('Jetto ü with spaces')
        (place / 'app').mkdir()
        shutil.copyfile(HERE / 'launcher.sh', place / 'jetto')
        shutil.copyfile(HERE / 'portable.sh', place / 'app/portable.sh')
        return place

    def test_the_archive_launcher_keeps_the_arguments_and_exit_status(self):
        place = self.archive()
        exe = place / 'app/jetto'
        exe.write_text('#!/bin/sh\nprintf "%s\\n" "$@"\nexit 17\n')
        exe.chmod(0o755)
        args = ('--tray', 'a b', '', '$HOME', '*')
        result = self.run_it(str(place / 'jetto'), *args)
        self.assertEqual(result.returncode, 17, result.stderr)
        self.assertEqual(result.stdout.splitlines(), list(args))
        self.assertFalse((self.home / '.jetto').exists())

    @unittest.skipUnless(shutil.which('flock'), 'needs flock')
    def test_the_launcher_waits_before_loading_the_old_program(self):
        import fcntl
        place = self.archive()
        launcher, program = place / 'jetto', place / 'app/jetto'
        for data in [self.home / '.jetto', self.top / 'another home']:
            env = {'HOME': str(self.home), 'PATH': os.environ['PATH']}
            if data.parent != self.home:
                env['JETTO_DATA'] = str(data)
            lock = data / 'update/working.lock'
            lock.parent.mkdir(parents=True)
            program.write_text('#!/bin/sh\necho old\n')
            program.chmod(0o755)
            with lock.open('w') as held:
                fcntl.flock(held, fcntl.LOCK_EX)
                for mode in ('--version', '--finish-update'):
                    self.assertEqual(subprocess.check_output([launcher, mode], env=env, timeout=5), b'old\n')
                with subprocess.Popen([launcher, '--tray'], env=env, stdout=subprocess.PIPE) as child:
                    try:
                        with self.assertRaises(subprocess.TimeoutExpired):
                            child.wait(timeout=0.3)
                        program.write_text('#!/bin/sh\necho new\n')
                    finally:
                        fcntl.flock(held, fcntl.LOCK_UN)
                    self.assertEqual(child.communicate(timeout=5)[0], b'new\n')

    def test_both_launchers_name_all_missing_libraries_and_use_one_available_dialog(self):
        tools = self.top / 'tools'
        tools.mkdir()
        for name in ('readlink', 'dirname'):
            (tools / name).symlink_to(shutil.which(name))
        (tools / 'ldd').write_text(
            '#!/bin/sh\n'
            'printf "%s\\n" "libnspr4.so => not found" "libc.so.6 => /lib/libc.so.6 (0x123)" "libnss3.so => not found"\n')
        (tools / 'ldd').chmod(0o755)
        dialogs = ['zenity', 'kdialog', 'notify-send', 'xmessage']
        for name in dialogs:
            (tools / name).write_text('#!/bin/sh\nprintf "%s\\n" "${0##*/}" "$*"\n')
            (tools / name).chmod(0o755)
        for dialog in [*dialogs, None]:
            for starter, folder in [('launcher.sh', 'app'), ('AppRun', 'usr/lib/jetto')]:
                with self.subTest(starter=starter, dialog=dialog):
                    lib = self.home / folder
                    lib.mkdir(parents=True, exist_ok=True)
                    shutil.copyfile(HERE / 'portable.sh', lib / 'portable.sh')
                    shutil.copyfile(HERE / starter, self.home / 'start')
                    (lib / 'jetto').write_text('#!/bin/sh\necho started\n')
                    (lib / 'jetto').chmod(0o755)
                    result = self.run_it('/bin/sh', self.home / 'start', PATH=str(tools))
                    self.assertEqual(result.returncode, 127, result.stderr)
                    self.assertEqual(len(result.stderr.splitlines()), 1)
                    self.assertIn("Jetto can't start.", result.stderr)
                    self.assertIn('libnspr4.so, libnss3.so', result.stderr)
                    self.assertNotIn('libc.so.6', result.stderr)
                    self.assertIn('package manager', result.stderr)
                    if dialog:
                        tool, message = result.stdout.splitlines()
                        self.assertEqual(tool, dialog)
                        self.assertIn(result.stderr.strip(), message)
                    else:
                        self.assertEqual(result.stdout, '')
                    for mode in ('--version', '--finish-update'):
                        silent = self.run_it('/bin/sh', self.home / 'start', mode, PATH=str(tools))
                        self.assertEqual(silent.returncode, 127)
                        self.assertEqual(silent.stderr, result.stderr)
                        self.assertEqual(silent.stdout, '', 'an update check must not open a dialog')
            if dialog:
                (tools / dialog).unlink()

    def test_the_appimage_names_itself_and_not_its_temporary_folder(self):
        inside = self.top / 'mount'
        lib = inside / 'usr/lib/jetto'
        lib.mkdir(parents=True)
        shutil.copyfile(HERE / 'menu.sh', lib / 'add-to-menu')
        shutil.copyfile(HERE / 'AppRun', inside / 'AppRun')
        (inside / 'dev.jetto.png').write_bytes(b'picture')
        image = self.top / 'Jetto linux.AppImage'
        image.write_bytes(b'image')
        image.chmod(0o755)
        run = lambda *a, **more: self.run_it('sh', str(inside / 'AppRun'), *a, APPDIR=str(inside), **more)
        self.assertEqual(run('--add-to-menu').returncode, 1)
        done = run('--add-to-menu', APPIMAGE=str(image))
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertEqual(started(self.entry.read_text()), str(image))
        self.assertEqual(run('--remove-from-menu', APPIMAGE=str(image)).returncode, 0)
        self.assertFalse(self.entry.exists())


if __name__ == '__main__':
    unittest.main()
