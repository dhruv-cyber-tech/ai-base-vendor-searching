const test = require("node:test");
const assert = require("node:assert/strict");

const {
    MAX_FILE_BYTES,
    MAX_SEARCH_IMAGE_DIMENSION,
    SEARCH_IMAGE_JPEG_QUALITY,
    isAllowedImageFile,
    buildResizedJpegFilename,
    computeResizedDimensions,
    parseJpegExifOrientation,
    prepareSearchImageBlob,
    selectVendorPreviewGroups,
    normalizeOptionalUuid,
    validateEnquiryFormValues,
    initOccasiaApp,
} = require("../frontend/jsfiles/app.js");

function makeFakeElement(tag = "DIV") {
    const classes = new Set();
    const attrs = {};
    const listeners = {};
    let htmlValue = "";
    const el = {
        tagName: tag.toUpperCase(),
        id: "",
        get className() {
            return Array.from(classes).join(" ");
        },
        set className(val) {
            classes.clear();
            String(val || "")
                .split(/\s+/)
                .filter(Boolean)
                .forEach((n) => classes.add(n));
        },
        value: "",
        files: [],
        disabled: false,
        textContent: "",
        get innerHTML() {
            return htmlValue;
        },
        set innerHTML(val) {
            htmlValue = String(val || "");
            if (htmlValue === "") {
                el.children = [];
            }
        },
        src: "",
        alt: "",
        href: "",
        title: "",
        loading: "",
        style: {},
        children: [],
        listeners,
        classList: {
            add: (...names) => names.forEach((n) => classes.add(n)),
            remove: (...names) => names.forEach((n) => classes.delete(n)),
            toggle: (n, force) => {
                if (force === undefined) {
                    if (classes.has(n)) classes.delete(n);
                    else classes.add(n);
                } else if (force) {
                    classes.add(n);
                } else {
                    classes.delete(n);
                }
            },
            contains: (n) => classes.has(n),
        },
        setAttribute: (k, v) => {
            attrs[k] = String(v);
        },
        getAttribute: (k) => (k in attrs ? attrs[k] : null),
        removeAttribute: (k) => {
            delete attrs[k];
            if (k === "src") el.src = "";
        },
        addEventListener: (ev, fn) => {
            if (!listeners[ev]) listeners[ev] = [];
            listeners[ev].push(fn);
        },
        appendChild: (c) => {
            el.children.push(c);
            return c;
        },
        append: (...nodes) => {
            for (const n of nodes) el.children.push(n);
        },
        querySelector: (selector) => {
            if (selector === ".btn-label") return el._labelChild || (el._labelChild = makeFakeElement("SPAN"));
            if (selector === ".btn-spinner") return el._spinnerChild || (el._spinnerChild = makeFakeElement("SPAN"));
            if (selector === ".status-dot") return el._dotChild || (el._dotChild = makeFakeElement("SPAN"));
            if (selector === ".status-text") return el._textChild || (el._textChild = makeFakeElement("SPAN"));
            return null;
        },
        querySelectorAll: (selector) => {
            if (selector === ".gallery-thumb-btn") {
                return el.children.filter((c) => c.classList.contains("gallery-thumb-btn"));
            }
            return [];
        },
        focus: () => {},
        select: () => {},
        scrollIntoView: () => {},
    };
    return el;
}

function makeFakeSearchDocument() {
    const ids = [
        "nav-toggle",
        "primary-nav",
        "engine-status",
        "query-input",
        "image-input",
        "dropzone",
        "image-preview-card",
        "image-preview-img",
        "preview-filename",
        "preview-filesize",
        "replace-image-btn",
        "remove-image-btn",
        "mode-pill-text",
        "mode-pill-image",
        "mode-pill-hybrid",
        "active-mode-summary",
        "search-form",
        "search-submit-btn",
        "reset-search-btn",
        "search-alert",
        "alert-title",
        "alert-message",
        "alert-close",
        "results-eyebrow",
        "results-heading",
        "results-subtext",
        "show-all-btn",
        "loading-skeletons",
        "results-grid",
        "empty-state",
        "empty-state-title",
        "empty-state-desc",
        "empty-try-example-btn",
        "empty-show-all-btn",
        "offline-state",
        "offline-state-desc",
        "retry-connection-btn",
        "detail-modal",
        "modal-close",
        "modal-dismiss-btn",
        "modal-image-wrap",
        "modal-image-loading",
        "modal-image-error",
        "modal-img",
        "modal-gallery-strip",
        "modal-badge",
        "modal-source-badge",
        "modal-title",
        "modal-summary",
        "modal-category",
        "modal-vendor",
        "modal-location",
        "modal-similar-btn",
        "modal-enquiry-btn",
        "modal-enquiry-drawer",
        "modal-enquiry-form",
        "modal-enquiry-name",
        "modal-enquiry-email",
        "modal-enquiry-phone",
        "modal-enquiry-date",
        "modal-enquiry-website",
        "modal-enquiry-note",
        "modal-enquiry-brief",
        "modal-enquiry-feedback",
        "modal-enquiry-submit-btn",
        "copy-brief-btn",
        "homepage-view",
        "vendor-portfolio-view",
        "vendor-view-back-btn",
        "vendor-view-empty-back-btn",
        "vendor-view-count-badge",
        "vendor-view-title",
        "vendor-view-category",
        "vendor-view-location",
        "vendor-view-summary",
        "vendor-view-enquiry-btn",
        "vendor-view-enquiry-drawer",
        "vendor-view-enquiry-form",
        "vendor-view-enquiry-name",
        "vendor-view-enquiry-email",
        "vendor-view-enquiry-phone",
        "vendor-view-enquiry-date",
        "vendor-view-enquiry-website",
        "vendor-view-enquiry-note",
        "vendor-view-enquiry-brief",
        "vendor-view-enquiry-feedback",
        "vendor-view-submit-btn",
        "vendor-view-copy-btn",
        "vendor-view-grid",
        "vendor-view-empty",
        "portfolio-lightbox",
        "lightbox-close-btn",
        "lightbox-dismiss-btn",
        "lightbox-prev-btn",
        "lightbox-next-btn",
        "lightbox-image-loading",
        "lightbox-image-error",
        "lightbox-img",
        "lightbox-counter",
        "lightbox-title",
        "lightbox-enquire-btn",
        "lightbox-similar-btn",
        "results-section",
    ];
    const map = {};
    const docListeners = {};
    for (const id of ids) {
        map[id] = makeFakeElement(id.includes("btn") ? "BUTTON" : "DIV");
        map[id].id = id;
    }
    return {
        elements: map,
        listeners: docListeners,
        body: { style: {} },
        getElementById: (id) => map[id] || null,
        createElement: (tag) => makeFakeElement(tag),
        querySelector: () => null,
        querySelectorAll: () => [],
        addEventListener: (ev, fn) => {
            if (!docListeners[ev]) docListeners[ev] = [];
            docListeners[ev].push(fn);
        },
    };
}

