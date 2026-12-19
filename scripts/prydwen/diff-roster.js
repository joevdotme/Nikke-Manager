/**
 * PRYDWEN ROSTER DIFF
 *
 * Compares a roster collected from prydwen.gg against NIKKE_DATABASE.
 * Read-only: it never edits the database.
 *
 * Workflow
 *   1. Open https://www.prydwen.gg/nikke/characters, clear filters, scroll to the bottom.
 *   2. Paste scripts/prydwen/collect-roster.console.js into the DevTools console.
 *   3. Chrome downloads prydwen-roster-raw.json (it may be saved as .txt; that works too).
 *   4. cd scripts/prydwen && npm run diff [path/to/file]
 *
 * With no argument it uses scripts/prydwen/prydwen-roster-raw.json, then falls
 * back to the newest ~/Downloads/prydwen-roster-raw.(json|txt).
 *
 * Checked fields: burst type and element. Prydwen's list cards carry nothing else
 * (weapon, class, manufacturer and rarity are not on the cards).
 *
 * Exit code: 0 if no differences, 1 otherwise.
 */
const fs = require("fs");
const os = require("os");
const path = require("path");
const vm = require("vm");

const root = path.join(__dirname, "..", "..");

// ── Locate the collected file ────────────────────────────────
function findInput(arg) {
    if (arg) return path.resolve(arg);
    const local = path.join(__dirname, "prydwen-roster-raw.json");
    if (fs.existsSync(local)) return local;
    const dl = path.join(os.homedir(), "Downloads");
    const candidates = ["prydwen-roster-raw.json", "prydwen-roster-raw.txt"]
        .map((f) => path.join(dl, f))
        .filter((f) => fs.existsSync(f))
        .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
    if (candidates.length) return candidates[0];
    console.error("No roster file found. See the workflow at the top of this script.");
    process.exit(2);
}

// ── Load the app's database exactly as the browser does ──────
function loadDatabase() {
    const src = fs.readFileSync(path.join(root, "knowledge", "nikke-database.js"), "utf8");
    const stubEl = () => ({ style: {}, setAttribute() {}, appendChild() {} });
    const ctx = {
        window: {},
        document: { createElement: stubEl, head: stubEl(), body: stubEl() },
        Image: function () {},
        console,
    };
    vm.createContext(ctx);
    vm.runInContext(src + "\nthis.__db = NIKKE_DATABASE; this.__slug = nikkeSlug;", ctx, {
        filename: "knowledge/nikke-database.js",
    });
    return { db: ctx.__db, slugOf: ctx.__slug };
}

// ── Interpret a raw Prydwen card ─────────────────────────────
function parseCard(entry) {
    const out = { slug: entry.slug, name: (entry.imgs[0] && entry.imgs[0].alt) || entry.text, issues: [] };
    const elementAlt = entry.imgs.find((i) => / element$/.test(i.alt));
    const burstAlt = entry.imgs.find((i) => /(Burst Type [IV]+|Type All)$/.test(i.alt));
    if (elementAlt) out.element = elementAlt.alt.match(/(\w+) element$/)[1];
    else out.issues.push("no element image");
    if (burstAlt) {
        const t = burstAlt.alt.match(/(Type [IVA][\w]*)$/)[1];
        out.burst = { "Type I": 1, "Type II": 2, "Type III": 3, "Type All": "All" }[t];
        if (out.burst === undefined) out.issues.push(`unknown burst "${t}"`);
    } else out.issues.push("no burst image");
    return out;
}

// "All" when all three flags are set; otherwise the set flags joined, e.g. "1+3".
function dbBurst(n) {
    if (n.burst1 && n.burst2 && n.burst3) return "All";
    const set = [n.burst1 && 1, n.burst2 && 2, n.burst3 && 3].filter(Boolean);
    return set.length ? set.join("+") : "none";
}

// ── Run ──────────────────────────────────────────────────────
const file = findInput(process.argv[2]);
const raw = JSON.parse(fs.readFileSync(file, "utf8"));
const { db, slugOf } = loadDatabase();

console.log(`Prydwen file: ${file}`);
console.log(`Collected:    ${raw.collectedAt}  (${raw.entries.length} cards)`);
console.log(`Database:     ${db.length} Nikkes\n`);

const prydwen = new Map();
const dupes = [];
for (const e of raw.entries) {
    const card = parseCard(e);
    if (prydwen.has(card.slug)) dupes.push(card.slug);
    else prydwen.set(card.slug, card);
}
// The app keeps one entry per Nikke (the Treasure is tracked as a doll), but
// Prydwen lists "X" and "X (Treasure)" as separate cards. Index each DB entry by
// its override slug (often "x-treasure") and by the plain name slug, and let a
// "-treasure" card fall back to its base slug.
const plainSlug = (name) =>
    name.toLowerCase().replace(/[:.'()]/g, "").replace(/\s+/g, "-");
const dbBySlug = new Map();
for (const n of db) {
    dbBySlug.set(slugOf(n.name), n);
    if (!dbBySlug.has(plainSlug(n.name))) dbBySlug.set(plainSlug(n.name), n);
}
const matched = new Set();
const lookup = (slug) => dbBySlug.get(slug) || dbBySlug.get(slug.replace(/-treasure$/, ""));

const missingInApp = [];
const notOnPrydwen = [];
const mismatches = [];
const parseIssues = [...prydwen.values()].filter((c) => c.issues.length);

for (const [slug, card] of prydwen) {
    const n = lookup(slug);
    if (n) matched.add(n);
    if (!n) {
        missingInApp.push(card);
        continue;
    }
    const diffs = [];
    if (card.element && card.element !== n.element) diffs.push(`element: app=${n.element} prydwen=${card.element}`);
    if (card.burst !== undefined && String(card.burst) !== dbBurst(n)) diffs.push(`burst: app=${dbBurst(n)} prydwen=${card.burst}`);
    if (diffs.length) mismatches.push({ name: n.name, slug, diffs });
}
for (const n of db) if (!matched.has(n)) notOnPrydwen.push(n);

function section(title, rows) {
    console.log(`── ${title} (${rows.length})`);
    rows.forEach((r) => console.log("   " + r));
    if (!rows.length) console.log("   none");
    console.log();
}
section(
    "On Prydwen, missing from the app",
    missingInApp.map((c) => `${c.name}  [slug ${c.slug}, burst ${c.burst}, ${c.element}]`)
);
section(
    "In the app, not found on Prydwen (renamed, or slug differs?)",
    notOnPrydwen.map((n) => `${n.name}  [app slug ${slugOf(n.name)}]`)
);
section(
    "Field mismatches",
    mismatches.map((m) => `${m.name}  [${m.slug}]  ${m.diffs.join("; ")}`)
);
if (parseIssues.length)
    section(
        "Cards that could not be fully parsed (Prydwen markup may have changed)",
        parseIssues.map((c) => `${c.slug}: ${c.issues.join(", ")}`)
    );
if (dupes.length) section("Duplicate slugs on the Prydwen page (first one used)", dupes);

const total = missingInApp.length + notOnPrydwen.length + mismatches.length + parseIssues.length;
console.log(total ? "Differences found." : "Database matches Prydwen.");
process.exit(total ? 1 : 0);
