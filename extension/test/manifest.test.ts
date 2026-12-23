import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { manifestProblems, pageProblems } from './checks';

const inFolder = (name: string): string => fileURLToPath(new URL(`../${name}`, import.meta.url));
const read = (name: string): string => readFileSync(inFolder(name), 'utf8');

const goodManifest = {
  manifest_version: 3,
  name: 'Sample',
  version: '0.1.0',
  description: 'Does nothing yet.',
  action: { default_popup: 'popup.html' },
};

const popupExists = (path: string): boolean => path === 'popup.html';

/** The problems of the good manifest with only the given entries changed. */
const manifestWith = (change: Record<string, unknown>): string[] =>
  manifestProblems(JSON.stringify({ ...goodManifest, ...change }), popupExists);

const goodPage = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Sample</title>
</head>
<body>
<h1>Sample</h1>
<p>Nothing to do yet.</p>
</body>
</html>
`;

/** The problems of the good page with the given text added to its body. */
const pageWith = (added: string): string[] => pageProblems(goodPage.replace('</body>', `${added}\n</body>`));

const reported = (text: string): unknown => expect.arrayContaining([expect.stringContaining(text)]);

describe('manifest check', () => {
  it('passes the real manifest, which names a page that exists', () => {
    expect(manifestProblems(read('manifest.json'), (path) => existsSync(inFolder(path)))).toEqual([]);
  });

  it('reports an added permission or site access', () => {
    expect(manifestWith({ permissions: ['storage'] })).toEqual(reported('"permissions"'));
    expect(manifestWith({ host_permissions: ['https://example.com/*'] })).toEqual(reported('"host_permissions"'));
  });

  it('reports a content script or a background script', () => {
    expect(manifestWith({ content_scripts: [{ js: ['a.js'] }] })).toEqual(reported('"content_scripts"'));
    expect(manifestWith({ background: { service_worker: 'a.js' } })).toEqual(reported('"background"'));
  });

  it('reports a second entry in action, or another popup', () => {
    expect(manifestWith({ action: { default_popup: 'popup.html', default_icon: 'a.png' } })).toEqual(
      reported('"default_icon"'),
    );
    expect(manifestWith({ action: { default_popup: 'other.html' } })).toEqual(reported('default_popup'));
    expect(manifestWith({ action: 'popup.html' })).toEqual(reported('action'));
  });

  it('reports a wrong manifest version', () => {
    expect(manifestWith({ manifest_version: 2 })).toEqual(reported('manifest_version'));
    expect(manifestWith({ manifest_version: '3' })).toEqual(reported('manifest_version'));
  });

  it('reports empty or missing text and unreadable input', () => {
    expect(manifestWith({ name: '' })).toEqual(reported('name'));
    expect(manifestWith({ description: '   ' })).toEqual(reported('description'));
    expect(manifestWith({ description: undefined })).toEqual(reported('description'));
    expect(manifestProblems('{ not json', popupExists)).toEqual(reported('JSON'));
    expect(manifestProblems('[]', popupExists)).toEqual(reported('object'));
  });

  it('accepts one to four whole numbers as a version and reports anything else', () => {
    for (const version of ['1', '0.1', '1.2.3.65535']) expect(manifestWith({ version })).toEqual([]);
    for (const version of ['', '0', '0.0.0', '1.2.3.4.5', '65536', '1.a', '1.', '01', 1]) {
      expect(manifestWith({ version }), String(version)).toEqual(reported('version'));
    }
  });

  it('reports a popup file that does not exist', () => {
    expect(manifestProblems(JSON.stringify(goodManifest), () => false)).toEqual(reported('does not exist'));
  });
});

describe('page check', () => {
  it('passes the real page', () => {
    expect(pageProblems(read('popup.html'))).toEqual([]);
  });

  it('passes the sample page the bad samples are made from', () => {
    expect(pageProblems(goodPage)).toEqual([]);
  });

  it('reports a script', () => {
    expect(pageWith('<script src="a.js"></script>')).toEqual(reported('<script'));
  });

  it('reports a remote image', () => {
    expect(pageWith('<img src="https://example.com/a.png">')).toEqual(reported('<img'));
  });

  it('reports a stylesheet link', () => {
    expect(pageWith('<link rel="stylesheet" href="https://example.com/a.css">')).toEqual(reported('<link'));
  });

  it('reports a meta refresh', () => {
    const refresh = '<meta http-equiv="refresh" content="0; url=https://example.com/">';
    expect(pageWith(refresh)).toEqual(reported('<meta'));
  });

  it('reports an event attribute or any other attribute', () => {
    expect(pageWith('<p onclick="go()">x</p>')).toEqual(reported('onclick'));
    expect(pageWith('<p style="background: url(a.png)">x</p>')).toEqual(reported('style'));
  });

  it('reports a form', () => {
    expect(pageWith('<form action="https://example.com/"></form>')).toEqual(reported('<form'));
  });

  it('reports a link to a supermarket', () => {
    expect(pageWith('<a href="https://www.newworld.co.nz/">shop</a>')).toEqual(reported('<a'));
  });

  it('reports a comment, an unquoted or repeated attribute and a stray "<"', () => {
    expect(pageWith('<!-- note -->')).toEqual(reported('<!--'));
    expect(pageProblems(goodPage.replace('lang="en"', 'lang=en'))).toEqual(reported('<html'));
    expect(pageProblems(goodPage.replace('charset="utf-8"', 'charset="utf-8" charset="ascii"'))).toEqual(
      reported('charset'),
    );
    expect(pageWith('<p>1 < 2</p>')).toEqual(reported('< 2'));
    expect(pageWith('<p')).toEqual(reported('<p'));
  });
});
