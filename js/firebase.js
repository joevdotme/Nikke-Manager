// ============================================================
//  FIREBASE — Auth & Cloud Sync
// ============================================================

const firebaseConfig = {
    apiKey: "AIzaSyB6-sBTm8y6p6gWrwrTl32Xg-P-17dHMk4",
    authDomain: "nikke-overload-gear-manager.firebaseapp.com",
    projectId: "nikke-overload-gear-manager",
    storageBucket: "nikke-overload-gear-manager.firebasestorage.app",
    messagingSenderId: "600898359371",
    appId: "1:600898359371:web:f14284dd7404baabf7bdce",
    measurementId: "G-H4RGX62XH0",
};

const firebaseEnabled = typeof window !== "undefined" && window.NIKKE_FEATURES && window.NIKKE_FEATURES.firebase === true;

let auth = null;
let db = null;
if (firebaseEnabled) {
    firebase.initializeApp(firebaseConfig);
    auth = firebase.auth();
    db = firebase.firestore();
    // Enable offline persistence so Firestore works without connection
    db.enablePersistence({ synchronizeTabs: true }).catch(() => {});
}

let currentUser = null;
let _wasSignedIn = false; // tracks whether user was signed in this session (to detect sign-out vs cold load)
let _saveTimeout = null;
const DEBOUNCE_MS = 1500; // debounce cloud saves

function setSyncStatus(status, msg) {
    // Sync indicator hidden for now
    return;
}

// Persist state that should be saved (strip transient UI fields)
function getSerializableState() {
    const s = JSON.parse(JSON.stringify(state));
    // Remove transient fields that shouldn't sync
    delete s.selGear;
    delete s.selPrio;
    delete s._localUpdatedAt;
    return s;
}

// Flag set true ONLY when user explicitly clears all data via clearAllData()
let _intentionalWipe = false;

// Save to Firestore (debounced)
function saveToCloud() {
    if (!firebaseEnabled || !currentUser) return;
    // Guard: never push empty state to cloud unless user explicitly wiped
    if (state.nikkes.length === 0 && !_intentionalWipe) return;
    if (_saveTimeout) clearTimeout(_saveTimeout);
    _saveTimeout = setTimeout(async () => {
        try {
            setSyncStatus("saving", "☁ saving…");
            const data = getSerializableState();
            data._updatedAt = firebase.firestore.FieldValue.serverTimestamp();
            await db.collection("users").doc(currentUser.uid).set(data);
            setSyncStatus("saved", "☁ saved");
            setTimeout(() => setSyncStatus("saved", "☁ online"), 2000);
        } catch (e) {
            console.error("Cloud save failed:", e);
            setSyncStatus("error", "☁ error");
        }
        _intentionalWipe = false; // reset after use
    }, DEBOUNCE_MS);
}

// Load from Firestore
async function loadFromCloud() {
    if (!currentUser) return null;
    try {
        const doc = await db.collection("users").doc(currentUser.uid).get();
        if (doc.exists) return doc.data();
    } catch (e) {
        console.error("Cloud load failed:", e);
    }
    return null;
}

// Upload current localStorage data to cloud (first sign-in merge)
async function uploadLocalToCloud() {
    if (!currentUser) return;
    // Guard: never push empty state to cloud
    if (state.nikkes.length === 0) return;
    try {
        const data = getSerializableState();
        data._updatedAt = firebase.firestore.FieldValue.serverTimestamp();
        await db.collection("users").doc(currentUser.uid).set(data);
        setSyncStatus("saved", "☁ synced");
        setTimeout(() => setSyncStatus("saved", "☁ online"), 2000);
    } catch (e) {
        console.error("Upload failed:", e);
    }
}

function adoptCloudData(cloudData) {
    Object.assign(state, cloudData);
    state.autoLoadDbPriorities = !!cloudData.autoLoadDbPriorities;
    if (!cloudData || !cloudData.priorityConflictAck || typeof cloudData.priorityConflictAck !== "object") {
        state.priorityConflictAck = {};
    }
    delete state._updatedAt;
    migrateState();
}

