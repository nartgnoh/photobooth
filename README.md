# photobooth

A browser-based photo booth for events. Capture photos with a phone, tablet, or computer; add event details and frames; then download, share, or print the result. Designed for iPad and Canon SELPHY printing.

## Features

- Four layouts, portrait-aware camera previews, and configurable multi-photo capture.
- Custom event details, fonts, logos, themes, recolorable frames, and print backgrounds.
- Download, share, or print photos; revisit up to 12 recent captures in the on-device gallery.
- Optional SMS delivery of private, expiring photo links.
- Installable web app support for adding the booth to a device's Home Screen.

Design rationale and settled implementation choices are recorded in [ADR 0001](docs/adr/0001-photo-booth-design-decisions.md).

## Run locally

There is no build step or package installation. Camera access requires a secure browser context, so serve the app through `localhost` rather than opening `index.html` directly.

1. Start a local web server from the project folder:

   ```powershell
   py -m http.server 8000
   ```

   If `py` is not available, try `python -m http.server 8000`.
2. Open [http://localhost:8000](http://localhost:8000) in a modern browser.
3. Allow camera access when prompted.

The page loads Tailwind CSS, Lucide icons, Canvas Confetti, and Google Fonts from external CDNs, so an internet connection is needed for all styling and effects to load.

## Use at an event

1. Open **Event Settings** to configure event information, the design, camera, countdown, and automatic reset. Settings are saved in that browser on that device. **Reset Booth Configuration** restores defaults without clearing recent photos.
2. Select a layout, allow camera access, and take the photos.
3. Review the result. Download it, or choose **Print / Share Photo**. On iPad, choose **Print** from the share sheet and select the Canon SELPHY. Other browsers use the browser print dialog.
4. To text a photo, sign in through **Booth Configuration** with the booth owner passcode. Guests must provide one-time consent. Use **Lock texting and sign out** to lock the feature again.
5. Use the gallery to view or reprint recent captures saved on the device.

For iPad use, serve or deploy the app over HTTPS, open it in Safari, then choose **Share → Add to Home Screen**.

## Text a photo

Text delivery requires the Cloudflare Worker and Twilio setup. Use the Worker URL for the booth; GitHub Pages and the Python local server do not provide the SMS API. See [SETUP.md](SETUP.md) for the account and deployment walkthrough. The implementation and security decisions are documented in [ADR 0001](docs/adr/0001-photo-booth-design-decisions.md).

## Project files

- `index.html`, `manifest.json`, and `js/` — app entry point, installable app metadata, and client-side features.
- `css/` and `assets/` — layout, print styles, and artwork.
- `worker/` and `wrangler.jsonc` — SMS API, private photo links, and Cloudflare deployment configuration.
- `README.md`, `SETUP.md`, and `docs/adr/` — project overview, setup guide, and architecture decision records.
