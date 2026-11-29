# Terraform Quiz Forge

Generate Terraform practice questions by topic, then get a score and an explanation for each answer. The React app loads from GitHub Pages. Cloud Run hosts the Express API and Python ADK agent. The browser calls the API when you generate a quiz and grades the answers locally.

## Run locally

Install Node.js 22.12 or newer in the Node 22 series, Python 3.13, and `uv`. Put your local Gemini configuration in the root `.env` file.

```dotenv
GOOGLE_API_KEY=your-local-gemini-key
GOOGLE_GENAI_USE_ENTERPRISE=false
```

From the repository root, install the locked dependencies and start the API.

```sh
uv sync --project agent --locked --python 3.13
npm --prefix api ci
npm --prefix api start
```

In a second terminal, install the frontend dependencies and start Vite. Set the API URL first with `export VITE_API_URL=http://127.0.0.1:8080` in Bash or `$env:VITE_API_URL = 'http://127.0.0.1:8080'` in PowerShell.

```sh
npm --prefix web ci
npm --prefix web run dev
```

Open `http://localhost:5173`. To test the built site, run `npm --prefix web run build` with the same API URL and use `npm --prefix web run preview` to serve it at `http://localhost:5173/terraform-quiz-forge/`.

### Docker

Stop the native API before using the same port for the container. These commands run in PowerShell from the repository root.

```powershell
docker build --platform linux/amd64 -t terraform-quiz-forge:local .
$envFilePath = (Get-Item -LiteralPath .env).FullName
docker run --rm -p 127.0.0.1:8080:8080 --mount "type=bind,source=$envFilePath,target=/app/.env,readonly" terraform-quiz-forge:local
```

The read-only mount lets Node parse the local dotenv file, including quoted values. The file stays outside the image. Check `http://127.0.0.1:8080/healthz`, then generate an Intermediate quiz with five questions in the browser.

### Checks

```sh
npm --prefix api test
python -m py_compile agent/agent.py agent/quiz_cli.py
npm --prefix web test
npm --prefix web run lint
npm --prefix web run build
```

The API accepts JSON settings at `POST /api/quizzes`. Topics come from `agent/topics.json`, difficulty is `Beginner` or `Intermediate`, and count is the number `3` or `5`. The API allows two simultaneous workers and ten admitted requests per rolling minute per instance. Invalid and busy requests do not consume the rate limit. The counters reset on restart. Direct API callers can generate quizzes. CORS permits the GitHub Pages origin and local Vite on port 5173.

## Deploy

### Scan before publishing