// Auth state change handler.
// NOTE: this callback calls render(), which is defined in app.js — a script that
// loads *after* this file. Firebase can restore a persisted session and fire this
// before app.js has executed, which throws "render is not defined". So we define
// the handler here but defer registering it until DOMContentLoaded (see below),
// by which point every script — including app.js's initial load()/render() — has run.
async function onAuthChanged(user) {
    const wasSignedIn = _wasSignedIn;
    currentUser = user;
    _wasSignedIn = !!user;
    updateAuthUI();
    if (user) {
        // User signed in — always prefer cloud data
        const cloudData = await loadFromCloud();
        if (cloudData && cloudData.nikkes && cloudData.nikkes.length > 0) {
            if (state.nikkes.length > 0 && cloudData.nikkes.length !== state.nikkes.length) {
                // Both have data with different counts — ask user
                const useCloud = confirm(
                    `Found cloud data (${cloudData.nikkes.length} Nikkes) and local data (${state.nikkes.length} Nikkes).\n\n` +
                        `OK = Use cloud data\nCancel = Keep local data (will overwrite cloud)`,
                );
                if (useCloud) {
                    adoptCloudData(cloudData);
                    {
                        const _lastG = localStorage.getItem("nikke_selGear");
                        const _sorted = sortNikkesBySidebar(state.nikkes);
                        state.selGear =
                            _lastG && state.nikkes.find((n) => n.id === _lastG)
                                ? _lastG
                                : _sorted.length
                                  ? _sorted[0].id
                                  : null;
                    }
                    save();
                    render();
                } else {
                    await uploadLocalToCloud();
                }
            } else if (state.nikkes.length === 0) {
                // No local data — use cloud (this is the normal post-sign-out re-sign-in path)
                adoptCloudData(cloudData);
                {
                    const _lastG = localStorage.getItem("nikke_selGear");
                    const _sorted = sortNikkesBySidebar(state.nikkes);
                    state.selGear =
                        _lastG && state.nikkes.find((n) => n.id === _lastG)
                            ? _lastG
                            : _sorted.length
                              ? _sorted[0].id
                              : null;
                }
                save();
                render();
            } else {
                // Same nikke count — compare timestamps to decide which is newer
                const cloudTime =
                    cloudData._updatedAt && cloudData._updatedAt.toMillis
                        ? cloudData._updatedAt.toMillis()
                        : cloudData._updatedAt && cloudData._updatedAt.seconds
                          ? cloudData._updatedAt.seconds * 1000
                          : 0;
                const localTime = state._localUpdatedAt || 0;
                if (cloudTime > localTime) {
                    // Cloud is newer — use cloud data
                    adoptCloudData(cloudData);
                    {
                        const _lastG = localStorage.getItem("nikke_selGear");
                        const _sorted = sortNikkesBySidebar(state.nikkes);
                        state.selGear =
                            _lastG && state.nikkes.find((n) => n.id === _lastG)
                                ? _lastG
                                : _sorted.length
                                  ? _sorted[0].id
                                  : null;
                    }
                    save();
                    render();
                } else {
                    // Local is newer or same — upload local to cloud
                    await uploadLocalToCloud();
                }
            }
        } else if (state.nikkes.length > 0) {
            // Cloud empty but local has data — upload
            await uploadLocalToCloud();
        }
        setSyncStatus("saved", "☁ online");
    } else {
        // User signed out — only wipe local data if this is an actual sign-out
        // (transition from signed-in to signed-out). On a cold page load where
        // no user was ever present, keep localStorage intact so restored data survives.
        if (wasSignedIn) {
            state = {
                nikkes: [],
                selGear: null,
                selPrio: null,
                elementalBoss: true,
                rankSort: "efficiency",
                rankSortAsc: false,
                skillTarget: "rec",
                gearElementFilter: "",
                gearSidebarSort: "power",
                gearSidebarSortDir: "desc",
                cubeLevels: {},
                teamRaids: [],
                selTeamRaid: null,
                teamRaidView: "teams",
                teamRaidGap: null,
            };
            try {
                localStorage.removeItem("nikke_v8");
            } catch (e) {}
            render();
        }
        setSyncStatus("offline", "");
    }
}

// Defer registration until the DOM is ready so app.js (which defines render) has
// loaded. Handle the already-loaded case too, in case this ever runs after DOMContentLoaded.
if (firebaseEnabled) {
    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", () => auth.onAuthStateChanged(onAuthChanged));
    } else {
        auth.onAuthStateChanged(onAuthChanged);
    }
}

function updateAuthUI() {
    const btn = document.getElementById("auth-btn");
    const mydataBtn = document.getElementById("mydata-btn");
    if (!btn) return;
    if (currentUser) {
        const photo = currentUser.photoURL
            ? `<img class="user-avatar" src="${currentUser.photoURL}" alt="" referrerpolicy="no-referrer" onerror="this.nextSibling.textContent='☁ Sign Out'">`
            : "☁ ";
        btn.innerHTML = `${photo}Sign Out`;
        btn.classList.add("signed-in");
    } else {
        btn.innerHTML = "☁ Sign In";
        btn.classList.remove("signed-in");
    }
}

async function handleAuth() {
    if (!firebaseEnabled || !auth) return;
    if (currentUser) {
        if (
            confirm(
                "Sign out? Local data will be cleared.\nYour data is safely stored in the cloud and will reload when you sign back in.",
            )
        ) {
            await auth.signOut();
        }
    } else {
        try {
            const provider = new firebase.auth.GoogleAuthProvider();
            await auth.signInWithPopup(provider);
        } catch (e) {
            if (e.code !== "auth/popup-closed-by-user") {
                alert("Sign-in failed: " + e.message);
            }
        }
    }
}

