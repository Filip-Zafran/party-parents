# Kink-y Party Parents

A password-protected static site served through a Cloudflare Worker. Do not publish this site with GitHub Pages or another static host: those would serve the HTML without running the Worker.

## Authentication

The Worker requires two Cloudflare Worker secrets and fails closed with HTTP 503 until both are configured:

- `SITE_PASSWORD`: choose a new, long, unique password (at least 24 characters). Do not reuse the previous browser-only gate password.
- `SESSION_SECRET`: a randomly generated secret used to sign 12-hour, HTTP-only, secure session cookies.

The password and signing key are not stored in this repository. Failed login attempts are approximately rate-limited to five per minute per IP and Cloudflare location.

## Deploy

Use Node.js 22.19 or newer, install Wrangler, and sign in to the Cloudflare account that will host the site:

```sh
npm install --save-dev wrangler
npx wrangler login
```

Deploy once to create the Worker. It will remain closed until the secrets are set:

```sh
npx wrangler deploy
```

Set the password interactively so it does not appear in shell history:

```sh
npx wrangler secret put SITE_PASSWORD
```

Generate a signing secret locally and paste it into Wrangler's hidden prompt:

```sh
openssl rand -hex 32
npx wrangler secret put SESSION_SECRET
```

Each secret update publishes a Worker version. After both values are configured, open the deployed `workers.dev` URL shown by Wrangler. To use a custom domain, attach a dedicated hostname to this Worker in Cloudflare; do not route it over the existing `kink-y.de` site without confirming that hostname is intended for this project.

## Local development

For local testing only, create an untracked `.dev.vars` file with `SITE_PASSWORD` and `SESSION_SECRET` values, then run `npx wrangler dev`. Never commit `.dev.vars`.
