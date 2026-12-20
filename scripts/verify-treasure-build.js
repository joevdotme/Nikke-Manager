#!/usr/bin/env node
/**
 * Treasure build selection and roster migration.
 *
 *   node scripts/verify-treasure-build.js
 */
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.join(__dirname, "..");
const ctx = {
    console,
    window: { addEventListener() {}, NIKKE_FEATURES: {} },
    document: { getElementById() { return null; }, body: { appendChild() {}, removeChild() {} } },
    localStorage: {
        store: {},
        getItem(key) { return this.store[key] ?? null; },
        setItem(key, value) { this.store[key] = String(value); },
        removeItem(key) { delete this.store[key]; },
    },
    render() {},
    renderGear() {},
    renderOverview() {},
};
vm.createContext(ctx);

function load(rel, names) {
    const src = fs.readFileSync(path.join(root, rel), "utf8");
    const exports = names.map((name) => `this.${name} = ${name};`).join("\n");
    vm.runInContext(src + "\n" + exports, ctx, { filename: rel });
}

load("knowledge/nikke-database.js", [
    "NIKKE_DB_MAP",
    "COLLECTION_DOLLS",
    "nikkeBuildEntry",
    "nikkeUsesTreasureBuild",
    "treasureBaseName",
]);
load("js/state.js", []);
load("js/helpers.js", ["treasurePhase", "normalizeTreasureDollPhase"]);
load("js/scraper-import.js", ["dbOverloadToPriorities", "mergeScraperData", "resolveNikkeName"]);
load("js/firebase.js", [
    "migrateState",
    "applyDbPrioritiesToRoster",
    "setAutoLoadDbPriorities",
    "adoptCloudData",
    "nikkePriorityConflict",
    "listPriorityConflicts",
    "loadPriorityConflicts",
    "keepPriorityConflicts",
]);
load("js/render-nikkes.js", ["updateNikkeDoll"]);
ctx.renderGearMain = function () {};
ctx.renderGear = function () {};

let passed = 0;
const failures = [];
function check(name, fn) {
    try {
        fn();
        passed++;
    } catch (err) {
        failures.push(`${name}: ${err.message}`);
    }
}
function eq(actual, expected, label) {
    const a = JSON.stringify(actual);
    const e = JSON.stringify(expected);
    if (a !== e) throw new Error(`${label}: expected ${e}, got ${a}`);
}

const bayDoll = ctx.COLLECTION_DOLLS.find((doll) => doll.treasure === "Bay");

check("Bay without the treasure doll uses the base build", () => {
    const bay = { name: "Bay", doll: null };
    eq(ctx.nikkeUsesTreasureBuild(bay), false, "treasure flag");
    eq(ctx.nikkeBuildEntry(bay).build.bossing, "S", "bossing");
    eq(ctx.nikkeBuildEntry(bay).build.overload.priority, "Low", "overload");
});

check("Bay with the treasure doll uses the treasure build", () => {
    const bay = { name: "Bay", doll: { tid: bayDoll.id, lv: 0 } };
    eq(ctx.nikkeUsesTreasureBuild(bay), true, "treasure flag");
    eq(ctx.nikkeBuildEntry(bay).name, "Bay (Treasure)", "record");
    eq(ctx.nikkeBuildEntry(bay).build.bossing, "SS", "bossing");
    eq(ctx.nikkeBuildEntry(bay).build.skill.priority, "Medium", "skill priority");
});

check("a saved Bay (Treasure) name resolves to the treasure build", () => {
    eq(ctx.resolveNikkeName("Bay (Treasure)"), "Bay", "resolved name");
    eq(ctx.nikkeBuildEntry("Bay (Treasure)").build.bossing, "SS", "bossing");
});

