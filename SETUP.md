# Set up your own photo booth

This guide covers deploying your own copy of the photo booth with SMS photo delivery. Each installation uses its own Cloudflare Worker, private R2 bucket, Twilio account credentials, and booth owner passcode.

The app and SMS API must be served from the same HTTPS origin. Deploying the static app to GitHub Pages alone will not enable SMS: the login cookie and API requests are intentionally same-origin. Use the Cloudflare Worker URL as the booth URL.

## What you need

- A copy of this repository and permission to deploy it.
- A Cloudflare account with Workers and R2 enabled.
- A Twilio account with full access for texting guests. A trial account may only text verified recipients.
- Node.js LTS and npm installed on the computer used to deploy.

## 1. Prepare Cloudflare

1. Sign in to the [Cloudflare dashboard](https://dash.cloudflare.com/).
2. In **Workers & Pages**, register an account-level `workers.dev` subdomain if you have not already. It will be part of the public Worker URL.
3. Create a private R2 bucket named `photobooth`, either in **R2 Object Storage** in the dashboard or from the project directory:

   ```powershell
   wrangler.cmd r2 bucket create photobooth
   ```

   On macOS or Linux, use `wrangler` instead of `wrangler.cmd`.

The R2 bucket is private. The Worker accesses it through the `PHOTOS` binding in `wrangler.jsonc`; you do not need to create or provide S3 access keys for this app. If you choose a different bucket name, change `bucket_name` in that file to match.

## 2. Prepare Twilio

1. Sign in to the [Twilio Console](https://console.twilio.com/) and upgrade to full access if you need to text guests who are not verified trial recipients.
2. Buy or configure an SMS-capable sender that is permitted to send to your guests' countries. For a mostly Canadian audience, review Twilio's [Canada SMS guidelines](https://www.twilio.com/en-us/guidelines/ca/sms) and choose a sender supported for Canadian destinations. Canadian carriers may filter application-to-person messages; follow the registration and verification instructions shown in Twilio.
3. In **Messaging → Services**, create a Messaging Service for photo-link delivery.
4. Add your SMS sender to the service's **Sender Pool**. Configure its opt-out handling and any required compliance information.
5. From **Account Info**, note the **Account SID** (starts with `AC`) and **Auth Token**. From your Messaging Service details, note its **Messaging Service SID** (starts with `MG`). Do not share these values or put them in the source files.

The Worker uses Twilio's default US1 API endpoint. US1 is the API region and does not limit you to sending only to US phone numbers.

## 3. Install Wrangler and sign in

Open a terminal in the project directory. Install Wrangler globally and authenticate it with the Cloudflare account that owns the Worker and R2 bucket:

```powershell
npm.cmd install --global wrangler
wrangler.cmd login
```

On macOS or Linux, use:

```sh
npm install --global wrangler
wrangler login
```

If PowerShell says scripts are disabled when running `wrangler`, use `wrangler.cmd`. If `npm` is not recognized or blocked by PowerShell, use `npm.cmd`.

## 4. Deploy the Worker and configure its URL

From the project directory, deploy once:

```powershell
wrangler.cmd deploy
```

If prompted, register a `workers.dev` subdomain. The Worker URL has this form:

```text
https://<worker-name>.<account-subdomain>.workers.dev
```

The default worker name in `wrangler.jsonc` is `photobooth-sms`. Copy the exact URL shown by Wrangler or in **Workers & Pages → photobooth-sms → Settings → Domains & Routes**.

Edit `PUBLIC_BASE_URL` in `wrangler.jsonc` to that URL's origin only, with no trailing slash. For example:

```jsonc
"PUBLIC_BASE_URL": "https://photobooth-sms.example-subdomain.workers.dev"
```

Save the file and deploy again:

```powershell
wrangler.cmd deploy
```

The Worker serves the booth's static files and API from this URL. Open this Cloudflare URL on the kiosk; the GitHub Pages URL and Python's local static server do not provide the SMS API.

## 5. Add Worker secrets

Add the booth owner passcode and Twilio credentials as Cloudflare Worker secrets. Wrangler prompts for each value; the value is not part of the command. Use a unique passphrase of at least 16 characters for `BOOTH_ADMIN_PASSCODE`.

```powershell
wrangler.cmd secret put BOOTH_ADMIN_PASSCODE
wrangler.cmd secret put TWILIO_ACCOUNT_SID
wrangler.cmd secret put TWILIO_AUTH_TOKEN
wrangler.cmd secret put TWILIO_MESSAGING_SERVICE_SID
```

On macOS or Linux, replace `wrangler.cmd` with `wrangler`.

Keep these values in Cloudflare secrets. Never put them in `wrangler.jsonc`, HTML, JavaScript, GitHub Pages files, or a commit. Do not send them in chat. `.env.example` should contain placeholders only. `.dev.vars` is for local development only and is ignored by Git; do not commit it.

## 6. Enable texting in the booth

1. Open the Cloudflare Worker URL over HTTPS.
2. Open **Event Settings** and scroll to **Photo Text Delivery**.
3. Enter the `BOOTH_ADMIN_PASSCODE` you stored as a Worker secret. This unlocks texting for up to eight hours on that browser. Use **Lock texting and sign out** to lock it sooner.
4. Capture a photo and test with your own phone number. Canada (+1) is selected by default; use the searchable country picker to change it if needed. Check the consent box before sending.

Each photo text includes a private download link that expires after 24 hours. Photos stay in private R2 storage for at least 14 days (two weeks), then hourly cleanup removes them. Twilio charges for messages and sender service; messages may be billed by segment. Review [Twilio Canada SMS pricing](https://www.twilio.com/en-us/sms/pricing/ca) and current sender costs before inviting guests.

## Updating your installation

Pushes to the `master` branch automatically deploy the app and Worker through GitHub Actions. You can also run **Deploy Photo Booth Worker** manually from the repository's **Actions** tab.

To enable automatic deployment, create these GitHub repository secrets:

- `CLOUDFLARE_API_TOKEN` — a scoped Cloudflare API token with permission to edit Workers and the configured R2 resources.
- `CLOUDFLARE_ACCOUNT_ID` — the account ID shown in the Cloudflare dashboard.

Do not add Worker secrets such as the Twilio credentials or booth passcode to GitHub. Keep them as Cloudflare Worker secrets using `wrangler secret put`.

For manual deployment, run this from the project directory whenever you change the app, Worker, or Wrangler configuration:

```powershell
wrangler.cmd deploy
```

GitHub Pages publishes a separate static copy and does not deploy this Worker. That copy can still be used for the booth's non-SMS features, but SMS sign-in and sending require the Cloudflare Worker URL.

## Troubleshooting

- **`wrangler` or `npm` is not recognized:** install Node.js LTS, reopen the terminal, then use `npm.cmd` / `wrangler.cmd` in PowerShell.
- **The SMS controls say texting is not configured:** check that `BOOTH_ADMIN_PASSCODE` is set as a Worker secret, then open the Cloudflare Worker URL (not GitHub Pages or a Python local server).
- **Sending reports SMS configuration is incomplete:** check that all three Twilio secrets are set and `PUBLIC_BASE_URL` exactly matches the deployed Worker origin, then deploy again.
- **A photo cannot be stored:** confirm the R2 bucket exists in the same Cloudflare account and its name matches `bucket_name` in `wrangler.jsonc`.
- **Twilio rejects a recipient or sender:** check trial-account restrictions, Messaging Service sender pool, destination-country support, and Twilio's country-specific registration and compliance requirements.

## Official setup and pricing references

- [Cloudflare Workers `workers.dev` URLs](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/)
- [Cloudflare R2 bucket creation](https://developers.cloudflare.com/r2/buckets/create-buckets/)
- [Cloudflare Worker secrets](https://developers.cloudflare.com/workers/configuration/secrets/)
- [Twilio Messaging Services](https://www.twilio.com/docs/messaging/services)
- [Twilio Canada SMS guidelines](https://www.twilio.com/en-us/guidelines/ca/sms)
- [Twilio Canada SMS pricing](https://www.twilio.com/en-us/sms/pricing/ca)