function makeMockCanvasRecorder({ failToBlob = false } = {}) {
    const calls = {
        width: 0,
        height: 0,
        fillRect: null,
        fillStyle: null,
        rotate: [],
        translate: [],
        transform: [],
        drawImage: [],
        toBlobMime: null,
        toBlobQuality: null,
    };
    const ctx = {
        imageSmoothingEnabled: false,
        imageSmoothingQuality: "low",
        set fillStyle(val) {
            calls.fillStyle = val;
        },
        get fillStyle() {
            return calls.fillStyle;
        },
        fillRect: (x, y, w, h) => {
            calls.fillRect = [x, y, w, h];
        },
        save: () => {},
        restore: () => {},
        translate: (x, y) => calls.translate.push([x, y]),
        rotate: (rad) => calls.rotate.push(rad),
        scale: () => {},
        transform: (...args) => calls.transform.push(args),
        drawImage: (src, x, y, w, h) => calls.drawImage.push({ src, x, y, w, h }),
    };
    const canvas = {
        set width(v) {
            calls.width = v;
        },
        get width() {
            return calls.width;
        },
        set height(v) {
            calls.height = v;
        },
        get height() {
            return calls.height;
        },
        getContext: (kind) => (kind === "2d" ? ctx : null),
        toBlob: (cb, mime, quality) => {
            calls.toBlobMime = mime;
            calls.toBlobQuality = quality;
            if (failToBlob) {
                cb(null);
                return;
            }
            const jpegStub = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9, 1, 2, 3])], {
                type: mime || "image/jpeg",
            });
            cb(jpegStub);
        },
    };
    return { canvas, calls };
}

function buildMinimalJpegWithExifOrientation(orientation, littleEndian = true) {
    // SOI (2) + APP1 marker (2) + len (2) + "Exif\0\0" (6) + TIFF header (8) + IFD count (2) + 1 entry (12) + EOI (2) = 36 bytes
    const buf = new ArrayBuffer(36);
    const view = new DataView(buf);
    view.setUint16(0, 0xFFD8, false);
    view.setUint16(2, 0xFFE1, false);
    view.setUint16(4, 30, false);
    view.setUint32(6, 0x45786966, false); // "Exif"
    view.setUint16(10, 0x0000, false);
    const tiff = 12;
    view.setUint16(tiff, littleEndian ? 0x4949 : 0x4D4D, false);
    view.setUint16(tiff + 2, 0x002A, littleEndian);
    view.setUint32(tiff + 4, 8, littleEndian);
    const ifd = tiff + 8;
    view.setUint16(ifd, 1, littleEndian);
    view.setUint16(ifd + 2, 0x0112, littleEndian); // Orientation tag
    view.setUint16(ifd + 4, 3, littleEndian); // SHORT
    view.setUint32(ifd + 6, 1, littleEndian);
    view.setUint16(ifd + 10, orientation, littleEndian);
    view.setUint16(34, 0xFFD9, false);
    return buf;
}

test("computeResizedDimensions preserves aspect ratio, enforces 512px max, and never enlarges", () => {
    assert.equal(MAX_SEARCH_IMAGE_DIMENSION, 512);
    assert.equal(SEARCH_IMAGE_JPEG_QUALITY, 0.85);

    const small = computeResizedDimensions(320, 240);
    assert.deepEqual(small, { width: 320, height: 240, resized: false });

    const landscape4k = computeResizedDimensions(4032, 3024);
    assert.deepEqual(landscape4k, { width: 512, height: 384, resized: true });

    const portrait4k = computeResizedDimensions(3024, 4032);
    assert.deepEqual(portrait4k, { width: 384, height: 512, resized: true });

    assert.throws(() => computeResizedDimensions(0, 500));
});

test("buildResizedJpegFilename normalizes extensions to .jpg", () => {
    assert.equal(buildResizedJpegFilename("mandap_decor.PNG"), "mandap_decor.jpg");
    assert.equal(buildResizedJpegFilename("venue.photo.webp"), "venue.photo.jpg");
    assert.equal(buildResizedJpegFilename("raw_image"), "raw_image.jpg");
    assert.equal(buildResizedJpegFilename(""), "reference.jpg");
});

test("parseJpegExifOrientation reads little-endian and big-endian EXIF orientations safely", () => {
    assert.equal(parseJpegExifOrientation(buildMinimalJpegWithExifOrientation(6, true)), 6);
    assert.equal(parseJpegExifOrientation(buildMinimalJpegWithExifOrientation(8, false)), 8);
    const pngHeader = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]).buffer;
    assert.equal(parseJpegExifOrientation(pngHeader), 1);
});

test("prepareSearchImageBlob handles small JPEG, 4032x3024 JPEG, PNG, and WebP cleanly", async () => {
    // 1. Small JPEG -> stays 240x180, never enlarged
    {
        const { canvas, calls } = makeMockCanvasRecorder();
        let closed = false;
        const smallFile = { name: "small.jpeg", type: "image/jpeg", size: 42000 };
        const res = await prepareSearchImageBlob(smallFile, {
            createImageBitmap: async (f, opts) => {
                assert.equal(opts.imageOrientation, "from-image");
                return { width: 240, height: 180, close: () => { closed = true; } };
            },
            createCanvas: () => canvas,
        });
        assert.equal(res.width, 240);
        assert.equal(res.height, 180);
        assert.equal(res.filename, "small.jpg");
        assert.equal(calls.toBlobMime, "image/jpeg");
        assert.equal(calls.toBlobQuality, 0.85);
        assert.equal(closed, true);
    }

    // 2. Large 4032x3024 JPEG -> resized to 512x384 JPEG
    {
        const { canvas, calls } = makeMockCanvasRecorder();
        const largeFile = { name: "IMG_4032.JPG", type: "image/jpeg", size: 10 * 1024 * 1024 };
        const res = await prepareSearchImageBlob(largeFile, {
            createImageBitmap: async () => ({ width: 4032, height: 3024, close: () => {} }),
            createCanvas: () => canvas,
        });
        assert.equal(res.originalWidth, 4032);
        assert.equal(res.originalHeight, 3024);
        assert.equal(res.width, 512);
        assert.equal(res.height, 384);
        assert.equal(res.filename, "IMG_4032.jpg");
        assert.equal(calls.drawImage[0].w, 512);
        assert.equal(calls.drawImage[0].h, 384);
    }

    // 3. PNG and WebP convert to JPEG with white background fill
    for (const sample of [
        { name: "floral.png", type: "image/png", w: 1600, h: 1200, expW: 512, expH: 384, outName: "floral.jpg" },
        { name: "stage.webp", type: "image/webp", w: 900, h: 1800, expW: 256, expH: 512, outName: "stage.jpg" },
    ]) {
        const { canvas, calls } = makeMockCanvasRecorder();
        const res = await prepareSearchImageBlob(
            { name: sample.name, type: sample.type, size: 800000 },
            {
                createImageBitmap: async () => ({ width: sample.w, height: sample.h, close: () => {} }),
                createCanvas: () => canvas,
            }
        );
        assert.equal(res.width, sample.expW);
        assert.equal(res.height, sample.expH);
        assert.equal(res.filename, sample.outName);
        assert.equal(calls.fillStyle, "#FFFFFF");
        assert.equal(calls.toBlobMime, "image/jpeg");
    }
});

