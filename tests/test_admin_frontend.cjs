const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const {
    CSRF_COOKIE_NAME,
    ENQUIRY_POLL_INTERVAL_MS,
    safeHttpUrl,
    isSafeContactEmail,
    isSafePhoneValue,
    validateAdminLoginValues,
    createAdminController,
} = require("../frontend/jsfiles/admin.js");

function makeRichElement(tag = "DIV") {
    const classes = new Set();
    const attrs = {};
    const listeners = {};
    const el = {
        tagName: tag.toUpperCase(),
        id: "",
        value: "",
        disabled: false,
        hidden: false,
        textContent: "",
        src: "",
        alt: "",
        href: "",
        target: "",
        rel: "",
        loading: "",
        className: "",
        children: [],
        parentNode: null,
        listeners,
        _innerHTML: "",
        get innerHTML() {
            return this._innerHTML;
        },
        set innerHTML(val) {
            this._innerHTML = String(val);
            if (val === "") {
                this.children = [];
            }
        },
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
        addEventListener: (ev, fn) => {
            if (!listeners[ev]) listeners[ev] = [];
            listeners[ev].push(fn);
        },
        appendChild: (child) => {
            child.parentNode = el;
            el.children.push(child);
            return child;
        },
        click: () => {
            for (const fn of listeners.click || []) {
                fn({ preventDefault: () => {}, target: el, currentTarget: el });
            }
        },
    };
    return el;
}

function collectByPredicate(root, predicate, out = []) {
    if (!root) return out;
    if (predicate(root)) out.push(root);
    for (const child of root.children || []) {
        collectByPredicate(child, predicate, out);
    }
    return out;
}

function makeFakeAdminDom() {
    const ids = [
        "admin-email-badge",
        "admin-logout-btn",
        "admin-loading",
        "admin-login-section",
        "admin-login-feedback",
        "admin-login-form",
        "admin-login-email",
        "admin-login-password",
        "admin-login-btn",
        "admin-workspace",
        "admin-refresh-btn",
        "filter-tab-pending",
        "filter-tab-approved",
        "filter-tab-rejected",
        "filter-tab-all",
        "admin-results-summary",
        "admin-feedback",
        "admin-list-loading",
        "admin-empty-state",
        "admin-empty-title",
        "admin-empty-desc",
        "admin-vendor-list",
        "admin-pagination",
        "admin-prev-btn",
        "admin-page-indicator",
        "admin-next-btn",
        "admin-preview-modal",
        "admin-preview-backdrop",
        "admin-preview-category",
        "admin-preview-title",
        "admin-preview-vendor",
        "admin-preview-close",
        "admin-preview-image",
        "admin-preview-summary",
        "admin-header-new-enquiries-badge",
        "admin-enquiries-section",
        "admin-enquiries-new-badge",
        "admin-enquiries-refresh-btn",
        "enquiry-filter-tab-all",
        "enquiry-filter-tab-new",
        "enquiry-filter-tab-read",
        "enquiry-filter-tab-replied",
        "enquiry-filter-tab-archived",
        "admin-enquiries-summary",
        "admin-enquiries-feedback",
        "admin-enquiries-loading",
        "admin-enquiries-empty",
        "admin-enquiries-empty-title",
        "admin-enquiries-empty-desc",
        "admin-enquiries-list",
        "admin-enquiries-pagination",
        "admin-enquiries-prev-btn",
        "admin-enquiries-page-indicator",
        "admin-enquiries-next-btn",
    ];
    const map = {};
    for (const id of ids) {
        const el = makeRichElement(id.includes("btn") ? "BUTTON" : "DIV");
        el.id = id;
        map[id] = el;
    }
    return {
        cookie: "",
        elements: map,
        getElementById: (id) => map[id] || null,
        createElement: (tag) => makeRichElement(tag),
        addEventListener: () => {},
    };
}

function jsonResponse(status, body) {
    return {
        ok: status >= 200 && status < 300,
        status,
        json: async () => body,
    };
}

