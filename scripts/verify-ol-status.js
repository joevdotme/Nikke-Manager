#!/usr/bin/env node
/**
 * Overload square status: readiness, Ideal, Passable, unfinished, and no recs.
 *
 *   node scripts/verify-ol-status.js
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
};
vm.createContext(ctx);

function load(rel, names) {
    const src = fs.readFileSync(path.join(root, rel), "utf8");
    const exports = names.map((name) => `this.${name} = ${name};`).join("\n");
    vm.runInContext(src + "\n" + exports, ctx, { filename: rel });
}

load("knowledge/nikke-database.js", [
    "SLOTS",
    "NIKKE_DB_MAP",
    "COLLECTION_DOLLS",
    "HARMONY_CUBES",
    "nikkeDbEntry",
    "nikkeBuildEntry",
    "nikkeUsesTreasureBuild",
    "treasureBaseName",
    "treasureCatalogName",
]);
load("knowledge/overload-math.js", ["normStat", "getVerdict"]);
load("js/state.js", ["state"]);
load("js/helpers.js", [
    "dotStatus",
    "gearDotsHtml",
    "gearStatusLegendHtml",
    "gearLegendCardHtml",
    "nikkeHasOlRecs",
    "nikkeNeedsOl",
    "nikkeNeedsT9L5",
    "nikkeHasTreasure",
    "collectionDollById",
    "nikkePassesStatusFilters",
    "gearStatusFilterMode",
    "nextGearStatusFilterMode",
    "nikkeFullyOptimal",
    "olLineCounts",
    "olStatName",
    "pieceReadyForOl",
    "olBuildLevel",
    "dollMeetsOverviewRule",
    "treasurePhase",
    "treasureStarsHtml",
    "normalizeTreasureDollPhase",
]);
ctx.nikkeIcon = () => "";
ctx.save = function () {};
load("js/render-overview.js", ["buildEquipmentView", "buildDollsView"]);
load("js/render-nikkes.js", ["bondMaxFor", "updateNikkeDoll", "fieldPopoverDollLv"]);
ctx.renderGear = function () {};
ctx.renderGearMain = function () {};
ctx.syncFieldPopover = function () {};
ctx.renderOverview = function () {};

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

function blankSlot(tier, lv) {
    return {
        tier: tier ?? 0,
        lv: lv ?? 0,
        lines: [
            { stat: "", val: "", locked: false },
            { stat: "", val: "", locked: false },
            { stat: "", val: "", locked: false },
        ],
    };
}

function mk(name, priorities) {
    const gear = {};
    ctx.SLOTS.forEach((s) => {
        gear[s] = blankSlot();
    });
    return {
        id: name,
        name,
        gear,
        priorities: priorities || [],
        skill1: 1,
        skill2: 1,
        skill3: 1,
        bond: 0,
        limitBreak: 0,
        cube: null,
        doll: null,
    };
}

function fillLines(nikke, stats) {
    const slots = ctx.SLOTS;
    stats.forEach((stat, i) => {
        const slot = nikke.gear[slots[Math.floor(i / 3)]];
        slot.tier = 10;
        slot.lv = 0;
        slot.lines[i % 3] = { stat, val: "10.00", locked: false };
    });
    slots.forEach((s) => {
        if (!nikke.gear[s].tier) {
            nikke.gear[s].tier = 10;
        }
    });
}

const rougePri = [
    { line: "Max Ammo", tier: "Ideal", count: 2, targetTier: 10 },
    { line: "Ele Dmg", tier: "Passable", count: 4, targetTier: 10 },
    { line: "ATK", tier: "Passable", count: 4, targetTier: 10 },
];

check("pre-T9 piece stays grey even when recommendations exist", () => {
    const n = mk("Rouge", rougePri);
    n.gear.Helmet.tier = 8;
    n.gear.Helmet.lv = 5;
    eq(ctx.dotStatus(n, "Helmet"), "none", "helmet");
    eq(ctx.pieceReadyForOl(n.gear.Helmet), false, "ready");
});

check("T9+5 empty piece is ready", () => {
    const n = mk("Rouge", rougePri);
    n.gear.Helmet.tier = 9;
    n.gear.Helmet.lv = 5;
    eq(ctx.pieceReadyForOl(n.gear.Helmet), true, "ready");
    eq(ctx.dotStatus(n, "Helmet") === "none", false, "not grey");
});

check("Admi with no OL recs is flagged and ready squares are norec", () => {
    const n = mk("Admi", []);
    eq(ctx.nikkeHasOlRecs(n), false, "has recs");
    n.gear.Helmet.tier = 10;
    eq(ctx.dotStatus(n, "Helmet"), "norec", "helmet");
    eq(ctx.dotStatus(n, "Torso"), "none", "torso not ready");
});

check("Rouge Ideal lines paint ready pieces green", () => {
    const n = mk("Rouge", rougePri);
    fillLines(n, ["Max Ammo", "Max Ammo", "ATK"]);
    eq(ctx.olBuildLevel(n), "ideal", "level");
    eq(ctx.dotStatus(n, "Helmet"), "done", "helmet");
    eq(ctx.dotStatus(n, "Legs"), "done", "legs");
});

check("Rouge Passable lines without Ideal paint light green", () => {
    const n = mk("Rouge", rougePri);
    fillLines(n, [
        "Ele Dmg", "ATK", "Ele Dmg",
        "ATK", "Ele Dmg", "ATK",
        "Ele Dmg", "ATK",
    ]);
    eq(ctx.olBuildLevel(n), "passable", "level");
    eq(ctx.dotStatus(n, "Helmet"), "passable", "helmet");
});

check("Keep or incomplete verdicts stay amber, not reroll red", () => {
    const n = mk("Flora (Treasure)", [
        { line: "Ele Dmg", tier: "Passable", count: 4, targetTier: 10 },
        { line: "ATK", tier: "Passable", count: 4, targetTier: 10 },
        { line: "Max Ammo", tier: "Passable", count: 4, targetTier: 10 },
    ]);
    fillLines(n, ["DEF", "DEF", "DEF"]);
    const v = ctx.getVerdict(n, "Helmet");
    if (!v || v.cls !== "v-keep") {
        throw new Error(`expected Keep on Passable-only gear, got ${v && v.cls}`);
    }
    eq(ctx.dotStatus(n, "Helmet"), "partial", "keep is needs work");
});

check("unfinished ready gear is amber or red, not green", () => {
    const n = mk("Rouge", rougePri);
    fillLines(n, ["DEF", "DEF", "DEF"]);
    const statuses = ctx.SLOTS.map((s) => ctx.dotStatus(n, s));
    if (statuses.some((s) => s === "done" || s === "passable" || s === "none")) {
        throw new Error(`unexpected statuses ${JSON.stringify(statuses)}`);
    }
    if (!statuses.every((s) => s === "partial" || s === "warn")) {
        throw new Error(`expected unfinished colors, got ${JSON.stringify(statuses)}`);
    }
});

check("keep and null verdicts on unfinished gear show partial, only reroll shows warn", () => {
    const n = mk("Rouge", rougePri);
    n.gear.Helmet.tier = 10;
    n.gear.Helmet.lines[0] = { stat: "DEF", val: "11.81", locked: false };
    n.gear.Torso.tier = 10; // Overloaded with no effects entered -> v-keep
    eq(ctx.getVerdict(n, "Helmet").cls, "v-reroll", "helmet verdict");
    eq(ctx.dotStatus(n, "Helmet"), "warn", "reroll piece is warn");
    eq(ctx.getVerdict(n, "Torso").cls, "v-keep", "torso verdict");
    eq(ctx.dotStatus(n, "Torso"), "partial", "empty T10 keep piece is partial, not warn");

    const passOnly = mk("Rouge", [{ line: "ATK", tier: "Passable", count: 2, targetTier: 10 }]);
    passOnly.gear.Helmet.tier = 9;
    passOnly.gear.Helmet.lv = 5;
    eq(ctx.getVerdict(passOnly, "Helmet"), null, "passable-only fresh verdict");
    eq(ctx.dotStatus(passOnly, "Helmet"), "partial", "passable-only ready piece is partial, not warn");
});

check("blank overload line values do not count as Ideal or Passable", () => {
    const n = mk("Rouge", rougePri);
    n.gear.Helmet.tier = 10;
    n.gear.Helmet.lines[0] = { stat: "Max Ammo", val: "", locked: false };
    n.gear.Helmet.lines[1] = { stat: "Max Ammo", val: "", locked: false };
    eq(ctx.olBuildLevel(n), "short", "blank values stay short");
    eq(ctx.dotStatus(n, "Helmet"), "partial", "blank values stay partial");
    eq(ctx.nikkeFullyOptimal(n), false, "blank values not optimal");
});

check("Overview Equipment ignores blank or non-positive overload line values", () => {
    const n = mk("Rouge", rougePri);
    n.gear.Helmet.tier = 10;
    n.gear.Helmet.lines[0] = { stat: "Max Ammo", val: "", locked: false };
    n.gear.Helmet.lines[1] = { stat: "Max Ammo", val: "0", locked: false };
    ctx.state.nikkes = [n];
    const view = ctx.buildEquipmentView();
    eq(view.count, 1, "Rouge remains in Equipment table");
    if (!view.html.includes("Max Ammo 0/2")) {
        throw new Error(`expected Max Ammo 0/2 in Equipment table, got: ${view.html}`);
    }
    ctx.state.nikkes = [];
});

check("fully optimal Cinderella requires Ideal gear plus skills, cube, doll, and bond", () => {
    const n = mk("Cinderella", [
        { line: "Ele Dmg", tier: "Ideal", count: 4, targetTier: 10 },
        { line: "ATK", tier: "Ideal", count: 4, targetTier: 10 },
        { line: "Max Ammo", tier: "Ideal", count: 2, targetTier: 10 },
        { line: "Crit Rate", tier: "Passable", count: 3, targetTier: 10 },
        { line: "Crit Dmg", tier: "Passable", count: 3, targetTier: 10 },
    ]);
    fillLines(n, [
        "Ele Dmg", "ATK", "Max Ammo",
        "Ele Dmg", "ATK", "Max Ammo",
        "Ele Dmg", "ATK",
        "Ele Dmg", "ATK",
    ]);
    n.skill1 = 10;
    n.skill2 = 7;
    n.skill3 = 10;
    n.limitBreak = 3;
    n.bond = 40;
    const cubeTid = Object.keys(ctx.HARMONY_CUBES).find((tid) => ctx.HARMONY_CUBES[tid] === "Resilience Cube");
    n.cube = { tid: cubeTid, name: "Resilience Cube" };
    const sr = ctx.COLLECTION_DOLLS.find((d) => d.rarity === "SR" && d.weapon === "RL");
    n.doll = { tid: sr.id, lv: 15 };
    eq(ctx.olBuildLevel(n), "ideal", "gear");
    eq(ctx.nikkeFullyOptimal(n), true, "optimal");
    n.bond = 10;
    eq(ctx.nikkeFullyOptimal(n), false, "bond short");
});

check("legends include the optimal avatar glow", () => {
    const overview = ctx.gearStatusLegendHtml();
    if (!overview.includes('class="optimal"') || !overview.includes(">Optimal<")) {
        throw new Error(`overview legend missing optimal glow: ${overview}`);
    }
    const card = ctx.gearLegendCardHtml(true);
    if (!card.includes("gear-legend-card") || !card.includes("gear-legend-card-mark") || !card.includes("Optimal for skill, OL, bond, and doll")) {
        throw new Error(`nikkes legend card missing glow detail: ${card}`);
    }
});

check("status filters include, exclude, and only each group", () => {
    const optimal = mk("Cinderella", [
        { line: "Ele Dmg", tier: "Ideal", count: 4, targetTier: 10 },
        { line: "ATK", tier: "Ideal", count: 4, targetTier: 10 },
        { line: "Max Ammo", tier: "Ideal", count: 2, targetTier: 10 },
        { line: "Crit Rate", tier: "Passable", count: 3, targetTier: 10 },
        { line: "Crit Dmg", tier: "Passable", count: 3, targetTier: 10 },
    ]);
    fillLines(optimal, [
        "Ele Dmg", "ATK", "Max Ammo",
        "Ele Dmg", "ATK", "Max Ammo",
        "Ele Dmg", "ATK",
        "Ele Dmg", "ATK",
    ]);
    optimal.skill1 = 10;
    optimal.skill2 = 7;
    optimal.skill3 = 10;
    optimal.limitBreak = 3;
    optimal.bond = 40;
    const cubeTid = Object.keys(ctx.HARMONY_CUBES).find((tid) => ctx.HARMONY_CUBES[tid] === "Resilience Cube");
    optimal.cube = { tid: cubeTid, name: "Resilience Cube" };
    const sr = ctx.COLLECTION_DOLLS.find((d) => d.rarity === "SR" && d.weapon === "RL");
    optimal.doll = { tid: sr.id, lv: 15 };

    const needsOl = mk("Rouge", rougePri);
    fillLines(needsOl, ["DEF", "DEF", "DEF"]);
    const noRec = mk("Admi", []);
    noRec.gear.Helmet.tier = 10;

    ctx.state.gearShowOptimal = "include";
    ctx.state.gearShowNoRec = "include";
    ctx.state.gearShowNeedsOl = "include";
    eq(ctx.nikkeFullyOptimal(optimal), true, "seed optimal");
    eq(ctx.nikkeNeedsOl(needsOl), true, "rouge needs OL");
    eq(ctx.nikkeHasOlRecs(noRec), false, "admi no rec");
    eq(ctx.nextGearStatusFilterMode("include"), "exclude", "include cycles to exclude");
    eq(ctx.nextGearStatusFilterMode("exclude"), "only", "exclude cycles to only");
    eq(ctx.nextGearStatusFilterMode("only"), "include", "only cycles to include");
    eq(ctx.nikkePassesStatusFilters(optimal), true, "all include keeps optimal");
    eq(ctx.nikkePassesStatusFilters(needsOl), true, "all include keeps needs OL");
    eq(ctx.nikkePassesStatusFilters(noRec), true, "all include keeps no rec");

    ctx.state.gearShowOptimal = "exclude";
    eq(ctx.nikkePassesStatusFilters(optimal), false, "exclude optimal hides optimal");
    eq(ctx.nikkePassesStatusFilters(needsOl), true, "exclude optimal keeps needs OL");
    eq(ctx.nikkePassesStatusFilters(noRec), true, "exclude optimal keeps no rec");

    ctx.state.gearShowOptimal = "only";
    ctx.state.gearShowNoRec = "include";
    ctx.state.gearShowNeedsOl = "include";
    eq(ctx.nikkePassesStatusFilters(optimal), true, "only optimal keeps optimal");
    eq(ctx.nikkePassesStatusFilters(needsOl), false, "only optimal hides needs OL");
    eq(ctx.nikkePassesStatusFilters(noRec), false, "only optimal hides no rec");

    ctx.state.gearShowOptimal = "include";
    ctx.state.gearShowNoRec = "only";
    ctx.state.gearShowNeedsOl = "include";
    eq(ctx.nikkePassesStatusFilters(noRec), true, "only no rec keeps no rec");
    eq(ctx.nikkePassesStatusFilters(optimal), false, "only no rec hides optimal");

    ctx.state.gearShowOptimal = "include";
    ctx.state.gearShowNoRec = "include";
    ctx.state.gearShowNeedsOl = "only";
    eq(ctx.nikkePassesStatusFilters(needsOl), true, "only needs OL keeps needs OL");
    eq(ctx.nikkePassesStatusFilters(optimal), false, "only needs OL hides optimal");

    ctx.state.gearShowOptimal = "include";
    ctx.state.gearShowNoRec = "include";
    ctx.state.gearShowNeedsOl = "include";
    ctx.state.gearShowNeedsT9L5 = "include";
    ctx.state.gearShowTreasure = "include";
});

check("Needs T9 L5 and Treasure filters cycle like the other status filters", () => {
    const needsT9 = mk("Rouge", rougePri);
    needsT9.gear.Helmet.tier = 9;
    needsT9.gear.Helmet.lv = 4;
    const ready = mk("Cinderella", [
        { line: "Ele Dmg", tier: "Ideal", count: 4, targetTier: 10 },
    ]);
    ["Helmet", "Torso", "Arms", "Legs"].forEach((slot) => {
        ready.gear[slot].tier = 9;
        ready.gear[slot].lv = 5;
    });
    const treasure = mk("Rosanna", []);
    const plain = mk("Admi", []);
    eq(ctx.nikkeNeedsT9L5(needsT9), true, "rouge needs T9 L5");
    eq(ctx.nikkeNeedsT9L5(ready), false, "ready pieces");
    eq(ctx.nikkeHasTreasure(treasure), true, "rosanna treasure");
    eq(ctx.nikkeHasTreasure(plain), false, "admi no treasure");

    ctx.state.gearShowOptimal = "include";
    ctx.state.gearShowNoRec = "include";
    ctx.state.gearShowNeedsOl = "include";
    ctx.state.gearShowNeedsT9L5 = "only";
    ctx.state.gearShowTreasure = "include";
    eq(ctx.nikkePassesStatusFilters(needsT9), true, "only T9 keeps needs T9");
    eq(ctx.nikkePassesStatusFilters(ready), false, "only T9 hides ready");

    ctx.state.gearShowNeedsT9L5 = "include";
    ctx.state.gearShowTreasure = "only";
    eq(ctx.nikkePassesStatusFilters(treasure), true, "only treasure keeps Rosanna");
    eq(ctx.nikkePassesStatusFilters(plain), false, "only treasure hides Admi");

    ctx.state.gearShowTreasure = "exclude";
    eq(ctx.nikkePassesStatusFilters(treasure), false, "exclude treasure hides Rosanna");
    eq(ctx.nikkePassesStatusFilters(plain), true, "exclude treasure keeps Admi");
    ctx.state.gearShowTreasure = "include";
});

check("Centi 1-star SSR and Rosanna treasure show on Overview Dolls", () => {
    const centiDoll = ctx.COLLECTION_DOLLS.find((d) => d.treasure === "Centi");
    const rosannaDoll = ctx.COLLECTION_DOLLS.find((d) => d.treasure === "Rosanna");
    eq(centiDoll && centiDoll.id, 201601, "centi doll id");
    eq(rosannaDoll && rosannaDoll.id, 202001, "rosanna doll id");
    eq(ctx.collectionDollById(201601, { name: "Centi" }).name, "Metal Pendant", "centi lookup");

    const centi = mk("Centi", []);
    centi.doll = { tid: 201601, lv: 1, name: "Metal Pendant" };
    centi.power = 472034;
    const rosanna = mk("Rosanna", []);
    rosanna.doll = { tid: 202001, lv: 1, name: "Signet Ring" };
    rosanna.power = 265301;
    ctx.state.nikkes = [centi, rosanna];
    const view = ctx.buildDollsView();
    if (view.html.includes("Centi") || view.html.includes("Rosanna")) {
        throw new Error(`equipped 1-star treasure should clear Dolls rows: ${view.html}`);
    }
    eq(ctx.dollMeetsOverviewRule(centi), true, "centi 1-star treasure meets doll rule");

    rosanna.doll = null;
    ctx.state.nikkes = [rosanna];
    const missing = ctx.buildDollsView();
    if (!missing.html.includes("Rosanna") || !missing.html.includes("treasure-icon") || !missing.html.includes("Signet Ring")) {
        throw new Error(`Rosanna missing treasure recommendation: ${missing.html}`);
    }
    ctx.state.nikkes = [];
});

check("unset treasure phase displays as phase 1 and the stepper moves from that phase", () => {
    eq(ctx.treasurePhase(0), 1, "zero is phase 1");
    eq(ctx.treasurePhase(2), 2, "stored phase 2");
    eq(ctx.treasurePhase(15), 3, "normal doll level clamps to phase 3");
    if (!ctx.treasureStarsHtml(0).includes("★")) {
        throw new Error(`unset treasure phase hid stars: ${ctx.treasureStarsHtml(0)}`);
    }

    const centi = mk("Centi", []);
    centi.doll = { tid: 201601, lv: 0, name: "Metal Pendant" };
    ctx.normalizeTreasureDollPhase(centi);
    eq(centi.doll.lv, 1, "normalized unset phase");

    centi.doll.lv = 0;
    ctx.state.nikkes = [centi];
    vm.runInContext('_fieldPopover = { nid: "Centi" };', ctx);
    ctx.fieldPopoverDollLv(1);
    eq(centi.doll.lv, 2, "increment from displayed phase 1");
    centi.doll.lv = 15;
    ctx.fieldPopoverDollLv(-1);
    eq(centi.doll.lv, 2, "decrement from displayed phase 3");
    ctx.state.nikkes = [];
});

check("switching dolls does not copy a normal level into treasure phase", () => {
    const sr = ctx.COLLECTION_DOLLS.find((d) => d.rarity === "SR" && d.weapon === "RL" && !d.treasure);
    const centi = mk("Centi", []);
    centi.doll = { tid: sr.id, lv: 15, name: sr.name };
    ctx.state.nikkes = [centi];
    ctx.updateNikkeDoll("Centi", "201601");
    eq(centi.doll.tid, 201601, "treasure equipped");
    eq(centi.doll.lv, 1, "treasure starts at phase 1");

    centi.doll.lv = 2;
    ctx.updateNikkeDoll("Centi", "201601");
    eq(centi.doll.lv, 2, "reselecting treasure keeps phase");

    ctx.updateNikkeDoll("Centi", String(sr.id));
    eq(centi.doll.tid, sr.id, "SR equipped");
    eq(centi.doll.lv, 0, "leaving treasure resets doll level");
    ctx.state.nikkes = [];
});

if (failures.length) {
    console.error(`FAIL ${failures.length} / ${passed + failures.length}`);
    failures.forEach((f) => console.error("  " + f));
    process.exit(1);
}
console.log(`ok ${passed} checks`);