test("prepareSearchImageBlob rotates fallback EXIF orientation 6 portrait photos properly", async () => {
    const { canvas, calls } = makeMockCanvasRecorder();
    const exifBuf = buildMinimalJpegWithExifOrientation(6, true);
    const portraitRawFile = {
        name: "portrait_exif6.jpg",
        type: "image/jpeg",
        size: 3200000,
        slice: () => ({ arrayBuffer: async () => exifBuf }),
    };

    const res = await prepareSearchImageBlob(portraitRawFile, {
        createImageBitmap: async () => {
            throw new Error("No createImageBitmap");
        },
        loadImageElement: async () => ({
            source: { mock: true },
            width: 4032,
            height: 3024,
        }),
        createCanvas: () => canvas,
    });

    assert.equal(res.width, 384);
    assert.equal(res.height, 512);
    assert.deepEqual(calls.rotate, [Math.PI / 2]);
    assert.equal(calls.drawImage[0].w, 512);
    assert.equal(calls.drawImage[0].h, 384);
});

test("initOccasiaApp validates 15MB boundary, preserves original preview, uploads resized JPEG, and handles errors safely", async () => {
    const doc = makeFakeSearchDocument();
    const debugLogs = [];
    const searchCalls = [];

    const app = initOccasiaApp({
        document: doc,
        skipInitialLoad: true,
        URL: {
            createObjectURL: (f) => `blob://preview/${f.name}`,
            revokeObjectURL: () => {},
        },
        console: { debug: (msg) => debugLogs.push(msg) },
        prepareSearchImageBlob: async (file) => {
            if (file.name === "corrupt.jpg") {
                throw new Error("Corrupt JPEG");
            }
            return {
                blob: new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], { type: "image/jpeg" }),
                filename: buildResizedJpegFilename(file.name),
                originalBytes: file.size,
                resizedBytes: 4,
                originalWidth: 4032,
                originalHeight: 3024,
                width: 512,
                height: 384,
            };
        },
        fetch: async (url, init) => {
            searchCalls.push({ url, init });
            return {
                ok: true,
                status: 200,
                json: async () => ({
                    status: "success",
                    query_mode: init.body.get("query") && init.body.get("image") ? "hybrid" : init.body.get("image") ? "image" : "text",
                    threshold: 0.2,
                    total_indexed: 2,
                    results: [
                        {
                            index: 0,
                            rank: 1,
                            score: 0.36,
                            vendor_name: "Udaipur Heritage Decor",
                            category: "Wedding Decoration",
                            location: "Udaipur",
                            image_url: "https://signed.example/1.jpg",
                            filename: "1.jpg",
                        },
                    ],
                }),
            };
        },
    });

    // 1. Over 15 MB rejected
    assert.equal(isAllowedImageFile({ name: "valid.webp", type: "image/webp" }), true);
    app.handleSelectedFile({ name: "huge.jpg", type: "image/jpeg", size: MAX_FILE_BYTES + 1 });
    assert.equal(app.state.selectedFile, null);
    assert.match(doc.elements["alert-title"].textContent, /Image too large/i);

    // 2. Exactly 15 MB accepted & original kept for preview
    const boundaryFile = { name: "wedding_ref.png", type: "image/png", size: MAX_FILE_BYTES };
    app.handleSelectedFile(boundaryFile);
    assert.equal(app.state.selectedFile, boundaryFile);
    assert.equal(doc.elements["image-preview-img"].src, "blob://preview/wedding_ref.png");
    assert.equal(doc.elements["preview-filename"].textContent, "wedding_ref.png");
    assert.equal(doc.elements["preview-filesize"].textContent, "15.00 MB");

    // 3. Search sends ONLY resized JPEG (.jpg) blob in FormData
    await app.executeSearch({ scrollToResults: false });
    assert.equal(searchCalls.length, 1);
    const uploadedParts = searchCalls[0].init.body.getAll("image");
    assert.equal(uploadedParts.length, 1);
    assert.equal(uploadedParts[0].name, "wedding_ref.jpg");
    assert.equal(uploadedParts[0].type, "image/jpeg");
    assert.equal(uploadedParts[0].size, 4);
    assert.equal(app.state.isSearching, false);
    assert.equal(doc.elements["search-submit-btn"].disabled, false);
    assert.equal(doc.elements["results-grid"].children.length, 1);
    assert.match(debugLogs[0], /4032x3024 \(15\.00 MB\) -> 512x384 JPEG/);

    // 4. Invalid/corrupt image aborts search cleanly without fallback upload or stuck spinner
    app.handleSelectedFile({ name: "corrupt.jpg", type: "image/jpeg", size: 2048 });
    await app.executeSearch({ scrollToResults: false });
    assert.equal(searchCalls.length, 1); // No additional POST /api/search made!
    assert.equal(app.state.isSearching, false);
    assert.equal(doc.elements["search-submit-btn"].disabled, false);
    assert.match(doc.elements["alert-title"].textContent, /Image processing error/i);

    // 5. Text-only search remains functional
    app.clearSelectedImage();
    doc.elements["query-input"].value = "pastel marigold mandap";
    await app.executeSearch({ scrollToResults: false });
    assert.equal(searchCalls.length, 2);
    assert.equal(searchCalls[1].init.body.get("query"), "pastel marigold mandap");
    assert.equal(searchCalls[1].init.body.get("image"), null);
});

