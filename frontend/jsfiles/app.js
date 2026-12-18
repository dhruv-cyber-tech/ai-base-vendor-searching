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

    const ENQUIRY_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

    function normalizeOptionalUuid(value) {
        const clean = value != null ? String(value).trim() : "";
        return ENQUIRY_UUID_RE.test(clean) ? clean.toLowerCase() : null;
    }

    function validateEnquiryFormValues({
        vendorId,
        portfolioImageId = null,
        customerName = "",
        customerEmail = "",
        customerPhone = "",
        eventDate = "",
        message = "",
        website = "",
    } = {}) {
        const cleanVendorId = vendorId != null ? String(vendorId).trim() : "";
        if (!cleanVendorId) {
            return { error: "Selected vendor is unavailable for online enquiries." };
        }

        const cleanName = String(customerName || "").replace(/\s+/g, " ").trim();
        if (cleanName.length < 2 || cleanName.length > 120) {
            return { error: "Please enter your name (2 to 120 characters)." };
        }

        const cleanEmail = String(customerEmail || "").trim().toLowerCase();
        const atIndex = cleanEmail.indexOf("@");
        const domainPart = atIndex >= 0 ? cleanEmail.slice(atIndex + 1) : "";
        if (
            !cleanEmail ||
            cleanEmail.length > 254 ||
            /\s/.test(cleanEmail) ||
            atIndex <= 0 ||
            cleanEmail.indexOf("@", atIndex + 1) !== -1 ||
            !domainPart.includes(".") ||
            domainPart.startsWith(".") ||
            domainPart.endsWith(".")
        ) {
            return { error: "Please enter a valid email address." };
        }

        const rawPhone = String(customerPhone || "").trim();
        let cleanPhone = null;
        if (rawPhone) {
            const digits = rawPhone.replace(/\D/g, "");
            if (rawPhone.length > 40 || !/^[0-9+\-().\s]{5,40}$/.test(rawPhone) || digits.length < 5) {
                return { error: "Please enter a valid phone number or leave it blank." };
            }
            cleanPhone = rawPhone;
        }

        const rawDate = String(eventDate || "").trim();
        let cleanDate = null;
        if (rawDate) {
            if (!/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
                return { error: "Event date must use YYYY-MM-DD format." };
            }
            const [yStr, mStr, dStr] = rawDate.split("-");
            const year = Number(yStr);
            const month = Number(mStr);
            const day = Number(dStr);
            const parsed = new Date(Date.UTC(year, month - 1, day));
            if (
                year < 2000 ||
                year > 2100 ||
                parsed.getUTCFullYear() !== year ||
                parsed.getUTCMonth() + 1 !== month ||
                parsed.getUTCDate() !== day
            ) {
                return { error: "Please choose a valid event date (2000–2100)." };
            }
            cleanDate = rawDate;
        }

        const cleanMessage = String(message || "").trim();
        if (cleanMessage.length < 5 || cleanMessage.length > 2000) {
            return { error: "Please enter your event requirements (5 to 2000 characters)." };
        }

        const payload = {
            vendor_id: cleanVendorId,
            portfolio_image_id: normalizeOptionalUuid(portfolioImageId),
            customer_name: cleanName,
            customer_email: cleanEmail,
            customer_phone: cleanPhone,
            event_date: cleanDate,
            message: cleanMessage,
        };
        const cleanHoneypot = String(website || "").trim();
        if (cleanHoneypot) {
            payload.website = cleanHoneypot;
        }

        return { payload };
    }

    function prepareBriefLines({ vendorName, categoryName, locationName, styleTitle, styleNotes }) {
        const lines = [
            "Occasia Event Style Brief",
            `Vendor: ${vendorName || "Onboarded Vendor"}`,
            `Category: ${categoryName || "Event Portfolio"}`,
            `Location: ${locationName || "India"}`,
            `Portfolio Style: ${styleTitle || "Selected Portfolio Look"}`,
        ];
        if (styleNotes && String(styleNotes).trim()) {
            lines.push(`Style Notes: ${String(styleNotes).trim()}`);
        }
        return lines;
    }

    function selectVendorPreviewGroups(
        items,
        galleriesByVendor = {},
        { maxPreviewImages = 3, activeCategory = "all" } = {}
    ) {
        if (!Array.isArray(items) || !items.length) {
            return [];
        }
        const groups = [];
        const byVendor = new Map();
        const isFiltered = activeCategory && activeCategory !== "all";

        items.forEach((item) => {
            if (!item || typeof item !== "object") return;
            const rawVendorId = item.vendor_id != null ? String(item.vendor_id).trim() : "";
            const groupKey = rawVendorId || `__item_${item.index ?? groups.length}`;
            let group = byVendor.get(groupKey);
            if (!group) {
                group = {
                    vendorId: rawVendorId,
                    vendorName: item.vendor_name || item.portfolio_title || item.display_title || "Onboarded Vendor",
                    category: item.category || "Event Portfolio",
                    categorySlug: item.category_slug || "",
                    location: item.location || "Location not specified",
                    styleSummary: item.style_summary || "",
                    representativeItem: item,
                    items: [],
                };
                byVendor.set(groupKey, group);
                groups.push(group);
            }
            group.items.push(item);
        });

        return groups.map((group) => {
            const vendorGallery =
                group.vendorId &&
                galleriesByVendor &&
                typeof galleriesByVendor === "object" &&
                Array.isArray(galleriesByVendor[group.vendorId])
                    ? galleriesByVendor[group.vendorId]
                    : null;

            const fullPool =
                vendorGallery && vendorGallery.length
                    ? vendorGallery
                    : group.items;

            const previewPool =
                !isFiltered && vendorGallery && vendorGallery.length
                    ? vendorGallery
                    : group.items.length
                    ? group.items
                    : fullPool;

            const previewImages = previewPool.slice(0, maxPreviewImages);
            return {
                ...group,
                previewImages,
                totalCount: fullPool.length,
                fullGallery: fullPool,
            };
        });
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
        activeModalImageId: null,
        activeModalImageUrl: null,
        activeModalFilename: null,
        modalImageRequestId: 0,
        activeVendorView: null,
        lightboxIndex: 0,
        lightboxImageRequestId: 0,
        isSubmittingModalEnquiry: false,
        isSubmittingVendorEnquiry: false,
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
    const modalImageLoading = doc.getElementById("modal-image-loading");
    const modalImageError = doc.getElementById("modal-image-error");
    const modalGalleryStrip = doc.getElementById("modal-gallery-strip");
    const modalBadge = doc.getElementById("modal-badge");
    const modalSourceBadge = doc.getElementById("modal-source-badge");
    const modalTitle = doc.getElementById("modal-title");
    const modalSummary = doc.getElementById("modal-summary");
    const modalCategory = doc.getElementById("modal-category");
    const modalVendor = doc.getElementById("modal-vendor");
    const modalLocation = doc.getElementById("modal-location");
    const modalSimilarBtn = doc.getElementById("modal-similar-btn");
    const modalEnquiryBtn = doc.getElementById("modal-enquiry-btn");
    const modalEnquiryDrawer = doc.getElementById("modal-enquiry-drawer");
    const modalEnquiryNote = doc.getElementById("modal-enquiry-note");
    const modalEnquiryForm = doc.getElementById("modal-enquiry-form");
    const modalEnquiryName = doc.getElementById("modal-enquiry-name");
    const modalEnquiryEmail = doc.getElementById("modal-enquiry-email");
    const modalEnquiryPhone = doc.getElementById("modal-enquiry-phone");
    const modalEnquiryDate = doc.getElementById("modal-enquiry-date");
    const modalEnquiryWebsite = doc.getElementById("modal-enquiry-website");
    const modalEnquiryBrief = doc.getElementById("modal-enquiry-brief");
    const modalEnquiryFeedback = doc.getElementById("modal-enquiry-feedback");
    const modalEnquirySubmitBtn = doc.getElementById("modal-enquiry-submit-btn");
    const copyBriefBtn = doc.getElementById("copy-brief-btn");

    const homepageView = doc.getElementById("homepage-view");
    const vendorPortfolioView = doc.getElementById("vendor-portfolio-view");
    const vendorViewBackBtn = doc.getElementById("vendor-view-back-btn");
    const vendorViewEmptyBackBtn = doc.getElementById("vendor-view-empty-back-btn");
    const vendorViewCountBadge = doc.getElementById("vendor-view-count-badge");
    const vendorViewTitle = doc.getElementById("vendor-view-title");
    const vendorViewCategory = doc.getElementById("vendor-view-category");
    const vendorViewLocation = doc.getElementById("vendor-view-location");
    const vendorViewSummary = doc.getElementById("vendor-view-summary");
    const vendorViewEnquiryBtn = doc.getElementById("vendor-view-enquiry-btn");
    const vendorViewEnquiryDrawer = doc.getElementById("vendor-view-enquiry-drawer");
    const vendorViewEnquiryNote = doc.getElementById("vendor-view-enquiry-note");
    const vendorViewEnquiryForm = doc.getElementById("vendor-view-enquiry-form");
    const vendorViewEnquiryName = doc.getElementById("vendor-view-enquiry-name");
    const vendorViewEnquiryEmail = doc.getElementById("vendor-view-enquiry-email");
    const vendorViewEnquiryPhone = doc.getElementById("vendor-view-enquiry-phone");
    const vendorViewEnquiryDate = doc.getElementById("vendor-view-enquiry-date");
    const vendorViewEnquiryWebsite = doc.getElementById("vendor-view-enquiry-website");
    const vendorViewEnquiryBrief = doc.getElementById("vendor-view-enquiry-brief");
    const vendorViewEnquiryFeedback = doc.getElementById("vendor-view-enquiry-feedback");
    const vendorViewSubmitBtn = doc.getElementById("vendor-view-submit-btn");
    const vendorViewCopyBtn = doc.getElementById("vendor-view-copy-btn");
    const vendorViewGrid = doc.getElementById("vendor-view-grid");
    const vendorViewEmpty = doc.getElementById("vendor-view-empty");

    const portfolioLightbox = doc.getElementById("portfolio-lightbox");
    const lightboxCloseBtn = doc.getElementById("lightbox-close-btn");
    const lightboxDismissBtn = doc.getElementById("lightbox-dismiss-btn");
    const lightboxPrevBtn = doc.getElementById("lightbox-prev-btn");
    const lightboxNextBtn = doc.getElementById("lightbox-next-btn");
    const lightboxLoading = doc.getElementById("lightbox-image-loading");
    const lightboxError = doc.getElementById("lightbox-image-error");
    const lightboxImg = doc.getElementById("lightbox-img");
    const lightboxCounter = doc.getElementById("lightbox-counter");
    const lightboxTitle = doc.getElementById("lightbox-title");
    const lightboxSimilarBtn = doc.getElementById("lightbox-similar-btn");
    const lightboxEnquireBtn = doc.getElementById("lightbox-enquire-btn");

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

    function getVendorGalleryForView(vendorId, fallbackItem = null) {
        const cleanVendorId = vendorId != null ? String(vendorId).trim() : "";
        if (cleanVendorId) {
            const activeMap = state.galleriesByVendor;
            if (activeMap && typeof activeMap === "object" && Array.isArray(activeMap[cleanVendorId])) {
                return activeMap[cleanVendorId];
            }
            const catalogMap = state.catalogGalleriesByVendor;
            if (catalogMap && typeof catalogMap === "object" && Array.isArray(catalogMap[cleanVendorId])) {
                return catalogMap[cleanVendorId];
            }
            const matchingCatalog = state.catalogItems.filter(
                (it) => it && String(it.vendor_id || "").trim() === cleanVendorId
            );
            if (matchingCatalog.length) {
                return matchingCatalog;
            }
        }
        if (
            fallbackItem &&
            fallbackItem.image_url &&
            (!cleanVendorId || String(fallbackItem.vendor_id || "").trim() === cleanVendorId)
        ) {
            return [fallbackItem];
        }
        return [];
    }

    function createVendorShowcaseCard(group) {
        const card = doc.createElement("article");
        card.className = "portfolio-card vendor-showcase-card";

        const media = doc.createElement("div");
        media.className = "card-media";

        const previewCount = group.previewImages.length;
        const strip = doc.createElement("div");
        strip.className = `vendor-preview-strip preview-count-${Math.max(1, Math.min(3, previewCount))}`;

        group.previewImages.forEach((pItem, idx) => {
            const tileBtn = doc.createElement("button");
            tileBtn.type = "button";
            tileBtn.className = "preview-tile-btn";
            const itemTitle = pItem.portfolio_title || `${group.vendorName} portfolio ${idx + 1}`;
            tileBtn.setAttribute("aria-label", `Inspect ${itemTitle}`);

            const img = doc.createElement("img");
            const resolvedUrl = buildBackendUrl(pItem.image_url, win);
            img.alt = `${group.vendorName} — ${itemTitle}`;
            img.loading = "lazy";
            img.onerror = () => {
                tileBtn.innerHTML = "";
                const errSpan = doc.createElement("span");
                errSpan.className = "preview-tile-error";
                errSpan.textContent = "Preview unavailable";
                tileBtn.appendChild(errSpan);
            };
            if (resolvedUrl) {
                img.src = resolvedUrl;
                tileBtn.appendChild(img);
            } else {
                const errSpan = doc.createElement("span");
                errSpan.className = "preview-tile-error";
                errSpan.textContent = "Preview unavailable";
                tileBtn.appendChild(errSpan);
            }

            tileBtn.addEventListener("click", () => {
                openDetailModal(
                    {
                        ...group.representativeItem,
                        ...pItem,
                        id: normalizeOptionalUuid(pItem.id),
                        vendor_id: group.vendorId || group.representativeItem.vendor_id,
                        vendor_name: group.vendorName,
                        category: group.category,
                        location: group.location,
                    },
                    false,
                    null
                );
            });
            strip.appendChild(tileBtn);
        });

        media.appendChild(strip);

        const countPill = doc.createElement("span");
        countPill.className = "vendor-photo-count";
        countPill.textContent =
            group.totalCount > previewCount
                ? `${previewCount} of ${group.totalCount} Photos`
                : `${group.totalCount} Photo${group.totalCount === 1 ? "" : "s"}`;
        media.appendChild(countPill);

        const body = doc.createElement("div");
        body.className = "card-body";

        const topMeta = doc.createElement("div");
        topMeta.className = "card-top-meta";

        const catPill = doc.createElement("span");
        catPill.className = "card-category-pill";
        catPill.textContent = group.category;

        const sourceBadge = doc.createElement("span");
        sourceBadge.className = "source-badge source-verified";
        sourceBadge.textContent = "Onboarded Vendor";

        topMeta.append(catPill, sourceBadge);

        const title = doc.createElement("h3");
        title.className = "card-title";
        title.textContent = group.vendorName;

        const vendorMeta = doc.createElement("p");
        vendorMeta.className = "card-vendor-meta";
        vendorMeta.textContent = group.location;

        const simBox = doc.createElement("div");
        simBox.className = "similarity-box";

        const actionsPair = doc.createElement("div");
        actionsPair.className = "card-actions-pair";

        const fullPortfolioBtn = doc.createElement("button");
        fullPortfolioBtn.type = "button";
        fullPortfolioBtn.className = "card-action-btn card-action-primary";
        fullPortfolioBtn.textContent = "View Full Portfolio";
        fullPortfolioBtn.addEventListener("click", () => {
            openVendorPortfolioView(group.vendorId, group.representativeItem);
        });

        const quickViewBtn = doc.createElement("button");
        quickViewBtn.type = "button";
        quickViewBtn.className = "card-action-btn card-action-secondary";
        quickViewBtn.textContent = "Quick Look";
        quickViewBtn.addEventListener("click", () => {
            openDetailModal(group.representativeItem, false, null);
        });

        actionsPair.append(fullPortfolioBtn, quickViewBtn);
        simBox.appendChild(actionsPair);
        body.append(topMeta, title, vendorMeta, simBox);
        card.append(media, body);
        return card;
    }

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

        const actionsContainer = doc.createElement("div");
        actionsContainer.className = item.vendor_id ? "card-actions-pair" : "";

        const actionBtn = doc.createElement("button");
        actionBtn.type = "button";
        actionBtn.className = "card-action-btn";
        actionBtn.textContent = item.vendor_id ? "View Details" : "View Portfolio";
        actionBtn.addEventListener("click", () => {
            openDetailModal(item, isSearchResult, queryMode);
        });
        actionsContainer.appendChild(actionBtn);

        if (item.vendor_id) {
            const fullBtn = doc.createElement("button");
            fullBtn.type = "button";
            fullBtn.className = "card-action-btn card-action-primary card-action-secondary";
            fullBtn.textContent = "View Full Portfolio";
            fullBtn.addEventListener("click", () => {
                openVendorPortfolioView(item.vendor_id, item);
            });
            actionsContainer.appendChild(fullBtn);
        }

        simBox.appendChild(actionsContainer);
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

        const vendorGroups = selectVendorPreviewGroups(filtered, state.galleriesByVendor, {
            maxPreviewImages: 3,
            activeCategory: state.activeCategoryFilter,
        });

        resultsGrid.classList.remove("hidden");
        resultsSubtext.textContent =
            `Featuring ${vendorGroups.length} onboarded vendor${vendorGroups.length === 1 ? "" : "s"} (${filtered.length} active photograph${filtered.length === 1 ? "" : "s"}). Preview up to 3 looks per vendor or open their full portfolio.`;

        resultsGrid.innerHTML = "";
        vendorGroups.forEach((group) => {
            resultsGrid.appendChild(createVendorShowcaseCard(group));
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

    function bindManagedImageElement({
        imgEl,
        loadingEl,
        errorEl,
        url,
        alt,
        isCurrent,
        onLoad,
        onError,
    }) {
        if (!imgEl) return;
        const cleanUrl = typeof url === "string" ? url.trim() : "";

        if (!cleanUrl) {
            clearImageElementSrc(imgEl);
            if (loadingEl) loadingEl.classList.add("hidden");
            imgEl.classList.remove("is-loading");
            imgEl.classList.add("hidden");
            if (errorEl) errorEl.classList.remove("hidden");
            if (typeof onError === "function") onError();
            return;
        }

        if (errorEl) errorEl.classList.add("hidden");
        if (loadingEl) loadingEl.classList.remove("hidden");

        imgEl.onload = () => {
            if (typeof isCurrent === "function" && !isCurrent()) return;
            if (loadingEl) loadingEl.classList.add("hidden");
            if (errorEl) errorEl.classList.add("hidden");
            imgEl.classList.remove("hidden", "is-loading");
            if (typeof onLoad === "function") onLoad();
        };
        imgEl.onerror = () => {
            if (typeof isCurrent === "function" && !isCurrent()) return;
            clearImageElementSrc(imgEl);
            if (loadingEl) loadingEl.classList.add("hidden");
            imgEl.classList.remove("is-loading");
            imgEl.classList.add("hidden");
            if (errorEl) errorEl.classList.remove("hidden");
            if (typeof onError === "function") onError();
        };

        imgEl.classList.remove("hidden");
        imgEl.classList.add("is-loading");
        imgEl.alt = alt || "Vendor portfolio image";
        imgEl.src = cleanUrl;

        if (imgEl.complete && imgEl.naturalWidth > 0) {
            if (loadingEl) loadingEl.classList.add("hidden");
            if (errorEl) errorEl.classList.add("hidden");
            imgEl.classList.remove("hidden", "is-loading");
            if (typeof onLoad === "function") onLoad();
        }
    }

    function clearImageElementSrc(imgEl) {
        if (!imgEl) return;
        imgEl.onload = null;
        imgEl.onerror = null;
        if (typeof imgEl.removeAttribute === "function") {
            imgEl.removeAttribute("src");
        } else {
            imgEl.src = "";
        }
        imgEl.alt = "";
    }

    function setModalMainImage(imageUrl, captionTitle, filename, portfolioImageId = undefined) {
        const cleanUrl = typeof imageUrl === "string" ? imageUrl.trim() : "";
        const safeFilename = filename || "portfolio-reference.jpg";
        state.activeModalImageUrl = cleanUrl || null;
        state.activeModalFilename = safeFilename;
        if (portfolioImageId !== undefined) {
            state.activeModalImageId = normalizeOptionalUuid(portfolioImageId);
        }
        const reqId = (state.modalImageRequestId || 0) + 1;
        state.modalImageRequestId = reqId;

        modalGalleryStrip.querySelectorAll(".gallery-thumb-btn").forEach((btn) => {
            btn.classList.toggle("is-active", btn.getAttribute("data-gallery-url") === cleanUrl);
        });

        bindManagedImageElement({
            imgEl: modalImg,
            loadingEl: modalImageLoading,
            errorEl: modalImageError,
            url: cleanUrl,
            alt: captionTitle ? `${captionTitle} portfolio image` : "Vendor portfolio image",
            isCurrent: () => state.modalImageRequestId === reqId,
            onLoad: () => {
                if (modalSimilarBtn) modalSimilarBtn.disabled = !state.activeModalImageUrl;
            },
            onError: () => {
                if (modalSimilarBtn) modalSimilarBtn.disabled = true;
            },
        });
        if (cleanUrl && modalSimilarBtn) {
            modalSimilarBtn.disabled = false;
        }
    }

    function openDetailModal(item, isSearchResult, queryMode) {
        state.activeModalItem = item;
        const vendorName = item.vendor_name || "Onboarded Vendor";
        const itemTitle = item.portfolio_title || item.display_title || vendorName;
        const categoryName = item.category || "Event Portfolio";
        const locationName = item.location || "India";

        const resolvedImageUrl = buildBackendUrl(item.image_url, win);
        setModalMainImage(resolvedImageUrl, itemTitle, item.filename, item.id);

        modalBadge.textContent = isSearchResult && item.rank
            ? `Matched Look · Rank #${item.rank}`
            : "Vendor Portfolio";
        modalSourceBadge.textContent = "Onboarded Vendor";
        modalSourceBadge.className = "source-badge source-verified";

        modalTitle.textContent = vendorName;
        modalSummary.textContent =
            item.style_summary || "Verified vendor portfolio curated on Occasia.";
        modalCategory.textContent = categoryName;
        modalVendor.textContent = vendorName;
        modalLocation.textContent = item.location || "Not specified";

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
                thumbBtn.title = gItem.portfolio_title || vendorName;

                const thumbImg = doc.createElement("img");
                thumbImg.src = resolvedGalleryUrl;
                thumbImg.alt = gItem.portfolio_title || vendorName;
                thumbBtn.appendChild(thumbImg);

                if (resolvedGalleryUrl && resolvedGalleryUrl === resolvedImageUrl) {
                    thumbBtn.classList.add("is-active");
                }

                thumbBtn.addEventListener("click", () => {
                    setModalMainImage(
                        resolvedGalleryUrl,
                        gItem.portfolio_title || itemTitle,
                        gItem.filename || item.filename,
                        gItem.id
                    );
                });
                modalGalleryStrip.appendChild(thumbBtn);
            });
        } else {
            modalGalleryStrip.classList.add("hidden");
        }

        // Prepare customer-facing Event Enquiry & Style Brief drawer (collapsed initially)
        modalEnquiryDrawer.classList.add("hidden");
        modalEnquiryBtn.classList.remove("is-active");
        modalEnquiryBtn.setAttribute("aria-expanded", "false");
        copyBriefBtn.textContent = "Copy Style Brief";
        modalEnquiryNote.textContent =
            "Send an enquiry directly to this vendor, or copy your event style brief below.";

        const briefLines = prepareBriefLines({
            vendorName,
            categoryName,
            locationName,
            styleTitle: itemTitle,
            styleNotes: item.style_summary || "",
        });
        resetEnquiryFormUi({
            nameInput: modalEnquiryName,
            emailInput: modalEnquiryEmail,
            phoneInput: modalEnquiryPhone,
            dateInput: modalEnquiryDate,
            websiteInput: modalEnquiryWebsite,
            briefInput: modalEnquiryBrief,
            feedbackEl: modalEnquiryFeedback,
            submitBtn: modalEnquirySubmitBtn,
            defaultBrief: briefLines.join("\n"),
        });

        detailModal.classList.remove("hidden");
        if (doc.body && doc.body.style) doc.body.style.overflow = "hidden";
    }

    function closeDetailModal() {
        detailModal.classList.add("hidden");
        if (doc.body && doc.body.style) doc.body.style.overflow = "";
        state.modalImageRequestId = (state.modalImageRequestId || 0) + 1;
        clearImageElementSrc(modalImg);
        if (modalImageLoading) modalImageLoading.classList.add("hidden");
        if (modalImageError) modalImageError.classList.add("hidden");
        if (modalEnquiryBtn) {
            modalEnquiryBtn.classList.remove("is-active");
            modalEnquiryBtn.setAttribute("aria-expanded", "false");
        }
        state.activeModalItem = null;
        state.activeModalImageId = null;
        state.activeModalImageUrl = null;
        state.activeModalFilename = null;
    }

    // ── Dedicated Full Vendor Portfolio View & Lightbox ──────────────────────

    function updateVendorUrlHash(vendorId) {
        try {
            if (!win || !win.location) return;
            const targetHash = vendorId ? `#vendor=${encodeURIComponent(vendorId)}` : "";
            if (win.history && typeof win.history.replaceState === "function" && !targetHash) {
                win.history.replaceState(null, "", win.location.pathname + (win.location.search || ""));
            } else if (win.history && typeof win.history.pushState === "function" && targetHash) {
                if (win.location.hash !== targetHash) {
                    win.history.pushState({ vendorId }, "", targetHash);
                }
            } else {
                win.location.hash = targetHash;
            }
        } catch {
            // Ignore restricted history APIs in synthetic environments
        }
    }

    function renderLightboxImage(index) {
        const view = state.activeVendorView;
        if (!view || !Array.isArray(view.gallery) || !view.gallery.length) return;
        const safeIdx = Math.max(0, Math.min(index, view.gallery.length - 1));
        state.lightboxIndex = safeIdx;
        const entry = view.gallery[safeIdx];
        const reqId = (state.lightboxImageRequestId || 0) + 1;
        state.lightboxImageRequestId = reqId;

        const cleanUrl = buildBackendUrl(entry.image_url, win);
        const captionTitle = entry.portfolio_title || `${view.vendorName} — Photo ${safeIdx + 1}`;
        if (lightboxCounter) lightboxCounter.textContent = `${safeIdx + 1} of ${view.gallery.length}`;
        if (lightboxTitle) lightboxTitle.textContent = captionTitle;
        if (lightboxPrevBtn) lightboxPrevBtn.disabled = safeIdx <= 0;
        if (lightboxNextBtn) lightboxNextBtn.disabled = safeIdx >= view.gallery.length - 1;
        if (lightboxSimilarBtn) lightboxSimilarBtn.disabled = !cleanUrl;

        bindManagedImageElement({
            imgEl: lightboxImg,
            loadingEl: lightboxLoading,
            errorEl: lightboxError,
            url: cleanUrl,
            alt: `${view.vendorName} — ${captionTitle}`,
            isCurrent: () => state.lightboxImageRequestId === reqId,
            onLoad: () => {
                if (lightboxSimilarBtn) lightboxSimilarBtn.disabled = !cleanUrl;
            },
            onError: () => {
                if (lightboxSimilarBtn) lightboxSimilarBtn.disabled = true;
            },
        });
    }

    function openPortfolioLightbox(index = 0) {
        const view = state.activeVendorView;
        if (!portfolioLightbox || !view || !view.gallery.length) return;
        renderLightboxImage(index);
        portfolioLightbox.classList.remove("hidden");
        if (doc.body && doc.body.style) doc.body.style.overflow = "hidden";
    }

    function closePortfolioLightbox() {
        if (!portfolioLightbox) return;
        portfolioLightbox.classList.add("hidden");
        if (doc.body && doc.body.style) doc.body.style.overflow = "";
        state.lightboxImageRequestId = (state.lightboxImageRequestId || 0) + 1;
        clearImageElementSrc(lightboxImg);
        if (lightboxLoading) lightboxLoading.classList.add("hidden");
        if (lightboxError) lightboxError.classList.add("hidden");
    }

    function openVendorPortfolioView(vendorId, seedItem = null, { updateHash = true } = {}) {
        const cleanVendorId = vendorId != null ? String(vendorId).trim() : "";
        const fallbackItem =
            seedItem ||
            state.catalogItems.find((it) => it && String(it.vendor_id || "").trim() === cleanVendorId) ||
            null;
        const gallery = getVendorGalleryForView(cleanVendorId, fallbackItem);

        const vendorName =
            (fallbackItem && fallbackItem.vendor_name) ||
            (gallery[0] && gallery[0].vendor_name) ||
            "Vendor Portfolio";
        const categoryName =
            (fallbackItem && fallbackItem.category) ||
            (gallery[0] && gallery[0].category) ||
            "Event Portfolio";
        const locationName =
            (fallbackItem && fallbackItem.location) ||
            (gallery[0] && gallery[0].location) ||
            "India";
        const styleSummary =
            (fallbackItem && fallbackItem.style_summary) ||
            (gallery[0] && gallery[0].style_summary) ||
            "";

        state.activeVendorView = {
            vendorId: cleanVendorId,
            vendorName,
            category: categoryName,
            location: locationName,
            styleSummary,
            selectedImageId: null,
            gallery,
        };

        closeDetailModal();
        closePortfolioLightbox();

        if (vendorViewTitle) vendorViewTitle.textContent = vendorName;
        if (vendorViewCategory) vendorViewCategory.textContent = categoryName;
        if (vendorViewLocation) vendorViewLocation.textContent = locationName;
        if (vendorViewCountBadge) {
            vendorViewCountBadge.textContent = `${gallery.length} Photograph${gallery.length === 1 ? "" : "s"}`;
        }
        if (vendorViewSummary) {
            if (styleSummary) {
                vendorViewSummary.textContent = styleSummary;
                vendorViewSummary.classList.remove("hidden");
            } else {
                vendorViewSummary.textContent = "";
                vendorViewSummary.classList.add("hidden");
            }
        }

        if (vendorViewEnquiryDrawer) vendorViewEnquiryDrawer.classList.add("hidden");
        if (vendorViewEnquiryBtn) {
            vendorViewEnquiryBtn.classList.remove("is-active");
            vendorViewEnquiryBtn.setAttribute("aria-expanded", "false");
        }
        if (vendorViewCopyBtn) vendorViewCopyBtn.textContent = "Copy Style Brief";
        if (vendorViewEnquiryNote) {
            vendorViewEnquiryNote.textContent =
                "Send an enquiry directly to this vendor, or copy your event style brief below.";
        }
        if (vendorViewEnquiryBrief) {
            const lines = prepareBriefLines({
                vendorName,
                categoryName,
                locationName,
                styleTitle: `Complete Vendor Portfolio (${gallery.length} image${gallery.length === 1 ? "" : "s"})`,
                styleNotes: styleSummary,
            });
            resetEnquiryFormUi({
                nameInput: vendorViewEnquiryName,
                emailInput: vendorViewEnquiryEmail,
                phoneInput: vendorViewEnquiryPhone,
                dateInput: vendorViewEnquiryDate,
                websiteInput: vendorViewEnquiryWebsite,
                briefInput: vendorViewEnquiryBrief,
                feedbackEl: vendorViewEnquiryFeedback,
                submitBtn: vendorViewSubmitBtn,
                defaultBrief: lines.join("\n"),
            });
        }

        if (vendorViewGrid) vendorViewGrid.innerHTML = "";
        if (!gallery.length) {
            if (vendorViewGrid) vendorViewGrid.classList.add("hidden");
            if (vendorViewEmpty) vendorViewEmpty.classList.remove("hidden");
        } else {
            if (vendorViewEmpty) vendorViewEmpty.classList.add("hidden");
            if (vendorViewGrid) {
                vendorViewGrid.classList.remove("hidden");
                gallery.forEach((entry, idx) => {
                    const card = doc.createElement("article");
                    card.className = "vendor-full-card";

                    const mediaBtn = doc.createElement("button");
                    mediaBtn.type = "button";
                    mediaBtn.className = "vendor-full-media-btn";
                    const titleText = entry.portfolio_title || `${vendorName} — Look #${idx + 1}`;
                    mediaBtn.setAttribute("aria-label", `Inspect ${titleText} (${idx + 1} of ${gallery.length})`);

                    const loadingState = doc.createElement("div");
                    loadingState.className = "modal-image-state modal-image-loading hidden";
                    const spinner = doc.createElement("span");
                    spinner.className = "modal-image-spinner";
                    loadingState.appendChild(spinner);

                    const errState = doc.createElement("div");
                    errState.className = "modal-image-state modal-image-error hidden";
                    const errTitle = doc.createElement("p");
                    errTitle.className = "modal-image-error-title";
                    errTitle.textContent = "Photograph unavailable";
                    errState.appendChild(errTitle);

                    const img = doc.createElement("img");
                    img.loading = "lazy";
                    mediaBtn.append(loadingState, errState, img);

                    const resolvedUrl = buildBackendUrl(entry.image_url, win);
                    bindManagedImageElement({
                        imgEl: img,
                        loadingEl: loadingState,
                        errorEl: errState,
                        url: resolvedUrl,
                        alt: `${vendorName} — ${titleText}`,
                        isCurrent: () => Boolean(state.activeVendorView && state.activeVendorView.vendorId === cleanVendorId),
                    });

                    mediaBtn.addEventListener("click", () => {
                        openPortfolioLightbox(idx);
                    });

                    const caption = doc.createElement("div");
                    caption.className = "vendor-full-caption";
                    const capTitle = doc.createElement("p");
                    capTitle.className = "vendor-full-title";
                    capTitle.textContent = titleText;
                    const capIdx = doc.createElement("span");
                    capIdx.className = "vendor-full-index";
                    capIdx.textContent = `${idx + 1} / ${gallery.length}`;
                    caption.append(capTitle, capIdx);

                    card.append(mediaBtn, caption);
                    vendorViewGrid.appendChild(card);
                });
            }
        }

        if (homepageView) homepageView.classList.add("hidden");
        if (vendorPortfolioView) vendorPortfolioView.classList.remove("hidden");
        if (updateHash && cleanVendorId) {
            updateVendorUrlHash(cleanVendorId);
        }
        if (typeof win.scrollTo === "function") {
            win.scrollTo({ top: 0, behavior: "auto" });
        }
    }

    function closeVendorPortfolioView({ updateHash = true } = {}) {
        closePortfolioLightbox();
        state.activeVendorView = null;
        if (vendorViewGrid) vendorViewGrid.innerHTML = "";
        if (vendorPortfolioView) vendorPortfolioView.classList.add("hidden");
        if (homepageView) homepageView.classList.remove("hidden");
        if (updateHash) {
            updateVendorUrlHash("");
        }
    }

    function setEnquiryFeedback(feedbackEl, message, tone = "info") {
        if (!feedbackEl) return;
        if (!message) {
            feedbackEl.textContent = "";
            feedbackEl.setAttribute("data-tone", "info");
            feedbackEl.classList.add("hidden");
            return;
        }
        feedbackEl.textContent = message;
        feedbackEl.setAttribute("data-tone", tone);
        feedbackEl.classList.remove("hidden");
    }

    function resetEnquiryFormUi({
        nameInput,
        emailInput,
        phoneInput,
        dateInput,
        websiteInput,
        briefInput,
        feedbackEl,
        submitBtn,
        defaultBrief = "",
        preserveFeedback = false,
    }) {
        if (nameInput) nameInput.value = "";
        if (emailInput) emailInput.value = "";
        if (phoneInput) phoneInput.value = "";
        if (dateInput) dateInput.value = "";
        if (websiteInput) websiteInput.value = "";
        if (briefInput) {
            briefInput.value = defaultBrief;
            const lineCount = defaultBrief ? defaultBrief.split("\n").length : 4;
            briefInput.rows = Math.max(5, lineCount + 1);
        }
        if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.textContent = "Send Enquiry";
        }
        if (!preserveFeedback) {
            setEnquiryFeedback(feedbackEl, "");
        }
    }

    async function handleCustomerEnquirySubmit({
        event,
        nameInput,
        emailInput,
        phoneInput,
        dateInput,
        websiteInput,
        briefInput,
        feedbackEl,
        submitBtn,
        getTarget,
        submittingKey,
    }) {
        if (event && typeof event.preventDefault === "function") {
            event.preventDefault();
        }
        if (state[submittingKey]) return;

        setEnquiryFeedback(feedbackEl, "");
        const target = typeof getTarget === "function" ? getTarget() : {};
        const validation = validateEnquiryFormValues({
            vendorId: target.vendorId,
            portfolioImageId: target.portfolioImageId,
            customerName: nameInput ? nameInput.value : "",
            customerEmail: emailInput ? emailInput.value : "",
            customerPhone: phoneInput ? phoneInput.value : "",
            eventDate: dateInput ? dateInput.value : "",
            message: briefInput ? briefInput.value : "",
            website: websiteInput ? websiteInput.value : "",
        });

        if (validation.error) {
            setEnquiryFeedback(feedbackEl, validation.error, "error");
            return;
        }

        state[submittingKey] = true;
        if (submitBtn) {
            submitBtn.disabled = true;
            submitBtn.textContent = "Sending...";
        }

        try {
            const response = await fetchFn(buildBackendUrl("/api/enquiries", win), {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    ...API_REQUEST_HEADERS,
                },
                body: JSON.stringify(validation.payload),
            });

            let payload = null;
            try {
                payload = await response.json();
            } catch {
                payload = null;
            }

            if (response.status === 429) {
                setEnquiryFeedback(
                    feedbackEl,
                    (payload && payload.message) ||
                        "Too many enquiry submissions right now. Please wait a few minutes before trying again.",
                    "error"
                );
                return;
            }

            if (!response.ok || !payload || payload.status === "error") {
                setEnquiryFeedback(
                    feedbackEl,
                    (payload && payload.message) ||
                        "Could not submit your enquiry right now. Please verify your details and try again.",
                    "error"
                );
                return;
            }

            const vendorLabel = target.vendorName || "this vendor";
            resetEnquiryFormUi({
                nameInput,
                emailInput,
                phoneInput,
                dateInput,
                websiteInput,
                briefInput,
                feedbackEl,
                submitBtn,
                defaultBrief: target.defaultBrief || (briefInput ? briefInput.value : ""),
                preserveFeedback: true,
            });
            setEnquiryFeedback(
                feedbackEl,
                `Enquiry sent to ${vendorLabel}. Occasia has logged your request cleanly.`,
                "success"
            );
        } catch {
            setEnquiryFeedback(
                feedbackEl,
                "Unable to reach the Occasia server right now. Please check your connection and try again.",
                "error"
            );
        } finally {
            state[submittingKey] = false;
            if (submitBtn) {
                submitBtn.disabled = false;
                submitBtn.textContent = "Send Enquiry";
            }
        }
    }

    async function copyBriefToClipboard(textareaEl, btnEl) {
        if (!textareaEl || !btnEl) return;
        const text = textareaEl.value;
        try {
            if (typeof navigator !== "undefined" && navigator.clipboard && navigator.clipboard.writeText) {
                await navigator.clipboard.writeText(text);
            } else {
                textareaEl.select();
                if (typeof doc.execCommand === "function") doc.execCommand("copy");
            }
            btnEl.textContent = "Copied!";
            setTimeout(() => {
                btnEl.textContent = "Copy Style Brief";
            }, 1800);
        } catch {
            textareaEl.select();
            btnEl.textContent = "Select & Ctrl+C";
        }
    }

    async function triggerFindSimilarFromUrl(imageUrl, filename, closeCurrentViewer) {
        const cleanUrl = typeof imageUrl === "string" ? imageUrl.trim() : "";
        const safeFilename = filename || "portfolio-reference.jpg";
        if (!cleanUrl) return;

        try {
            const res = await fetchFn(cleanUrl);
            if (!res.ok) throw new Error("Could not fetch image");
            const blob = await res.blob();
            const file = new File([blob], safeFilename.split("/").pop() || "reference.jpg", {
                type: blob.type || "image/jpeg",
            });
            if (typeof closeCurrentViewer === "function") closeCurrentViewer();
            closeVendorPortfolioView();
            setActiveFilterChip("all");
            queryInput.value = "";
            handleSelectedFile(file);
            executeSearch();
        } catch {
            if (typeof closeCurrentViewer === "function") closeCurrentViewer();
            closeVendorPortfolioView();
            showAlert(
                "Upload error",
                "Could not load that portfolio image for similarity search. Please try uploading an image directly."
            );
        }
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
            if (win && win.location && typeof win.location.hash === "string") {
                const match = win.location.hash.match(/^#vendor=([^&]+)/);
                if (match && match[1]) {
                    const hashVendorId = decodeURIComponent(match[1]);
                    if (getVendorGalleryForView(hashVendorId).length) {
                        openVendorPortfolioView(hashVendorId, null, { updateHash: false });
                    }
                }
            }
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
                if (state.activeVendorView && (link.getAttribute("href") || "").startsWith("#")) {
                    closeVendorPortfolioView();
                }
            });
        });
    }

    const brandLogoLink = doc.querySelector(".brand-logo");
    if (brandLogoLink) {
        brandLogoLink.addEventListener("click", () => {
            if (state.activeVendorView) {
                closeVendorPortfolioView();
            }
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
        if (portfolioLightbox && !portfolioLightbox.classList.contains("hidden")) {
            if (e.key === "Escape") {
                closePortfolioLightbox();
            } else if (e.key === "ArrowLeft") {
                renderLightboxImage((state.lightboxIndex || 0) - 1);
            } else if (e.key === "ArrowRight") {
                renderLightboxImage((state.lightboxIndex || 0) + 1);
            }
            return;
        }
        if (e.key === "Escape" && !detailModal.classList.contains("hidden")) {
            closeDetailModal();
        }
    });

    modalEnquiryBtn.addEventListener("click", () => {
        const isHidden = modalEnquiryDrawer.classList.toggle("hidden");
        modalEnquiryBtn.classList.toggle("is-active", !isHidden);
        modalEnquiryBtn.setAttribute("aria-expanded", String(!isHidden));
    });

    copyBriefBtn.addEventListener("click", () => copyBriefToClipboard(modalEnquiryBrief, copyBriefBtn));

    if (modalEnquiryForm) {
        modalEnquiryForm.addEventListener("submit", (event) =>
            handleCustomerEnquirySubmit({
                event,
                nameInput: modalEnquiryName,
                emailInput: modalEnquiryEmail,
                phoneInput: modalEnquiryPhone,
                dateInput: modalEnquiryDate,
                websiteInput: modalEnquiryWebsite,
                briefInput: modalEnquiryBrief,
                feedbackEl: modalEnquiryFeedback,
                submitBtn: modalEnquirySubmitBtn,
                submittingKey: "isSubmittingModalEnquiry",
                getTarget: () => {
                    const item = state.activeModalItem || {};
                    const vName = item.vendor_name || "Onboarded Vendor";
                    const iTitle = item.portfolio_title || item.display_title || vName;
                    return {
                        vendorId: item.vendor_id,
                        portfolioImageId: state.activeModalImageId,
                        vendorName: vName,
                        defaultBrief: prepareBriefLines({
                            vendorName: vName,
                            categoryName: item.category || "Event Portfolio",
                            locationName: item.location || "India",
                            styleTitle: iTitle,
                            styleNotes: item.style_summary || "",
                        }).join("\n"),
                    };
                },
            })
        );
    }

    modalSimilarBtn.addEventListener("click", () =>
        triggerFindSimilarFromUrl(
            state.activeModalImageUrl,
            state.activeModalFilename,
            closeDetailModal
        )
    );

    if (vendorViewBackBtn) {
        vendorViewBackBtn.addEventListener("click", () => closeVendorPortfolioView());
    }
    if (vendorViewEmptyBackBtn) {
        vendorViewEmptyBackBtn.addEventListener("click", () => closeVendorPortfolioView());
    }
    if (vendorViewEnquiryBtn && vendorViewEnquiryDrawer) {
        vendorViewEnquiryBtn.addEventListener("click", () => {
            const isHidden = vendorViewEnquiryDrawer.classList.toggle("hidden");
            vendorViewEnquiryBtn.classList.toggle("is-active", !isHidden);
            vendorViewEnquiryBtn.setAttribute("aria-expanded", String(!isHidden));
        });
    }
    if (vendorViewCopyBtn && vendorViewEnquiryBrief) {
        vendorViewCopyBtn.addEventListener("click", () =>
            copyBriefToClipboard(vendorViewEnquiryBrief, vendorViewCopyBtn)
        );
    }
    if (vendorViewEnquiryForm) {
        vendorViewEnquiryForm.addEventListener("submit", (event) =>
            handleCustomerEnquirySubmit({
                event,
                nameInput: vendorViewEnquiryName,
                emailInput: vendorViewEnquiryEmail,
                phoneInput: vendorViewEnquiryPhone,
                dateInput: vendorViewEnquiryDate,
                websiteInput: vendorViewEnquiryWebsite,
                briefInput: vendorViewEnquiryBrief,
                feedbackEl: vendorViewEnquiryFeedback,
                submitBtn: vendorViewSubmitBtn,
                submittingKey: "isSubmittingVendorEnquiry",
                getTarget: () => {
                    const view = state.activeVendorView || {};
                    const gallery = Array.isArray(view.gallery) ? view.gallery : [];
                    return {
                        vendorId: view.vendorId,
                        portfolioImageId: view.selectedImageId || null,
                        vendorName: view.vendorName || "Onboarded Vendor",
                        defaultBrief: prepareBriefLines({
                            vendorName: view.vendorName || "Onboarded Vendor",
                            categoryName: view.category || "Event Portfolio",
                            locationName: view.location || "India",
                            styleTitle: `Complete Vendor Portfolio (${gallery.length} image${gallery.length === 1 ? "" : "s"})`,
                            styleNotes: view.styleSummary || "",
                        }).join("\n"),
                    };
                },
            })
        );
    }

    if (lightboxCloseBtn) {
        lightboxCloseBtn.addEventListener("click", closePortfolioLightbox);
    }
    if (lightboxDismissBtn) {
        lightboxDismissBtn.addEventListener("click", closePortfolioLightbox);
    }
    if (portfolioLightbox) {
        portfolioLightbox.addEventListener("click", (e) => {
            if (e.target === portfolioLightbox) {
                closePortfolioLightbox();
            }
        });
    }
    if (lightboxPrevBtn) {
        lightboxPrevBtn.addEventListener("click", () =>
            renderLightboxImage((state.lightboxIndex || 0) - 1)
        );
    }
    if (lightboxNextBtn) {
        lightboxNextBtn.addEventListener("click", () =>
            renderLightboxImage((state.lightboxIndex || 0) + 1)
        );
    }
    if (lightboxSimilarBtn) {
        lightboxSimilarBtn.addEventListener("click", () => {
            const view = state.activeVendorView;
            const entry = view && view.gallery ? view.gallery[state.lightboxIndex || 0] : null;
            if (!entry) return;
            triggerFindSimilarFromUrl(
                buildBackendUrl(entry.image_url, win),
                entry.filename || "portfolio-reference.jpg",
                closePortfolioLightbox
            );
        });
    }
    if (lightboxEnquireBtn) {
        lightboxEnquireBtn.addEventListener("click", () => {
            const view = state.activeVendorView;
            const entry = view && view.gallery ? view.gallery[state.lightboxIndex || 0] : null;
            if (!view || !entry) return;
            view.selectedImageId = normalizeOptionalUuid(entry.id);
            const photoTitle = entry.portfolio_title || `${view.vendorName} Look`;
            if (vendorViewEnquiryNote) {
                vendorViewEnquiryNote.textContent =
                    `Enquiring about "${photoTitle}". Send your details below or copy the style brief.`;
            }
            if (vendorViewEnquiryBrief) {
                const lines = prepareBriefLines({
                    vendorName: view.vendorName,
                    categoryName: view.category,
                    locationName: view.location,
                    styleTitle: photoTitle,
                    styleNotes: view.styleSummary || "",
                });
                vendorViewEnquiryBrief.value = lines.join("\n");
                vendorViewEnquiryBrief.rows = Math.max(5, lines.length + 1);
            }
            setEnquiryFeedback(vendorViewEnquiryFeedback, "");
            closePortfolioLightbox();
            if (vendorViewEnquiryDrawer) vendorViewEnquiryDrawer.classList.remove("hidden");
            if (vendorViewEnquiryBtn) {
                vendorViewEnquiryBtn.classList.add("is-active");
                vendorViewEnquiryBtn.setAttribute("aria-expanded", "true");
            }
        });
    }

    if (win && typeof win.addEventListener === "function") {
        win.addEventListener("popstate", () => {
            const hash = (win.location && win.location.hash) || "";
            const match = hash.match(/^#vendor=([^&]+)/);
            if (match && match[1]) {
                const hashVendorId = decodeURIComponent(match[1]);
                if (getVendorGalleryForView(hashVendorId).length) {
                    openVendorPortfolioView(hashVendorId, null, { updateHash: false });
                    return;
                }
            }
            if (state.activeVendorView) {
                closeVendorPortfolioView({ updateHash: false });
            }
        });
    }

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
            openVendorPortfolioView,
            closeVendorPortfolioView,
            openPortfolioLightbox,
            renderLightboxImage,
            closePortfolioLightbox,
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
            selectVendorPreviewGroups,
            normalizeOptionalUuid,
            validateEnquiryFormValues,
            initOccasiaApp,
        };
    }
})();
