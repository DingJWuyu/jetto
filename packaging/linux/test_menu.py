"""The menu entry that the AppImage and the unpacked archive make for one user."""
import hashlib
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
        self.portable(place / 'app')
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

    @unittest.skipUnless(shutil.which('flock'), 'needs flock')
    def test_a_start_from_the_folder_that_the_update_exchanges_opens_the_new_program(self):
        import fcntl
        lock = self.home / '.jetto/update/working.lock'
        lock.parent.mkdir(parents=True)
        for command in ['./jetto', None]:
            with self.subTest(command=command):
                place, old = self.archive(), self.top / 'old'
                launcher, program = place / 'jetto', place / 'app/jetto'
                launcher.chmod(0o755)
                program.write_text('#!/bin/sh\necho old\n')
                program.chmod(0o755)
                with lock.open('w') as held:
                    fcntl.flock(held, fcntl.LOCK_EX)
                    with subprocess.Popen([command or launcher], cwd=place, env={'HOME': str(self.home), 'PATH': os.environ['PATH']},
                                          stdout=subprocess.PIPE, stderr=subprocess.PIPE) as child:
                        with self.assertRaises(subprocess.TimeoutExpired):
                            child.wait(timeout=0.3)
                        place.rename(old)
                        shutil.copytree(old, place)
                        program.write_text('#!/bin/sh\nreadlink -f . && echo new\n')
                        shutil.rmtree(old)
                        fcntl.flock(held, fcntl.LOCK_UN)
                        self.assertEqual(child.communicate(timeout=5)[0], b'/\nnew\n')
                shutil.rmtree(place)

    def portable(self, folder):
        script = (HERE / 'portable.sh').read_text()
        script = script.replace('/proc/sys/kernel/apparmor_restrict_unprivileged_userns', '"$HOME/restrict"')
        (folder / 'portable.sh').write_text(script.replace('/etc/apparmor.d/', '$HOME/'))

    def test_a_line_break_gets_directions_before_electron_tries_to_load_the_archive(self):
        dialog = self.top / 'zenity'
        dialog.write_text('#!/bin/sh\nprintf "%s\\n" "$*"\n')
        dialog.chmod(0o755)
        for name in ['my\napps', 'apps\r', 'apps\n']:
            with self.subTest(name=name):
                place = self.folder(name)
                (place / 'app').mkdir()
                shutil.copyfile(HERE / 'launcher.sh', place / 'jetto')
                self.portable(place / 'app')
                exe = place / 'app/jetto'
                exe.write_text('#!/bin/sh\necho started\n')
                exe.chmod(0o755)
                result = self.run_it('sh', place / 'jetto', PATH=str(self.top) + ':' + os.environ['PATH'])
                self.assertNotEqual(result.returncode, 0)
                self.assertIn('Move Jetto to a path without line breaks', result.stderr)
                self.assertIn(result.stderr.strip(), result.stdout)
                self.assertNotIn('started', result.stdout)

    def test_only_a_blocked_portable_copy_starts_without_the_sandbox(self):
        tools = self.top / 'tools'
        tools.mkdir()
        # A real setuid helper belongs only on the disposable Ubuntu machine.
        (tools / 'stat').write_text('#!/bin/sh\ntest "$1 $2" = "-Lc %u:%a" && cat "$3"\n')
        (tools / 'stat').chmod(0o755)
        setting = self.home / 'restrict'
        image = self.top / 'My café *{.AppImage'
        image.touch()
        for starter, folder in [('launcher.sh', 'app'), ('AppRun', 'usr/lib/jetto')]:
            with self.subTest(starter=starter):
                place = self.top / ('My café *{' + starter)
                lib = place / folder
                lib.mkdir(parents=True)
                self.portable(lib)
                exe, helper = lib / 'jetto', lib / 'chrome-sandbox'
                exe.write_text('#!/bin/sh\nprintf "%s\\n" "${JETTO_SANDBOX-unset}" "$@"\n')
                exe.chmod(0o755)
                launcher = place / 'start'
                shutil.copyfile(HERE / starter, launcher)
                path = image if starter == 'AppRun' else exe
                profile = self.home / ('dev.jetto.' + hashlib.sha256(bytes(path)).hexdigest()[:8])

                def check(blocked):
                    # The updater looks for its mode in the first argument.
                    for args in (['--tray', 'a b', '', '*'], ['--finish-update', '0.3.0', 'abc', '--open'], ['--version']):
                        result = self.run_it('sh', launcher, *args, PATH=str(tools) + ':' + os.environ['PATH'],
                                             APPIMAGE=str(image), APPDIR=str(place), JETTO_SANDBOX='blocked')
                        self.assertEqual(result.returncode, 0, result.stderr)
                        self.assertEqual(result.stdout.splitlines(),
                                         ['blocked', *args, '--no-sandbox'] if blocked else ['unset', *args])

                setting.unlink(missing_ok=True)
                check(False)
                setting.write_text('0\n')
                check(False)
                setting.write_text('1\n')
                check(True)
                for owner_mode in ('0:755', '1000:4755', '0:4777', '0:4755'):
                    helper.write_text(owner_mode)
                    check(owner_mode != '0:4755')
                helper.unlink()
                profile.touch()
                check(False)
                profile.unlink()
                check(True)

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