test("openDetailModal renders vendor gallery from galleries_by_vendor, supports legacy fallback, and handles empty galleries", async () => {
    const doc = makeFakeSearchDocument();
    const galleryItem1 = {
        index: 0,
        vendor_id: "vendor-1",
        portfolio_title: "Marigold Mandap",
        image_url: "https://signed.example/v1-1.jpg",
        filename: "v1-1.jpg",
    };
    const galleryItem2 = {
        index: 1,
        vendor_id: "vendor-1",
        portfolio_title: "Candlelight Sangeet",
        image_url: "https://signed.example/v1-2.jpg",
        filename: "v1-2.jpg",
    };

    const app = initOccasiaApp({
        document: doc,
        skipInitialLoad: true,
        fetch: async (url) => {
            if (url === "/api/health") {
                return {
                    ok: true,
                    status: 200,
                    json: async () => ({ status: "ok", indexed_images: 2 }),
                };
            }
            if (url === "/api/catalog") {
                return {
                    ok: true,
                    status: 200,
                    json: async () => ({
                        status: "success",
                        total_indexed: 2,
                        categories: [],
                        items: [
                            {
                                index: 0,
                                vendor_id: "vendor-1",
                                vendor_name: "Udaipur Heritage Decor",
                                portfolio_title: "Marigold Mandap",
                                category: "Wedding Decoration",
                                category_slug: "wedding-decoration",
                                location: "Udaipur",
                                image_url: "https://signed.example/v1-1.jpg",
                                filename: "v1-1.jpg",
                            },
                            {
                                index: 2,
                                vendor_id: "vendor-2",
                                vendor_name: "Jaipur Solo Studio",
                                portfolio_title: "Solo Shoot",
                                category: "Photography",
                                category_slug: "photography",
                                location: "Jaipur",
                                image_url: "https://signed.example/v2-1.jpg",
                                filename: "v2-1.jpg",
                            },
                        ],
                        galleries_by_vendor: {
                            "vendor-1": [galleryItem1, galleryItem2],
                        },
                    }),
                };
            }
            throw new Error(`Unexpected URL: ${url}`);
        },
    });

    await app.initializeBackend();
    assert.equal(Object.keys(app.state.galleriesByVendor).length, 1);

    // 1. Open modal for deduplicated vendor-1 item -> renders 2 thumbnails from galleries_by_vendor
    app.openDetailModal(app.state.catalogItems[0], false, null);
    assert.equal(doc.elements["modal-gallery-strip"].children.length, 2);
    assert.equal(doc.elements["modal-gallery-strip"].classList.contains("hidden"), false);

    // 2. Render search results replacing galleries_by_vendor, then restore catalog view
    app.renderSearchResults({
        query_mode: "text",
        total_indexed: 2,
        threshold: 0.2,
        results: [app.state.catalogItems[1]],
        galleries_by_vendor: {
            "vendor-2": [
                {
                    index: 2,
                    vendor_id: "vendor-2",
                    portfolio_title: "Solo Shoot",
                    image_url: "https://signed.example/v2-1.jpg",
                    filename: "v2-1.jpg",
                },
            ],
        },
    });
    // Single-image vendor gallery hides strip cleanly
    app.openDetailModal(app.state.catalogItems[1], true, "text");
    assert.equal(doc.elements["modal-gallery-strip"].children.length, 0);
    assert.equal(doc.elements["modal-gallery-strip"].classList.contains("hidden"), true);

    // Switching back to catalog view restores catalog galleries_by_vendor
    app.renderCatalogView();
    assert.equal(Object.keys(app.state.galleriesByVendor).length, 1);
    app.openDetailModal(app.state.catalogItems[0], false, null);
    assert.equal(doc.elements["modal-gallery-strip"].children.length, 2);

    // 3. Legacy fallback if galleries_by_vendor is absent and item.gallery is present
    app.state.galleriesByVendor = {};
    app.openDetailModal(
        {
            ...app.state.catalogItems[0],
            gallery: [galleryItem1, galleryItem2],
        },
        false,
        null
    );
    assert.equal(doc.elements["modal-gallery-strip"].children.length, 2);
    assert.equal(doc.elements["modal-gallery-strip"].classList.contains("hidden"), false);

    // 4. Empty/missing gallery hides strip safely without errors
    app.openDetailModal(app.state.catalogItems[1], false, null);
    assert.equal(doc.elements["modal-gallery-strip"].children.length, 0);
    assert.equal(doc.elements["modal-gallery-strip"].classList.contains("hidden"), true);
});

test("customer detail modal removes developer fields, handles image loading/errors, thumbnails, brief, similar search, and close cleanly", async () => {
    const fs = require("node:fs");
    const path = require("node:path");
    const html = fs.readFileSync(
        path.join(__dirname, "..", "frontend", "index.html"),
        "utf8"
    );
    const css = fs.readFileSync(
        path.join(__dirname, "..", "frontend", "css", "styles.css"),
        "utf8"
    );

    // 1. HTML & CSS verify customer-facing modal layout and removal of developer metadata
    assert.equal(html.includes("Dataset File"), false);
    assert.equal(html.includes("FAISS Index ID"), false);
    assert.equal(html.includes("CLIP Cosine Similarity"), false);
    assert.equal(html.includes('id="modal-filename"'), false);
    assert.equal(html.includes('id="modal-index"'), false);
    assert.equal(html.includes('id="modal-score-row"'), false);
    assert.equal(html.includes('id="modal-mode-row"'), false);
    assert.match(html, /id="modal-image-loading"/);
    assert.match(html, /id="modal-image-error"/);
    assert.match(css, /\.modal-image-wrap img[\s\S]*object-fit:\s*contain/);
    assert.match(css, /\.modal-layout[\s\S]*grid-template-columns:\s*minmax\(0,\s*1fr\)\s*minmax\(0,\s*1fr\)/);
    assert.match(css, /@media\s*\(max-width:\s*1023px\)[\s\S]*\.modal-layout\s*\{[\s\S]*grid-template-columns:\s*1fr/);

    // 2. Interactive flow across text/image search, thumbnail switch, image error, enquiry brief, copy, similar search, and close
    const doc = makeFakeSearchDocument();
    let execCopiedCount = 0;
    doc.execCommand = (cmd) => {
        if (cmd === "copy") execCopiedCount += 1;
        return true;
    };

    const searchRequests = [];
    const galleryA = {
        vendor_id: "vendor-1",
        portfolio_title: "Marigold Mandap",
        image_url: "https://signed.example/mandap-1.jpg",
        filename: "mandap-1.jpg",
    };
    const galleryB = {
        vendor_id: "vendor-1",
        portfolio_title: "Evening Stage",
        image_url: "https://signed.example/mandap-2.jpg",
        filename: "mandap-2.jpg",
    };

    const app = initOccasiaApp({
        document: doc,
        skipInitialLoad: true,
        URL: {
            createObjectURL: (f) => `blob://sim/${f.name}`,
            revokeObjectURL: () => {},
        },
        prepareSearchImageBlob: async (file) => ({
            blob: new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], { type: "image/jpeg" }),
            filename: buildResizedJpegFilename(file.name),
            originalBytes: file.size || 4,
            resizedBytes: 4,
            originalWidth: 300,
            originalHeight: 200,
            width: 300,
            height: 200,
        }),
        fetch: async (url, init) => {
            if (url.startsWith("https://signed.example/")) {
                return {
                    ok: true,
                    status: 200,
                    blob: async () => new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], { type: "image/jpeg" }),
                };
            }
            if (url === "/api/search") {
                searchRequests.push(init.body);
                return {
                    ok: true,
                    status: 200,
                    json: async () => ({
                        status: "success",
                        query_mode: init.body.get("image") ? "image" : "text",
                        threshold: 0.2,
                        total_indexed: 2,
                        results: [
                            {
                                index: 0,
                                rank: 1,
                                score: 0.34,
                                vendor_id: "vendor-1",
                                vendor_name: "Udaipur Heritage Decor",
                                portfolio_title: "Marigold Mandap",
                                style_summary: "Warm marigold arches with antique brass lamps.",
                                category: "Wedding Decoration",
                                location: "Udaipur",
                                image_url: galleryA.image_url,
                                filename: "mandap-1.jpg",
                            },
                        ],
                        galleries_by_vendor: {
                            "vendor-1": [galleryA, galleryB],
                        },
                    }),
                };
            }
            throw new Error(`Unexpected fetch URL: ${url}`);
        },
    });

    // Run a text search then open modal from result
    doc.elements["query-input"].value = "marigold mandap";
    await app.executeSearch({ scrollToResults: false });
    assert.equal(doc.elements["results-grid"].children.length, 1);

    app.openDetailModal(
        {
            index: 0,
            rank: 1,
            score: 0.34,
            vendor_id: "vendor-1",
            vendor_name: "Udaipur Heritage Decor",
            portfolio_title: "Marigold Mandap",
            style_summary: "Warm marigold arches with antique brass lamps.",
            category: "Wedding Decoration",
            location: "Udaipur",
            image_url: galleryA.image_url,
            filename: "mandap-1.jpg",
        },
        true,
        "text"
    );

    // Loading indicator shows until onload completes
    assert.equal(doc.elements["detail-modal"].classList.contains("hidden"), false);
    assert.equal(doc.elements["modal-image-loading"].classList.contains("hidden"), false);
    doc.elements["modal-img"].onload();
    assert.equal(doc.elements["modal-image-loading"].classList.contains("hidden"), true);
    assert.equal(doc.elements["modal-img"].classList.contains("is-loading"), false);

    // Switch to second gallery thumbnail
    const thumbs = doc.elements["modal-gallery-strip"].children;
    assert.equal(thumbs.length, 2);
    assert.equal(thumbs[0].classList.contains("is-active"), true);
    thumbs[1].listeners.click[0]();
    assert.equal(app.state.activeModalImageUrl, galleryB.image_url);
    assert.equal(thumbs[1].classList.contains("is-active"), true);
    doc.elements["modal-img"].onload();

    // Failed image load shows error overlay without leaving blank frame
    doc.elements["modal-img"].onerror();
    assert.equal(doc.elements["modal-image-error"].classList.contains("hidden"), false);
    assert.equal(doc.elements["modal-img"].classList.contains("hidden"), true);
    assert.equal(doc.elements["modal-similar-btn"].disabled, true);

    // Switch back to valid thumbnail -> clears error & re-enables similar button
    thumbs[0].listeners.click[0]();
    doc.elements["modal-img"].onload();
    assert.equal(doc.elements["modal-image-error"].classList.contains("hidden"), true);
    assert.equal(doc.elements["modal-similar-btn"].disabled, false);

    // Toggle Enquiry / Style Brief drawer & copy customer-friendly brief
    doc.elements["modal-enquiry-btn"].listeners.click[0]();
    assert.equal(doc.elements["modal-enquiry-drawer"].classList.contains("hidden"), false);
    assert.equal(doc.elements["modal-enquiry-btn"].getAttribute("aria-expanded"), "true");
    const brief = doc.elements["modal-enquiry-brief"].value;
    assert.match(brief, /Vendor: Udaipur Heritage Decor/);
    assert.match(brief, /Location: Udaipur/);
    assert.doesNotMatch(brief, /CLIP Cosine Similarity/);
    assert.doesNotMatch(brief, /FAISS/);
    assert.ok(doc.elements["modal-enquiry-brief"].rows >= 5);

    await doc.elements["copy-brief-btn"].listeners.click[0]();
    assert.equal(execCopiedCount, 1);

    // Find Visually Similar triggers image search using current active gallery URL
    await doc.elements["modal-similar-btn"].listeners.click[0]();
    assert.equal(searchRequests.length, 2);
    assert.equal(Boolean(searchRequests[1].get("image")), true);
    assert.equal(doc.elements["detail-modal"].classList.contains("hidden"), true);

    // Missing URL opens graceful error state directly and dismiss button closes cleanly
    app.openDetailModal(
        {
            vendor_id: "vendor-9",
            vendor_name: "Broken Preview Studio",
            category: "Photography",
            location: "Jaipur",
            image_url: "",
        },
        false,
        null
    );
    assert.equal(doc.elements["modal-image-error"].classList.contains("hidden"), false);
    assert.equal(doc.elements["modal-similar-btn"].disabled, true);
    doc.elements["modal-dismiss-btn"].listeners.click[0]();
    assert.equal(doc.elements["detail-modal"].classList.contains("hidden"), true);
});

