# photobooth

A browser-based photo booth for events. Use a phone, tablet, or computer camera to capture photos, add event details and a themed frame, then download or print the finished design. Designed with iPad and Canon SELPHY printing in mind.

## Features

- Four photo layouts: single landscape, paired four-photo strips, four-photo grid, and four-photo portrait strip. The paired 2×4 photo strips use portrait 450:490 photo crops.
- Portrait-oriented camera request with a live preview that matches the selected layout's portrait or landscape photo crop, plus camera selection, countdown, and multi-shot capture.
- A slightly slower countdown, a “Ready?” prompt before every photo countdown, a one-second preview after each photo in multi-photo layouts, countdown beeps, and a camera-style shutter sound for each photo.
- Bold event title, calendar-selected date, and message with individually selectable fonts for each text field (including Courier New, Times New Roman, Cooper Black, New Century Schoolbook, Optima, and Helvetica), plus an optional logo on photo designs.
- Built-in frame themes that also recolor the booth interface, customizable colors, and selectable print backgrounds, including a custom image from the device, with translucent, theme-colored caption frames.
- The Double Lines frame and five recolorable PNG templates (Film Strip, Postage Stamp, Geometric Corners, Ornate Gold Corners, and Wavy Frame) are available in every layout. The paired 2×4 photo strips use their own 2×6 PNG versions.
- Guests can choose a frame theme for an individual photo in the print preview; it changes the print design colors without changing the booth theme and resets for the next guest.
- Booth configuration is saved in the current browser on the current device, including event details, design choices, and uploaded logo/background images; settings can be restored to their defaults from the configuration panel.
- Photo and text content uses layout-specific safe-area scales so it stays inside every border template, including the paired 2×4 strips. Backgrounds remain full-bleed to allow for small printer crops.
- Each photo strip is additionally shifted 2 mm inward from the outer side of the sheet, without changing the strips' size or aspect ratio.
- Download photos, print from the browser, and revisit up to 12 recent captures in the on-device gallery, even after a page refresh.
- Installable web app support for using the booth from a Home Screen.

## Run locally

There is no build step or package installation. The camera requires a secure browser context, so open the app through `localhost` rather than directly opening `index.html`.

1. Start a local web server from the project folder:

   ```powershell
   py -m http.server 8000
   ```

   If `py` is not available, try `python -m http.server 8000`.
2. Open [http://localhost:8000](http://localhost:8000) in a modern browser.
3. Allow camera access when prompted.

The page loads Tailwind CSS, Lucide icons, Canvas Confetti, and Google Fonts from external CDNs, so an internet connection is needed for all styling and effects to load.

## Use at an event

1. Open **Event Settings** and configure the event name, calendar date, footer message, a separate font for each text field, optional logo, print background (theme color, Water Lilies, or an image file from the device), print theme, camera, countdown, and automatic reset. Booth settings are saved in that browser on that device and remain after a refresh or guest reset. Use **Reset Booth Configuration** to restore default settings; this does not clear saved recent photos.
2. Select a photo layout and allow camera access.
3. Frame the shot and tap the shutter. Multi-photo layouts capture the photos in sequence.
4. Review the result. Download it, or choose **Print / Share Photo**. On iPad, choose **Print** from the share sheet, then select the Canon SELPHY.
5. Use the gallery to view or reprint the 12 most recent captures saved on this device.

For iPad use, serve or deploy the app over HTTPS, open it in Safari, and use **Share → Add to Home Screen** to make the booth available as an app. In portrait, the layout and print-review controls adapt to the tablet viewport; landscape keeps the review controls beside the preview.

On iPad, the print action shares the finished image to the system share sheet so guests can choose **Print** and the Canon SELPHY without Safari's webpage URL/footer. This requires iPadOS file sharing support; browsers without it fall back to the browser print dialog. Every browser print job requests a single 4×6-inch portrait postcard page. Landscape designs are rotated 90° for printing. Layouts are inset from the edge over a full-bleed background to allow for small printer crops; the in-app preview matches the adjusted print design. Connect and configure the printer on the device first.

## Project files

- `index.html`, `manifest.json`, and `README.md` — app entry point, installable app metadata, and project documentation.
- `js/` — camera, capture flow, photo composition, gallery, settings, printing logic, and Tailwind configuration.
- `css/` — kiosk, layout, print, shared theme styles, and border selector previews.
- `assets/` — app icons and the optional Water Lilies print-design background; `assets/borders/` contains the standard and 2×6 PNG frame templates.