// Returns display string for a nikke's burst(s): "All", "III", "II", or "I"
function burstDisplay(n) {
    const count = (n.burst1 ? 1 : 0) + (n.burst2 ? 1 : 0) + (n.burst3 ? 1 : 0);
    if (count >= 3) return "All";
    if (n.burst3) return "III";
    if (n.burst2) return "II";
    if (n.burst1) return "I";
    return "";
}

function save() {
    state._localUpdatedAt = Date.now();
    try {
        localStorage.setItem("nikke_v8", JSON.stringify(state));
    } catch (e) {}
    if (firebaseEnabled) saveToCloud();
}

function load() {
    try {
        const d = localStorage.getItem("nikke_v8");
        if (d) state = JSON.parse(d);
    } catch (e) {}
    migrateState();
    // Restore last selected Nikke if still valid, otherwise pick first in sorted display list
    const lastGear = localStorage.getItem("nikke_selGear");
    if (lastGear && state.nikkes.find((n) => n.id === lastGear)) {
        state.selGear = lastGear;
    } else {
        const sorted = sortNikkesBySidebar(state.nikkes);
        state.selGear = sorted.length ? sorted[0].id : null;
    }
    const lastPrio = localStorage.getItem("nikke_selPrio");
    if (lastPrio && state.nikkes.find((n) => n.id === lastPrio)) {
        state.selPrio = lastPrio;
    } else {
        const sorted = sortNikkesBySidebar(state.nikkes);
        state.selPrio = sorted.length ? sorted[0].id : null;
    }
    // Teams tab: default to latest team-raid, collapse any expanded gap
    state.selTeamRaid = state.teamRaids.length ? state.teamRaids[state.teamRaids.length - 1].id : null;
    state.teamRaidGap = null;
    // Save to localStorage only (auth listener handles cloud sync)
    try {
        localStorage.setItem("nikke_v8", JSON.stringify(state));
    } catch (e) {}
}

// Short names the catalog job briefly stored as separate Nikkes.
// Saved rosters still using those names are moved onto the full-name records.
const ROSTER_NAME_ALIASES = {
    "Little Mermaid": "Siren",
    Asuka: "Asuka Shikinami Langley",
    Mari: "Mari Makinami Illustrious",
    Misato: "Misato Katsuragi",
    "Rei (Tentative Name)": "Rei Ayanami (Tentative Name)",
    "Asuka: WILLE": "Asuka Shikinami Langley: Wille",
    Ada: "Ada Wong",
    Jill: "Jill Valentine",
    Claire: "Claire Redfield",
    Chisato: "Chisato Nishikigi",
    Takina: "Takina Inoue",
    "Queen (Makoto)": "Queen (Makoto Niijima)",
    Yukiko: "Yukiko Amagi",
};

function filledGearLineCount(nikke) {
    let count = 0;
    if (!nikke || !nikke.gear) return 0;
    for (const slot of Object.values(nikke.gear)) {
        for (const line of (slot && slot.lines) || []) {
            if (line && line.stat) count += 1;
        }
    }
    return count;
}

function prioritiesAreDefault(nikke) {
    if (!Array.isArray(nikke.priorities) || nikke.priorities.length === 0) return true;
    if (typeof dbOverloadToPriorities !== "function" || typeof samePriorities !== "function") return false;
    return (
        samePriorities(nikke.priorities, dbOverloadToPriorities(nikke)) ||
        samePriorities(nikke.priorities, dbOverloadToPriorities(treasureBaseName(nikke.name))) ||
        samePriorities(nikke.priorities, dbOverloadToPriorities(treasureCatalogName(nikke.name)))
    );
}

