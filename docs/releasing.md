# Releasing

The `Release` workflow signs in to the Chrome Web Store API as a Google Cloud service account through Workload
Identity Federation, so the repository stores no keys. Only `v*` tags of this repository can sign in: the pool
checks the repository and owner by their numeric IDs, which GitHub never reuses, unlike names.

## One-time setup

In a Google Cloud project of your choice:

```sh
PROJECT_ID=your-project-id
REPO=nihilmagnum/pdf-translator-extension
REPO_ID=$(gh api "repos/$REPO" --jq .id)
OWNER_ID=$(gh api "repos/$REPO" --jq .owner.id)
SERVICE_ACCOUNT=chrome-web-store-publisher@$PROJECT_ID.iam.gserviceaccount.com

gcloud services enable chromewebstore.googleapis.com iam.googleapis.com iamcredentials.googleapis.com \
  sts.googleapis.com --project "$PROJECT_ID"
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
