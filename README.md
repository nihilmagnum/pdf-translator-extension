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

`npm test` runs the unit tests, `npm run build` packs the `extension` folder into `pdf-translator.zip`.

## Releasing

Bump `version` in `extension/manifest.json`, commit it and push a tag with the same version:

```sh
git tag v0.2.0
git push origin v0.2.0
```

The `Release` workflow runs the tests, checks that the tag matches the manifest version, uploads the package
to the Chrome Web Store, submits it for review and attaches the ZIP to a GitHub release.

The workflow signs in to the Chrome Web Store API as a Google Cloud service account through Workload Identity
Federation, so the repository stores no keys. Only `v*` tags of this repository can sign in: the pool checks
the repository and owner by their numeric IDs, which GitHub never reuses, unlike names. One-time setup,
in a Google Cloud project of your choice:

```sh
PROJECT_ID=your-project-id
REPO=nihilmagnum/pdf-translator-extension
REPO_ID=$(gh api "repos/$REPO" --jq .id)
OWNER_ID=$(gh api "repos/$REPO" --jq .owner.id)
SERVICE_ACCOUNT=chrome-web-store-publisher@$PROJECT_ID.iam.gserviceaccount.com

gcloud services enable chromewebstore.googleapis.com iamcredentials.googleapis.com sts.googleapis.com \
  --project "$PROJECT_ID"
gcloud iam service-accounts create chrome-web-store-publisher --project "$PROJECT_ID"
gcloud iam workload-identity-pools create github --project "$PROJECT_ID" --location global
gcloud iam workload-identity-pools providers create-oidc pdf-translator --project "$PROJECT_ID" --location global \
  --workload-identity-pool github \
  --issuer-uri https://token.actions.githubusercontent.com \
  --attribute-mapping "google.subject=assertion.sub,attribute.repository_id=assertion.repository_id" \
  --attribute-condition "assertion.repository_id == '$REPO_ID' && assertion.repository_owner_id == '$OWNER_ID' \
&& assertion.ref.startsWith('refs/tags/v')"
POOL=$(gcloud iam workload-identity-pools describe github --project "$PROJECT_ID" --location global \
  --format 'value(name)')
gcloud iam service-accounts add-iam-policy-binding "$SERVICE_ACCOUNT" --project "$PROJECT_ID" \
  --role roles/iam.workloadIdentityUser \
  --member "principalSet://iam.googleapis.com/$POOL/attribute.repository_id/$REPO_ID"

gh variable set GCP_SERVICE_ACCOUNT --body "$SERVICE_ACCOUNT"
gh variable set GCP_WORKLOAD_IDENTITY_PROVIDER --body "$(gcloud iam workload-identity-pools providers describe \
  pdf-translator --project "$PROJECT_ID" --location global --workload-identity-pool github --format 'value(name)')"
gh variable set CWS_PUBLISHER_ID --body "your-publisher-id"
gh variable set CWS_EXTENSION_ID --body "your-extension-id"
```

Then add the service account email in the Chrome Web Store Developer Dashboard under Account. The publisher ID
is in the dashboard's publisher settings, the extension ID on the item's Package tab. The API can't create
items, so the first version is published from the dashboard.

## License

[MIT](LICENSE). PDF.js, which `npm install` copies into the extension, is licensed under Apache-2.0.