function mergeCrossoverRecord(survivor, dropped) {
    if (!survivor.gameId && dropped.gameId) survivor.gameId = dropped.gameId;
    for (const field of ["power", "bond", "limitBreak", "cores"]) {
        if (!survivor[field] && dropped[field]) survivor[field] = dropped[field];
    }
    for (const field of ["skill1", "skill2", "skill3"]) {
        if ((survivor[field] == null || survivor[field] === 1) && dropped[field] > 1) {
            survivor[field] = dropped[field];
        }
    }
    if (!survivor.cube && dropped.cube) survivor.cube = dropped.cube;
    if (!survivor.doll && dropped.doll) survivor.doll = dropped.doll;
    if (prioritiesAreDefault(survivor) && Array.isArray(dropped.priorities) && dropped.priorities.length) {
        survivor.priorities = dropped.priorities;
    }
    if (dropped.gear && typeof dropped.gear === "object") {
        if (!survivor.gear || typeof survivor.gear !== "object") survivor.gear = {};
        for (const [slotName, droppedSlot] of Object.entries(dropped.gear)) {
            if (!droppedSlot || typeof droppedSlot !== "object") continue;
            const survivorSlot = survivor.gear[slotName];
            if (!survivorSlot || typeof survivorSlot !== "object") {
                survivor.gear[slotName] = droppedSlot;
                continue;
            }
            if (!survivorSlot.lv && droppedSlot.lv) survivorSlot.lv = droppedSlot.lv;
            if (!survivorSlot.tier && droppedSlot.tier) survivorSlot.tier = droppedSlot.tier;
            if (!Array.isArray(survivorSlot.lines)) survivorSlot.lines = [];
            while (survivorSlot.lines.length < 3) {
                survivorSlot.lines.push({ stat: "", val: "", locked: false });
            }
            const droppedLines = Array.isArray(droppedSlot.lines) ? droppedSlot.lines : [];
            const canonicalStat = (stat) => {
                const renamed = {
                    "Elemental Damage": "Ele Dmg",
                    "Elemental Dmg": "Ele Dmg",
                    "Critical Rate": "Crit Rate",
                    "Critical Damage": "Crit Dmg",
                    "Critical Dmg": "Crit Dmg",
                    "Charge Speed": "Charge Spd",
                };
                return (stat && renamed[stat]) || stat || "";
            };
            droppedLines.forEach((droppedLine, index) => {
                if (!droppedLine || !droppedLine.stat) return;
                const droppedStat = canonicalStat(droppedLine.stat);
                const existing = survivorSlot.lines.find(
                    (line) => line && canonicalStat(line.stat) === droppedStat,
                );
                if (existing) {
                    if ((existing.val === "" || existing.val == null) && droppedLine.val !== "" && droppedLine.val != null) {
                        existing.val = droppedLine.val;
                        if (droppedLine.locked) existing.locked = true;
                    }
                    return;
                }
                if (index < survivorSlot.lines.length && (!survivorSlot.lines[index] || !survivorSlot.lines[index].stat)) {
                    survivorSlot.lines[index] = droppedLine;
                    return;
                }
                const emptyIndex = survivorSlot.lines.findIndex((line) => !line || !line.stat);
                if (emptyIndex !== -1) survivorSlot.lines[emptyIndex] = droppedLine;
            });
        }
    }
}

function resolveRemappedId(id, idRemap) {
    const seen = new Set();
    let current = id;
    while (current != null && idRemap[current] && !seen.has(current)) {
        seen.add(current);
        current = idRemap[current];
    }
    return current;
}

function stashIsDefault(name, priorities) {
    if (!Array.isArray(priorities) || priorities.length === 0) return true;
    if (typeof dbOverloadToPriorities !== "function" || typeof samePriorities !== "function") return false;
    return (
        samePriorities(priorities, dbOverloadToPriorities(treasureBaseName(name))) ||
        samePriorities(priorities, dbOverloadToPriorities(treasureCatalogName(name)))
    );
}

function treasureDollRecord(baseName) {
    return COLLECTION_DOLLS.find((doll) => doll.treasure === baseName) || null;
}

// Older catalogs reused Exia's treasure id for Centi's Metal Pendant. Imports
// already stored the real id 201601, while a manual SSR pick could save 200201.
function migrateCentiTreasureDollId() {
    (state.nikkes || []).forEach((nikke) => {
        if (!nikke || !nikke.doll) return;
        const base = typeof treasureBaseName === "function" ? treasureBaseName(nikke.name) : nikke.name;
        if (base !== "Centi") return;
        if (Number(nikke.doll.tid) !== 200201) return;
        nikke.doll.tid = 201601;
        nikke.doll.name = "Metal Pendant";
    });
}

function equipTreasureDoll(nikke, baseName) {
    const doll = treasureDollRecord(baseName);
    if (!doll) {
        nikke.treasureBuild = true;
        return;
    }
    const prevDoll = nikke.doll
        ? typeof collectionDollById === "function"
            ? collectionDollById(nikke.doll.tid, nikke)
            : COLLECTION_DOLLS.find((d) => d.id === nikke.doll.tid)
        : null;
    const prevLv = prevDoll && prevDoll.treasure != null ? nikke.doll.lv : 1;
    const lv = typeof treasurePhase === "function" ? treasurePhase(prevLv) : Math.max(1, Math.min(3, Number(prevLv) || 1));
    nikke.doll = { tid: doll.id, lv, name: doll.name };
    delete nikke.treasureBuild;
}