check("migration renames Bay (Treasure), equips the doll, and keeps treasure priorities", () => {
    ctx.seed = {
        nikkes: [{
            id: "bay1",
            name: "Bay (Treasure)",
            priorities: ctx.dbOverloadToPriorities("Bay (Treasure)"),
            gear: {},
        }],
        savedPriorities: {},
        teamRaids: [],
    };
    vm.runInContext("state = seed; migrateState();", ctx);
    const bay = vm.runInContext("state.nikkes[0]", ctx);
    eq(bay.name, "Bay", "name");
    eq(bay.doll && bay.doll.tid, bayDoll.id, "doll");
    eq(bay.doll && bay.doll.lv, 1, "treasure phase");
    eq(ctx.nikkeBuildEntry(bay).build.bossing, "SS", "bossing");
    eq(bay.priorities, ctx.dbOverloadToPriorities(bay), "priorities");
});

check("migration merges Bay and Bay (Treasure) into one roster Nikke", () => {
    ctx.seed = {
        nikkes: [
            { id: "base", name: "Bay", gear: { Helmet: { lines: [{ stat: "ATK", val: "10", locked: false }] } } },
            { id: "tre", name: "Bay (Treasure)", gear: {} },
        ],
        savedPriorities: { "Bay (Treasure)": [{ line: "ATK", tier: "Ideal", count: 1, targetTier: 10 }] },
        teamRaids: [{ id: "r1", mode: "solo", entries: [{ nikkeId: "tre" }] }],
    };
    vm.runInContext("state = seed; migrateState();", ctx);
    const nikkes = vm.runInContext("state.nikkes", ctx);
    eq(nikkes.length, 1, "roster size");
    eq(nikkes[0].name, "Bay", "name");
    eq(nikkes[0].doll && nikkes[0].doll.tid, bayDoll.id, "doll");
    eq(vm.runInContext("state.teamRaids[0].entries[0].nikkeId", ctx), nikkes[0].id, "team id");
});

check("a base Helm that already has the treasure doll refreshes default priorities", () => {
    const helmDoll = ctx.COLLECTION_DOLLS.find((doll) => doll.treasure === "Helm");
    ctx.seed = {
        nikkes: [{
            id: "helm1",
            name: "Helm",
            doll: { tid: helmDoll.id, lv: 0, name: helmDoll.name },
            priorities: ctx.dbOverloadToPriorities("Helm"),
            gear: {},
        }],
        savedPriorities: {},
        teamRaids: [],
    };
    vm.runInContext("state = seed; migrateState();", ctx);
    const helm = vm.runInContext("state.nikkes[0]", ctx);
    eq(helm.priorities, ctx.dbOverloadToPriorities(helm), "priorities");
    if (JSON.stringify(helm.priorities) === JSON.stringify(ctx.dbOverloadToPriorities("Helm"))) {
        throw new Error("priorities stayed on the base Helm build");
    }
});

check("a leftover treasure stash does not block a doll priority refresh", () => {
    const bay = {
        id: "bay1",
        name: "Bay",
        priorities: ctx.dbOverloadToPriorities("Bay"),
        gear: {},
    };
    const out = ctx.mergeScraperData(
        { nikkes: [bay], savedPriorities: { Bay: ctx.dbOverloadToPriorities("Bay") }, cubeLevels: {} },
        { 550: { name: "Bay", doll: { tid: bayDoll.id, lv: 0 } } },
    );
    eq(out.nikkes[0].priorities, ctx.dbOverloadToPriorities(out.nikkes[0]), "priorities");
    eq(ctx.nikkeBuildEntry(out.nikkes[0]).build.overload.priority, "Medium", "overload");
    eq(out.nikkes[0].doll && out.nikkes[0].doll.lv, 1, "imported unset treasure phase");
});

check("migration keeps a custom treasure stash when the base stash is only a default", () => {
    const custom = [{ line: "ATK", tier: "Ideal", count: 2, targetTier: 11 }];
    ctx.seed = {
        nikkes: [],
        savedPriorities: {
            Bay: ctx.dbOverloadToPriorities("Bay"),
            "Bay (Treasure)": custom,
        },
        teamRaids: [],
    };
    vm.runInContext("state = seed; migrateState();", ctx);
    eq(vm.runInContext("state.savedPriorities.Bay", ctx), custom, "stash");
    eq(vm.runInContext("state.savedPriorities['Bay (Treasure)']", ctx), undefined, "treasure key removed");
});