test("homepage shows 3-photo preview per vendor while View Full Portfolio shows all active images with lightbox navigation, error states, and responsive grid", async () => {
    const fs = require("node:fs");
    const path = require("node:path");
    const html = fs.readFileSync(
        path.join(__dirname, "..", "frontend", "index.html"),
        "utf8"
    );
    const css = fs.readFileSync(
        path.join(__dirname, "..", "frontend", "css", "styles.css"),
        "utf8"
    );

    assert.match(html, /id="vendor-portfolio-view"/);
    assert.match(html, /id="portfolio-lightbox"/);
    assert.match(css, /\.vendor-preview-strip\.preview-count-3/);
    assert.match(css, /\.vendor-full-grid/);
    assert.match(css, /\.vendor-full-media-btn img[\s\S]*object-fit:\s*contain/);
    assert.match(css, /@media\s*\(max-width:\s*1023px\)[\s\S]*\.vendor-full-grid/);
    assert.match(css, /@media\s*\(max-width:\s*639px\)[\s\S]*\.vendor-full-grid/);

    const makeVendorPhotos = (vendorId, vendorName, category, categorySlug, location, count) =>
        Array.from({ length: count }, (_, idx) => ({
            index: idx,
            vendor_id: vendorId,
            vendor_name: vendorName,
            portfolio_title: `${vendorName} Look #${idx + 1}`,
            category,
            category_slug: categorySlug,
            location,
            style_summary: `${vendorName} signature event aesthetic`,
            image_url: `https://signed.example/${vendorId}-${idx + 1}.jpg`,
            filename: `${vendorId}-${idx + 1}.jpg`,
        }));

    const v9 = makeVendorPhotos("vendor-9p", "Royal Marigold Co", "Wedding Decoration", "wedding-decoration", "Udaipur", 9);
    const v3 = makeVendorPhotos("vendor-3p", "Lens Craft Studio", "Photography", "photography", "Jaipur", 3);
    const v2 = makeVendorPhotos("vendor-2p", "Petals & Silk", "Bridal Makeup", "bridal-makeup", "Jodhpur", 2);
    const allItems = [...v9, ...v3, ...v2].map((it, idx) => ({ ...it, index: idx }));
    const galleriesByVendor = {
        "vendor-9p": v9,
        "vendor-3p": v3,
        "vendor-2p": v2,
    };

    // 1. Unit check grouping counts: 9 -> 3 preview / 9 full; 3 -> 3 / 3; 2 -> 2 / 2
    const grouped = selectVendorPreviewGroups(allItems, galleriesByVendor);
    assert.equal(grouped.length, 3);
    assert.equal(grouped[0].previewImages.length, 3);
    assert.equal(grouped[0].totalCount, 9);
    assert.equal(grouped[1].previewImages.length, 3);
    assert.equal(grouped[1].totalCount, 3);
    assert.equal(grouped[2].previewImages.length, 2);
    assert.equal(grouped[2].totalCount, 2);

    const doc = makeFakeSearchDocument();
    let copiedCount = 0;
    doc.execCommand = (cmd) => {
        if (cmd === "copy") copiedCount += 1;
        return true;
    };

    const searchBodies = [];
    const app = initOccasiaApp({
        document: doc,
        skipInitialLoad: true,
        URL: {
            createObjectURL: () => "blob://ref",
            revokeObjectURL: () => {},
        },
        prepareSearchImageBlob: async (file) => ({
            blob: new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], { type: "image/jpeg" }),
            filename: buildResizedJpegFilename(file.name),
            originalBytes: 10,
            resizedBytes: 4,
            originalWidth: 200,
            originalHeight: 200,
            width: 200,
            height: 200,
        }),
        fetch: async (url, init) => {
            if (url === "/api/health") {
                return { ok: true, status: 200, json: async () => ({ status: "ok", indexed_images: 14 }) };
            }
            if (url === "/api/catalog") {
                return {
                    ok: true,
                    status: 200,
                    json: async () => ({
                        status: "success",
                        total_indexed: 14,
                        categories: [],
                        items: allItems,
                        galleries_by_vendor: galleriesByVendor,
                    }),
                };
            }
            if (url.startsWith("https://signed.example/")) {
                return {
                    ok: true,
                    status: 200,
                    blob: async () => new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], { type: "image/jpeg" }),
                };
            }
            if (url === "/api/search") {
                searchBodies.push(init.body);
                return {
                    ok: true,
                    status: 200,
                    json: async () => ({
                        status: "success",
                        query_mode: init.body.get("query") && init.body.get("image") ? "hybrid" : init.body.get("image") ? "image" : "text",
                        threshold: 0.2,
                        total_indexed: 14,
                        results: [{ ...v3[0], rank: 1, score: 0.35 }],
                        galleries_by_vendor: { "vendor-3p": v3 },
                    }),
                };
            }
            throw new Error(`Unexpected URL: ${url}`);
        },
    });

    await app.initializeBackend();

    // 2. Homepage renders 3 vendor cards (not 14!), each capped at <= 3 real photos, un-truncated state retained
    const cards = doc.elements["results-grid"].children;
    assert.equal(cards.length, 3);
    assert.equal(app.state.galleriesByVendor["vendor-9p"].length, 9);

    const getPreviewTiles = (cardEl) => cardEl.children[0].children[0].children;
    assert.equal(getPreviewTiles(cards[0]).length, 3);
    assert.equal(getPreviewTiles(cards[1]).length, 3);
    assert.equal(getPreviewTiles(cards[2]).length, 2);

    // Tile image error degrades gracefully without crashing
    const firstTileImg = getPreviewTiles(cards[2])[0].children[0];
    firstTileImg.onerror();
    assert.match(getPreviewTiles(cards[2])[0].children[0].textContent, /Preview unavailable/);

    // 3. Click "View Full Portfolio" on 9-photo vendor -> displays ALL 9 active images scoped to vendor-9p
    const fullPortfolioBtn9 = cards[0].children[1].children[3].children[0].children[0];
    assert.equal(fullPortfolioBtn9.textContent, "View Full Portfolio");
    fullPortfolioBtn9.listeners.click[0]();

    assert.equal(doc.elements["homepage-view"].classList.contains("hidden"), true);
    assert.equal(doc.elements["vendor-portfolio-view"].classList.contains("hidden"), false);
    assert.equal(doc.elements["vendor-view-title"].textContent, "Royal Marigold Co");
    assert.equal(doc.elements["vendor-view-category"].textContent, "Wedding Decoration");
    assert.equal(doc.elements["vendor-view-location"].textContent, "Udaipur");
    assert.equal(doc.elements["vendor-view-count-badge"].textContent, "9 Photographs");
    assert.equal(doc.elements["vendor-view-grid"].children.length, 9);

    // Grid image error state works cleanly inside full portfolio grid
    const fullCardMediaBtn0 = doc.elements["vendor-view-grid"].children[0].children[0];
    const fullGridErrBox = fullCardMediaBtn0.children[1];
    const fullGridImg = fullCardMediaBtn0.children[2];
    fullGridImg.onerror();
    assert.equal(fullGridErrBox.classList.contains("hidden"), false);

    // 4. Open lightbox from full portfolio grid & test Next/Prev + keyboard + error recovery + Find Similar
    doc.elements["vendor-view-grid"].children[0].children[0].listeners.click[0]();
    assert.equal(doc.elements["portfolio-lightbox"].classList.contains("hidden"), false);
    assert.equal(doc.elements["lightbox-counter"].textContent, "1 of 9");
    assert.equal(doc.elements["lightbox-prev-btn"].disabled, true);
    assert.equal(doc.elements["lightbox-next-btn"].disabled, false);

    doc.elements["lightbox-next-btn"].listeners.click[0]();
    assert.equal(doc.elements["lightbox-counter"].textContent, "2 of 9");
    assert.equal(doc.elements["lightbox-title"].textContent, "Royal Marigold Co Look #2");
    assert.equal(doc.elements["lightbox-prev-btn"].disabled, false);

    // Lightbox image error hides img & disables Similar; navigating Next recovers cleanly
    doc.elements["lightbox-img"].onerror();
    assert.equal(doc.elements["lightbox-image-error"].classList.contains("hidden"), false);
    assert.equal(doc.elements["lightbox-similar-btn"].disabled, true);

    doc.listeners.keydown.forEach((fn) => fn({ key: "ArrowRight" }));
    assert.equal(doc.elements["lightbox-counter"].textContent, "3 of 9");
    doc.elements["lightbox-img"].onload();
    assert.equal(doc.elements["lightbox-image-error"].classList.contains("hidden"), true);
    assert.equal(doc.elements["lightbox-similar-btn"].disabled, false);

    doc.listeners.keydown.forEach((fn) => fn({ key: "Escape" }));
    assert.equal(doc.elements["portfolio-lightbox"].classList.contains("hidden"), true);

    // 5. Full portfolio Enquiry / Style Brief drawer & copy
    doc.elements["vendor-view-enquiry-btn"].listeners.click[0]();
    assert.equal(doc.elements["vendor-view-enquiry-drawer"].classList.contains("hidden"), false);
    assert.match(doc.elements["vendor-view-enquiry-brief"].value, /Royal Marigold Co/);
    await doc.elements["vendor-view-copy-btn"].listeners.click[0]();
    assert.equal(copiedCount, 1);

    // 6. Navigate back to homepage restores homepage discovery view cleanly
    doc.elements["vendor-view-back-btn"].listeners.click[0]();
    assert.equal(doc.elements["vendor-portfolio-view"].classList.contains("hidden"), true);
    assert.equal(doc.elements["homepage-view"].classList.contains("hidden"), false);
    assert.equal(app.state.activeVendorView, null);

    // 7. Empty gallery for unknown/empty vendor renders vendor-view-empty cleanly
    app.openVendorPortfolioView("vendor-empty", { vendor_id: "vendor-empty", vendor_name: "No Shots Yet" });
    assert.equal(doc.elements["vendor-view-empty"].classList.contains("hidden"), false);
    assert.equal(doc.elements["vendor-view-grid"].classList.contains("hidden"), true);
    doc.elements["vendor-view-empty-back-btn"].listeners.click[0]();
    assert.equal(doc.elements["vendor-portfolio-view"].classList.contains("hidden"), true);

    // 8. Hybrid search preserves match view and offers View Full Portfolio showing ONLY matched vendor's 3 photos
    doc.elements["query-input"].value = "jaipur sunset photography";
    app.handleSelectedFile({ name: "ref.jpg", type: "image/jpeg", size: 1024 });
    await app.executeSearch({ scrollToResults: false });
    const searchCards = doc.elements["results-grid"].children;
    assert.equal(searchCards.length, 1);
    const searchActions = searchCards[0].children[1].children[3].children[2];
    const searchDetailsBtn = searchActions.children[0];
    const searchFullBtn = searchActions.children[1];
    assert.equal(searchDetailsBtn.textContent, "View Details");
    assert.equal(searchFullBtn.textContent, "View Full Portfolio");
    searchFullBtn.listeners.click[0]();
    assert.equal(doc.elements["vendor-view-title"].textContent, "Lens Craft Studio");
    assert.equal(doc.elements["vendor-view-grid"].children.length, 3);
    doc.elements["vendor-view-back-btn"].listeners.click[0]();

    // 9. Empty catalog renders homepage empty state
    app.state.catalogItems = [];
    app.state.catalogGalleriesByVendor = {};
    app.renderCatalogView();
    assert.equal(doc.elements["empty-state"].classList.contains("hidden"), false);
});