// Saved rosters that stored "Bay (Treasure)" become the base Nikke with the
// treasure doll equipped, so recommendations stay on the treasure record.
function migrateTreasureRosterNames() {
    const idRemap = {};
    const keptByName = new Map();
    const next = [];
    for (const nikke of state.nikkes) {
        const treasureName = isTreasureCatalogName(nikke.name);
        const baseName = treasureBaseName(nikke.name);
        if (treasureName && NIKKE_DB_MAP.has(baseName)) {
            nikke.name = baseName;
            delete nikke.unrecognized;
            equipTreasureDoll(nikke, baseName);
        }
        const existing = keptByName.get(nikke.name);
        if (!existing) {
            keptByName.set(nikke.name, nikke);
            next.push(nikke);
            continue;
        }
        const keepIncoming = filledGearLineCount(nikke) > filledGearLineCount(existing);
        const survivor = keepIncoming ? nikke : existing;
        const dropped = keepIncoming ? existing : nikke;
        const treasureEquipped = matchingTreasureDoll(survivor) || matchingTreasureDoll(dropped) || survivor.treasureBuild || dropped.treasureBuild;
        mergeCrossoverRecord(survivor, dropped);
        if (treasureEquipped) equipTreasureDoll(survivor, treasureBaseName(survivor.name));
        if (dropped.id !== survivor.id) {
            idRemap[dropped.id] = survivor.id;
            for (const [fromId, toId] of Object.entries(idRemap)) {
                if (toId === dropped.id) idRemap[fromId] = survivor.id;
            }
        }
        if (keepIncoming) {
            next[next.indexOf(existing)] = nikke;
            keptByName.set(nikke.name, nikke);
        }
    }
    state.nikkes = next;

    if (state.savedPriorities) {
        const rosterNames = new Set(state.nikkes.map((nikke) => nikke.name));
        for (const name of Object.keys(state.savedPriorities)) {
            if (!isTreasureCatalogName(name)) continue;
            const baseName = treasureBaseName(name);
            const treasureStash = state.savedPriorities[name];
            if (rosterNames.has(baseName)) {
                delete state.savedPriorities[name];
                continue;
            }
            const baseStash = state.savedPriorities[baseName];
            if (!baseStash || (stashIsDefault(baseName, baseStash) && !stashIsDefault(name, treasureStash))) {
                state.savedPriorities[baseName] = treasureStash;
                delete state.savedPriorities[name];
            } else if (
                stashIsDefault(name, treasureStash) ||
                (typeof samePriorities === "function" && samePriorities(baseStash, treasureStash))
            ) {
                delete state.savedPriorities[name];
            }
        }
    }

    state.nikkes.forEach((nikke) => {
        // An empty list is a cleared priority set, not a database default.
        if (!Array.isArray(nikke.priorities) || nikke.priorities.length === 0) return;
        if (prioritiesAreDefault(nikke) && typeof dbOverloadToPriorities === "function") {
            nikke.priorities = dbOverloadToPriorities(nikke);
        }
    });

    if (Object.keys(idRemap).length) {
        (state.teamRaids || []).forEach((raid) => {
            const sharesAcrossTeams = raid && (raid.mode === "campaign" || raid.mode === "tribe");
            const seen = new Set();
            raid.entries = (raid.entries || []).filter((entry) => {
                entry.nikkeId = resolveRemappedId(entry.nikkeId, idRemap);
                const key = sharesAcrossTeams ? `${entry.team || 0}:${entry.nikkeId}` : entry.nikkeId;
                if (seen.has(key)) return false;
                seen.add(key);
                return true;
            });
        });
        state.selGear = resolveRemappedId(state.selGear, idRemap);
        state.selPrio = resolveRemappedId(state.selPrio, idRemap);
        try {
            const lastGear = localStorage.getItem("nikke_selGear");
            const lastPrio = localStorage.getItem("nikke_selPrio");
            if (lastGear) localStorage.setItem("nikke_selGear", resolveRemappedId(lastGear, idRemap));
            if (lastPrio) localStorage.setItem("nikke_selPrio", resolveRemappedId(lastPrio, idRemap));
        } catch (e) {}
    }
}

function migrateCrossoverRosterNames() {
    const idRemap = {};
    const keptByName = new Map();
    const next = [];
    for (const nikke of state.nikkes) {
        const canonical = ROSTER_NAME_ALIASES[nikke.name];
        if (canonical) {
            nikke.name = canonical;
            delete nikke.unrecognized;
            if (
                (!Array.isArray(nikke.priorities) || nikke.priorities.length === 0) &&
                typeof dbOverloadToPriorities === "function"
            ) {
                nikke.priorities = dbOverloadToPriorities(canonical);
            }
        }
        const existing = keptByName.get(nikke.name);
        if (!existing) {
            keptByName.set(nikke.name, nikke);
            next.push(nikke);
            continue;
        }
        const keepIncoming = filledGearLineCount(nikke) > filledGearLineCount(existing);
        const survivor = keepIncoming ? nikke : existing;
        const dropped = keepIncoming ? existing : nikke;
        mergeCrossoverRecord(survivor, dropped);
        if (dropped.id !== survivor.id) {
            idRemap[dropped.id] = survivor.id;
            for (const [fromId, toId] of Object.entries(idRemap)) {
                if (toId === dropped.id) idRemap[fromId] = survivor.id;
            }
        }
        if (keepIncoming) {
            next[next.indexOf(existing)] = nikke;
            keptByName.set(nikke.name, nikke);
        }
    }
    state.nikkes = next;

    for (const [shortName, canonical] of Object.entries(ROSTER_NAME_ALIASES)) {
        if (state.savedPriorities[shortName] && !state.savedPriorities[canonical]) {
            state.savedPriorities[canonical] = state.savedPriorities[shortName];
        }
        delete state.savedPriorities[shortName];
    }

    if (Object.keys(idRemap).length) {
        (state.teamRaids || []).forEach((raid) => {
            const sharesAcrossTeams = raid && (raid.mode === "campaign" || raid.mode === "tribe");
            const seen = new Set();
            raid.entries = (raid.entries || []).filter((entry) => {
                entry.nikkeId = resolveRemappedId(entry.nikkeId, idRemap);
                const key = sharesAcrossTeams ? `${entry.team || 0}:${entry.nikkeId}` : entry.nikkeId;
                if (seen.has(key)) return false;
                seen.add(key);
                return true;
            });
        });
        state.selGear = resolveRemappedId(state.selGear, idRemap);
        state.selPrio = resolveRemappedId(state.selPrio, idRemap);
        try {
            const lastGear = localStorage.getItem("nikke_selGear");
            const lastPrio = localStorage.getItem("nikke_selPrio");
            if (lastGear) localStorage.setItem("nikke_selGear", resolveRemappedId(lastGear, idRemap));
            if (lastPrio) localStorage.setItem("nikke_selPrio", resolveRemappedId(lastPrio, idRemap));
        } catch (e) {}
    }
}