check("migration preserves both custom base and treasure stashes and import restores the matching one", () => {
    const baseCustom = [{ line: "DEF", tier: "Ideal", count: 1, targetTier: 10 }];
    const treasureCustom = [{ line: "ATK", tier: "Ideal", count: 4, targetTier: 10 }];
    ctx.seed = {
        nikkes: [],
        savedPriorities: { Bay: baseCustom, "Bay (Treasure)": treasureCustom },
        teamRaids: [],
    };
    vm.runInContext("state = seed; migrateState();", ctx);
    const saved = vm.runInContext("state.savedPriorities", ctx);
    eq(saved["Bay"], baseCustom, "base stash kept");
    eq(saved["Bay (Treasure)"], treasureCustom, "treasure stash kept");

    const withDoll = ctx.mergeScraperData(
        { nikkes: [], savedPriorities: saved, cubeLevels: {} },
        { 550: { name: "Bay", doll: { tid: bayDoll.id, lv: 0 } } },
    );
    eq(withDoll.nikkes[0].priorities, treasureCustom, "treasure stash restored when doll equipped");

    const withoutDoll = ctx.mergeScraperData(
        { nikkes: [], savedPriorities: saved, cubeLevels: {} },
        { 550: { name: "Bay", doll: null } },
    );
    eq(withoutDoll.nikkes[0].priorities, baseCustom, "base stash restored without doll");
});

check("cleared priorities stay empty after reload and import", () => {
    ctx.seed = {
        nikkes: [{ id: "bay1", name: "Bay", priorities: [], gear: {} }],
        savedPriorities: {},
        teamRaids: [],
    };
    vm.runInContext("state = seed; migrateState();", ctx);
    eq(vm.runInContext("state.nikkes[0].priorities", ctx), [], "reload");

    const out = ctx.mergeScraperData(
        { nikkes: [{ id: "bay1", name: "Bay", priorities: [], gear: {} }], savedPriorities: {}, cubeLevels: {} },
        { 550: { name: "Bay", doll: { tid: bayDoll.id, lv: 0 } } },
    );
    eq(out.nikkes[0].priorities, [], "import");
});

check("loading database priorities gives Privaty the treasure overload list", () => {
    const privatyDoll = ctx.COLLECTION_DOLLS.find((doll) => doll.treasure === "Privaty");
    ctx.seed = {
        nikkes: [{
            id: "privaty1",
            name: "Privaty",
            doll: { tid: privatyDoll.id, lv: 0, name: privatyDoll.name },
            priorities: [],
            gear: {},
        }],
        savedPriorities: {},
        teamRaids: [],
        autoLoadDbPriorities: false,
    };
    vm.runInContext("state = seed; migrateState();", ctx);
    eq(vm.runInContext("state.nikkes[0].priorities", ctx), [], "empty list stays until a database load");
    vm.runInContext("applyDbPrioritiesToRoster();", ctx);
    const privaty = vm.runInContext("state.nikkes[0]", ctx);
    eq(privaty.priorities, ctx.dbOverloadToPriorities(privaty), "loaded treasure priorities");
    if (!privaty.priorities.length) throw new Error("Privaty treasure priorities stayed empty");
});

check("auto-load replaces stale Privaty priorities on reload", () => {
    const privatyDoll = ctx.COLLECTION_DOLLS.find((doll) => doll.treasure === "Privaty");
    ctx.seed = {
        nikkes: [{
            id: "privaty1",
            name: "Privaty",
            doll: { tid: privatyDoll.id, lv: 0, name: privatyDoll.name },
            priorities: [],
            gear: {},
        }],
        savedPriorities: {},
        teamRaids: [],
        autoLoadDbPriorities: true,
    };
    vm.runInContext("state = seed; migrateState();", ctx);
    const privaty = vm.runInContext("state.nikkes[0]", ctx);
    eq(privaty.priorities, ctx.dbOverloadToPriorities(privaty), "auto-loaded treasure priorities");
    if (!privaty.priorities.some((p) => p.line === "Ele Dmg" && p.tier === "Ideal")) {
        throw new Error("auto-load did not apply Privaty treasure Ideal lines");
    }
});

