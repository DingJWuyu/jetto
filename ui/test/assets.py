"""Check what the window copies from ui/dist into app.asar after the Vite build."""
from html.parser import HTMLParser
from pathlib import Path
import re
import stat


def files(folder, expected=None):
    if not stat.S_ISDIR(folder.lstat().st_mode) or getattr(folder, 'is_junction', lambda: False)():
        raise ValueError(f'Expected a directory without links at {folder}')
    names = {entry.name for entry in folder.iterdir()}
    if expected is not None and names != expected:
        missing = expected - names
        if missing:
            raise ValueError(f'Missing {folder / min(missing)} ({len(missing)} missing in all).')
        raise ValueError(f'Unexpected file {folder / min(names - expected)}.')
    return names


def check(path):
    info = path.lstat()
    if not stat.S_ISREG(info.st_mode) or not info.st_size or info.st_nlink != 1:
        raise ValueError(f'Expected a nonempty file without links at {path}')


class Entry(HTMLParser):
    def __init__(self):
        super().__init__()
        self.scripts = []
        self.styles = []
        self.root = False

    def handle_starttag(self, tag, attrs):
        values = dict(attrs)
        if tag == 'script' and values.get('type') == 'module':
            self.scripts.append(values.get('src') or '')
        if tag == 'link' and values.get('rel') == 'stylesheet':
            self.styles.append(values.get('href') or '')
        if tag == 'div' and values.get('id') == 'root':
            self.root = True


def pdf_frame(pdf):
    # PDF.js picks a character map by name when it opens a document.
    maps = {path.name for path in Path('ui/node_modules/pdfjs-dist/cmaps').glob('*.bcmap')}
    frame = {'frame.html', 'frame.css', 'frame.js'}
    kinds = {'cmaps': ('.bcmap',), 'fonts': ('.pfb',), 'licences': ('.txt',), 'wasm': ('.wasm', '.icc')}
    files(pdf, frame | kinds.keys())
    for name in frame:
        check(pdf / name)
    for folder, extensions in kinds.items():
        names = files(pdf / folder, maps if folder == 'cmaps' else None)
        if not names or not all(name.endswith(extensions) for name in names):
            raise ValueError(f'Empty folder or unexpected file in {pdf / folder}')
        for name in names:
            check(pdf / folder / name)


def references(name, text):
    if name.endswith('.js'):
        yield from re.findall(r"""["'`]\./([^"'`\s]+\.(?:js|css|png|woff2))["'`]""", text)
        # Vite also uses new URL("image-hash.png", import.meta.url) for pictures and workers.
        for url in re.findall(r"""new URL\(\s*["'`]([^"'`\s]+)["'`]\s*,\s*import\.meta\.url\)""", text):
            yield url.removeprefix('./')
    if name.endswith('.css'):
        # Consume a whole quoted data URL before looking for another url().
        for parts in re.findall(r"""url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s]+))\s*\)""", text):
            url = ''.join(parts)
            if not url.startswith(('data:', '#')):
                yield url.removeprefix('./')


def inventory(dist):
    pages = {'index.html', 'stopped.html', 'listen.js'}
    files(dist, pages | {'assets', 'pdf'})
    for name in pages:
        check(dist / name)
    pdf_frame(dist / 'pdf')
    page = Entry()
    page.feed((dist / 'index.html').read_text(encoding='utf8'))
    page.close()
    if not (page.root and page.scripts and page.styles):
        raise ValueError('The interface needs a root, a script and a stylesheet.')

    pending = set()
    for urls, extension in [(page.scripts, '.js'), (page.styles, '.css')]:
        for url in urls:
            if not url.startswith('./assets/') or not url.endswith(extension):
                raise ValueError(f'Unexpected entry URL {url}')
            pending.add(url.removeprefix('./assets/'))
    assets = dist / 'assets'
    names = files(assets)
    for name in names:
        if not re.fullmatch(r'[a-zA-Z0-9._-]+\.(?:png|css|js|woff2)', name):
            raise ValueError(f'Unexpected asset name {name}')
        check(assets / name)

    seen = set()
    listens = False
    while pending:
        name = pending.pop()
        if name not in names:
            raise ValueError(f'Missing interface asset {name}')
        if name in seen:
            continue
        seen.add(name)
        if name.endswith(('.js', '.css')):
            text = (assets / name).read_text(encoding='utf8')
            pending.update(references(name, text))
            if name.endswith('.js') and 'listen.js' in text:
                listens = True
    if not listens:
        raise ValueError('Nothing reads listen.js.')
    if names != seen:
        raise ValueError(f'Unreachable interface assets {sorted(names - seen)}')
    return len(seen)


if __name__ == '__main__':
    try:
        count = inventory(Path('ui/dist'))
    except (OSError, ValueError) as error:
        raise SystemExit(f'Interface check failed. {error}') from None
    print(f'The interface reaches all {count} assets.')
