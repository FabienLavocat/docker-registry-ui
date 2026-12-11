# Docker Registry UI

A React + TypeScript web interface for browsing and managing a private [Docker Registry](https://github.com/distribution/distribution). Production deployment uses [Certbot](https://github.com/certbot/certbot) to request and renew HTTPS certificates from [Let's Encrypt](https://letsencrypt.org/). The project includes:

- A Vite/React single-page application
- An nginx reverse proxy that serves the UI and proxies the Docker Registry API
- A Docker Registry v3 service behind method-aware nginx basic authentication
- A small TypeScript disk-usage service used by the UI's **Size on disk** card

## Intended use

This self-hosted registry is designed for an individual or a small trusted team. Its nginx basic-auth model separates read-only access from push/delete access, but it is not a high-assurance or enterprise-grade authorization system: it has no per-repository permissions, role-based access control, single sign-on, expiring registry tokens, audit workflow, or fine-grained CI identities.

Do not use this deployment model for larger teams, untrusted users, or environments requiring strict supply-chain access controls without migrating to scoped token authentication or a registry product with proper RBAC.

## Features

### Catalog browsing

- Lists repositories through `/v2/_catalog` with pagination support
- Lists tags for every repository
- Filters repositories and tags
- Expands and collapses repositories individually or all at once
- Copies full image references such as `registry.example.com/nginx:latest`

### Tag metadata

For expanded tags, the UI progressively loads and displays:

- Compressed image size from manifest layers
- Twelve-character image ID from the image config digest
- Image creation age
- Manifest digest
- Manifest media type
- Creation timestamp with relative age
- A copyable `docker pull` command

For multi-architecture image indexes, the inspector resolves the preferred `linux/amd64` image manifest when available. Metadata such as image ID therefore refers to that image variant rather than to the outer image index.

### Registry health

The **Registry health** card performs an authenticated `GET /v2/` request and displays the actual result, including HTTP status and round-trip latency. The check runs on connection, on manual refresh, and every 30 seconds while connected.

### Disk usage

The Docker Registry API does not expose total storage usage. This project therefore includes `registry-stats/server.ts`, an internal Node.js service that:

- Mounts the registry data directory read-only
- Recursively calculates allocated disk usage using filesystem blocks
- Reports apparent bytes, file count, and directory count
- Deduplicates hardlinks
- Caches scans for 60 seconds
- Coalesces concurrent scans

nginx exposes the result at `/registry-meta/size` only to users present in the read-access htpasswd file.

### Tag deletion

Tags can be deleted from the UI after an explicit confirmation step. The UI resolves the tag to its manifest digest and calls:

```text
DELETE /v2/<repository>/manifests/<digest>
```

The confirmation dialog shows the digest being deleted and warns that other tags referencing the same manifest may stop resolving.

Deletion support is enabled in Docker Compose with:

```yaml
REGISTRY_STORAGE_DELETE_ENABLED: "true"
```

Deleting a manifest does not necessarily reclaim blob storage immediately. Unreferenced blobs normally require Docker Registry garbage collection according to the Distribution garbage-collection documentation and operational procedure for your deployment.

## Architecture

```text
Browser / Docker client
        |
        | HTTPS (host port REGISTRY_HTTPS_PORT, default 443)
        v
+------------------- nginx -------------------+
| serves React static assets                  |
| enforces read/write htpasswd authentication |
| proxies /v2/ to registry:5000               |
| protects /registry-meta/size                |
+---------------------------------------------+
        |                         |
        v                         v
 registry:5000           registry-stats:8080
 internal-only            read-only disk scanner
 registry data            registry data read-only

cert-init runs once before nginx and temporarily listens on port 80.
It uses Certbot's standalone HTTP-01 solver and writes certificates under
/etc/letsencrypt/live/<domain>/ for nginx to mount read-only.
```

The UI and Registry API share the same origin in production, avoiding browser CORS issues.

## Project structure

```text
src/
  api/registry.ts              Registry API client
  components/                  React UI components
  utils/format.ts              Formatting utilities
  test/setup.ts                Vitest test setup
  types.ts                     Shared TypeScript types
registry-stats/server.ts       Registry disk-usage microservice
certbot/request-cert.sh        Let's Encrypt issuance/renewal script
setup.sh                       Interactive production setup script
docker-compose.yml             Certbot, registry, stats service, and nginx composition
Dockerfile                     UI build and nginx image
nginx.config                   Domain-aware nginx template
vite.config.ts                 Vite dev proxy and Vitest configuration
```

## Prerequisites

For local development:

- Node.js 26 or a current Node.js version compatible with Vite
- npm

For production deployment:

- Docker
- Docker Compose
- A public DNS name pointing at the Docker host
- Inbound TCP port 80 available during certificate issuance/renewal
- Inbound TCP port 443 available for the registry, or the configured `REGISTRY_HTTPS_PORT`
- A Let's Encrypt account email address

Certificates are requested by the `cert-init` service using the official `certbot/certbot` image. They are stored on the Docker host under `/etc/letsencrypt/live/<domain>/` and mounted read-only by nginx.

## Local development

Copy the example environment file:

```bash
cp .env.example .env
```

Set the registry origin used by the Vite development proxy:

```bash
VITE_DEV_REGISTRY_ORIGIN=https://registry.example.com
```

Install dependencies and start Vite:

```bash
npm ci
npm run dev -- --host 127.0.0.1
```

Open the printed local URL, normally:

```text
http://127.0.0.1:5173/
```

The Vite server proxies both `/v2` and `/registry-meta` to `VITE_DEV_REGISTRY_ORIGIN`. Authentication credentials are entered in the UI and are kept in memory rather than written to local storage. Only the username is remembered for convenience.

## Production deployment

Clone the repository on the Docker host and enter the project directory:

```bash
git clone https://github.com/FabienLavocat/docker-registry-ui.git
cd docker-registry-ui
```

The simplest production path is then the interactive setup script:

```bash
./setup.sh
```

The script asks for:

- The public registry domain
- The Let's Encrypt email address
- The host-facing HTTPS port, defaulting to `443`
- A password for the read-only user
- A password for the push/delete user

It then:

1. Validates the input
2. Creates bcrypt htpasswd files under `auth/`
3. Writes `REGISTRY_DOMAIN`, `LETSENCRYPT_EMAIL`, `REGISTRY_HTTPS_PORT`, and related values to `.env`
4. Runs `docker compose up -d --build` with the correct environment

By default the usernames are `readonly` and `publisher`. They can be changed before running the script:

```bash
REGISTRY_READ_USER=reader REGISTRY_PUSH_USER=builder ./setup.sh
```

Passwords must be at least 12 bytes and no more than 72 bytes. The upper bound exists because bcrypt silently truncates longer passwords. `MIN_PASSWORD_LENGTH` can be overridden if necessary.

The script creates:

```text
auth/nginx.htpasswd       # every authenticated user; read access
auth/nginx-push.htpasswd  # users additionally allowed to use write methods
```

The push user is intentionally present in both files. nginx requires write requests to pass the outer read check and the inner write check. These files contain password hashes and are excluded from Git.

`REGISTRY_DOMAIN` is used both in the certificate request and in the nginx server name/certificate paths. `CERTBOT_STAGING=true` uses Let's Encrypt's staging environment, whose certificates are not publicly trusted; use it only while testing issuance.

The domain must already resolve to the Docker host. Inbound TCP port 80 must be reachable from the internet while `cert-init` runs because Certbot uses the standalone HTTP-01 challenge solver. The `cert-init` container binds port 80 only temporarily and exits after issuance or renewal checking. By default, nginx exposes host port 443 and forwards it to container port 443.

### Custom HTTPS port

`REGISTRY_HTTPS_PORT` controls the host-facing HTTPS port. The nginx container continues to listen internally on port 443; only the published host port changes. For example:

```bash
REGISTRY_HTTPS_PORT=8443 ./setup.sh
```

For an existing deployment, add or update the value in `.env`:

```bash
REGISTRY_HTTPS_PORT=8443
```

Then recreate services or run the update script:

```bash
./update.sh
```

The endpoint and Docker client references must include the non-default port:

```bash
docker login registry.example.com:8443
docker pull registry.example.com:8443/nginx:alpine
```

Port 80 is reserved for Certbot HTTP-01 issuance and renewal and cannot be used as `REGISTRY_HTTPS_PORT` in this Compose deployment.

If you do not use `setup.sh`, create equivalent htpasswd files and configure `.env` manually before running:

```bash
docker compose up -d --build
```

`cert-init`, `registry`, and `registry-stats` are nginx dependencies and may be created concurrently. nginx renders `nginx.config` with `REGISTRY_DOMAIN` but does not start until the registry services have started and `cert-init` has completed successfully.

The requested certificate is available to nginx as:

```text
/etc/letsencrypt/live/<domain>/fullchain.pem
/etc/letsencrypt/live/<domain>/privkey.pem
```

If issuance fails, inspect the one-shot container logs:

```bash
docker compose logs cert-init
```

Common causes are incorrect DNS, inbound port 80 being blocked, port 80 already being bound by another process, or Let's Encrypt rate limits.

### Certificate renewal

The same one-shot service can check and renew the certificate when it is due:

```bash
docker compose up --force-recreate cert-init
```

After an actual renewal, reload or restart nginx so it loads the new certificate:

```bash
docker compose restart nginx
```

This can be scheduled from the host with cron or another scheduler. Renewal is not yet fully automatic inside the compose stack.

### Updating an existing deployment

Use the update script on the Docker host:

```bash
./update.sh
```

The script fast-forwards the Git checkout, pulls external service images, checks certificate renewal, rebuilds and recreates services, restarts nginx, and validates the resulting containers and HTTPS endpoint. It reads `REGISTRY_HTTPS_PORT` from `.env`, verifies that nginx publishes that host port, and checks the corresponding HTTPS URL. `.env`, authentication files, and registry data are not modified.

Docker clients can then use the registry normally:

```bash
docker login registry.example.com
docker pull registry.example.com/nginx:alpine
docker push registry.example.com/my-image:latest
```

## Testing and verification

Run the unit-test suite:

```bash
npm test
```

Run tests in watch mode:

```bash
npm run test:watch
```

Build the production assets:

```bash
npm run build
```

Validate the compose file:

```bash
docker compose config
```

Build the production nginx image:

```bash
docker build -t docker-registry-ui:verification .
```

The current test suite covers formatting utilities, login behavior, stats cards, catalog interactions, manifest inspection, copy actions, deletion confirmation, deletion errors, and registry health-check behavior.

## GitHub Actions and Docker Hub publishing

The `Build and Test` workflow runs unit tests, builds the frontend, validates shell scripts and Docker Compose configuration, and builds the production image on pushes, pull requests, manual runs, and published GitHub releases.

When a final GitHub release is published, the workflow additionally publishes the production image to Docker Hub after the build/test job succeeds. GitHub prereleases are skipped and do not publish or update Docker Hub tags. Publishing uses the Docker image tags derived from a semantic-version release tag. For example, release tag `v1.2.3` publishes:

```text
<repository>:1.2.3
<repository>:1.2
<repository>:1
<repository>:latest
```

Configure these values in the GitHub repository before publishing a release:

- Secret `DOCKERHUB_USERNAME` — Docker Hub username or access-token username
- Secret `DOCKERHUB_TOKEN` — Docker Hub access token with write permission; do not use an account password

The Docker Hub image repository is derived as `<DOCKERHUB_USERNAME>/docker-registry-ui`. The release tag should use semantic versioning with a leading `v`, such as `v1.2.3`.

## Authentication model and limitations

The current production configuration uses nginx basic authentication over HTTPS. Authorization is method-aware:

- Users in `auth/nginx.htpasswd` can use read methods such as `GET` and `HEAD`.
- Users in `auth/nginx-push.htpasswd` can additionally use write methods such as `POST`, `PUT`, `PATCH`, and `DELETE`.
- The push user must normally exist in both files so write requests pass both nginx checks.

The registry itself no longer performs a duplicate htpasswd check. It is not published to the host and is reachable only inside the Docker network through nginx. Do not publish registry port 5000 directly without re-enabling registry-native authentication or adding another protection layer.

Important limitations:

- There are no per-repository permissions.
- Every write-enabled user can push and delete every repository.
- Every read-enabled user can pull and browse every repository.
- Credentials are sent as Basic authentication headers on registry requests.
- Account creation, rotation, and audit workflows are manual.

For multi-user or CI use that requires real scopes, migrate to Docker Registry token authentication with ACLs, for example using `cesanta/docker_auth` or a mature registry product such as Harbor. That migration will require UI changes because the current client assumes Basic authentication rather than Docker's bearer-token challenge flow.

Additional recommended protections for a self-hosted registry include:

- Use bcrypt htpasswd entries (`htpasswd -B`)
- Use long, unique passwords
- Do not share human and automation credentials
- Prefer Tailscale, WireGuard, or IP allowlisting where practical
- Keep TLS certificates current
- Treat push access as supply-chain access
- Be especially careful granting access when manifest deletion is enabled

## Configuration reference

### Docker Registry service

Important environment variables in `docker-compose.yml`:

```yaml
REGISTRY_STORAGE_FILESYSTEM_ROOTDIRECTORY: /data
REGISTRY_STORAGE_DELETE_ENABLED: "true"
```

Important volume:

```yaml
./registry/data:/data
```

### nginx authentication files

The nginx container mounts:

```yaml
./auth/nginx.htpasswd:/etc/nginx/conf.d/nginx.htpasswd:ro
./auth/nginx-push.htpasswd:/etc/nginx/conf.d/nginx-push.htpasswd:ro
```

`nginx.htpasswd` controls read access. `nginx-push.htpasswd` controls methods other than `GET` and `HEAD`, including push and delete operations. Both files use bcrypt entries generated through the Apache `htpasswd` utility.

### Certificate service and nginx domain templating

Environment variables:

- `REGISTRY_DOMAIN` — public registry domain; used by both Certbot and nginx
- `LETSENCRYPT_EMAIL` — Let's Encrypt account email, required for initial issuance
- `CERTBOT_STAGING` — set to `true` to use the untrusted Let's Encrypt staging environment
- `REGISTRY_HTTPS_PORT` — host-facing HTTPS port published by nginx; defaults to `443`

The certificate container uses the pinned official `certbot/certbot:v5.11.0` image. Certificates, ACME account data, and renewal configuration are written into the host's `/etc/letsencrypt` directory. Certbot work state is stored in the `letsencrypt-lib` named volume and logs in `letsencrypt-log`.

`nginx.config` is mounted as `/etc/nginx/templates/default.conf.template`. The official nginx entrypoint substitutes only `REGISTRY_DOMAIN` because `NGINX_ENVSUBST_FILTER` is set to `REGISTRY_DOMAIN`. The rendered configuration is written to `/etc/nginx/conf.d/default.conf` when the nginx container starts.

### Registry stats service

Environment variables:

- `REGISTRY_DATA_PATH` — directory to scan, default `/data`
- `PORT` — HTTP listen port, default `8080`
- `CACHE_TTL_MS` — scan cache lifetime, default `60000`

The service runs directly from TypeScript using Node.js 26 native type stripping; no compilation step is required inside the container.

### Vite development proxy

```bash
VITE_DEV_REGISTRY_ORIGIN=https://registry.example.com
```

This variable is used only in local development. Production uses the same nginx origin that serves the UI.