check("enabling auto-load does not rewrite saved priorities immediately", () => {
    const privatyDoll = ctx.COLLECTION_DOLLS.find((doll) => doll.treasure === "Privaty");
    const custom = [{ line: "Hit Rate", tier: "Ideal", count: 1, targetTier: 10 }];
    ctx.seed = {
        nikkes: [{
            id: "privaty1",
            name: "Privaty",
            doll: { tid: privatyDoll.id, lv: 0, name: privatyDoll.name },
            priorities: custom,
            gear: {},
        }],
        savedPriorities: {},
        teamRaids: [],
        autoLoadDbPriorities: false,
    };
    vm.runInContext("state = seed; migrateState();", ctx);
    vm.runInContext("setAutoLoadDbPriorities(true);", ctx);
    eq(vm.runInContext("state.autoLoadDbPriorities", ctx), true, "setting stored");
    eq(vm.runInContext("state.nikkes[0].priorities", ctx), custom, "custom list kept until reload");
});

check("auto-load keeps custom priorities when a doll change leaves the treasure build unchanged", () => {
    const privatyDoll = ctx.COLLECTION_DOLLS.find((doll) => doll.treasure === "Privaty");
    const custom = [{ line: "Hit Rate", tier: "Ideal", count: 1, targetTier: 10 }];
    ctx.seed = {
        nikkes: [{
            id: "privaty1",
            name: "Privaty",
            doll: { tid: privatyDoll.id, lv: 0, name: privatyDoll.name },
            priorities: custom,
            gear: {},
        }],
        savedPriorities: {},
        teamRaids: [],
        autoLoadDbPriorities: true,
    };
    vm.runInContext("state = seed;", ctx);
    ctx.updateNikkeDoll("privaty1", String(privatyDoll.id));
    eq(vm.runInContext("state.nikkes[0].priorities", ctx), custom, "custom list kept");
});

check("auto-load keeps custom Rouge priorities when switching from R to SR doll", () => {
    const rDoll = ctx.COLLECTION_DOLLS.find((doll) => doll.rarity === "R" && doll.weapon === "SG" && !doll.treasure);
    const srDoll = ctx.COLLECTION_DOLLS.find((doll) => doll.rarity === "SR" && doll.weapon === "SG" && !doll.treasure);
    const custom = [{ line: "Hit Rate", tier: "Ideal", count: 1, targetTier: 10 }];
    ctx.seed = {
        nikkes: [{
            id: "rouge1",
            name: "Rouge",
            doll: { tid: rDoll.id, lv: 0, name: rDoll.name },
            priorities: custom,
            gear: {},
        }],
        savedPriorities: {},
        teamRaids: [],
        autoLoadDbPriorities: true,
    };
    vm.runInContext("state = seed;", ctx);
    ctx.updateNikkeDoll("rouge1", String(srDoll.id));
    eq(vm.runInContext("state.nikkes[0].priorities", ctx), custom, "custom list kept");
    eq(vm.runInContext("state.nikkes[0].doll.tid", ctx), srDoll.id, "SR doll equipped");
});

check("auto-load keeps custom priorities and flags them when the treasure doll is equipped", () => {
    const privatyDoll = ctx.COLLECTION_DOLLS.find((doll) => doll.treasure === "Privaty");
    const custom = [{ line: "Hit Rate", tier: "Ideal", count: 1, targetTier: 10 }];
    ctx.seed = {
        nikkes: [{
            id: "privaty1",
            name: "Privaty",
            doll: null,
            priorities: custom,
            gear: {},
        }],
        savedPriorities: {},
        teamRaids: [],
        autoLoadDbPriorities: true,
        priorityConflictAck: {},
    };
    vm.runInContext("state = seed;", ctx);
    ctx.updateNikkeDoll("privaty1", String(privatyDoll.id));
    eq(vm.runInContext("state.nikkes[0].priorities", ctx), custom, "custom list kept");
    const conflict = vm.runInContext("nikkePriorityConflict(state.nikkes[0])", ctx);
    if (!conflict) throw new Error("treasure doll change did not flag the custom Privaty list");
});