Use [Gitleaks](https://github.com/gitleaks/gitleaks) to scan the history of every ref that will be public and the files at the release commit. These commands use Bash and assume the release is checked out.

```bash
git fetch --all --tags
gitleaks git --log-opts=--all --redact .
scan_dir="$(mktemp -d)"
git archive HEAD | tar -x -C "$scan_dir"
gitleaks dir --redact "$scan_dir"
```

If the scan finds a credential, revoke it and remove it from every ref that will be published before repeating the scan.

### Provision Google Cloud

Use a billing-enabled project and run these commands in Bash with an account that can provision the listed services and IAM bindings. The Artifact Registry repository and Cloud Run service both use the name `terraform-quiz-forge` in Singapore. The Gemini model uses the global endpoint.

```bash
PROJECT_ID='your-billing-enabled-project-id'
REGION='asia-southeast1'
REPOSITORY='terraform-quiz-forge'
GITHUB_REPO='kaungmyatshwe1397/terraform-quiz-forge'
POOL='github-actions'
PROVIDER='terraform-quiz-forge'
DEPLOYER="quiz-deployer@$PROJECT_ID.iam.gserviceaccount.com"
RUNTIME="quiz-runtime@$PROJECT_ID.iam.gserviceaccount.com"
PROJECT_NUMBER="$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)')"
REPO_ID="$(gh api "repos/$GITHUB_REPO" --jq .id)"
OWNER_ID="$(gh api "repos/$GITHUB_REPO" --jq .owner.id)"

gcloud services enable run.googleapis.com artifactregistry.googleapis.com \
  aiplatform.googleapis.com iam.googleapis.com iamcredentials.googleapis.com sts.googleapis.com \
  --project "$PROJECT_ID"
gcloud artifacts repositories create "$REPOSITORY" --repository-format=docker \
  --location "$REGION" --project "$PROJECT_ID"
gcloud iam service-accounts create quiz-deployer --project "$PROJECT_ID"
gcloud iam service-accounts create quiz-runtime --project "$PROJECT_ID"

gcloud artifacts repositories add-iam-policy-binding "$REPOSITORY" --location "$REGION" \
  --project "$PROJECT_ID" --member "serviceAccount:$DEPLOYER" --role roles/artifactregistry.writer
gcloud projects add-iam-policy-binding "$PROJECT_ID" \
  --member "serviceAccount:$DEPLOYER" --role roles/run.admin
gcloud iam service-accounts add-iam-policy-binding "$RUNTIME" --project "$PROJECT_ID" \
  --member "serviceAccount:$DEPLOYER" --role roles/iam.serviceAccountUser
gcloud projects add-iam-policy-binding "$PROJECT_ID" \
  --member "serviceAccount:$RUNTIME" --role roles/aiplatform.user

gcloud iam workload-identity-pools create "$POOL" --location global \
  --display-name 'GitHub Actions' --project "$PROJECT_ID"
gcloud iam workload-identity-pools providers create-oidc "$PROVIDER" --location global \
  --project "$PROJECT_ID" --workload-identity-pool "$POOL" \
  --issuer-uri https://token.actions.githubusercontent.com \
  --attribute-mapping 'google.subject=assertion.sub,attribute.repository_id=assertion.repository_id' \
  --attribute-condition "assertion.repository_owner_id=='$OWNER_ID' && assertion.repository_id=='$REPO_ID' && assertion.ref=='refs/heads/main' && assertion.workflow_ref=='$GITHUB_REPO/.github/workflows/deploy.yml@refs/heads/main'"
gcloud iam service-accounts add-iam-policy-binding "$DEPLOYER" --project "$PROJECT_ID" \
  --role roles/iam.workloadIdentityUser \
  --member "principalSet://iam.googleapis.com/projects/$PROJECT_NUMBER/locations/global/workloadIdentityPools/$POOL/attribute.repository_id/$REPO_ID"

gh variable set GCP_PROJECT_ID --repo "$GITHUB_REPO" --body "$PROJECT_ID"
gh variable set GCP_DEPLOYER_SERVICE_ACCOUNT --repo "$GITHUB_REPO" --body "$DEPLOYER"
gh variable set GCP_WORKLOAD_IDENTITY_PROVIDER --repo "$GITHUB_REPO" \
  --body "projects/$PROJECT_NUMBER/locations/global/workloadIdentityPools/$POOL/providers/$PROVIDER"
gh variable set DEPLOY_ENABLED --repo "$GITHUB_REPO" --body false
```

See the [Workload Identity Federation setup guide](https://docs.cloud.google.com/iam/docs/workload-identity-federation-with-deployment-pipelines) and [ADK authentication guide](https://google.github.io/agents-cli/guide/authentication/) for the underlying configuration.

### Configure costs

Set a monthly budget in the billing account's currency. Budget alerts and Cloud Run instance limits help monitor spending. Public API calls can incur Gemini charges.

```bash
BILLING_ACCOUNT_ID='your-billing-account-id'
BUDGET_AMOUNT='your-monthly-amount-and-currency'
gcloud services enable billingbudgets.googleapis.com --project "$PROJECT_ID"
gcloud billing budgets create --billing-account "$BILLING_ACCOUNT_ID" \
  --billing-project "$PROJECT_ID" \
  --display-name 'Terraform Quiz Forge monthly budget' --budget-amount "$BUDGET_AMOUNT" \
  --filter-projects "projects/$PROJECT_NUMBER" --calendar-period month \
  --threshold-rule percent=0.5 --threshold-rule percent=0.9 --threshold-rule percent=1.0
```

Save the following policy to `cleanup.json` outside the repository and apply it in dry-run mode. The two newest image versions per package are kept.

```json
[
  { "name": "delete-older-images", "action": { "type": "Delete" }, "condition": { "tagState": "any" } },
  { "name": "keep-two-versions", "action": { "type": "Keep" }, "mostRecentVersions": { "keepCount": 2 } }
]
```

```bash
gcloud artifacts repositories set-cleanup-policies "$REPOSITORY" \
  --project "$PROJECT_ID" --location "$REGION" --policy cleanup.json --dry-run
```

Review the dry-run results in [Artifact Registry audit logs](https://docs.cloud.google.com/artifact-registry/docs/repositories/cleanup-policy#check_the_results_of_your_dry_run).

### Publish and verify

1. Confirm the secret scan and CI passed, make the repository public, and select **GitHub Actions** in **Settings → Pages**. Restrict the `github-pages` environment to `main`.
2. Set `DEPLOY_ENABLED=true` and run the **Deploy** workflow on `main`. It runs CI, pushes the commit-tagged image, deploys Cloud Run, and checks the public API health before publishing the site. The Cloud Run service uses request-based billing, zero minimum instances, one maximum instance, and a 90-second request timeout.
3. Open `https://kaungmyatshwe1397.github.io/terraform-quiz-forge/` in a private browser window. In the Network tab, confirm that opening the page generates zero API requests. Generate an Intermediate quiz with five questions and confirm exactly one POST, possibly preceded by an OPTIONS preflight. Answer all five questions and verify the score and explanations without any additional API request.

### Roll back

Find the last working revision and send it all Cloud Run traffic. Confirm `/healthz` on the service URL.

```bash
gcloud run revisions list --service terraform-quiz-forge --region "$REGION" --project "$PROJECT_ID"
gcloud run services update-traffic terraform-quiz-forge --region "$REGION" --project "$PROJECT_ID" \
  --to-revisions 'LAST_WORKING_REVISION=100'
```

Run **Deploy** manually on `main` with `frontend_ref` set to the full last working frontend commit SHA and `frontend_api_url` set to the existing public Cloud Run URL. The workflow checks that the commit is on `main` and that the API is healthy, then builds and publishes that frontend without deploying the API.