test("normalizeOptionalUuid and validateEnquiryFormValues strictly validate inputs without fabricating UUIDs", () => {
    const validUuid = "11111111-2222-3333-4444-555555555555";
    assert.equal(normalizeOptionalUuid("11111111-2222-3333-4444-555555555555"), validUuid);
    assert.equal(normalizeOptionalUuid("  11111111-2222-3333-4444-555555555555  ".toUpperCase()), validUuid);
    assert.equal(normalizeOptionalUuid(""), null);
    assert.equal(normalizeOptionalUuid(null), null);
    assert.equal(normalizeOptionalUuid("portfolio-item-0"), null);
    assert.equal(normalizeOptionalUuid("royal_shot.jpg"), null);

    const missingVendor = validateEnquiryFormValues({
        vendorId: "",
        customerName: "Asha Mehta",
        customerEmail: "asha@example.com",
        message: "Looking for floral mandap decor for December.",
    });
    assert.match(missingVendor.error, /unavailable for online enquiries/i);

    const badEmail = validateEnquiryFormValues({
        vendorId: validUuid,
        customerName: "Asha Mehta",
        customerEmail: "not-an-email",
        message: "Looking for floral mandap decor for December.",
    });
    assert.match(badEmail.error, /email address/i);

    const badPhone = validateEnquiryFormValues({
        vendorId: validUuid,
        customerName: "Asha Mehta",
        customerEmail: "asha@example.com",
        customerPhone: "123",
        message: "Looking for floral mandap decor for December.",
    });
    assert.match(badPhone.error, /phone number/i);

    const badDate = validateEnquiryFormValues({
        vendorId: validUuid,
        customerName: "Asha Mehta",
        customerEmail: "asha@example.com",
        eventDate: "2026-13-40",
        message: "Looking for floral mandap decor for December.",
    });
    assert.match(badDate.error, /valid event date/i);

    const shortMessage = validateEnquiryFormValues({
        vendorId: validUuid,
        customerName: "Asha Mehta",
        customerEmail: "asha@example.com",
        message: "Hi",
    });
    assert.match(shortMessage.error, /5 to 2000 characters/i);

    const valid = validateEnquiryFormValues({
        vendorId: validUuid,
        portfolioImageId: "not-a-uuid",
        customerName: "  Asha Mehta  ",
        customerEmail: "  asha@example.com  ",
        customerPhone: "   ",
        eventDate: "",
        message: "  Interested in royal floral mandap styling for 250 guests.  ",
        website: "",
    });
    assert.equal(valid.error, undefined);
    assert.deepEqual(valid.payload, {
        vendor_id: validUuid,
        portfolio_image_id: null,
        customer_name: "Asha Mehta",
        customer_email: "asha@example.com",
        customer_phone: null,
        event_date: null,
        message: "Interested in royal floral mandap styling for 250 guests.",
    });

    const withHoneypot = validateEnquiryFormValues({
        vendorId: validUuid,
        customerName: "Bot User",
        customerEmail: "bot@example.com",
        message: "Spam website field filled",
        website: "https://spam.example",
    });
    assert.equal(withHoneypot.payload.website, "https://spam.example");
});

