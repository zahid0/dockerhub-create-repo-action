# 🐳 Create Docker Hub Repository — GitHub Action

A reusable GitHub Action that **idempotently creates a Docker Hub repository** when it does not already exist.  
Safe to call on every workflow run — it will simply skip creation if the repository is already there.

---

## How it works

```
HEAD /v2/namespaces/{namespace}/repositories/{repository}/tags
  ├─ 200 → repo exists  → skip, set outputs, done
  └─ 404 → repo missing → POST /v2/namespaces/{namespace}/repositories → created ✔
```

---

## Inputs

| Input | Required | Default | Description |
|---|---|---|---|
| `dockerhub_username` | ✅ | — | Docker Hub username for authentication |
| `dockerhub_token` | ✅ | — | Docker Hub PAT with **Read/Write** scope |
| `namespace` | ✅ | — | Docker Hub namespace (user or organisation) |
| `repository` | ✅ | — | Repository name to create |
| `description` | ❌ | `""` | Short description (max 100 chars) |
| `full_description` | ❌ | `""` | Long Markdown description / README |
| `is_private` | ❌ | `"false"` | `"true"` for a private repository |
| `registry` | ❌ | `"docker.io"` | Registry hostname |

## Outputs

| Output | Description |
|---|---|
| `created` | `"true"` if the repository was created by this run |
| `already_existed` | `"true"` if the repository already existed |
| `repository_url` | Full URL to the Docker Hub repository page |

---

## Usage

### Basic — public repository

```yaml
steps:
  - name: Ensure Docker Hub repo exists
    uses: your-org/dockerhub-create-repo-action@v1
    with:
      dockerhub_username: ${{ secrets.DOCKERHUB_USERNAME }}
      dockerhub_token:    ${{ secrets.DOCKERHUB_TOKEN }}
      namespace:          myorganization
      repository:         my-app
```

### Full example — private repo with description

```yaml
steps:
  - name: Ensure Docker Hub repo exists
    id: ensure_repo
    uses: your-org/dockerhub-create-repo-action@v1
    with:
      dockerhub_username: ${{ secrets.DOCKERHUB_USERNAME }}
      dockerhub_token:    ${{ secrets.DOCKERHUB_TOKEN }}
      namespace:          myorganization
      repository:         my-app
      description:        "Production image for my-app"
      full_description:   |
        ## my-app
        Built and pushed automatically by CI.
      is_private:         "true"

  - name: Use outputs
    run: |
      echo "Repo URL : ${{ steps.ensure_repo.outputs.repository_url }}"
      echo "Created  : ${{ steps.ensure_repo.outputs.created }}"
```

### Complete build-and-push pipeline

```yaml
name: Build, push & deploy

on:
  push:
    branches: [main]

jobs:
  build:
    runs-on: ubuntu-latest

    steps:
      - uses: actions/checkout@v4

      # 1️⃣  Make sure the repo exists before pushing
      - name: Ensure Docker Hub repo exists
        uses: your-org/dockerhub-create-repo-action@v1
        with:
          dockerhub_username: ${{ secrets.DOCKERHUB_USERNAME }}
          dockerhub_token:    ${{ secrets.DOCKERHUB_TOKEN }}
          namespace:          myorganization
          repository:         my-app
          description:        "Production image for my-app"
          is_private:         "false"

      # 2️⃣  Log in (standard action)
      - name: Log in to Docker Hub
        uses: docker/login-action@v3
        with:
          username: ${{ secrets.DOCKERHUB_USERNAME }}
          password: ${{ secrets.DOCKERHUB_TOKEN }}

      # 3️⃣  Build and push
      - name: Build and push
        uses: docker/build-push-action@v5
        with:
          push: true
          tags: myorganization/my-app:latest
```

---

## Secrets setup

1. Go to [hub.docker.com](https://hub.docker.com) → **Account Settings → Security → New Access Token**
2. Grant **Read, Write, Delete** permissions
3. In your GitHub repository → **Settings → Secrets and variables → Actions**:
   - `DOCKERHUB_USERNAME` — your Docker Hub username
   - `DOCKERHUB_TOKEN`    — the PAT you just created

---

## Development

```bash
# Install dependencies
npm install

# Run tests
npm test

# Build the bundled dist/ (required before committing)
npm run build
```

> **Important:** The `dist/` directory is committed to the repository.  
> Always run `npm run build` and commit `dist/index.js` after modifying `src/index.js`.  
> The CI workflow does this automatically on pushes to `main`.

---

## Releasing a new version

```bash
git tag v1.0.0
git push origin v1.0.0
```

The CI workflow will create a GitHub Release automatically.  
Pin consumers to a tag (`@v1`) or a full SHA for security.

---

## License

MIT
