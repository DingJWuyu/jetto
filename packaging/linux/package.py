"""Assemble a private Linux x86-64 folder from trusted local build inputs."""
import argparse
import binascii
import filecmp
import itertools
import json
from pathlib import Path
import re
import shutil
import stat
import struct
import subprocess
import sys


def regular(path):
    info = path.lstat()
    if not stat.S_ISREG(info.st_mode) or not info.st_size:
        raise ValueError(f'Expected a nonempty regular file: {path.name}')
    return path


def text(path):
    value = regular(path).read_text(encoding='utf8')
    if not value.strip():
        raise ValueError(f'Empty text: {path.name}')
    return value


def valid_program(binary):
    h = binary.read(64)
    if (len(h) != 64 or h[:7] != b'\x7fELF\x02\x01\x01' or h[7] not in (0, 3)
            or h[16:18] not in (b'\x02\0', b'\x03\0') or h[18:20] != b'\x3e\0'
            or not any(h[24:32])):
        return False
    version, entry, table = struct.unpack_from('<IQQ', h, 20)
    header_size, stride, count = struct.unpack_from('<HHH', h, 52)
    program = struct.Struct('<IIQQQQQQ')
    size = binary.seek(0, 2)
    if (version != 1 or header_size != len(h) or stride != program.size
            or table < header_size or table + stride * count > size):
        return False
    binary.seek(table)
    executable_entry = False
    for _ in range(count):
        kind, flags, offset, address, _, length, memory, _ = program.unpack(binary.read(stride))
        if kind != 1:  # PT_LOAD
            continue
        if length > memory or offset + length > size:
            return False
        if flags & 1 and address <= entry < address + length:  # PF_X
            executable_entry = True
    return executable_entry


def check_program(path):
    with regular(path).open('rb') as binary:
        if not valid_program(binary):
            raise ValueError(f'{path.name} needs an x86-64 Linux executable')


def inventory(markdown):
    result = {'Rust': {}, 'Interface': {}}
    expected = dict.fromkeys(result, 0)
    section = None
    for line in markdown.splitlines():
        if line.startswith('### '):
            section = line[4:]
        if line.startswith('**Only for building'):
            section = None
        if section not in result:
            continue
        count = re.fullmatch(r'\*\*In the .+ app: (\d+)\*\*', line)
        if count:
            expected[section] += int(count[1])
        row = re.fullmatch(r'\| \[([@a-zA-Z0-9_./-]+)\]\(.+\) ([^ ]+) \| (.+) \|', line)
        if row:
            name, version, license_id = row.groups()
            if not re.fullmatch(r'(?:@[\w.-]+/)?[\w-][\w.-]*', name):
                raise ValueError('Unsafe package name')
            result[section][name, version] = license_id
    if not all(result.values()) or any(len(rows) != expected[key] for key, rows in result.items()):
        raise ValueError('Incomplete package inventory')
    return result


# The fonts and PDF.js are only needed to build, but they end up in the app. The same as in ../licences.mjs.
def in_app(name, record):
    return not record.get('dev') or name.startswith('@fontsource') or name == 'pdfjs-dist'


def check_ui(root, reviewed):
    packages = json.loads(text(root / 'ui/package-lock.json'))['packages']
    locked = {}
    for location, record in packages.items():
        name = location.rsplit('node_modules/', 1)[-1]
        if location and in_app(name, record):
            locked[name, record['version']] = record.get('license')
    if reviewed != locked:
        raise ValueError('UI lock file and inventory disagree')


PROGRAMS = ('jetto', 'jetto-engine', 'jetto-dictation')


def valid_icon(png):
    # Check chunk boundaries and checksums before copying the trusted build asset.
    if not png.startswith(b'\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\0\0\x01\0\0\0\x01\0\x08\x06'):
        return False
    pos, image = 8, False
    while pos + 12 <= len(png):
        size = int.from_bytes(png[pos:pos + 4], 'big')
        kind = png[pos + 4:pos + 8]
        end = pos + 8 + size
        if end + 4 > len(png) or binascii.crc32(png[pos + 4:end]) != int.from_bytes(png[end:end + 4], 'big'):
            return False
        pos = end + 4
        if kind == b'IEND':
            return image and size == 0 and pos == len(png)
        if kind == b'IDAT' and size:
            image = True
    return False