test("customer enquiry forms in modal, full portfolio view, and lightbox preserve exact portfolio UUIDs, prevent duplicate submits, and handle errors", async () => {
    const fs = require("node:fs");
    const path = require("node:path");
    const html = fs.readFileSync(
        path.join(__dirname, "..", "frontend", "index.html"),
        "utf8"
    );
    const css = fs.readFileSync(
        path.join(__dirname, "..", "frontend", "css", "styles.css"),
        "utf8"
    );
    assert.match(html, /id="modal-enquiry-form"/);
    assert.match(html, /id="vendor-view-enquiry-form"/);
    assert.match(html, /id="lightbox-enquire-btn"/);
    assert.match(html, /<div class="sr-only"[^>]*>\s*<label[^>]*>\s*Website\s*<\/label>\s*<input[^>]*id="modal-enquiry-website"/);
    assert.match(html, /<div class="sr-only"[^>]*>\s*<label[^>]*>\s*Website\s*<\/label>\s*<input[^>]*id="vendor-view-enquiry-website"/);
    assert.match(css, /\.enquiry-form-grid/);
    assert.match(css, /@media\s*\(max-width:\s*639px\)[\s\S]*\.enquiry-form-grid[\s\S]*grid-template-columns:\s*1fr/);

    const vendorId = "aaaaaaaa-1111-2222-3333-bbbbbbbbbbbb";
    const imageUuid1 = "11111111-aaaa-4444-8888-111111111111";
    const imageUuid2 = "22222222-bbbb-4444-8888-222222222222";
    const doc = makeFakeSearchDocument();
    const enquiryRequests = [];
    let releaseDeferredResponse = null;
    let nextEnquiryResponse = {
        ok: true,
        status: 201,
        json: async () => ({
            status: "success",
            message: "Your enquiry has been received by Occasia and queued for the vendor.",
            enquiry: {
                id: "99999999-9999-4999-8999-999999999999",
                vendor_id: vendorId,
                portfolio_image_id: imageUuid2,
                status: "new",
                created_at: "2026-12-18T12:00:00Z",
            },
        }),
    };

    const galleries = {
        [vendorId]: [
            {
                id: imageUuid1,
                vendor_id: vendorId,
                title: "Courtyard Mandap",
                image_url: "https://cdn.example.com/1.jpg",
                style_summary: "Marigold courtyard mandap.",
            },
            {
                id: imageUuid2,
                vendor_id: vendorId,
                title: "Candlelit Sangeet",
                image_url: "https://cdn.example.com/2.jpg",
                style_summary: "Warm candlelit evening stage.",
            },
            {
                id: "legacy-non-uuid-id",
                vendor_id: vendorId,
                title: "Legacy Shot",
                image_url: "https://cdn.example.com/3.jpg",
                style_summary: "Legacy archive photo.",
            },
        ],
    };

    const catalogPayload = {
        status: "success",
        count: 3,
        galleries_by_vendor: galleries,
        items: galleries[vendorId].map((g, idx) => ({
            ...g,
            vendor_name: "Udaipur Heritage Decor",
            category: "Wedding Decoration",
            location: "Udaipur",
            filename: `shot_${idx + 1}.jpg`,
        })),
    };

    const app = initOccasiaApp({
        document: doc,
        skipInitialLoad: true,
        window: {
            location: { hash: "", pathname: "/", search: "" },
            addEventListener: () => {},
            history: { pushState: () => {}, replaceState: () => {} },
            OCCASIA_CONFIG: { API_BASE_URL: "" },
        },
        navigator: { clipboard: { writeText: async () => {} } },
        fetch: async (url, options = {}) => {
            if (url === "/api/health") {
                return { ok: true, status: 200, json: async () => ({ status: "ok", supabase_connected: true, clip_loaded: true, indexed_images: 3 }) };
            }
            if (url === "/api/catalog") {
                return { ok: true, status: 200, json: async () => catalogPayload };
            }
            if (url === "/api/enquiries") {
                enquiryRequests.push({
                    url,
                    method: options.method,
                    headers: options.headers,
                    body: JSON.parse(options.body),
                });
                if (nextEnquiryResponse === "DEFER") {
                    return new Promise((resolve) => {
                        releaseDeferredResponse = resolve;
                    });
                }
                if (nextEnquiryResponse instanceof Error) {
                    throw nextEnquiryResponse;
                }
                return nextEnquiryResponse;
            }
            throw new Error(`Unexpected URL: ${url}`);
        },
    });

    await app.initializeBackend();

    // 1. Open detail modal on item #1, switch to item #2, verify activeModalImageId updates
    app.openDetailModal(catalogPayload.items[0], false, galleries[vendorId]);
    assert.equal(app.state.activeModalImageId, imageUuid1);
    const thumbs = doc.elements["modal-gallery-strip"].querySelectorAll(".gallery-thumb-btn");
    assert.equal(thumbs.length, 3);
    thumbs[1].listeners.click[0]();
    assert.equal(app.state.activeModalImageId, imageUuid2);

    // 2. Open modal enquiry drawer & check validation prevents network request
    doc.elements["modal-enquiry-btn"].listeners.click[0]();
    assert.equal(doc.elements["modal-enquiry-drawer"].classList.contains("hidden"), false);
    doc.elements["modal-enquiry-name"].value = "A";
    doc.elements["modal-enquiry-email"].value = "bad";
    await doc.elements["modal-enquiry-form"].listeners.submit[0]({ preventDefault: () => {} });
    assert.equal(enquiryRequests.length, 0);
    assert.equal(doc.elements["modal-enquiry-feedback"].getAttribute("data-tone"), "error");
    assert.equal(doc.elements["modal-enquiry-feedback"].classList.contains("hidden"), false);

    // 3. Valid submission disables duplicate clicks while pending, sends imageUuid2, resets on 201
    doc.elements["modal-enquiry-name"].value = "Riya Sharma";
    doc.elements["modal-enquiry-email"].value = "riya@example.com";
    doc.elements["modal-enquiry-phone"].value = "+91 9876543210";
    doc.elements["modal-enquiry-date"].value = "2027-02-14";
    doc.elements["modal-enquiry-brief"].value = "Please share availability for a Udaipur courtyard ceremony.";
    nextEnquiryResponse = "DEFER";

    const firstSubmitPromise = doc.elements["modal-enquiry-form"].listeners.submit[0]({ preventDefault: () => {} });
    assert.equal(doc.elements["modal-enquiry-submit-btn"].disabled, true);
    assert.equal(doc.elements["modal-enquiry-submit-btn"].textContent, "Sending...");
    // Duplicate submit while loading must be ignored
    await doc.elements["modal-enquiry-form"].listeners.submit[0]({ preventDefault: () => {} });
    assert.equal(enquiryRequests.length, 1);

    releaseDeferredResponse({
        ok: true,
        status: 201,
        json: async () => ({
            status: "success",
            message: "Your enquiry has been received by Occasia and queued for the vendor.",
            enquiry: { id: "99999999-9999-4999-8999-999999999999", vendor_id: vendorId, portfolio_image_id: imageUuid2, status: "new", created_at: "2026-12-18T12:00:00Z" },
        }),
    });
    await firstSubmitPromise;

    assert.equal(enquiryRequests[0].method, "POST");
    assert.equal(enquiryRequests[0].headers["Content-Type"], "application/json");
    assert.equal(enquiryRequests[0].headers["ngrok-skip-browser-warning"], "true");
    assert.deepEqual(enquiryRequests[0].body, {
        vendor_id: vendorId,
        portfolio_image_id: imageUuid2,
        customer_name: "Riya Sharma",
        customer_email: "riya@example.com",
        customer_phone: "+91 9876543210",
        event_date: "2027-02-14",
        message: "Please share availability for a Udaipur courtyard ceremony.",
    });
    assert.equal(doc.elements["modal-enquiry-submit-btn"].disabled, false);
    assert.equal(doc.elements["modal-enquiry-submit-btn"].textContent, "Send Enquiry");
    assert.equal(doc.elements["modal-enquiry-feedback"].getAttribute("data-tone"), "success");
    assert.equal(doc.elements["modal-enquiry-name"].value, "");
    assert.equal(doc.elements["modal-enquiry-email"].value, "");

    // 4. Switching to non-UUID legacy gallery photo does NOT fabricate a UUID
    thumbs[2].listeners.click[0]();
    assert.equal(app.state.activeModalImageId, null);

    // 5. Full vendor portfolio view + Lightbox Enquire About Photo preserves item #2 UUID & handles 429 error gracefully
    doc.elements["modal-close"].listeners.click[0]();
    app.openVendorPortfolioView(vendorId);
    doc.elements["vendor-view-grid"].children[0].children[0].listeners.click[0]();
    doc.elements["lightbox-next-btn"].listeners.click[0]();
    assert.equal(doc.elements["lightbox-counter"].textContent, "2 of 3");
    doc.elements["lightbox-enquire-btn"].listeners.click[0]();
    assert.equal(doc.elements["portfolio-lightbox"].classList.contains("hidden"), true);
    assert.equal(doc.elements["vendor-view-enquiry-drawer"].classList.contains("hidden"), false);

    doc.elements["vendor-view-enquiry-name"].value = "Kabir Verma";
    doc.elements["vendor-view-enquiry-email"].value = "kabir@example.com";
    nextEnquiryResponse = {
        ok: false,
        status: 429,
        json: async () => ({
            status: "error",
            code: "rate_limited",
            message: "Too many enquiries submitted. Please wait a moment before trying again.",
        }),
    };
    await doc.elements["vendor-view-enquiry-form"].listeners.submit[0]({ preventDefault: () => {} });
    assert.equal(enquiryRequests.length, 2);
    assert.equal(enquiryRequests[1].body.vendor_id, vendorId);
    assert.equal(enquiryRequests[1].body.portfolio_image_id, imageUuid2);
    assert.equal(doc.elements["vendor-view-enquiry-feedback"].getAttribute("data-tone"), "error");
    assert.match(doc.elements["vendor-view-enquiry-feedback"].textContent, /Too many enquiries/);
    // Inputs remain intact after error so customer does not lose text
    assert.equal(doc.elements["vendor-view-enquiry-name"].value, "Kabir Verma");
    assert.equal(doc.elements["vendor-view-enquiry-email"].value, "kabir@example.com");

    // 6. Successful retry clears inputs
    nextEnquiryResponse = {
        ok: true,
        status: 201,
        json: async () => ({
            status: "success",
            message: "Your enquiry has been received by Occasia and queued for the vendor.",
            enquiry: { id: "88888888-8888-4888-8888-888888888888", vendor_id: vendorId, portfolio_image_id: imageUuid2, status: "new", created_at: "2026-12-18T12:01:00Z" },
        }),
    };
    await doc.elements["vendor-view-enquiry-form"].listeners.submit[0]({ preventDefault: () => {} });
    assert.equal(enquiryRequests.length, 3);
    assert.equal(doc.elements["vendor-view-enquiry-feedback"].getAttribute("data-tone"), "success");
    assert.equal(doc.elements["vendor-view-enquiry-name"].value, "");
});