// Migrate/normalize state shape (works on both local and cloud data)
function migrateState() {
    if (!state.nikkes) state.nikkes = [];
    if (!state.cubeLevels) state.cubeLevels = {};
    if (!state.savedPriorities) state.savedPriorities = {};
    migrateCrossoverRosterNames();
    migrateTreasureRosterNames();
    state.elementalBoss = true;
    if (state.gearElementFilter === undefined) state.gearElementFilter = "";
    if (state.gearBurstFilter === undefined) state.gearBurstFilter = "";
    state.gearShowOptimal = typeof gearStatusFilterMode === "function" ? gearStatusFilterMode(state.gearShowOptimal) : "include";
    state.gearShowNoRec = typeof gearStatusFilterMode === "function" ? gearStatusFilterMode(state.gearShowNoRec) : "include";
    state.gearShowNeedsOl = typeof gearStatusFilterMode === "function" ? gearStatusFilterMode(state.gearShowNeedsOl) : "include";
    state.gearShowNeedsT9L5 = typeof gearStatusFilterMode === "function" ? gearStatusFilterMode(state.gearShowNeedsT9L5) : "include";
    state.gearShowTreasure = typeof gearStatusFilterMode === "function" ? gearStatusFilterMode(state.gearShowTreasure) : "include";
    migrateCentiTreasureDollId();
    if (typeof normalizeTreasureDollPhase === "function") {
        (state.nikkes || []).forEach((nikke) => normalizeTreasureDollPhase(nikke));
    }
    if (state.gearSidebarSort === undefined) state.gearSidebarSort = "power";
    if (state.gearSidebarSortDir === undefined) state.gearSidebarSortDir = "desc";
    if (state.overviewElementFilter === undefined) state.overviewElementFilter = "";
    if (!state.teamRaids) state.teamRaids = [];
    // Backfill roster mode/teamCount: pre-mode rosters were all 5-team Solo Raids.
    state.teamRaids.forEach((r) => {
        if (!r.mode) r.mode = "solo";
        if (!r.teamCount || r.teamCount < 1) {
            r.teamCount = r.mode === "campaign" ? 1 : r.mode === "union" ? 3 : 5;
        }
    });
    if (state.selTeamRaid === undefined) state.selTeamRaid = null;
    if (state.teamRaidView === undefined) state.teamRaidView = "teams";
    if (state.teamRaidGap === undefined) state.teamRaidGap = null;
    if (state.rankSortAsc === undefined) state.rankSortAsc = false;
    if (state.skillTarget === undefined) state.skillTarget = "rec";
    if (state.autoLoadDbPriorities === undefined) state.autoLoadDbPriorities = false;
    if (!state.priorityConflictAck || typeof state.priorityConflictAck !== "object") {
        state.priorityConflictAck = {};
    }
    // Migrate old slot names (Chest→Torso, Gloves→Arms, Boots→Legs)
    const SLOT_RENAMES = { Chest: "Torso", Gloves: "Arms", Boots: "Legs" };
    state.nikkes.forEach((n) => {
        if (n.gear) {
            for (const [oldName, newName] of Object.entries(SLOT_RENAMES)) {
                if (n.gear[oldName] && !n.gear[newName]) {
                    n.gear[newName] = n.gear[oldName];
                    delete n.gear[oldName];
                }
            }
        }
    });

    state.nikkes.forEach((n) => {
        if (!n.id) n.id = "n" + Date.now() + Math.floor(Math.random() * 1000000);
        n.id = String(n.id).replace(".", "");
        if (!n.name) n.name = "Unknown";
        if (!n.element) {
            const dbEntry = NIKKE_DATABASE.find((e) => e.name === n.name);
            n.element = dbEntry ? dbEntry.element : "";
        }
        if (n.burst1 === undefined) {
            const dbEntry = NIKKE_DATABASE.find((e) => e.name === n.name);
            n.burst1 = dbEntry ? dbEntry.burst1 || false : false;
            n.burst2 = dbEntry ? dbEntry.burst2 || false : false;
            n.burst3 = dbEntry ? dbEntry.burst3 || false : true;
        }
        if (!n.priorities) n.priorities = dbOverloadToPriorities(n);
        if (!Array.isArray(n.priorities)) n.priorities = [];
        n.priorities.forEach((p) => {
            if (!p.targetTier) p.targetTier = 11;
            if (!p.count) p.count = 1;
        });
        if (!n.gear || typeof n.gear !== 'object') n.gear = {};
        SLOTS.forEach((s) => {
            if (!n.gear[s])
                n.gear[s] = {
                    lv: 0,
                    tier: 0,
                    lines: [
                        { stat: "", val: "", locked: false },
                        { stat: "", val: "", locked: false },
                        { stat: "", val: "", locked: false },
                    ],
                };
            n.gear[s].lines.forEach((l) => {
                if (l.locked === undefined) l.locked = false;
            });
        });
    });

    // Migrate legacy stat names to the current short canonical forms so old
    // cloud/backup data keeps matching after the stat-name rename.
    // (Elemental Dmg → Ele Dmg, Critical Rate → Crit Rate, Critical Dmg →
    //  Crit Dmg, Charge Speed → Charge Spd; long "Damage" variants included.)
    const STAT_NAME_RENAME = {
        "Elemental Damage": "Ele Dmg",
        "Elemental Dmg": "Ele Dmg",
        "Critical Rate": "Crit Rate",
        "Critical Damage": "Crit Dmg",
        "Critical Dmg": "Crit Dmg",
        "Charge Speed": "Charge Spd",
    };
    const renameStat = (s) => (s && STAT_NAME_RENAME[s]) || s;
    state.nikkes.forEach((n) => {
        if (n.gear) {
            SLOTS.forEach((s) => {
                if (n.gear[s] && Array.isArray(n.gear[s].lines)) {
                    n.gear[s].lines.forEach((l) => {
                        if (l.stat) l.stat = renameStat(l.stat);
                    });
                }
            });
        }
        if (Array.isArray(n.priorities)) {
            n.priorities.forEach((p) => {
                if (p.line) p.line = renameStat(p.line);
            });
        }
    });
    // Migrate custom weight keys too, if the user customised any.
    if (state.customWeights) {
        const renameKeys = (obj) => {
            if (!obj || typeof obj !== "object") return;
            for (const [oldK, newK] of Object.entries(STAT_NAME_RENAME)) {
                if (obj[oldK] !== undefined && obj[newK] === undefined) {
                    obj[newK] = obj[oldK];
                    delete obj[oldK];
                }
            }
        };
        renameKeys(state.customWeights.base);
        if (state.customWeights.weapon) {
            Object.values(state.customWeights.weapon).forEach(renameKeys);
        }
    }

    state.nikkes.forEach((n) => {
        // Leave unrecognized (not-in-database) Nikkes' weapon genuinely unknown
        // rather than backfilling a guessed "AR" default.
        if (!n.weapon && !n.unrecognized) {
            n.weapon = (nikkeDbEntry(n) && nikkeDbEntry(n).weapon) || "AR";
        }
    });

    if (state.autoLoadDbPriorities) applyDbPrioritiesToRoster({ preserveCustom: true });
}