test("admin.html and admin.js enforce strict admin API usage and zero browser storage", () => {
    const html = fs.readFileSync(path.join(__dirname, "../frontend/admin.html"), "utf8");
    const js = fs.readFileSync(path.join(__dirname, "../frontend/jsfiles/admin.js"), "utf8");

    assert.match(html, /<script src="\/jsfiles\/config\.js"><\/script>\s*<script src="\/jsfiles\/admin\.js"><\/script>/);
    assert.match(html, /id="admin-login-form"/);
    assert.match(html, /id="admin-workspace"/);
    assert.match(html, /id="admin-preview-modal"/);
    assert.equal(/localStorage|sessionStorage/.test(js), false);
    assert.equal(/\/api\/vendor\//.test(js), false);
    assert.equal(safeHttpUrl("javascript:alert(1)"), "");
    assert.equal(safeHttpUrl("https://cdn.example.com/photo.jpg"), "https://cdn.example.com/photo.jpg");
});

test("checkAdminSession handles 401 refresh recovery and 403 non-admin denial", async () => {
    const doc = makeFakeAdminDom();
    doc.cookie = `${CSRF_COOKIE_NAME}=csrf-admin-1`;
    let meCalls = 0;

    const controller = createAdminController({
        document: doc,
        window: {},
        fetch: async (url, init) => {
            if (url === "/api/admin/me") {
                meCalls += 1;
                return jsonResponse(401, { status: "error", message: "Expired" });
            }
            if (url === "/api/admin/refresh") {
                assert.equal(init.method, "POST");
                assert.equal(init.credentials, "include");
                assert.equal(init.headers["X-CSRF-Token"], "csrf-admin-1");
                assert.equal(init.headers["ngrok-skip-browser-warning"], "true");
                return jsonResponse(200, {
                    status: "success",
                    admin: { id: "a1", email: "mod@occasia.test", role: "admin" },
                });
            }
            throw new Error(`Unexpected URL: ${url}`);
        },
    });

    const session = await controller.checkAdminSession();
    assert.equal(meCalls, 1);
    assert.equal(session.authenticated, true);
    assert.equal(doc.elements["admin-workspace"].hidden, false);
    assert.equal(doc.elements["admin-login-section"].hidden, true);
    assert.equal(doc.elements["admin-email-badge"].textContent, "mod@occasia.test");

    // 403 non-admin stays on login view with error banner
    const deniedCtrl = createAdminController({
        document: doc,
        window: {},
        fetch: async () => jsonResponse(403, { status: "error", message: "Administrator access required." }),
    });
    const denied = await deniedCtrl.checkAdminSession();
    assert.equal(denied.authenticated, false);
    assert.equal(doc.elements["admin-login-section"].hidden, false);
    assert.match(doc.elements["admin-login-feedback"].textContent, /Administrator access required/i);
});

test("handleAdminLogin validates inputs, calls /api/admin/login, loads queue, and handles logout", async () => {
    const doc = makeFakeAdminDom();
    doc.cookie = `${CSRF_COOKIE_NAME}=csrf-login-9`;
    doc.elements["admin-login-email"].value = "bad-email";
    doc.elements["admin-login-password"].value = "";

    const badVal = validateAdminLoginValues({ email: "bad", password: "pw" });
    assert.ok(badVal.error);

    const calls = [];
    const controller = createAdminController({
        document: doc,
        window: {},
        fetch: async (url, init) => {
            calls.push({ url, init });
            if (url === "/api/admin/login") {
                return jsonResponse(200, {
                    status: "success",
                    admin: { id: "a1", email: "admin@occasia.test", role: "admin" },
                });
            }
            if (url.startsWith("/api/admin/vendors")) {
                return jsonResponse(200, {
                    status: "success",
                    vendors: [],
                    count: 0,
                    limit: 15,
                    offset: 0,
                    has_more: false,
                    active_status: "pending",
                });
            }
            if (url === "/api/admin/logout") {
                return jsonResponse(200, { status: "success", message: "Signed out." });
            }
            throw new Error(`Unexpected: ${url}`);
        },
    });

    const invalidResult = await controller.handleAdminLogin();
    assert.equal(invalidResult.ok, false);
    assert.equal(calls.length, 0);

    doc.elements["admin-login-email"].value = "admin@occasia.test";
    doc.elements["admin-login-password"].value = "secret-admin-pass";

    const okLogin = await controller.handleAdminLogin();
    assert.equal(okLogin.ok, true);
    assert.equal(calls[0].url, "/api/admin/login");
    assert.equal(calls[0].init.credentials, "include");
    assert.equal(doc.elements["admin-login-password"].value, "");
    assert.equal(doc.elements["admin-workspace"].hidden, false);
    assert.equal(doc.elements["admin-empty-state"].hidden, false);
    assert.match(doc.elements["admin-empty-title"].textContent, /No Pending Vendors/i);

    const logoutRes = await controller.handleAdminLogout();
    assert.equal(logoutRes.ok, true);
    const logoutCall = calls.find((c) => c.url === "/api/admin/logout");
    assert.equal(logoutCall.init.method, "POST");
    assert.equal(logoutCall.init.headers["X-CSRF-Token"], "csrf-login-9");
    assert.equal(doc.elements["admin-login-section"].hidden, false);
    assert.equal(doc.elements["admin-workspace"].hidden, true);
});

test("vendor filters, pagination, portfolio gallery rendering, and preview modal work cleanly", async () => {
    const doc = makeFakeAdminDom();
    const seenUrls = [];
    const controller = createAdminController({
        document: doc,
        window: {},
        limit: 1,
        fetch: async (url) => {
            seenUrls.push(url);
            if (url.includes("approval_status=pending") && url.includes("offset=0")) {
                return jsonResponse(200, {
                    status: "success",
                    limit: 1,
                    offset: 0,
                    has_more: true,
                    count: 1,
                    active_status: "pending",
                    vendors: [
                        {
                            id: "v-1",
                            business_name: "Udaipur Florals",
                            owner_name: "Neha Rathore",
                            category_slug: "wedding-decoration",
                            category_name: "Wedding Decoration",
                            city: "Udaipur",
                            bio: "Royal marigold mandaps.",
                            contact_email: "neha@udaipurflorals.test",
                            approval_status: "pending",
                            is_active: true,
                            created_at: "2026-12-18T10:00:00Z",
                            portfolio_count: 1,
                            portfolio_images: [
                                {
                                    id: "p-1",
                                    portfolio_title: "Lotus Courtyard",
                                    category_name: "Wedding Decoration",
                                    style_summary: "Candlelit pastel florals",
                                    image_url: "https://signed.supabase.test/vendor-portfolios/1.jpg",
                                },
                            ],
                        },
                    ],
                });
            }
            if (url.includes("approval_status=pending") && url.includes("offset=1")) {
                return jsonResponse(200, {
                    status: "success",
                    limit: 1,
                    offset: 1,
                    has_more: false,
                    count: 1,
                    active_status: "pending",
                    vendors: [
                        {
                            id: "v-2",
                            business_name: "Lens Craft",
                            category_slug: "photography",
                            category_name: "Photography",
                            city: "Delhi",
                            approval_status: "pending",
                            is_active: true,
                            portfolio_count: 0,
                            portfolio_images: [],
                        },
                    ],
                });
            }
            return jsonResponse(200, {
                status: "success",
                limit: 1,
                offset: 0,
                has_more: false,
                count: 0,
                active_status: "approved",
                vendors: [],
            });
        },
    });

    await controller.loadVendors();
    assert.equal(doc.elements["admin-vendor-list"].children.length, 1);
    assert.equal(doc.elements["admin-results-summary"].textContent, "Showing 1–1");
    assert.equal(doc.elements["admin-pagination"].hidden, false);
    assert.equal(doc.elements["admin-prev-btn"].disabled, true);
    assert.equal(doc.elements["admin-next-btn"].disabled, false);

    // Click rendered thumbnail opens preview modal
    const thumbBtn = collectByPredicate(
        doc.elements["admin-vendor-list"],
        (el) => el.className === "admin-photo-thumb-btn"
    )[0];
    assert.ok(thumbBtn);
    thumbBtn.click();
    assert.equal(doc.elements["admin-preview-modal"].hidden, false);
    assert.equal(doc.elements["admin-preview-title"].textContent, "Lotus Courtyard");
    assert.equal(
        doc.elements["admin-preview-image"].src,
        "https://signed.supabase.test/vendor-portfolios/1.jpg"
    );
    controller.closePreviewModal();
    assert.equal(doc.elements["admin-preview-modal"].hidden, true);

    // Next page advances offset & renders 0-photo vendor cleanly
    await controller.goToNextPage();
    assert.equal(controller.state.offset, 1);
    assert.equal(doc.elements["admin-page-indicator"].textContent, "Page 2");
    assert.equal(doc.elements["admin-prev-btn"].disabled, false);
    assert.equal(doc.elements["admin-next-btn"].disabled, true);

    // Filter switch resets offset to 0
    await controller.setFilterStatus("approved");
    assert.equal(controller.state.filterStatus, "approved");
    assert.equal(controller.state.offset, 0);
    assert.match(seenUrls[seenUrls.length - 1], /approval_status=approved&limit=1&offset=0/);
});

test("approve and reject confirmation prevents duplicate requests and sends PATCH with CSRF", async () => {
    const doc = makeFakeAdminDom();
    doc.cookie = `${CSRF_COOKIE_NAME}=csrf-mod-42`;
    let resolvePatch;
    const patchCalls = [];
    let vendors = [
        {
            id: "vendor-uuid-1",
            business_name: "Royal Decorators",
            category_name: "Wedding Decoration",
            city: "Jaipur",
            approval_status: "pending",
            is_active: true,
            portfolio_images: [],
            portfolio_count: 0,
        },
    ];

    const controller = createAdminController({
        document: doc,
        window: {},
        fetch: async (url, init) => {
            if (url.startsWith("/api/admin/vendors?")) {
                return jsonResponse(200, {
                    status: "success",
                    vendors,
                    count: vendors.length,
                    limit: 15,
                    offset: 0,
                    has_more: false,
                    active_status: "pending",
                });
            }
            if (url === "/api/admin/vendors/vendor-uuid-1/approval" && init.method === "PATCH") {
                patchCalls.push({ url, init, body: JSON.parse(init.body) });
                return new Promise((resolve) => {
                    resolvePatch = () => {
                        vendors = [];
                        resolve(
                            jsonResponse(200, {
                                status: "success",
                                vendor: {
                                    id: "vendor-uuid-1",
                                    business_name: "Royal Decorators",
                                    approval_status: "approved",
                                },
                                index_refreshed: true,
                            })
                        );
                    };
                });
            }
            throw new Error(`Unexpected: ${init.method} ${url}`);
        },
    });

    await controller.loadVendors();

    // Clicking Approve opens confirmation dialog without issuing PATCH yet
    const approveBtn = collectByPredicate(doc.elements["admin-vendor-list"], (el) => el.tagName === "BUTTON").find(
        (b) => b.textContent === "Approve Vendor"
    );
    assert.ok(approveBtn);
    approveBtn.click();
    assert.equal(patchCalls.length, 0);

    // Cancel dismisses confirmation cleanly
    const cancelBtn = collectByPredicate(doc.elements["admin-vendor-list"], (el) => el.tagName === "BUTTON").find(
        (b) => b.textContent === "Cancel"
    );
    cancelBtn.click();
    assert.equal(controller.state.confirming, null);
    assert.equal(patchCalls.length, 0);

    // Confirm Approve prevents duplicate concurrent PATCH calls
    collectByPredicate(doc.elements["admin-vendor-list"], (el) => el.tagName === "BUTTON")
        .find((b) => b.textContent === "Approve Vendor")
        .click();

    const p1 = controller.submitModeration("vendor-uuid-1", "approved");
    const p2 = controller.submitModeration("vendor-uuid-1", "approved");
    assert.equal(patchCalls.length, 1);

    resolvePatch();
    const [r1, r2] = await Promise.all([p1, p2]);
    assert.equal(r1.ok, true);
    assert.equal(r2.ok, false);
    assert.equal(patchCalls[0].init.credentials, "include");
    assert.equal(patchCalls[0].init.headers["X-CSRF-Token"], "csrf-mod-42");
    assert.deepEqual(patchCalls[0].body, { approval_status: "approved" });
    assert.match(doc.elements["admin-feedback"].textContent, /marked as approved/i);
    assert.equal(doc.elements["admin-empty-state"].hidden, false);
});

test("error state renders cleanly when vendor fetch fails", async () => {
    const doc = makeFakeAdminDom();
    const controller = createAdminController({
        document: doc,
        window: {},
        fetch: async () => jsonResponse(503, { status: "error", message: "Moderation queue unavailable." }),
    });

    const res = await controller.loadVendors();
    assert.equal(res.ok, false);
    assert.equal(doc.elements["admin-feedback"].hidden, false);
    assert.match(doc.elements["admin-feedback"].textContent, /Moderation queue unavailable/i);
});

test("admin.html, admin.css, and email/phone validators implement safe Customer Enquiries monitoring", () => {
    const html = fs.readFileSync(path.join(__dirname, "../frontend/admin.html"), "utf8");
    const css = fs.readFileSync(path.join(__dirname, "../frontend/css/admin.css"), "utf8");

    assert.match(html, /id="admin-enquiries-section"/);
    assert.match(html, /id="admin-header-new-enquiries-badge"/);
    assert.match(html, /id="admin-enquiries-new-badge"/);
    assert.match(html, /id="enquiry-filter-tab-all"/);
    assert.match(html, /id="enquiry-filter-tab-new"/);
    assert.match(html, /id="enquiry-filter-tab-read"/);
    assert.match(html, /id="enquiry-filter-tab-replied"/);
    assert.match(html, /id="enquiry-filter-tab-archived"/);
    assert.match(css, /\.admin-new-badge\.has-new/);
    assert.match(css, /@media\s*\(max-width:\s*640px\)[\s\S]*\.admin-enquiry-context-grid/);

    assert.equal(isSafeContactEmail("bride@example.com"), true);
    assert.equal(isSafeContactEmail("javascript:alert(1)"), false);
    assert.equal(isSafeContactEmail("bad email@example.com"), false);
    assert.equal(isSafePhoneValue("+91 98765 43210"), true);
    assert.equal(isSafePhoneValue("javascript:12345"), false);
    assert.equal(isSafePhoneValue("12"), false);
});

test("admin enquiries inbox loads enquiries, updates new badge, validates contact links safely, filters, paginates, and updates status with CSRF", async () => {
    const doc = makeFakeAdminDom();
    doc.cookie = `${CSRF_COOKIE_NAME}=csrf-admin-enq-1`;
    const calls = [];
    let newCount = 2;

    const enquiryRow1 = {
        id: "enq-uuid-1",
        vendor_id: "vendor-1",
        portfolio_image_id: "photo-1",
        customer_name: "<script>alert(1)</script> Riya",
        customer_email: "riya@example.com",
        customer_phone: "+91 98765 43210",
        event_date: "2027-01-20",
        message: "Looking for courtyard lighting & marigold arches.",
        status: "new",
        created_at: "2026-12-18T11:00:00Z",
        vendor_name: "Udaipur Heritage Decor",
        vendor_category: "Wedding Decoration",
        vendor_city: "Udaipur",
        portfolio_title: "Lotus Courtyard Mandap",
    };
    const enquiryRow2 = {
        id: "enq-uuid-2",
        vendor_id: "vendor-2",
        portfolio_image_id: null,
        customer_name: "Safe Guest",
        customer_email: "javascript:bad@email",
        customer_phone: "bad-phone-xyz",
        event_date: null,
        message: "Need catering availability.",
        status: "read",
        created_at: "2026-12-17T09:00:00Z",
        vendor_name: "Saffron Feast Co",
        vendor_category: "Catering",
        vendor_city: "Jaipur",
        portfolio_title: null,
    };

    const controller = createAdminController({
        document: doc,
        window: {},
        enquiryLimit: 1,
        disablePolling: true,
        fetch: async (url, init = {}) => {
            calls.push({ url, method: init.method || "GET", init });
            if (url === "/api/admin/enquiries?status=all&limit=1&offset=0") {
                return jsonResponse(200, {
                    status: "success",
                    enquiries: [enquiryRow1],
                    count: 1,
                    new_count: newCount,
                    limit: 1,
                    offset: 0,
                    has_more: true,
                    active_status: "all",
                });
            }
            if (url === "/api/admin/enquiries?status=all&limit=1&offset=1") {
                return jsonResponse(200, {
                    status: "success",
                    enquiries: [enquiryRow2],
                    count: 1,
                    new_count: newCount,
                    limit: 1,
                    offset: 1,
                    has_more: false,
                    active_status: "all",
                });
            }
            if (url === "/api/admin/enquiries?status=new&limit=1&offset=0") {
                return jsonResponse(200, {
                    status: "success",
                    enquiries: [],
                    count: 0,
                    new_count: 0,
                    limit: 1,
                    offset: 0,
                    has_more: false,
                    active_status: "new",
                });
            }
            if (url === "/api/admin/enquiries/enq-uuid-1" && init.method === "PATCH") {
                newCount = 1;
                return jsonResponse(200, {
                    status: "success",
                    message: "Enquiry status updated.",
                    enquiry: { ...enquiryRow1, status: "replied" },
                    new_count: newCount,
                    previous_status: "new",
                });
            }
            throw new Error(`Unexpected request: ${init.method || "GET"} ${url}`);
        },
    });
    controller.bindEvents();

    const loadRes = await controller.loadAdminEnquiries();
    assert.equal(loadRes.ok, true);
    assert.equal(doc.elements["admin-header-new-enquiries-badge"].textContent, "2 New Enquiries");
    assert.equal(doc.elements["admin-enquiries-new-badge"].textContent, "2 New");
    assert.equal(doc.elements["admin-header-new-enquiries-badge"].classList.contains("has-new"), true);
    assert.equal(doc.elements["admin-enquiries-list"].children.length, 1);

    // Safe DOM textContent rendering (no HTML execution) & validated mailto/tel links
    const card1 = doc.elements["admin-enquiries-list"].children[0];
    const links1 = collectByPredicate(card1, (el) => el.tagName === "A");
    assert.deepEqual(
        links1.map((l) => l.href),
        ["mailto:riya@example.com", "tel:+919876543210"]
    );
    const textValues1 = collectByPredicate(card1, (el) => Boolean(el.textContent)).map(
        (el) => el.textContent
    );
    assert.ok(textValues1.includes("<script>alert(1)</script> Riya"));
    assert.ok(textValues1.includes("Udaipur Heritage Decor · Wedding Decoration · Udaipur"));
    assert.ok(textValues1.includes("Lotus Courtyard Mandap"));

    // Page 2 with invalid email/phone renders them as text, NOT mailto:/tel: links
    await controller.goToNextEnquiryPage();
    assert.equal(doc.elements["admin-enquiries-page-indicator"].textContent, "Page 2");
    const card2 = doc.elements["admin-enquiries-list"].children[0];
    const links2 = collectByPredicate(card2, (el) => el.tagName === "A");
    assert.equal(links2.length, 0);

    // Back to page 1 and PATCH status New -> Replied
    await controller.goToPreviousEnquiryPage();
    const patchRes = await controller.updateAdminEnquiryStatus("enq-uuid-1", "replied");
    assert.equal(patchRes.ok, true);
    assert.equal(doc.elements["admin-header-new-enquiries-badge"].textContent, "1 New Enquiry");
    assert.equal(doc.elements["admin-enquiries-new-badge"].textContent, "1 New");
    assert.match(doc.elements["admin-enquiries-feedback"].textContent, /marked as Replied/i);

    const patchCall = calls.find(
        (c) => c.url === "/api/admin/enquiries/enq-uuid-1" && c.method === "PATCH"
    );
    assert.ok(patchCall);
    assert.equal(patchCall.init.credentials, "include");
    assert.equal(patchCall.init.headers["X-CSRF-Token"], "csrf-admin-enq-1");
    assert.deepEqual(JSON.parse(patchCall.init.body), { status: "replied" });

    // Switch filter to New when empty shows contextual empty state
    await controller.setEnquiryFilterStatus("new");
    assert.equal(doc.elements["admin-enquiries-empty"].hidden, false);
    assert.equal(doc.elements["admin-enquiries-empty-title"].textContent, "No New Enquiries");
    assert.equal(doc.elements["admin-enquiries-new-badge"].textContent, "0 New");
    assert.equal(doc.elements["admin-enquiries-new-badge"].classList.contains("has-new"), false);
});

test("admin enquiry polling prevents overlapping refreshes, respects hidden tabs, recovers on 401, and cleans up on logout/session expiry", async () => {
    const doc = makeFakeAdminDom();
    doc.cookie = `${CSRF_COOKIE_NAME}=csrf-poll-99`;
    doc.visibilityState = "visible";

    const windowListeners = {};
    const timers = new Map();
    let nextTimerId = 1;
    let resolveDeferredGet = null;
    let getCount = 0;
    let mode = "ok";

    const controller = createAdminController({
        document: doc,
        window: {
            addEventListener: (ev, fn) => {
                windowListeners[ev] = fn;
            },
        },
        setInterval: (fn, ms) => {
            const id = nextTimerId++;
            timers.set(id, { fn, ms });
            return id;
        },
        clearInterval: (id) => {
            timers.delete(id);
        },
        fetch: async (url, init = {}) => {
            if (url === "/api/admin/me") {
                return jsonResponse(200, {
                    status: "success",
                    admin: { id: "a1", email: "admin@occasia.test", role: "admin" },
                });
            }
            if (url.startsWith("/api/admin/enquiries?")) {
                getCount += 1;
                if (mode === "defer") {
                    return new Promise((resolve) => {
                        resolveDeferredGet = resolve;
                    });
                }
                if (mode === "401_unrecoverable") {
                    return jsonResponse(401, { status: "error", message: "Expired" });
                }
                return jsonResponse(200, {
                    status: "success",
                    enquiries: [],
                    count: 0,
                    new_count: 3,
                    limit: 25,
                    offset: 0,
                    has_more: false,
                    active_status: "all",
                });
            }
            if (url === "/api/admin/refresh" && init.method === "POST") {
                return jsonResponse(401, { status: "error", message: "Refresh expired" });
            }
            if (url === "/api/admin/logout" && init.method === "POST") {
                return jsonResponse(200, { status: "success" });
            }
            throw new Error(`Unexpected: ${init.method || "GET"} ${url}`);
        },
    });
    controller.bindEvents();

    const session = await controller.checkAdminSession();
    assert.equal(session.authenticated, true);
    assert.equal(timers.size, 1);
    const activeTimer = Array.from(timers.values())[0];
    assert.equal(activeTimer.ms, ENQUIRY_POLL_INTERVAL_MS);

    // Hidden tab skips poll tick
    doc.visibilityState = "hidden";
    assert.equal(controller.pollEnquiriesTick(), false);
    assert.equal(getCount, 0);

    // Visible tab runs poll tick and skips overlapping tick while request is in flight
    doc.visibilityState = "visible";
    mode = "defer";
    const firstPoll = activeTimer.fn();
    const overlappingPoll = controller.pollEnquiriesTick();
    assert.equal(overlappingPoll, false);
    assert.equal(getCount, 1);

    resolveDeferredGet(
        jsonResponse(200, {
            status: "success",
            enquiries: [],
            count: 0,
            new_count: 4,
            limit: 25,
            offset: 0,
            has_more: false,
            active_status: "all",
        })
    );
    await firstPoll;
    assert.equal(doc.elements["admin-enquiries-new-badge"].textContent, "4 New");

    // 401 + failed refresh stops polling and returns to login view
    mode = "401_unrecoverable";
    await controller.loadAdminEnquiries();
    assert.equal(timers.size, 0);
    assert.equal(doc.elements["admin-login-section"].hidden, false);

    // Re-authenticate, then verify beforeunload & logout clear timer cleanly
    mode = "ok";
    await controller.checkAdminSession();
    assert.equal(timers.size, 1);
    assert.equal(typeof windowListeners.beforeunload, "function");
    windowListeners.beforeunload();
    assert.equal(timers.size, 0);

    await controller.checkAdminSession();
    assert.equal(timers.size, 1);
    await controller.handleAdminLogout();
    assert.equal(timers.size, 0);
});