def electron_files(folder):
    # build.ts starts with a clean folder. Keep all of it, including locales and spelling dictionaries.
    if not stat.S_ISDIR(folder.lstat().st_mode):
        raise ValueError('Expected the folder of the Electron build')
    files = []
    for path in sorted(folder.rglob('*')):
        name = path.relative_to(folder)
        if name.parts[0] in ('jetto-dictation', 'LICENSE.txt', 'THIRD_PARTY.md', 'third-party.txt',
                             'jetto.png', 'dev.jetto.desktop') or name.as_posix() == 'resources/default_app.asar':
            raise ValueError(f'Unexpected file in the Electron build: {name}')
        if not stat.S_ISDIR(path.lstat().st_mode):
            files.append(regular(path))
    for name in ('resources/app.asar', 'locales/en-US.pak', 'icudtl.dat', 'resources.pak', 'libffmpeg.so',
                 'LICENSE', 'LICENSES.chromium.html'):
        regular(folder / name)
    for name in ('chrome-sandbox', 'chrome_crashpad_handler'):
        check_program(folder / name)
    return files


def package(root, binaries, speech, destination):
    # Desktop Exec is a field-code format, not a shell. Spaces are quoted.
    out = destination.parent.resolve(strict=True) / destination.name
    path = out.as_posix()
    if re.search(r'[\x00-\x1f\x7f"\\`$%=]', path):
        raise ValueError('Choose a simpler folder name for the desktop entry')
    programs = [binaries / PROGRAMS[0], binaries / PROGRAMS[1], speech]
    files = electron_files(binaries)
    for program in programs:
        check_program(program)
    for one, other in itertools.combinations(programs, 2):
        if filecmp.cmp(one, other, shallow=False):
            raise ValueError(f'{one.name} and {other.name} are identical')
    icon = regular(root / 'apps/window/icons/icon.png').read_bytes()
    if not valid_icon(icon):
        raise ValueError('Expected the complete 256 pixel RGBA Jetto PNG')
    license_file = regular(root / 'LICENSE')
    list_file = root / 'THIRD_PARTY.md'
    reviewed = inventory(text(list_file))
    check_ui(root, reviewed['Interface'])
    entry = ('[Desktop Entry]\nType=Application\nName=Jetto\nComment=Work with coding agents\n'
             f'Exec="{path}/jetto"\nIcon={path}/jetto.png\nTerminal=false\nCategories=Development;\n')
    out.mkdir(mode=0o700)
    (out / 'jetto.png').write_bytes(icon)
    for source, name in [(license_file, 'LICENSE.txt'), (list_file, 'THIRD_PARTY.md')]:
        shutil.copyfile(source, out / name)
    for source in files:
        if source in programs:
            continue
        target = out / source.relative_to(binaries)
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(source, target)
        target.chmod(0o755 if source.stat().st_mode & 0o111 else 0o644)
    # The shared generator checks the dictionaries in the folder it writes to.
    subprocess.run(['node', root / 'packaging/licences.mjs', '--linux',
                    '--texts', out / 'third-party.txt'], check=True)
    text(out / 'third-party.txt')
    for program, name in zip(programs, PROGRAMS):
        target = out / name
        shutil.copyfile(program, target)
        target.chmod(0o755)
    (out / 'dev.jetto.desktop').write_text(entry, encoding='utf8', newline='\n')
    return out


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('binaries', type=Path)
    parser.add_argument('speech', type=Path, help='The jetto-dictation executable')
    parser.add_argument('destination', type=Path)
    args = parser.parse_args()
    if sys.platform != 'linux':
        parser.error('Create the folder on Linux so the paths and executable bits are correct.')
    try:
        print(package(Path(__file__).resolve().parents[2], args.binaries, args.speech, args.destination))
    except (OSError, ValueError, KeyError, subprocess.CalledProcessError) as error:
        parser.error(str(error))
