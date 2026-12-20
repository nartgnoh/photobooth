# ADR 0001: Photo booth design decisions

- **Status:** Accepted
- **Date:** 2026-12-20

This record captures the layout, print, frame, persistence, and SMS architecture choices that shape the booth. Feature usage and account setup are documented in the [README](../../README.md) and [setup guide](../../SETUP.md).

## Context

The booth is primarily used on an iPad in portrait orientation. It supports several photo layouts, themed print designs, local kiosk settings, and optional text delivery. Camera previews should correspond to the final photo crops, and prints should work with a 4×6-inch Canon SELPHY postcard workflow.

## Decisions

### Layout and camera preview

- Keep four layout options: single landscape, four-photo card, paired four-photo strips, and four-photo portrait.
- Request a portrait-oriented camera stream, but size the live preview to match the selected layout's photo crop.
- Use layout-specific crop ratios. The paired 2×4 strips use portrait 450:490 photo crops.
- Capture multi-photo layouts sequentially, with a brief review of each shot before continuing.

### Print composition

- Use one 4×6-inch portrait postcard page for browser printing; rotate landscape designs for that page.
- Inset design content inside a full-bleed background to accommodate small printer crop variations.
- Apply layout- and frame-specific safe areas so captions and photos remain inside decorative borders.
- Shift the paired photo strips 2 mm inward from the outer sheet edges without changing their size or aspect ratio.
- On iPad, share the finished image through the native share sheet so the user can choose the printer without browser page headers and footers. Retain the browser print dialog as a fallback.

### Frames and themes

- Use reusable theme colors for the booth interface and print design. Allow a guest to choose a print-only theme; do not change the booth's saved theme, and reset the guest choice for the next session.
- Use recolorable PNG frame artwork for the decorative templates, tinted from the selected accent color.
- Provide matching 2×6 frame artwork for the paired four-photo strips because their print proportions differ from other layouts.
- Use Botanical Sage as the default theme, with Elegance Gold as the next option.
- Reset the decorative border to Double Lines when each photo session starts.
- Fit a translucent panel with an accent-colored outline inside the frame for image backgrounds in non-strip layouts, without moving the captions.

### Local configuration and gallery

- Store booth configuration and recent photos in the current browser on the current device. No account or remote database is required for these features.
- Keep the recent gallery limited to the 12 most recent captures. Resetting configuration does not delete gallery photos.

### SMS photo delivery

- Serve the app and SMS API from the same Cloudflare Worker origin. The admin session cookie and API use same-origin protections; the GitHub Pages copy and Python static server do not support SMS.
- Keep Twilio credentials and the booth owner passcode in Cloudflare Worker secrets, never in browser code or static configuration.
- Require the booth owner to sign in before texting is enabled. Use a short-lived, `HttpOnly`, `Secure`, same-site session cookie, with explicit sign-out and server-side verification on each send.
- Require guest consent for each send. Store each JPEG in a private R2 bucket and text a cryptographically random download link that expires after 24 hours. Keep stored images for at least 14 days (two weeks) before scheduled cleanup.
- Rate-limit sign-in attempts and photo sends at the Worker. Twilio remains responsible for SMS delivery and may retain its own message records.

## Consequences

- The camera preview and print output may use different geometry for different layouts; layout crop and safe-area values must be maintained together when a design changes.
- Any changes to print composition should be checked against the 4×6 portrait page and the supported printer workflow.
- Recolorable artwork and strip-specific proportions require the correct frame asset for each layout.
- Configuration and gallery data are local to one browser/device and are not synchronized.
- SMS delivery requires a deployed Cloudflare Worker, private R2 bucket, Twilio account and sender configuration, and owner-managed secrets. SMS charges and carrier rules apply.
- Opening the same app through GitHub Pages or a local static server preserves the non-SMS booth features, but not SMS authentication or delivery.
