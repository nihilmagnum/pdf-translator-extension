# PDF Translator

A Chrome extension that translates an open PDF right on its pages, the way "Translate page" translates websites.
The PDF opens in the extension's own PDF.js-based viewer, the text is translated by Chrome's built-in Translator API
(on device, with no API keys or third-party services), and the translation is laid over the original paragraphs.

## Installation

```sh
npm install
```

`npm install` downloads pdfjs-dist and copies the files the extension needs into `extension/vendor/pdfjs`.

Then open `chrome://extensions`, turn on "Developer mode", click "Load unpacked" and select the `extension` folder.
To translate local files (`file://`), turn on "Allow access to file URLs" on the extension's card.

Requires Chrome 138 or later.

## Usage

Open a PDF and click the extension icon or choose "Translate PDF" in the context menu. The document opens
in the extension's viewer, its language is detected automatically, and the translation appears as the pages render.
The first time you open a PDF from a site, the viewer asks for access to that site: the extension downloads the file
again and reads only the sites you allowed. Password-protected PDFs ask for the password.
It translates between any of the languages supported by Chrome's built-in translator; the target language defaults
to the browser language. The languages and the Original / Translation switch are on the top toolbar, along with
the page number, zoom and a button to download the original file. On the left are page thumbnails and the outline,
if the PDF has one.

The interface is available in English and Russian and follows the browser language.

On the first translation Chrome downloads the translator library and the model for the language pair (about 80 MB),
which takes up to a couple of minutes.

## Limitations

- Scans without a text layer aren't translated: there is no OCR.
- Paragraphs are assembled from line geometry, so complex layouts (formulas, dense tables, rotated text)
  are translated partially or left as is.
- The translation is drawn black on white, without the bold and italics of the original font.
- A PDF embedded in a page from another site is found only if access to that site was granted before.

## Development

`npm test` runs the unit tests.

## License

[MIT](LICENSE). PDF.js, which `npm install` copies into the extension, is licensed under Apache-2.0.
