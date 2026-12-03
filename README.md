# PDF Translator

A Chrome extension that translates an open PDF right on its pages, the way "Translate page" translates websites.
The PDF opens in the extension's own PDF.js-based viewer, the text is translated by Chrome's built-in Translator API
(on device, with no API keys or third-party services), and the translation is laid over the original paragraphs.

## Installation

Install PDF Translator from the [Chrome Web Store][store]. It requires Chrome 138 or later.
To translate local files (`file://`), turn on "Allow access to file URLs" in the extension's details
in `chrome://extensions`.

[store]: https://chromewebstore.google.com/detail/pdf-translator/gneonlpgelclgjmkngdebdbpemloiffo

## Usage

Open a PDF and click the extension icon or choose "Translate PDF" in the context menu. The document opens
in the extension's viewer, its language is detected automatically, and the translation appears as the pages render.
The target language defaults to the browser language.

The first time you open a PDF from a site, the viewer asks for access to that site: the extension downloads the file
again and reads only the sites you allowed.

On the first translation Chrome downloads the translator library and the model for the language pair (about 80 MB),
which takes up to a couple of minutes.

The interface is available in English and Russian and follows the browser language.

## Limitations

- Scans without a text layer aren't translated: there is no OCR.
- Paragraphs are assembled from line geometry, so complex layouts (formulas, dense tables, rotated text)
  are translated partially or left as is.
- The translation is drawn black on white, without the bold and italics of the original font.
- A PDF embedded in a page from another site is found only if access to that site was granted before.

## Development

```sh
npm install
```

`npm install` downloads pdfjs-dist and copies the files the extension needs into `extension/vendor/pdfjs`.
To run the extension from source, open `chrome://extensions`, turn on "Developer mode", click "Load unpacked"
and select the `extension` folder.

`npm test` runs the unit tests, `npm run build` packs the `extension` folder into `pdf-translator.zip`.

## Releasing

Bump `version` in `extension/manifest.json`, commit it and push a tag with the same version:

```sh
git tag v0.2.0
git push origin v0.2.0
```

The `Release` workflow runs the tests, checks that the tag matches the manifest version, uploads the package
to the Chrome Web Store, submits it for review and attaches the ZIP to a GitHub release. It needs
a one-time setup described in [docs/releasing.md](docs/releasing.md).

## License

[MIT](LICENSE). PDF.js, which `npm install` copies into the extension, is licensed under Apache-2.0.