check("auto-load fills empty priorities when the treasure doll is equipped", () => {
    const privatyDoll = ctx.COLLECTION_DOLLS.find((doll) => doll.treasure === "Privaty");
    ctx.seed = {
        nikkes: [{
            id: "privaty1",
            name: "Privaty",
            doll: null,
            priorities: [],
            gear: {},
        }],
        savedPriorities: {},
        teamRaids: [],
        autoLoadDbPriorities: true,
        priorityConflictAck: {},
    };
    vm.runInContext("state = seed;", ctx);
    ctx.updateNikkeDoll("privaty1", String(privatyDoll.id));
    const nikke = vm.runInContext("state.nikkes[0]", ctx);
    eq(nikke.priorities, ctx.dbOverloadToPriorities(nikke), "treasure list applied");
    if (!nikke.priorities.some((p) => p.line === "Ele Dmg" && p.tier === "Ideal")) {
        throw new Error("treasure doll change did not apply Privaty treasure Ideal lines");
    }
});

check("cloud restore without autoLoadDbPriorities keeps restored priorities", () => {
    const privatyDoll = ctx.COLLECTION_DOLLS.find((doll) => doll.treasure === "Privaty");
    const restored = [{ line: "Hit Rate", tier: "Ideal", count: 1, targetTier: 10 }];
    ctx.seed = {
        nikkes: [{
            id: "local1",
            name: "Privaty",
            doll: { tid: privatyDoll.id, lv: 0, name: privatyDoll.name },
            priorities: [],
            gear: {},
        }],
        savedPriorities: {},
        teamRaids: [],
        autoLoadDbPriorities: true,
    };
    ctx.cloud = {
        nikkes: [{
            id: "cloud1",
            name: "Privaty",
            doll: { tid: privatyDoll.id, lv: 0, name: privatyDoll.name },
            priorities: restored,
            gear: {},
        }],
        savedPriorities: {},
        teamRaids: [],
    };
    vm.runInContext("state = seed; adoptCloudData(cloud);", ctx);
    eq(vm.runInContext("state.autoLoadDbPriorities", ctx), false, "missing cloud flag defaults off");
    eq(vm.runInContext("state.nikkes[0].id", ctx), "cloud1", "cloud roster adopted");
    eq(vm.runInContext("state.nikkes[0].priorities", ctx), restored, "restored priorities kept");
});

check("auto-load keeps custom Privaty priorities and flags the conflict", () => {
    const privatyDoll = ctx.COLLECTION_DOLLS.find((doll) => doll.treasure === "Privaty");
    const custom = [{ line: "Hit Rate", tier: "Ideal", count: 1, targetTier: 10 }];
    ctx.seed = {
        nikkes: [
            {
                id: "privaty1",
                name: "Privaty",
                doll: { tid: privatyDoll.id, lv: 0, name: privatyDoll.name },
                priorities: custom,
                gear: {},
            },
            {
                id: "rouge1",
                name: "Rouge",
                priorities: [],
                gear: {},
            },
        ],
        savedPriorities: {},
        teamRaids: [],
        autoLoadDbPriorities: true,
        priorityConflictAck: {},
    };
    vm.runInContext("state = seed; migrateState();", ctx);
    eq(vm.runInContext("state.nikkes[0].priorities", ctx), custom, "custom Privaty list kept");
    const rouge = vm.runInContext("state.nikkes[1]", ctx);
    eq(rouge.priorities, ctx.dbOverloadToPriorities(rouge), "empty Rouge list filled");
    const conflicts = vm.runInContext("listPriorityConflicts()", ctx);
    eq(conflicts.map((c) => c.id), ["privaty1"], "only Privaty flagged");
    eq(conflicts[0].kind, "custom", "custom conflict");
});

