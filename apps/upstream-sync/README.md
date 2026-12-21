# Zami upstream sync webhook

[Forkkeeper](https://github.com/bocklabs/forkkeeper) syncs the `master` branch of
`leonsilicon/Zam` with upstream Zam. GitHub sends the fork's push webhook to
`https://zami-upstream-sync.leonsilicon.com/github`. The Worker
verifies the signature and dispatches `zami-upstream-sync.yml` on Zami's `trunk`. The
workflow checks the official Zam remote, runs the codemods and builds the web app
before advancing the submodule pin.

The Worker uses the private Zami Upstream Dispatch GitHub App installed only on
`leonsilicon/Zami` with Actions write permission. It requests an installation token for each dispatch.

Deploy with `vpx cf deploy` from this directory (after `vpx cf auth login`), which builds
the Worker with Vite+ and the Cloudflare Vite plugin. `cloudflare.config.ts` declares these
secrets, set from this directory with `vpx cf workers secrets update NAME --type secret_text`:

- `GITHUB_WEBHOOK_SECRET` matches the secret on the fork's JSON `push` webhook.
- `GITHUB_APP_CLIENT_ID` identifies the GitHub App.
- `GITHUB_APP_PRIVATE_KEY` contains the PEM key from the app settings.
- `GITHUB_INSTALLATION_ID` identifies the app's installation on Zami.
