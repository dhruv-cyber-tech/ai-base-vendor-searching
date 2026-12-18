(() => {
    "use strict";

    const API_REQUEST_HEADERS = {
        "ngrok-skip-browser-warning": "true",
    };

    function getApiBaseUrl(globalObj = typeof window !== "undefined" ? window : {}) {
        return (
            (globalObj && globalObj.OCCASIA_CONFIG && globalObj.OCCASIA_CONFIG.API_BASE_URL) || ""
        )
            .trim()
            .replace(/\/+$/, "");
    }

    function buildBackendUrl(path, globalObj = typeof window !== "undefined" ? window : {}) {
        if (!path) return "";
        if (/^https?:\/\//i.test(path)) return path;
        const normalized = path.startsWith("/") ? path : `/${path}`;
        return `${getApiBaseUrl(globalObj)}${normalized}`;
    }

    const ALLOWED_EXTENSIONS = [".png", ".jpg", ".jpeg", ".webp"];
    const ALLOWED_MIME_TYPES = new Set([
        "image/png",
        "image/jpeg",
        "image/jpg",
        "image/webp",
    ]);
    const MAX_FILE_BYTES = 15 * 1024 * 1024;
    const MAX_SEARCH_IMAGE_DIMENSION = 512;
    const SEARCH_IMAGE_JPEG_QUALITY = 0.85;

    function formatBytes(bytes) {
        if (bytes < 1024) return `${bytes} B`;
        if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
        return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
    }

    function isAllowedImageFile(file) {
        if (!file) return false;
        const lowerName = (file.name || "").toLowerCase();
        const hasValidExt = ALLOWED_EXTENSIONS.some((ext) => lowerName.endsWith(ext));
        const hasValidMime = file.type ? ALLOWED_MIME_TYPES.has(file.type.toLowerCase()) : false;
        return hasValidMime || hasValidExt;
    }

    function buildResizedJpegFilename(originalName) {
        const clean = String(originalName || "").trim();
        if (!clean) return "reference.jpg";
        const base = clean.replace(/\.[^/.]+$/, "");
        return `${base || "reference"}.jpg`;
    }

    function computeResizedDimensions(width, height, maxDimension = MAX_SEARCH_IMAGE_DIMENSION) {
        if (
            typeof width !== "number" ||
            typeof height !== "number" ||
            !Number.isFinite(width) ||
            !Number.isFinite(height) ||
            width <= 0 ||
            height <= 0
        ) {
            throw new Error("Invalid source image dimensions.");
        }
        const roundedW = Math.round(width);
        const roundedH = Math.round(height);
        const longest = Math.max(roundedW, roundedH);
        if (longest <= maxDimension) {
            return { width: roundedW, height: roundedH, resized: false };
        }
        if (roundedW >= roundedH) {
            return {
                width: maxDimension,
                height: Math.max(1, Math.round((roundedH * maxDimension) / roundedW)),
                resized: true,
            };
        }
        return {
            width: Math.max(1, Math.round((roundedW * maxDimension) / roundedH)),
            height: maxDimension,
            resized: true,
        };
    }

    function parseJpegExifOrientation(buffer) {
        if (!buffer || !(buffer instanceof ArrayBuffer) || buffer.byteLength < 12) {
            return 1;
        }
        const view = new DataView(buffer);
        if (view.getUint16(0, false) !== 0xFFD8) {
            return 1;
        }
        let offset = 2;
        const length = view.byteLength;
        while (offset + 4 <= length) {
            const marker = view.getUint16(offset, false);
            offset += 2;
            if (marker === 0xFFE1) {
                if (offset + 8 > length) return 1;
                const segLength = view.getUint16(offset, false);
                if (view.getUint32(offset + 2, false) !== 0x45786966) {
                    offset += segLength;
                    continue;
                }
                const tiffStart = offset + 8;
                if (tiffStart + 8 > length) return 1;
                const endianMarker = view.getUint16(tiffStart, false);
                const little = endianMarker === 0x4949;
                if (!little && endianMarker !== 0x4D4D) return 1;
                if (view.getUint16(tiffStart + 2, little) !== 0x002A) return 1;
                const ifdOffset = view.getUint32(tiffStart + 4, little);
                const dirStart = tiffStart + ifdOffset;
                if (dirStart + 2 > length) return 1;
                const tags = view.getUint16(dirStart, little);
                for (let i = 0; i < tags; i += 1) {
                    const entryOffset = dirStart + 2 + i * 12;
                    if (entryOffset + 12 > length) break;
                    if (view.getUint16(entryOffset, little) === 0x0112) {
                        const orientation = view.getUint16(entryOffset + 8, little);
                        return orientation >= 1 && orientation <= 8 ? orientation : 1;
                    }
                }
                return 1;
            }
            if ((marker & 0xFF00) !== 0xFF00) break;
            if (marker === 0xFFDA || marker === 0xFFD9) break;
            if (offset + 2 > length) break;
            offset += view.getUint16(offset, false);
        }
        return 1;
    }

    function drawOrientedImageOnCanvas(ctx, source, orientation, outW, outH) {
        ctx.fillStyle = "#FFFFFF";
        ctx.fillRect(0, 0, outW, outH);
        ctx.imageSmoothingEnabled = true;
        if ("imageSmoothingQuality" in ctx) {
            ctx.imageSmoothingQuality = "high";
        }

        if (typeof ctx.save === "function" && orientation >= 2 && orientation <= 8) {
            ctx.save();
            switch (orientation) {
                case 2:
                    ctx.translate(outW, 0);
                    ctx.scale(-1, 1);
                    ctx.drawImage(source, 0, 0, outW, outH);
                    break;
                case 3:
                    ctx.translate(outW, outH);
                    ctx.rotate(Math.PI);
                    ctx.drawImage(source, 0, 0, outW, outH);
                    break;
                case 4:
                    ctx.translate(0, outH);
                    ctx.scale(1, -1);
                    ctx.drawImage(source, 0, 0, outW, outH);
                    break;
                case 5:
                    ctx.transform(0, 1, 1, 0, 0, 0);
                    ctx.drawImage(source, 0, 0, outH, outW);
                    break;
                case 6:
                    ctx.translate(outW, 0);
                    ctx.rotate(Math.PI / 2);
                    ctx.drawImage(source, 0, 0, outH, outW);
                    break;
                case 7:
                    ctx.transform(0, -1, -1, 0, outW, outH);
                    ctx.drawImage(source, 0, 0, outH, outW);
                    break;
                case 8:
                    ctx.translate(0, outH);
                    ctx.rotate(-Math.PI / 2);
                    ctx.drawImage(source, 0, 0, outH, outW);
                    break;
                default:
                    ctx.drawImage(source, 0, 0, outW, outH);
                    break;
            }
            if (typeof ctx.restore === "function") ctx.restore();
            return;
        }
        ctx.drawImage(source, 0, 0, outW, outH);
    }

    async function readExifOrientationSafe(file) {
        try {
            if (!file || typeof file.slice !== "function") return 1;
            const headerSlice = file.slice(0, 131072);
            if (typeof headerSlice.arrayBuffer !== "function") return 1;
            const buf = await headerSlice.arrayBuffer();
            return parseJpegExifOrientation(buf);
        } catch {
            return 1;
        }
    }

    async function decodeImageForCanvas(file, deps = {}) {
        const createBitmapFn =
            deps.createImageBitmap ||
            (typeof createImageBitmap === "function" ? createImageBitmap : null);
        if (typeof createBitmapFn === "function") {
            try {
                const bitmap = await createBitmapFn(file, { imageOrientation: "from-image" });
                return {
                    source: bitmap,
                    width: bitmap.width,
                    height: bitmap.height,
                    orientation: 1,
                    cleanup: () => {
                        if (typeof bitmap.close === "function") bitmap.close();
                    },
                };
            } catch {
                try {
                    const bitmap = await createBitmapFn(file);
                    return {
                        source: bitmap,
                        width: bitmap.width,
                        height: bitmap.height,
                        orientation: 1,
                        cleanup: () => {
                            if (typeof bitmap.close === "function") bitmap.close();
                        },
                    };
                } catch {
                    // Fall through to Image element loader
                }
            }
        }

        if (typeof deps.loadImageElement === "function") {
            const loaded = await deps.loadImageElement(file);
            const orientation =
                typeof loaded.orientation === "number"
                    ? loaded.orientation
                    : await readExifOrientationSafe(file);
            return {
                source: loaded.source || loaded,
                width: loaded.width,
                height: loaded.height,
                orientation,
                cleanup: loaded.cleanup || (() => {}),
            };
        }

        const urlApi = deps.URL || (typeof URL !== "undefined" ? URL : null);
        const ImageCtor = deps.Image || (typeof Image !== "undefined" ? Image : null);
        if (!urlApi || !ImageCtor || typeof urlApi.createObjectURL !== "function") {
            throw new Error("Browser image decoding is unavailable.");
        }

        const objectUrl = urlApi.createObjectURL(file);
        try {
            const img = await new Promise((resolve, reject) => {
                const el = new ImageCtor();
                el.onload = () => resolve(el);
                el.onerror = () => reject(new Error("Could not decode image."));
                el.src = objectUrl;
            });
            return {
                source: img,
                width: img.naturalWidth || img.width,
                height: img.naturalHeight || img.height,
                orientation: 1,
                cleanup: () => {
                    if (typeof urlApi.revokeObjectURL === "function") {
                        urlApi.revokeObjectURL(objectUrl);
                    }
                },
            };
        } catch (err) {
            if (typeof urlApi.revokeObjectURL === "function") {
                urlApi.revokeObjectURL(objectUrl);
            }
            throw err;
        }
    }

    async function prepareSearchImageBlob(file, deps = {}) {
        if (!file) {
            throw new Error("No reference image selected.");
        }
        const maxDim = Number(deps.maxDimension) || MAX_SEARCH_IMAGE_DIMENSION;
        const quality =
            typeof deps.quality === "number" ? deps.quality : SEARCH_IMAGE_JPEG_QUALITY;
        const createCanvasFn =
            deps.createCanvas ||
            ((docArg) =>
                docArg && typeof docArg.createElement === "function"
                    ? docArg.createElement("canvas")
                    : null);
        const docObj = deps.document || (typeof document !== "undefined" ? document : null);

        const decoded = await decodeImageForCanvas(file, deps);
        try {
            const orientation = decoded.orientation || 1;
            const swapsAxes = orientation >= 5 && orientation <= 8;
            const logicalW = swapsAxes ? decoded.height : decoded.width;
            const logicalH = swapsAxes ? decoded.width : decoded.height;

            const { width: targetW, height: targetH } = computeResizedDimensions(
                logicalW,
                logicalH,
                maxDim
            );

            const canvas = createCanvasFn(docObj);
            if (!canvas || typeof canvas.getContext !== "function") {
                throw new Error("HTML5 Canvas is unavailable.");
            }
            canvas.width = targetW;
            canvas.height = targetH;

            const ctx = canvas.getContext("2d");
            if (!ctx) {
                throw new Error("Canvas 2D context is unavailable.");
            }

            drawOrientedImageOnCanvas(ctx, decoded.source, orientation, targetW, targetH);

            const blob = await new Promise((resolve, reject) => {
                if (typeof canvas.toBlob !== "function") {
                    reject(new Error("Canvas toBlob is unavailable."));
                    return;
                }
                canvas.toBlob(
                    (outBlob) => {
                        if (!outBlob || outBlob.size <= 0) {
                            reject(new Error("Failed to encode resized JPEG image."));
                            return;
                        }
                        resolve(outBlob);
                    },
                    "image/jpeg",
                    quality
                );
            });

            return {
                blob,
                filename: buildResizedJpegFilename(file.name),
                originalBytes: Number(file.size) || 0,
                resizedBytes: Number(blob.size) || 0,
                originalWidth: logicalW,
                originalHeight: logicalH,
                width: targetW,
                height: targetH,
            };
        } finally {
            if (typeof decoded.cleanup === "function") {
                decoded.cleanup();
            }
        }
    }

    function initOccasiaApp(deps = {}) {
        const doc = deps.document || (typeof document !== "undefined" ? document : null);
        if (!doc) return null;
        const win = deps.window || (typeof window !== "undefined" ? window : {});
        const fetchFn =
            deps.fetch ||
            (typeof fetch === "function"
                ? typeof window !== "undefined"
                    ? fetch.bind(window)
                    : fetch
                : null);
        const urlApi = deps.URL || (typeof URL !== "undefined" ? URL : null);
        const prepareImageFn = deps.prepareSearchImageBlob || prepareSearchImageBlob;
        const logger = deps.console || (typeof console !== "undefined" ? console : null);

    const state = {
        selectedFile: null,
        previewObjectUrl: null,
        isSearching: false,
        backendOnline: false,
        catalogItems: [],
        catalogGalleriesByVendor: {},
        galleriesByVendor: {},
        activeCategoryFilter: "all",
        hasActiveSearch: false,
        lastQueryMode: null,
        activeModalItem: null,
        activeModalImageUrl: null,
        activeModalFilename: null,
    };

    // DOM references
    const navToggle = doc.getElementById("nav-toggle");
    const primaryNav = doc.getElementById("primary-nav");

    const engineStatus = doc.getElementById("engine-status");
    const queryInput = doc.getElementById("query-input");
    const imageInput = doc.getElementById("image-input");
    const dropzone = doc.getElementById("dropzone");
    const previewCard = doc.getElementById("image-preview-card");
    const previewImg = doc.getElementById("image-preview-img");
    const previewFilename = doc.getElementById("preview-filename");
    const previewFilesize = doc.getElementById("preview-filesize");
    const replaceImageBtn = doc.getElementById("replace-image-btn");
    const removeImageBtn = doc.getElementById("remove-image-btn");

    const modePillText = doc.getElementById("mode-pill-text");
    const modePillImage = doc.getElementById("mode-pill-image");
    const modePillHybrid = doc.getElementById("mode-pill-hybrid");
    const activeModeSummary = doc.getElementById("active-mode-summary");

    const searchForm = doc.getElementById("search-form");
    const searchSubmitBtn = doc.getElementById("search-submit-btn");
    const searchBtnLabel = searchSubmitBtn.querySelector(".btn-label");
    const searchBtnSpinner = searchSubmitBtn.querySelector(".btn-spinner");
    const resetSearchBtn = doc.getElementById("reset-search-btn");

    const searchAlert = doc.getElementById("search-alert");
    const alertTitle = doc.getElementById("alert-title");
    const alertMessage = doc.getElementById("alert-message");
    const alertClose = doc.getElementById("alert-close");

    const resultsEyebrow = doc.getElementById("results-eyebrow");
    const resultsHeading = doc.getElementById("results-heading");
    const resultsSubtext = doc.getElementById("results-subtext");
    const showAllBtn = doc.getElementById("show-all-btn");
    const filterChips = doc.querySelectorAll("[data-filter-category]");

    const loadingSkeletons = doc.getElementById("loading-skeletons");
    const resultsGrid = doc.getElementById("results-grid");
    const emptyState = doc.getElementById("empty-state");
    const emptyStateTitle = doc.getElementById("empty-state-title");
    const emptyStateDesc = doc.getElementById("empty-state-desc");
    const emptyTryExampleBtn = doc.getElementById("empty-try-example-btn");
    const emptyShowAllBtn = doc.getElementById("empty-show-all-btn");
    const offlineState = doc.getElementById("offline-state");
    const offlineStateDesc = doc.getElementById("offline-state-desc");
    const retryConnectionBtn = doc.getElementById("retry-connection-btn");

    const detailModal = doc.getElementById("detail-modal");
    const modalClose = doc.getElementById("modal-close");
    const modalDismissBtn = doc.getElementById("modal-dismiss-btn");
    const modalImg = doc.getElementById("modal-img");
    const modalGalleryStrip = doc.getElementById("modal-gallery-strip");
    const modalBadge = doc.getElementById("modal-badge");
    const modalSourceBadge = doc.getElementById("modal-source-badge");
    const modalTitle = doc.getElementById("modal-title");
    const modalSummary = doc.getElementById("modal-summary");
    const modalCategory = doc.getElementById("modal-category");
    const modalVendor = doc.getElementById("modal-vendor");
    const modalLocation = doc.getElementById("modal-location");
    const modalFilename = doc.getElementById("modal-filename");
    const modalIndex = doc.getElementById("modal-index");
    const modalScoreRow = doc.getElementById("modal-score-row");
    const modalScore = doc.getElementById("modal-score");
    const modalModeRow = doc.getElementById("modal-mode-row");
    const modalMode = doc.getElementById("modal-mode");
    const modalSimilarBtn = doc.getElementById("modal-similar-btn");
    const modalEnquiryBtn = doc.getElementById("modal-enquiry-btn");
    const modalEnquiryDrawer = doc.getElementById("modal-enquiry-drawer");
    const modalEnquiryNote = doc.getElementById("modal-enquiry-note");
    const modalEnquiryBrief = doc.getElementById("modal-enquiry-brief");
    const copyBriefBtn = doc.getElementById("copy-brief-btn");

    // ── Utilities ───────────────────────────────────────────────────────────

    function formatModeLabel(mode) {
        if (mode === "hybrid") return "Combined Text + Image";
        if (mode === "image") return "Image Search";
        return "Text Search";
    }

    function showAlert(title, message) {
        alertTitle.textContent = title;
        alertMessage.textContent = message;
        searchAlert.classList.remove("hidden");
    }

    function hideAlert() {
        searchAlert.classList.add("hidden");
    }

    function setEngineStatus(status, text) {
        const dot = engineStatus.querySelector(".status-dot");
        const label = engineStatus.querySelector(".status-text");
        dot.className = "status-dot";
        if (status === "online") {
            dot.classList.add("status-online");
        } else if (status === "offline") {
            dot.classList.add("status-offline");
        } else {
            dot.classList.add("status-checking");
        }
        label.textContent = text;
    }

    function setActiveFilterChip(slug) {
        state.activeCategoryFilter = slug;
        filterChips.forEach((chip) => {
            const isMatch = chip.getAttribute("data-filter-category") === slug;
            chip.classList.toggle("is-active", isMatch);
        });
    }

    function updateCategoryCounts(categories) {
        if (!Array.isArray(categories)) return;
        categories.forEach((cat) => {
            const badge = doc.querySelector(`[data-count-slug="${cat.slug}"]`);
            if (badge && typeof cat.item_count === "number") {
                badge.textContent = `${cat.item_count} Portfolio${cat.item_count === 1 ? "" : "s"}`;
            }
        });
    }

    function updateModeIndicators() {
        const hasText = queryInput.value.trim().length > 0;
        const hasImage = Boolean(state.selectedFile);

        modePillText.classList.remove("is-active");
        modePillImage.classList.remove("is-active");
        modePillHybrid.classList.remove("is-active");

        if (hasText && hasImage) {
            modePillHybrid.classList.add("is-active");
            activeModeSummary.innerHTML =
                "Active mode: <strong>Combined Text + Image Fusion</strong> (CLIP multimodal search)";
        } else if (hasImage) {
            modePillImage.classList.add("is-active");
            activeModeSummary.innerHTML =
                "Active mode: <strong>Image Visual Search</strong> (matching uploaded reference photo)";
        } else if (hasText) {
            modePillText.classList.add("is-active");
            activeModeSummary.innerHTML =
                "Active mode: <strong>Text Aesthetic Search</strong> (matching semantic description)";
        } else {
            modePillText.classList.add("is-active");
            activeModeSummary.textContent =
                "Enter a style description, upload a photo, or combine both to search.";
        }

        if (hasText || hasImage || state.hasActiveSearch) {
            resetSearchBtn.classList.remove("hidden");
        } else {
            resetSearchBtn.classList.add("hidden");
        }
    }

    function setSearchingState(isLoading) {
        state.isSearching = isLoading;
        searchSubmitBtn.disabled = isLoading;
        resetSearchBtn.disabled = isLoading;

        if (isLoading) {
            searchBtnLabel.textContent = "Searching...";
            searchBtnSpinner.classList.remove("hidden");
            loadingSkeletons.classList.remove("hidden");
            resultsGrid.classList.add("hidden");
            emptyState.classList.add("hidden");
            offlineState.classList.add("hidden");
        } else {
            searchBtnLabel.textContent = "Search Portfolio";
            searchBtnSpinner.classList.add("hidden");
            loadingSkeletons.classList.add("hidden");
        }
    }

    // ── Image Selection & Validation ────────────────────────────────────────

    function clearSelectedImage() {
        if (state.previewObjectUrl && urlApi && typeof urlApi.revokeObjectURL === "function") {
            urlApi.revokeObjectURL(state.previewObjectUrl);
            state.previewObjectUrl = null;
        }
        state.selectedFile = null;
        imageInput.value = "";
        previewImg.src = "";
        previewCard.classList.add("hidden");
        dropzone.classList.remove("hidden");
        updateModeIndicators();
    }

    function handleSelectedFile(file) {
        hideAlert();
        if (!file) return;

        if (!isAllowedImageFile(file)) {
            imageInput.value = "";
            showAlert(
                "Unsupported file format",
                "Please choose a PNG, JPG, JPEG, or WebP image file."
            );
            return;
        }

        if (file.size === 0) {
            imageInput.value = "";
            showAlert("Empty file", "That image file appears to be empty. Please select another photo.");
            return;
        }

        if (file.size > MAX_FILE_BYTES) {
            imageInput.value = "";
            showAlert(
                "Image too large",
                "Please choose an image smaller than 15 MB."
            );
            return;
        }

        if (state.previewObjectUrl && urlApi && typeof urlApi.revokeObjectURL === "function") {
            urlApi.revokeObjectURL(state.previewObjectUrl);
        }

        try {
            const objectUrl =
                urlApi && typeof urlApi.createObjectURL === "function"
                    ? urlApi.createObjectURL(file)
                    : "";
            state.selectedFile = file;
            state.previewObjectUrl = objectUrl || null;
            previewImg.src = objectUrl;
            previewFilename.textContent = file.name;
            previewFilesize.textContent = formatBytes(file.size);
            dropzone.classList.add("hidden");
            previewCard.classList.remove("hidden");
            updateModeIndicators();
        } catch {
            clearSelectedImage();
            showAlert(
                "Upload preview error",
                "We could not preview that file in your browser. Please try a different image."
            );
        }
    }

    // ── Rendering Results & Catalog ─────────────────────────────────────────

    function createPortfolioCard(item, isSearchResult, queryMode) {
        const card = doc.createElement("article");
        card.className = "portfolio-card";

        const titleText = item.vendor_name || item.portfolio_title || item.display_title || "Onboarded Vendor";
        const categoryText = item.category || "Event Portfolio";
        const locationText = item.location || "Location not specified";

        const media = doc.createElement("div");
        media.className = "card-media";

        const img = doc.createElement("img");
        img.src = buildBackendUrl(item.image_url, win);
        img.alt = `${titleText} — ${categoryText}`;
        img.loading = "lazy";
        media.appendChild(img);

        if (isSearchResult && item.rank) {
            const badge = doc.createElement("span");
            badge.className = "rank-badge";
            badge.textContent = item.rank === 1 ? "Top Match" : `#${item.rank} Match`;
            media.appendChild(badge);
        }

        const body = doc.createElement("div");
        body.className = "card-body";

        const topMeta = doc.createElement("div");
        topMeta.className = "card-top-meta";

        const catPill = doc.createElement("span");
        catPill.className = "card-category-pill";
        catPill.textContent = categoryText;

        const sourceBadge = doc.createElement("span");
        sourceBadge.className = "source-badge source-verified";
        sourceBadge.textContent = "Onboarded Vendor";

        topMeta.append(catPill, sourceBadge);

        const title = doc.createElement("h3");
        title.className = "card-title";
        title.textContent = titleText;

        const vendorMeta = doc.createElement("p");
        vendorMeta.className = "card-vendor-meta";
        vendorMeta.textContent = locationText;

        const simBox = doc.createElement("div");
        simBox.className = "similarity-box";

        if (isSearchResult && typeof item.score === "number") {
            const simRow = doc.createElement("div");
            simRow.className = "similarity-row";

            const simLabel = doc.createElement("span");
            simLabel.className = "similarity-label";
            simLabel.textContent = "CLIP Cosine Similarity";

            const simValue = doc.createElement("span");
            simValue.className = "similarity-value";
            simValue.textContent = item.score.toFixed(3);

            simRow.append(simLabel, simValue);

            const track = doc.createElement("div");
            track.className = "similarity-track";

            const fill = doc.createElement("div");
            fill.className = "similarity-fill";
            const barWidth = Math.min(Math.max((item.score / 0.42) * 100, 14), 100);
            fill.style.width = `${barWidth.toFixed(0)}%`;
            track.appendChild(fill);

            simBox.append(simRow, track);
        } else {
            const simRow = doc.createElement("div");
            simRow.className = "similarity-row";

            const simLabel = doc.createElement("span");
            simLabel.className = "similarity-label";
            simLabel.textContent = "FAISS Index ID";

            const simValue = doc.createElement("span");
            simValue.className = "similarity-value";
            simValue.textContent = `#${item.index}`;

            simRow.append(simLabel, simValue);
            simBox.appendChild(simRow);
        }

        const actionBtn = doc.createElement("button");
        actionBtn.type = "button";
        actionBtn.className = "card-action-btn";
        actionBtn.textContent = "View Portfolio";
        actionBtn.addEventListener("click", () => {
            openDetailModal(item, isSearchResult, queryMode);
        });

        simBox.appendChild(actionBtn);
        body.append(topMeta, title, vendorMeta, simBox);
        card.append(media, body);
        return card;
    }

    function showEmptyState({ title, description, showAllButton = false }) {
        resultsGrid.innerHTML = "";
        resultsGrid.classList.add("hidden");
        emptyStateTitle.textContent = title;
        emptyStateDesc.textContent = description;
        emptyTryExampleBtn.classList.add("hidden");
        emptyShowAllBtn.classList.toggle("hidden", !showAllButton);
        emptyState.classList.remove("hidden");
    }

    function renderCatalogView() {
        hideAlert();
        state.hasActiveSearch = false;
        state.galleriesByVendor =
            state.catalogGalleriesByVendor && typeof state.catalogGalleriesByVendor === "object"
                ? state.catalogGalleriesByVendor
                : {};
        emptyState.classList.add("hidden");
        offlineState.classList.add("hidden");
        showAllBtn.classList.add("hidden");
        updateModeIndicators();

        const filtered = state.activeCategoryFilter === "all"
            ? state.catalogItems
            : state.catalogItems.filter((item) => item.category_slug === state.activeCategoryFilter);

        resultsEyebrow.textContent = "Vendor Directory";
        resultsHeading.textContent = "Curated Style Showcase";

        if (!state.catalogItems.length) {
            resultsSubtext.textContent =
                "Verified vendor portfolios will appear here as event professionals join Occasia.";
            showEmptyState({
                title: "Curated Collection Coming Soon",
                description:
                    "Occasia is preparing its curated vendor collection. Genuine portfolios will appear here as vendors join our platform.",
                showAllButton: false,
            });
            return;
        }

        if (!filtered.length) {
            resultsSubtext.textContent =
                `Showing 0 of ${state.catalogItems.length} onboarded vendor portfolio${state.catalogItems.length === 1 ? "" : "s"} for this category.`;
            showEmptyState({
                title: "No Vendors in This Category Yet",
                description:
                    "No onboarded vendors have published portfolios in this category yet. Explore another discipline or view all available portfolios.",
                showAllButton: true,
            });
            return;
        }

        resultsGrid.classList.remove("hidden");
        resultsSubtext.textContent =
            `Showing ${filtered.length} of ${state.catalogItems.length} onboarded vendor portfolio${state.catalogItems.length === 1 ? "" : "s"}. Run a search above to rank by visual & semantic similarity.`;

        resultsGrid.innerHTML = "";
        filtered.forEach((item) => {
            resultsGrid.appendChild(createPortfolioCard(item, false, null));
        });
    }

    function renderSearchResults(data) {
        const results = Array.isArray(data.results) ? data.results : [];
        const mode = data.query_mode || "text";
        const totalIndexed = data.total_indexed ?? state.catalogItems.length;
        const threshold = data.threshold ?? 0.20;
        state.hasActiveSearch = true;
        state.lastQueryMode = mode;
        state.galleriesByVendor =
            data &&
            data.galleries_by_vendor &&
            typeof data.galleries_by_vendor === "object" &&
            !Array.isArray(data.galleries_by_vendor)
                ? data.galleries_by_vendor
                : {};

        offlineState.classList.add("hidden");
        updateModeIndicators();

        if (!results.length) {
            if (totalIndexed === 0) {
                showAllBtn.classList.add("hidden");
                resultsEyebrow.textContent = formatModeLabel(mode);
                resultsHeading.textContent = "Curated Collection Coming Soon";
                resultsSubtext.textContent =
                    "No vendor portfolios are currently published in the discovery index.";
                showEmptyState({
                    title: "No Vendor Portfolios Available Yet",
                    description:
                        "Occasia is preparing its curated vendor collection. Genuine portfolios will appear here as vendors join our platform.",
                    showAllButton: false,
                });
                return;
            }

            showAllBtn.classList.remove("hidden");
            resultsEyebrow.textContent = formatModeLabel(mode);
            resultsHeading.textContent = "No Close Matches Above Threshold";
            resultsSubtext.textContent =
                `Searched ${totalIndexed} onboarded vendor portfolio${totalIndexed === 1 ? "" : "s"} (minimum CLIP similarity: ${threshold}).`;
            showEmptyState({
                title: "No Close Matches Found",
                description:
                    `None of the ${totalIndexed} onboarded vendor portfolio image(s) crossed the minimum CLIP similarity threshold (${threshold}). Try describing colors, lighting, or event themes, or view all portfolios.`,
                showAllButton: true,
            });
            return;
        }

        showAllBtn.classList.remove("hidden");
        emptyState.classList.add("hidden");
        resultsGrid.classList.remove("hidden");
        resultsEyebrow.textContent = `${formatModeLabel(mode)} · ${results.length} Match${results.length === 1 ? "" : "es"}`;
        resultsHeading.textContent = "Matched Vendor Portfolios";
        resultsSubtext.textContent =
            `Ranked by FAISS cosine similarity across ${totalIndexed} onboarded vendor image${totalIndexed === 1 ? "" : "s"} (threshold > ${threshold}).`;

        resultsGrid.innerHTML = "";
        results.forEach((item) => {
            resultsGrid.appendChild(createPortfolioCard(item, true, mode));
        });
    }

    // ── Modal Lightbox & Gallery ────────────────────────────────────────────

    function setModalMainImage(imageUrl, captionTitle, filename) {
        state.activeModalImageUrl = imageUrl;
        state.activeModalFilename = filename;
        modalImg.src = imageUrl;
        modalImg.alt = `${captionTitle} (${filename})`;
        modalFilename.textContent = filename;

        modalGalleryStrip.querySelectorAll(".gallery-thumb-btn").forEach((btn) => {
            btn.classList.toggle("is-active", btn.getAttribute("data-gallery-url") === imageUrl);
        });
    }

    function openDetailModal(item, isSearchResult, queryMode) {
        state.activeModalItem = item;
        const titleText = item.vendor_name || item.portfolio_title || item.display_title || "Onboarded Vendor";

        const resolvedImageUrl = buildBackendUrl(item.image_url, win);
        setModalMainImage(resolvedImageUrl, titleText, item.filename);

        modalBadge.textContent = isSearchResult && item.rank
            ? `Matched Portfolio · Rank #${item.rank}`
            : "Vendor Portfolio";
        modalSourceBadge.textContent = "Onboarded Vendor";
        modalSourceBadge.className = "source-badge source-verified";

        modalTitle.textContent = titleText;
        modalSummary.textContent =
            item.style_summary || "Verified vendor portfolio stored in the Occasia discovery index.";
        modalCategory.textContent = item.category || "Event Portfolio";
        modalVendor.textContent = item.vendor_name || "Onboarded Vendor";
        modalLocation.textContent = item.location || "Not specified";
        modalIndex.textContent = `#${item.index}`;

        if (isSearchResult && typeof item.score === "number") {
            modalScoreRow.classList.remove("hidden");
            modalScore.textContent = item.score.toFixed(4);
        } else {
            modalScoreRow.classList.add("hidden");
        }

        if (isSearchResult && queryMode) {
            modalModeRow.classList.remove("hidden");
            modalMode.textContent = formatModeLabel(queryMode);
        } else {
            modalModeRow.classList.add("hidden");
        }

        // Render interactive vendor portfolio gallery strip from deduplicated map (with legacy fallback)
        const vendorKey = item && item.vendor_id != null ? String(item.vendor_id).trim() : "";
        const vendorGallery =
            vendorKey &&
            state.galleriesByVendor &&
            typeof state.galleriesByVendor === "object" &&
            Array.isArray(state.galleriesByVendor[vendorKey])
                ? state.galleriesByVendor[vendorKey]
                : null;
        const gallery = vendorGallery || (Array.isArray(item.gallery) ? item.gallery : []);
        modalGalleryStrip.innerHTML = "";
        if (gallery.length > 1) {
            modalGalleryStrip.classList.remove("hidden");
            gallery.forEach((gItem) => {
                const resolvedGalleryUrl = buildBackendUrl(gItem.image_url, win);
                const thumbBtn = doc.createElement("button");
                thumbBtn.type = "button";
                thumbBtn.className = "gallery-thumb-btn";
                thumbBtn.setAttribute("data-gallery-url", resolvedGalleryUrl);
                thumbBtn.title = gItem.portfolio_title;

                const thumbImg = doc.createElement("img");
                thumbImg.src = resolvedGalleryUrl;
                thumbImg.alt = gItem.portfolio_title;
                thumbBtn.appendChild(thumbImg);

                if (resolvedGalleryUrl === resolvedImageUrl) {
                    thumbBtn.classList.add("is-active");
                }

                thumbBtn.addEventListener("click", () => {
                    setModalMainImage(resolvedGalleryUrl, gItem.portfolio_title, gItem.filename);
                });
                modalGalleryStrip.appendChild(thumbBtn);
            });
        } else {
            modalGalleryStrip.classList.add("hidden");
        }

        // Prepare Enquiry / Style Brief drawer (collapsed initially)
        modalEnquiryDrawer.classList.add("hidden");
        copyBriefBtn.textContent = "Copy Style Brief";
        modalEnquiryNote.textContent =
            "Copy your event style brief below when reaching out about this vendor portfolio.";

        const scoreLine = isSearchResult && typeof item.score === "number"
            ? `\nCLIP Cosine Similarity: ${item.score.toFixed(4)}`
            : "";
        modalEnquiryBrief.value =
            `Occasia Event Style Brief\nCategory: ${item.category || "Event Portfolio"}\nReference Style: ${titleText}\nPortfolio Ref: ${item.filename}${scoreLine}`;

        detailModal.classList.remove("hidden");
        if (doc.body && doc.body.style) doc.body.style.overflow = "hidden";
    }

    function closeDetailModal() {
        detailModal.classList.add("hidden");
        if (doc.body && doc.body.style) doc.body.style.overflow = "";
        state.activeModalItem = null;
        state.activeModalImageUrl = null;
        state.activeModalFilename = null;
    }

    // ── Backend Communication ───────────────────────────────────────────────

    async function initializeBackend() {
        setEngineStatus("checking", "Connecting to search engine...");
        offlineState.classList.add("hidden");

        try {
            const [healthRes, catalogRes] = await Promise.all([
                fetchFn(buildBackendUrl("/api/health", win), {
                    headers: API_REQUEST_HEADERS,
                }),
                fetchFn(buildBackendUrl("/api/catalog", win), {
                    headers: API_REQUEST_HEADERS,
                }),
            ]);

            if (!healthRes.ok || !catalogRes.ok) {
                throw new Error("Backend returned an error status.");
            }

            const healthData = await healthRes.json();
            const catalogData = await catalogRes.json();

            state.backendOnline = true;
            state.catalogItems = Array.isArray(catalogData.items) ? catalogData.items : [];
            state.catalogGalleriesByVendor =
                catalogData &&
                catalogData.galleries_by_vendor &&
                typeof catalogData.galleries_by_vendor === "object" &&
                !Array.isArray(catalogData.galleries_by_vendor)
                    ? catalogData.galleries_by_vendor
                    : {};
            state.galleriesByVendor = state.catalogGalleriesByVendor;
            updateCategoryCounts(catalogData.categories);
            const indexedCount = healthData.indexed_images ?? state.catalogItems.length;
            setEngineStatus(
                "online",
                `CLIP Ready · ${indexedCount} Vendor Portfolio${indexedCount === 1 ? "" : "s"}`
            );
            renderCatalogView();
        } catch {
            state.backendOnline = false;
            setEngineStatus("offline", "Search backend unreachable");
            resultsGrid.innerHTML = "";
            resultsGrid.classList.add("hidden");
            emptyState.classList.add("hidden");
            offlineState.classList.remove("hidden");
            offlineStateDesc.textContent =
                "Could not connect to the FastAPI CLIP & FAISS backend. Verify API_BASE_URL in jsfiles/config.js (or start uvicorn main:app locally) and click Retry Connection.";
        }
    }

    async function executeSearch({ scrollToResults = true } = {}) {
        if (state.isSearching) return;

        hideAlert();
        const query = queryInput.value.trim();
        const imageFile = state.selectedFile;

        if (!query && !imageFile) {
            showAlert(
                "Add a query or photo",
                "Please enter an event style description, upload an inspiration photo, or combine both."
            );
            queryInput.focus();
            return;
        }

        const formData = new FormData();
        if (query) {
            formData.append("query", query);
        }
        if (state.activeCategoryFilter && state.activeCategoryFilter !== "all") {
            formData.append("category", state.activeCategoryFilter);
        }

        setSearchingState(true);
        if (scrollToResults) {
            const resultsSection = doc.getElementById("results-section");
            if (resultsSection && typeof resultsSection.scrollIntoView === "function") {
                resultsSection.scrollIntoView({
                    behavior: "smooth",
                    block: "start",
                });
            }
        }

        try {
            if (imageFile) {
                let prepared;
                try {
                    prepared = await prepareImageFn(imageFile, {
                        document: doc,
                        URL: urlApi,
                    });
                } catch {
                    showAlert(
                        "Image processing error",
                        "Could not prepare that reference photo for search. Please choose a valid JPEG, PNG, or WebP image."
                    );
                    if (!state.catalogItems.length) {
                        emptyState.classList.add("hidden");
                    } else {
                        resultsGrid.classList.remove("hidden");
                    }
                    return;
                }

                formData.append("image", prepared.blob, prepared.filename);
                if (logger && typeof logger.debug === "function") {
                    logger.debug(
                        `[Occasia] Resized reference image: ${prepared.originalWidth}x${prepared.originalHeight} (${formatBytes(prepared.originalBytes)}) -> ${prepared.width}x${prepared.height} JPEG (${formatBytes(prepared.resizedBytes)})`
                    );
                }
            }

            const response = await fetchFn(buildBackendUrl("/api/search", win), {
                method: "POST",
                headers: API_REQUEST_HEADERS,
                body: formData,
            });

            let payload = null;
            try {
                payload = await response.json();
            } catch {
                payload = null;
            }

            if (!response.ok || !payload || payload.status === "error") {
                const msg =
                    (payload && payload.message) ||
                    "Something went wrong while running the AI search. Please try again.";
                showAlert("Search could not complete", msg);
                if (!state.catalogItems.length) {
                    emptyState.classList.add("hidden");
                } else {
                    resultsGrid.classList.remove("hidden");
                }
                return;
            }

            state.backendOnline = true;
            const indexedCount = payload.total_indexed ?? state.catalogItems.length;
            setEngineStatus(
                "online",
                `CLIP Ready · ${indexedCount} Vendor Portfolio${indexedCount === 1 ? "" : "s"}`
            );
            renderSearchResults(payload);
        } catch {
            state.backendOnline = false;
            setEngineStatus("offline", "Search backend unreachable");
            showAlert(
                "Backend unavailable",
                "Could not reach the Occasia search server. Please ensure FastAPI is running and try again."
            );
            resultsGrid.classList.add("hidden");
            emptyState.classList.add("hidden");
            offlineState.classList.remove("hidden");
        } finally {
            setSearchingState(false);
        }
    }

    // ── Event Listeners ─────────────────────────────────────────────────────

    if (navToggle && primaryNav) {
        navToggle.addEventListener("click", () => {
            const isOpen = primaryNav.classList.toggle("is-open");
            navToggle.setAttribute("aria-expanded", String(isOpen));
        });

        primaryNav.querySelectorAll("a").forEach((link) => {
            link.addEventListener("click", () => {
                primaryNav.classList.remove("is-open");
                navToggle.setAttribute("aria-expanded", "false");
            });
        });
    }

    queryInput.addEventListener("input", () => {
        hideAlert();
        updateModeIndicators();
    });

    modePillText.addEventListener("click", () => queryInput.focus());
    modePillImage.addEventListener("click", () => {
        if (!state.selectedFile) imageInput.click();
    });
    modePillHybrid.addEventListener("click", () => {
        if (!queryInput.value.trim()) {
            queryInput.focus();
        } else if (!state.selectedFile) {
            imageInput.click();
        }
    });

    doc.querySelectorAll(".prompt-chip").forEach((chip) => {
        chip.addEventListener("click", () => {
            const promptText = chip.getAttribute("data-prompt") || "";
            setActiveFilterChip("all");
            queryInput.value = promptText;
            updateModeIndicators();
            executeSearch();
        });
    });

    doc.querySelectorAll(".category-action").forEach((btn) => {
        btn.addEventListener("click", () => {
            const catQuery = btn.getAttribute("data-category-query") || "";
            const catSlug = btn.getAttribute("data-category-slug") || "all";
            setActiveFilterChip(catSlug);
            queryInput.value = catQuery;
            updateModeIndicators();
            executeSearch({ scrollToResults: true });
        });
    });

    filterChips.forEach((chip) => {
        chip.addEventListener("click", () => {
            const slug = chip.getAttribute("data-filter-category") || "all";
            setActiveFilterChip(slug);
            if (state.hasActiveSearch && (queryInput.value.trim() || state.selectedFile)) {
                executeSearch({ scrollToResults: false });
            } else {
                renderCatalogView();
            }
        });
    });

    // Dropzone interactions
    dropzone.addEventListener("click", () => imageInput.click());
    dropzone.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            imageInput.click();
        }
    });

    dropzone.addEventListener("dragover", (e) => {
        e.preventDefault();
        dropzone.classList.add("is-dragover");
    });

    dropzone.addEventListener("dragleave", () => {
        dropzone.classList.remove("is-dragover");
    });

    dropzone.addEventListener("drop", (e) => {
        e.preventDefault();
        dropzone.classList.remove("is-dragover");
        const droppedFiles = e.dataTransfer ? e.dataTransfer.files : null;
        if (droppedFiles && droppedFiles.length > 0) {
            handleSelectedFile(droppedFiles[0]);
        }
    });

    imageInput.addEventListener("change", () => {
        if (imageInput.files && imageInput.files.length > 0) {
            handleSelectedFile(imageInput.files[0]);
        }
    });

    replaceImageBtn.addEventListener("click", () => imageInput.click());
    removeImageBtn.addEventListener("click", () => {
        clearSelectedImage();
        hideAlert();
    });

    alertClose.addEventListener("click", hideAlert);

    resetSearchBtn.addEventListener("click", () => {
        queryInput.value = "";
        clearSelectedImage();
        setActiveFilterChip("all");
        hideAlert();
        renderCatalogView();
    });

    searchForm.addEventListener("submit", (e) => {
        e.preventDefault();
        executeSearch();
    });

    showAllBtn.addEventListener("click", () => {
        setActiveFilterChip("all");
        renderCatalogView();
    });
    emptyShowAllBtn.addEventListener("click", () => {
        setActiveFilterChip("all");
        renderCatalogView();
    });
    emptyTryExampleBtn.addEventListener("click", () => {
        setActiveFilterChip("all");
        queryInput.value =
            "Outdoor garden wedding ceremony with pastel blush floral arch and warm sunlight";
        updateModeIndicators();
        executeSearch();
    });
    retryConnectionBtn.addEventListener("click", initializeBackend);

    // Modal handlers
    modalClose.addEventListener("click", closeDetailModal);
    modalDismissBtn.addEventListener("click", closeDetailModal);
    detailModal.addEventListener("click", (e) => {
        if (e.target === detailModal) {
            closeDetailModal();
        }
    });
    doc.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && !detailModal.classList.contains("hidden")) {
            closeDetailModal();
        }
    });

    modalEnquiryBtn.addEventListener("click", () => {
        modalEnquiryDrawer.classList.toggle("hidden");
    });

    copyBriefBtn.addEventListener("click", async () => {
        const text = modalEnquiryBrief.value;
        try {
            if (navigator.clipboard && navigator.clipboard.writeText) {
                await navigator.clipboard.writeText(text);
            } else {
                modalEnquiryBrief.select();
                if (typeof doc.execCommand === "function") doc.execCommand("copy");
            }
            copyBriefBtn.textContent = "Copied!";
            setTimeout(() => {
                copyBriefBtn.textContent = "Copy Style Brief";
            }, 1800);
        } catch {
            modalEnquiryBrief.select();
            copyBriefBtn.textContent = "Select & Ctrl+C";
        }
    });

    modalSimilarBtn.addEventListener("click", async () => {
        const imageUrl = state.activeModalImageUrl;
        const filename = state.activeModalFilename;
        if (!imageUrl || !filename) return;

        try {
            const res = await fetchFn(imageUrl);
            if (!res.ok) throw new Error("Could not fetch image");
            const blob = await res.blob();
            const file = new File([blob], filename.split("/").pop() || "reference.jpg", {
                type: blob.type || "image/jpeg",
            });
            closeDetailModal();
            setActiveFilterChip("all");
            queryInput.value = "";
            handleSelectedFile(file);
            executeSearch();
        } catch {
            closeDetailModal();
            showAlert(
                "Upload error",
                "Could not load that portfolio image for similarity search. Please try uploading an image directly."
            );
        }
    });

        // Initialize on page load unless caller defers startup (e.g. unit tests)
        updateModeIndicators();
        if (!deps.skipInitialLoad) {
            initializeBackend();
        }

        return {
            state,
            handleSelectedFile,
            clearSelectedImage,
            executeSearch,
            initializeBackend,
            renderCatalogView,
            renderSearchResults,
            openDetailModal,
        };
    }

    if (typeof document !== "undefined") {
        initOccasiaApp();
    }

    if (typeof module !== "undefined" && module.exports) {
        module.exports = {
            ALLOWED_EXTENSIONS,
            ALLOWED_MIME_TYPES,
            MAX_FILE_BYTES,
            MAX_SEARCH_IMAGE_DIMENSION,
            SEARCH_IMAGE_JPEG_QUALITY,
            formatBytes,
            isAllowedImageFile,
            buildResizedJpegFilename,
            computeResizedDimensions,
            parseJpegExifOrientation,
            drawOrientedImageOnCanvas,
            prepareSearchImageBlob,
            initOccasiaApp,
        };
    }
})();
