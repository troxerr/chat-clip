# Twitch refresh timer

A Cloudflare Worker that starts `.github/workflows/pages.yml` at :07 and :37 every hour, so the Twitch data on clipspike.com stays about 30 minutes old at most. GitHub's own schedule ran 2 to 4 hours apart.

- The Worker only presses "Run workflow". Twitch keys stay in GitHub.
- It sends `refresh=true`. If Twitch cannot be reached, the run stops and the live site stays as it was.
- `.github/workflows/refresh-backup.yml` is the fallback. It starts `pages.yml` only when the published data is over 45 minutes old, so it does nothing while the Worker is healthy.
- It is separate from the visitor counter in `growth/counter`, so neither can break the other.

## Setup

Merge the workflow change to `main` first. Until then GitHub rejects the `refresh` input (HTTP 422).

1. On GitHub open **Settings > Developer settings > Personal access tokens > Fine-grained tokens > Generate new token**.
   - Resource owner: `troxerr`
   - Repository access: **Only select repositories**, then `chat-clip`
   - Repository permissions: **Actions: Read and write**. GitHub adds Metadata: Read-only. Add nothing else.
   - Expiration: pick a date and put a reminder in your calendar.
2. From this folder, sign in and deploy:

   ```sh
   npx wrangler login
   npx wrangler deploy
   ```

3. Store the token. Paste it only at this prompt, never in a file or chat:

   ```sh
   npx wrangler secret put GITHUB_TOKEN
   ```

4. After the next :07 or :37, check for a new `workflow_dispatch` run:

   ```sh
   gh run list -R troxerr/chat-clip --workflow pages.yml --limit 5
   ```

This token cannot change code, but it can start, cancel or disable any workflow in this repository, including the Windows release one. Revoke it on GitHub if it ever leaks.

## If refreshes stop

Open **Workers & Pages > clipspike-refresh** in Cloudflare and look at the logs. `HTTP 401` means the token expired: make a new one and repeat step 3. `HTTP 403` or `404` means its repository or permission is wrong. The backup keeps the data moving slowly in the meantime, and the site health workflow fails once data passes 75 minutes.

## Test

From the repository root: `node --test growth/refresh/worker.test.mjs`. From this folder: `npx wrangler deploy --dry-run`.