check("reloading one conflict leaves the other custom list in place", () => {
    const privatyDoll = ctx.COLLECTION_DOLLS.find((doll) => doll.treasure === "Privaty");
    const custom = [{ line: "Hit Rate", tier: "Ideal", count: 1, targetTier: 10 }];
    ctx.seed = {
        nikkes: [
            {
                id: "privaty1",
                name: "Privaty",
                doll: { tid: privatyDoll.id, lv: 0, name: privatyDoll.name },
                priorities: custom,
                gear: {},
            },
            {
                id: "rouge1",
                name: "Rouge",
                priorities: custom,
                gear: {},
            },
        ],
        savedPriorities: {},
        teamRaids: [],
        autoLoadDbPriorities: false,
        priorityConflictAck: {},
    };
    vm.runInContext("state = seed; migrateState(); loadPriorityConflicts(['privaty1']);", ctx);
    const privaty = vm.runInContext("state.nikkes[0]", ctx);
    eq(privaty.priorities, ctx.dbOverloadToPriorities(privaty), "Privaty reloaded");
    eq(vm.runInContext("state.nikkes[1].priorities", ctx), custom, "Rouge custom kept");
    eq(vm.runInContext("listPriorityConflicts().map((c) => c.id)", ctx), ["rouge1"], "Rouge still flagged");
});

check("an empty checked conflict list does not reload every conflict", () => {
    const custom = [{ line: "Hit Rate", tier: "Ideal", count: 1, targetTier: 10 }];
    ctx.seed = {
        nikkes: [
            { id: "privaty1", name: "Privaty", priorities: custom, gear: {} },
            { id: "rouge1", name: "Rouge", priorities: custom, gear: {} },
        ],
        savedPriorities: {},
        teamRaids: [],
        autoLoadDbPriorities: false,
        priorityConflictAck: {},
    };
    vm.runInContext("state = seed; migrateState(); loadPriorityConflicts([]); keepPriorityConflicts([]);", ctx);
    eq(vm.runInContext("state.nikkes[0].priorities", ctx), custom, "Privaty custom kept");
    eq(vm.runInContext("state.nikkes[1].priorities", ctx), custom, "Rouge custom kept");
    eq(vm.runInContext("listPriorityConflicts().map((c) => c.id)", ctx), ["privaty1", "rouge1"], "both still flagged");
});

check("keeping a custom conflict hides the flag until the database build changes", () => {
    const privatyDoll = ctx.COLLECTION_DOLLS.find((doll) => doll.treasure === "Privaty");
    const custom = [{ line: "Hit Rate", tier: "Ideal", count: 1, targetTier: 10 }];
    ctx.seed = {
        nikkes: [{
            id: "privaty1",
            name: "Privaty",
            doll: { tid: privatyDoll.id, lv: 0, name: privatyDoll.name },
            priorities: custom,
            gear: {},
        }],
        savedPriorities: {},
        teamRaids: [],
        autoLoadDbPriorities: false,
        priorityConflictAck: {},
    };
    vm.runInContext("state = seed; migrateState(); keepPriorityConflicts(['privaty1']);", ctx);
    eq(vm.runInContext("listPriorityConflicts()", ctx), [], "kept custom is no longer flagged");
    vm.runInContext("state.nikkes[0].doll = null;", ctx);
    const conflicts = vm.runInContext("listPriorityConflicts()", ctx);
    if (!conflicts.length) throw new Error("unequipping the treasure doll should flag the custom list again");
});

check("scraper import of Bay with the treasure doll loads treasure priorities", () => {
    const out = ctx.mergeScraperData(
        { nikkes: [], savedPriorities: {}, cubeLevels: {} },
        { 550: { name: "Bay", doll: { tid: bayDoll.id, lv: 0 } } },
    );
    eq(out.nikkes[0].name, "Bay", "name");
    eq(ctx.nikkeBuildEntry(out.nikkes[0]).build.overload.priority, "Medium", "overload");
    eq(out.nikkes[0].priorities, ctx.dbOverloadToPriorities(out.nikkes[0]), "priorities");
});

if (failures.length) {
    console.error(failures.join("\n"));
    console.error(`${passed} passed, ${failures.length} failed`);
    process.exit(1);
}
console.log(`${passed} passed, 0 failed`);