// ── Backup / Restore ─────────────────────────────────────────
function exportData() {
    const json = JSON.stringify(state, null, 2);
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `nikke_gear_backup_${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
}

function isScraperEquipFile(imported) {
    if (!imported || typeof imported !== "object" || Array.isArray(imported) || Array.isArray(imported.nikkes)) {
        return false;
    }
    const entries = Object.values(imported);
    if (!entries.length) return false;
    return entries.every(
        (entry) =>
            entry &&
            typeof entry === "object" &&
            !Array.isArray(entry) &&
            typeof entry.name === "string" &&
            entry.name.length > 0,
    );
}

function importData(event) {
    const file = event.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function (e) {
        try {
            const imported = JSON.parse(e.target.result);
            if (isScraperEquipFile(imported)) {
                _applyScraperImport(imported);
                return;
            }
            if (!imported.nikkes || !Array.isArray(imported.nikkes)) {
                alert("Invalid backup file — missing nikkes array.");
                return;
            }
            if (
                !confirm(
                    `This will replace your current data (${state.nikkes.length} Nikke${state.nikkes.length !== 1 ? "s" : ""}) with the backup data (${imported.nikkes.length} Nikke${imported.nikkes.length !== 1 ? "s" : ""}). Continue?`,
                )
            )
                return;
            state = imported;
            migrateState();
            const _sortedAfterImport = sortNikkesBySidebar(state.nikkes);
            state.selGear = _sortedAfterImport.length ? _sortedAfterImport[0].id : null;
            save();
            render();
        } catch (err) {
            alert("Failed to parse file: " + err.message);
        }
    };
    reader.readAsText(file);
    event.target.value = ""; // reset so same file can be re-restored
}

function priorityListSignature(list) {
    return JSON.stringify(Array.isArray(list) ? list : []);
}

function dbPrioritySignature(nikke) {
    if (typeof dbOverloadToPriorities !== "function") return "[]";
    return priorityListSignature(dbOverloadToPriorities(nikke));
}

function prioritiesMatchDatabase(nikke) {
    if (!nikke || typeof dbOverloadToPriorities !== "function") return true;
    const saved = Array.isArray(nikke.priorities) ? nikke.priorities : [];
    const db = dbOverloadToPriorities(nikke);
    if (typeof samePriorities === "function") return samePriorities(saved, db);
    return priorityListSignature(saved) === priorityListSignature(db);
}

function nikkePriorityConflict(nikke) {
    if (!nikke || nikke.unrecognized) return null;
    if (typeof dbOverloadToPriorities !== "function") return null;
    if (prioritiesMatchDatabase(nikke)) return null;
    const saved = Array.isArray(nikke.priorities) ? nikke.priorities : [];
    const db = dbOverloadToPriorities(nikke);
    if (!saved.length && !db.length) return null;
    const ack = state.priorityConflictAck && state.priorityConflictAck[nikke.id];
    if (ack && ack === dbPrioritySignature(nikke)) return null;
    return {
        id: nikke.id,
        name: nikke.name,
        kind: saved.length ? "custom" : "empty",
        saved,
        db,
    };
}

function listPriorityConflicts() {
    return (state.nikkes || []).map(nikkePriorityConflict).filter(Boolean);
}

function clearPriorityConflictAck(nid) {
    if (state.priorityConflictAck && nid) delete state.priorityConflictAck[nid];
}

function applyDbPrioritiesToRoster(options) {
    if (typeof dbOverloadToPriorities !== "function") return 0;
    const preserveCustom = !!(options && options.preserveCustom);
    let count = 0;
    for (const n of state.nikkes || []) {
        const saved = Array.isArray(n.priorities) ? n.priorities : [];
        if (preserveCustom && saved.length && !prioritiesMatchDatabase(n)) {
            continue;
        }
        n.priorities = dbOverloadToPriorities(n);
        clearPriorityConflictAck(n.id);
        count++;
    }
    return count;
}

function loadDbPriorities(nid) {
    const n = state.nikkes.find((x) => x.id === nid);
    if (!n) return;
    n.priorities = dbOverloadToPriorities(n);
    clearPriorityConflictAck(nid);
    save();
    renderGear();
    renderOverview();
    if (typeof renderPriorityConflictUI === "function") renderPriorityConflictUI();
}

function selectedPriorityConflictIds() {
    return Array.from(document.querySelectorAll(".priority-conflict-check:checked")).map((el) => el.value);
}

function loadPriorityConflicts(ids) {
    const targetIds = Array.isArray(ids) ? ids : listPriorityConflicts().map((c) => c.id);
    if (!targetIds.length) return 0;
    const wanted = new Set(targetIds);
    let count = 0;
    for (const n of state.nikkes || []) {
        if (!wanted.has(n.id)) continue;
        n.priorities = dbOverloadToPriorities(n);
        clearPriorityConflictAck(n.id);
        count++;
    }
    save();
    render();
    return count;
}

function keepPriorityConflicts(ids) {
    const targetIds = Array.isArray(ids) ? ids : listPriorityConflicts().map((c) => c.id);
    if (!targetIds.length) return;
    const wanted = new Set(targetIds);
    if (!state.priorityConflictAck) state.priorityConflictAck = {};
    for (const n of state.nikkes || []) {
        if (!wanted.has(n.id)) continue;
        state.priorityConflictAck[n.id] = dbPrioritySignature(n);
    }
    save();
    render();
}

function reviewPriorityConflict(nid) {
    if (typeof dismissMyData === "function") dismissMyData();
    if (typeof switchTab === "function") switchTab("gear");
    state.selGear = nid;
    try {
        localStorage.setItem("nikke_selGear", nid);
    } catch (e) {}
    if (typeof switchGearSubTab === "function") switchGearSubTab("priorities");
    renderGear();
    const n = state.nikkes.find((x) => x.id === nid);
    if (n && typeof renderGearMain === "function") renderGearMain(n);
    if (typeof switchGearSubTab === "function") switchGearSubTab("priorities");
}

function openPriorityConflictReview() {
    if (typeof showMyData === "function") showMyData();
}

function loadAllDbPriorities() {
    if (
        !confirm(
            "This will overwrite saved overload priorities for every Nikke with the current database build. Treasure dolls use the treasure record. Continue?",
        )
    )
        return;
    const count = applyDbPrioritiesToRoster();
    save();
    render();
    alert(`Loaded priorities for ${count} Nikke(s) from the database.`);
}

function setAutoLoadDbPriorities(enabled) {
    state.autoLoadDbPriorities = !!enabled;
    save();
    render();
}
