(function () {
    const styles = [
        { id: 'classic', label: 'Double Lines' },
        { id: 'wavyFrame', label: 'Wavy Frame' },
        { id: 'geometricCorners', label: 'Geometric Corners' },
        { id: 'ornateGoldCorners', label: 'Ornate Gold Corners' },
        { id: 'postageStamp', label: 'Postage Stamp' },
        { id: 'filmStrip', label: 'Film Strip' },
    ];
    const imageFrameSources = new Map([
        ['standard', new Map([
            ['filmStrip', 'assets/borders/border-film-strip.png'],
            ['postageStamp', 'assets/borders/border-postage-stamp.png'],
            ['geometricCorners', 'assets/borders/border-geometric-corners.png'],
            ['ornateGoldCorners', 'assets/borders/border-ornate-gold-corners.png'],
            ['wavyFrame', 'assets/borders/border-wavy-frame.png']
        ])],
        ['strip', new Map([
            ['filmStrip', 'assets/borders/strip-border-film-strip.png'],
            ['postageStamp', 'assets/borders/strip-border-postage-stamp.png?v=20261220-0622'],
            ['geometricCorners', 'assets/borders/strip-border-geometric-corners.png'],
            ['ornateGoldCorners', 'assets/borders/strip-border-ornate-gold-corners.png'],
            ['wavyFrame', 'assets/borders/strip-border-wavy-frame.png']
        ])]
    ]);
    const imageFramePromises = new Map();
    const imageFrameAssets = new Map();
    const tintedFrameCache = new Map();

    function getFrameKey(styleId, frameVariant) {
        return `${frameVariant}:${styleId}`;
    }

    function loadFrameAsset(styleId, frameVariant = 'standard') {
        const source = imageFrameSources.get(frameVariant)?.get(styleId);
        if (!source) return Promise.resolve(null);
        const frameKey = getFrameKey(styleId, frameVariant);

        if (!imageFramePromises.has(frameKey)) {
            const promise = new Promise((resolve, reject) => {
                const image = new Image();
                image.onload = () => {
                    try {
                        const canvas = document.createElement('canvas');
                        canvas.width = image.naturalWidth;
                        canvas.height = image.naturalHeight;
                        const context = canvas.getContext('2d', { willReadFrequently: true });
                        if (!context) throw new Error('A canvas context could not be created for the border image.');

                        context.drawImage(image, 0, 0);
                        const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
                        let left = canvas.width;
                        let top = canvas.height;
                        let right = -1;
                        let bottom = -1;

                        for (let y = 0; y < canvas.height; y++) {
                            for (let x = 0; x < canvas.width; x++) {
                                if (pixels[(y * canvas.width + x) * 4 + 3] === 0) continue;
                                left = Math.min(left, x);
                                top = Math.min(top, y);
                                right = Math.max(right, x);
                                bottom = Math.max(bottom, y);
                            }
                        }

                        if (right < left || bottom < top) {
                            throw new Error(`The photo border image "${source}" has no visible pixels.`);
                        }

                        const asset = {
                            image,
                            bounds: {
                                left,
                                top,
                                width: right - left + 1,
                                height: bottom - top + 1
                            }
                        };
                        imageFrameAssets.set(frameKey, asset);
                        resolve(asset);
                    } catch (error) {
                        reject(error);
                    }
                };
                image.onerror = () => reject(new Error(`Unable to load photo border image "${source}".`));
                image.src = source;
            });
            imageFramePromises.set(frameKey, promise);
        }

        return imageFramePromises.get(frameKey);
    }

    function tintFrame(styleId, color, frameVariant) {
        const frameKey = getFrameKey(styleId, frameVariant);
        const asset = imageFrameAssets.get(frameKey);
        if (!asset) {
            throw new Error(`The photo border image for "${styleId}" has not loaded.`);
        }

        const cached = tintedFrameCache.get(frameKey);
        if (cached && cached.color === color) return cached;

        const canvas = document.createElement('canvas');
        canvas.width = asset.image.naturalWidth;
        canvas.height = asset.image.naturalHeight;
        const context = canvas.getContext('2d');
        if (!context) throw new Error('A canvas context could not be created to recolor the border image.');

        context.drawImage(asset.image, 0, 0);
        context.globalCompositeOperation = 'source-in';
        context.fillStyle = color;
        context.fillRect(0, 0, canvas.width, canvas.height);

        const tinted = { color, canvas, bounds: asset.bounds };
        tintedFrameCache.set(frameKey, tinted);
        return tinted;
    }

    function drawImageFrame(ctx, x, y, width, height, color, styleId, frameVariant) {
        const { canvas, bounds } = tintFrame(styleId, color, frameVariant);
        if (height > width) {
            ctx.save();
            ctx.translate(x + width / 2, y + height / 2);
            ctx.rotate(Math.PI / 2);
            ctx.drawImage(
                canvas,
                bounds.left,
                bounds.top,
                bounds.width,
                bounds.height,
                -height / 2,
                -width / 2,
                height,
                width
            );
            ctx.restore();
            return;
        }

        ctx.drawImage(
            canvas,
            bounds.left,
            bounds.top,
            bounds.width,
            bounds.height,
            x,
            y,
            width,
            height
        );
    }

    function renderOptions(containerId, density) {
        const container = document.getElementById(containerId);
        if (!container) {
            console.error(`Border options container "${containerId}" was not found.`);
            return;
        }

        container.replaceChildren();
        styles.forEach(({ id, label }) => {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'border-style-option';
            button.dataset.borderStyle = id;
            button.setAttribute('aria-pressed', 'false');
            button.setAttribute('aria-label', label);

            const preview = document.createElement('span');
            preview.className = `border-option-swatch border-option-swatch--${id}`;
            preview.setAttribute('aria-hidden', 'true');

            const caption = document.createElement('span');
            caption.className = 'border-option-label';
            caption.textContent = label;

            button.append(preview, caption);
            button.addEventListener('click', () => window.changeBorderStyle(id));
            container.appendChild(button);
        });

        container.classList.add('border-style-options', `border-style-options--${density}`);
    }

    function syncOptions(selectedStyle, accentColor, containerId = null, hiddenStyles = []) {
        const container = containerId ? document.getElementById(containerId) : document;
        if (!container) {
            console.error(`Border options container "${containerId}" was not found.`);
            return;
        }

        container.querySelectorAll('.border-style-option').forEach(button => {
            const selected = button.dataset.borderStyle === selectedStyle;
            button.hidden = hiddenStyles.includes(button.dataset.borderStyle);
            button.disabled = button.hidden;
            button.setAttribute('aria-pressed', String(selected));
            button.style.setProperty('--border-accent', accentColor);
        });
    }

    function hasStyle(styleId) {
        return styles.some(style => style.id === styleId);
    }

    function drawDecorativeFrame(ctx, x, y, width, height, color, style, frameVariant = 'standard') {
        const sources = imageFrameSources.get(frameVariant);
        if (sources && sources.has(style)) {
            drawImageFrame(ctx, x, y, width, height, color, style, frameVariant);
            return;
        }

        ctx.save();
        ctx.strokeStyle = color;
        ctx.lineWidth = 14;
        ctx.strokeRect(x + 5, y + 5, width - 10, height - 10);
        ctx.lineWidth = 8;
        ctx.strokeRect(x + 24, y + 24, width - 48, height - 48);
        ctx.restore();
    }

    window.PhotoBoothBorders = {
        renderOptions,
        syncOptions,
        hasStyle,
        getImageStyles: (frameVariant = 'standard') => {
            const sources = imageFrameSources.get(frameVariant);
            return sources ? Array.from(sources.keys()) : [];
        },
        isImageStyle: (styleId, frameVariant = 'standard') => {
            const sources = imageFrameSources.get(frameVariant);
            return Boolean(sources && sources.has(styleId));
        },
        loadFrameAsset,
        drawDecorativeFrame
    };
})();
