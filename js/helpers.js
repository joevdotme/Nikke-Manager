// ============================================================
//  HELPER FUNCTIONS
// ============================================================

// True on small ("mobile") layouts, where menus/pickers render as bottom-sheet
// popups. Matches the ≤768px CSS breakpoint. Used to skip auto-focusing search
// fields on open — on mobile that pops the on-screen keyboard over the sheet.
function isMobileView() {
    return typeof window !== "undefined" && window.matchMedia
        ? window.matchMedia("(max-width: 768px)").matches
        : false;
}

// Returns the skill target values {s1, s2, s3} from a pve object based on state.skillTarget.
// "rec" uses pve.rec directly; "max" takes the highest value across all four tiers.
function skillTargetVals(pve) {
    if (!pve) return null;
    if (state.skillTarget === "max") {
        const out = {};
        ["s1", "s2", "s3"].forEach((k) => {
            const vals = [pve.start, pve.min, pve.rec, pve.max]
                .filter(Boolean)
                .map((t) => t[k])
                .filter((v) => v != null);
            out[k] = vals.length ? Math.max(...vals) : null;
        });
        return out.s1 == null && out.s2 == null && out.s3 == null ? null : out;
    }
    return pve.rec || null;
}

function scorePiece(nikke, slot) {
    const lines = nikke.gear[slot].lines;
    if (lines.every((l) => !l.stat)) return null;
    let good = 0,
        trash = 0;
    lines.forEach((l) => {
        if (!l.stat) return;
        const c = classifyLine(l.stat, nikke);
        if (isGoodLine(c)) good++;
        else trash++;
    });
    return { good, trash };
}

function olStatName(stat) {
    return typeof normStat === "function" ? normStat(stat) : stat;
}

function olRecLists(nikke) {
    const ideal = [];
    const passable = [];
    (nikke && nikke.priorities ? nikke.priorities : []).forEach((p) => {
        if (!p || !p.line) return;
        const tier = String(p.tier || "").toLowerCase();
        const rec = { name: p.line, amount: parseInt(p.count, 10) || 1 };
        if (tier === "essential" || tier === "ideal") ideal.push(rec);
        else if (tier === "passable") passable.push(rec);
    });
    return { ideal, passable };
}

function nikkeHasOlRecs(nikke) {
    const { ideal, passable } = olRecLists(nikke);
    return ideal.length > 0 || passable.length > 0;
}

function olLineCounts(nikke) {
    const current = {};
    const slots = typeof SLOTS !== "undefined" ? SLOTS : ["Helmet", "Torso", "Arms", "Legs"];
    slots.forEach((slot) => {
        const gear = nikke && nikke.gear && nikke.gear[slot];
        if (!gear || !Array.isArray(gear.lines)) return;
        gear.lines.forEach((l) => {
            if (!l || !l.stat) return;
            const v = parseFloat(l.val);
            if (!Number.isFinite(v) || v <= 0) return;
            const stat = olStatName(l.stat);
            current[stat] = (current[stat] || 0) + 1;
        });
    });
    return current;
}

function olRecsMet(recs, current) {
    return recs.every((rec) => (current[olStatName(rec.name)] || 0) >= rec.amount);
}

// Ready once the piece is matching T9 +5, already Overloaded, or already has effects.
function pieceReadyForOl(gear) {
    if (!gear) return false;
    const tier = Number(gear.tier) || 0;
    const lv = gear.lv != null ? Number(gear.lv) : 0;
    if (tier >= 10) return true;
    if (Array.isArray(gear.lines) && gear.lines.some((l) => l && l.stat && Number.isFinite(parseFloat(l.val)) && parseFloat(l.val) > 0)) return true;
    return tier === 9 && lv >= 5;
}

function olBuildLevel(nikke) {
    if (!nikkeHasOlRecs(nikke)) return "norec";
    const { ideal, passable } = olRecLists(nikke);
    const current = olLineCounts(nikke);
    if (ideal.length && olRecsMet(ideal, current)) return "ideal";
    if (passable.length && olRecsMet(passable, current)) return "passable";
    return "short";
}

const OL_DOT_TITLES = {
    none: "Not ready for Overload",
    norec: "No OL recommendations",
    done: "Ideal targets met",
    passable: "Passable met, Ideal still short",
    partial: "Needs work",
    warn: "Needs a reroll",
};

function dotStatus(nikke, slot) {
    const gear = nikke && nikke.gear && nikke.gear[slot];
    if (!pieceReadyForOl(gear)) return "none";
    const level = olBuildLevel(nikke);
    if (level === "norec") return "norec";
    if (level === "ideal") return "done";
    if (level === "passable") return "passable";
    const v = typeof getVerdict === "function" ? getVerdict(nikke, slot) : null;
    if (v && v.cls === "v-reroll") return "warn";
    return "partial";
}

function gearDotsHtml(nikke) {
    const slots = typeof SLOTS !== "undefined" ? SLOTS : ["Helmet", "Torso", "Arms", "Legs"];
    const dots = slots
        .map((s) => {
            const cls = dotStatus(nikke, s);
            const title = `${s}: ${OL_DOT_TITLES[cls] || cls}`;
            return `<span class="${cls}" title="${title}" data-slot="${s}"></span>`;
        })
        .join("");
    return `<span class="gear-dots-mini">${dots}</span>`;
}

function gearStatusLegendItemsHtml(options) {
    const glowLabel = options && options.glowDetail
        ? "Optimal for skill, OL, bond, and doll"
        : "Optimal";
    return `<span><i class="done"></i>Ideal</span>
      <span><i class="passable"></i>Passable</span>
      <span><i class="partial"></i>Needs work</span>
      <span><i class="warn"></i>Reroll</span>
      <span><i class="none"></i>Not ready</span>
      <span><i class="norec"></i>No rec</span>
      <span title="Green glow around the avatar"><i class="optimal"></i>${glowLabel}</span>`;
}

function gearStatusLegendHtml(options) {
    return `<div class="gear-status-legend" aria-label="Gear square colors and optimal glow">
      ${gearStatusLegendItemsHtml(options)}
    </div>`;
}

function gearLegendCardHtml(expanded) {
    return `<details class="gear-legend-card"${expanded ? " open" : ""} ontoggle="onGearLegendToggle(this.open)">
      <summary><span class="gear-legend-card-mark" aria-hidden="true"></span><span>Legend</span></summary>
      ${gearStatusLegendHtml({ glowDetail: true })}
    </details>`;
}

function nikkeNeedsOl(n) {
    return nikkeHasOlRecs(n) && olBuildLevel(n) !== "ideal";
}

function nikkeNeedsT9L5(n) {
    const slots = typeof SLOTS !== "undefined" ? SLOTS : ["Helmet", "Torso", "Arms", "Legs"];
    return slots.some((slot) => !pieceReadyForOl(n && n.gear && n.gear[slot]));
}

function collectionDollById(tid, nikke) {
    const dolls = typeof COLLECTION_DOLLS !== "undefined" ? COLLECTION_DOLLS : [];
    const id = Number(tid);
    if (!Number.isFinite(id)) return null;
    const matches = dolls.filter((d) => d.id === id);
    if (!matches.length) return null;
    if (matches.length === 1 || !nikke) return matches[0];
    const base = typeof treasureBaseName === "function" ? treasureBaseName(nikke.name) : nikke.name;
    return matches.find((d) => d.treasure === base) || matches.find((d) => !d.treasure) || matches[0];
}

function nikkeHasTreasure(n) {
    if (!n) return false;
    const base = typeof treasureBaseName === "function" ? treasureBaseName(n.name) : n.name;
    const dolls = typeof COLLECTION_DOLLS !== "undefined" ? COLLECTION_DOLLS : [];
    if (dolls.some((d) => d.treasure === base)) return true;
    return typeof NIKKE_DB_MAP !== "undefined" && typeof treasureCatalogName === "function"
        ? NIKKE_DB_MAP.has(treasureCatalogName(base))
        : false;
}

// Equipped treasure dolls are phase 1–3. Older saves stored 0 because phase
// was unused, and a normal doll level is not a treasure phase.
function treasurePhase(lv) {
    const phase = Number(lv);
    if (!Number.isFinite(phase) || phase <= 0) return 1;
    return Math.max(1, Math.min(3, Math.round(phase)));
}

function normalizeTreasureDollPhase(nikke) {
    if (!nikke || !nikke.doll) return;
    const doll = collectionDollById(nikke.doll.tid, nikke);
    if (!doll || doll.treasure == null) return;
    nikke.doll.lv = treasurePhase(nikke.doll.lv);
}

function treasureStarsHtml(lv) {
    const phase = treasurePhase(lv);
    return `<span class="treasure-stars" title="Treasure phase ${phase}">${"★".repeat(phase)}</span>`;
}

function treasureIconHtml() {
    return `<span class="treasure-icon" title="Treasure Nikke" aria-label="Treasure Nikke"><svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path fill="currentColor" d="M2.2 6.1h11.6c.4 0 .7.3.7.7v1.1H1.5V6.8c0-.4.3-.7.7-.7zm-.7 2.5h13v4.2c0 .7-.6 1.2-1.2 1.2H2.7c-.7 0-1.2-.5-1.2-1.2V8.6zM4.1 2.8h7.8c.9 0 1.6.7 1.6 1.6v1.1H2.5V4.4c0-.9.7-1.6 1.6-1.6zm3.2 6.4h1.4v1.7H7.3V9.2z"/></svg></span>`;
}

function gearStatusFilterMode(value) {
    if (value === "exclude" || value === false) return "exclude";
    if (value === "only") return "only";
    return "include";
}

function nextGearStatusFilterMode(value) {
    const mode = gearStatusFilterMode(value);
    if (mode === "include") return "exclude";
    if (mode === "exclude") return "only";
    return "include";
}

function nikkeStatusFlags(n) {
    return {
        optimal: typeof nikkeFullyOptimal === "function" && nikkeFullyOptimal(n),
        norec: !nikkeHasOlRecs(n),
        needsol: nikkeNeedsOl(n),
        needst9: nikkeNeedsT9L5(n),
        treasure: nikkeHasTreasure(n),
    };
}

// Include keeps a group visible, Exclude hides it, and Only restricts the list
// to the Only groups. All Include shows every Nikke.
function nikkePassesStatusFilters(n) {
    const modes = {
        optimal: gearStatusFilterMode(typeof state === "undefined" ? "include" : state.gearShowOptimal),
        norec: gearStatusFilterMode(typeof state === "undefined" ? "include" : state.gearShowNoRec),
        needsol: gearStatusFilterMode(typeof state === "undefined" ? "include" : state.gearShowNeedsOl),
        needst9: gearStatusFilterMode(typeof state === "undefined" ? "include" : state.gearShowNeedsT9L5),
        treasure: gearStatusFilterMode(typeof state === "undefined" ? "include" : state.gearShowTreasure),
    };
    const flags = nikkeStatusFlags(n);
    const onlyKeys = Object.keys(modes).filter((key) => modes[key] === "only");
    if (onlyKeys.length && !onlyKeys.some((key) => flags[key])) return false;
    return !Object.keys(modes).some((key) => modes[key] === "exclude" && flags[key]);
}

function dollMeetsOverviewRule(n) {
    if (!n || typeof nikkeDbEntry !== "function") return true;
    const db = nikkeDbEntry(n);
    if (!db) return true;
    const order = ["SSS", "SS", "S", "A", "B", "C", "D", "E", "F"];
    const build = typeof nikkeBuildEntry === "function" ? nikkeBuildEntry(n) : db;
    const bossing = build && build.build ? build.build.bossing : null;
    const rawIdx = bossing ? order.indexOf(bossing) : -1;
    const idx = rawIdx === -1 ? 999 : rawIdx;
    const dolls = typeof COLLECTION_DOLLS !== "undefined" ? COLLECTION_DOLLS : [];
    const treasureNames = new Set(dolls.filter((d) => d.treasure).map((d) => d.treasure));
    const base = typeof treasureBaseName === "function" ? treasureBaseName(n.name) : n.name;
    const isTreasure = treasureNames.has(base) || nikkeHasTreasure(n);
    const usesTreasure = typeof nikkeUsesTreasureBuild === "function" && nikkeUsesTreasureBuild(n);
    const effIdx = isTreasure && !usesTreasure && idx < 999 ? Math.max(0, idx - 1) : idx;
    if (effIdx > order.indexOf("S")) return true;
    if (isTreasure) {
        const recDoll = dolls.find((d) => d.treasure === base);
        const eq = n.doll ? collectionDollById(n.doll.tid, n) : null;
        return !!(n.doll && recDoll && (n.doll.tid === recDoll.id || (eq && eq.treasure === base)));
    }
    const eq = n.doll ? collectionDollById(n.doll.tid, n) : null;
    return !!(eq && eq.rarity === "SR" && n.doll.lv === 15);
}

function cubeMeetsPveRec(n) {
    const db = typeof nikkeBuildEntry === "function" ? nikkeBuildEntry(n) : null;
    const recs = (db && db.build && db.build.cube && db.build.cube.pve) || [];
    if (!recs.length) return true;
    if (!n.cube) return false;
    const cubes = typeof HARMONY_CUBES !== "undefined" ? HARMONY_CUBES : {};
    const name = cubes[n.cube.tid] || n.cube.name;
    return recs.includes(name);
}

function skillsMeetTarget(n) {
    const db = typeof nikkeBuildEntry === "function" ? nikkeBuildEntry(n) : null;
    const pve = db && db.build && db.build.skill && db.build.skill.pve;
    const rec = skillTargetVals(pve);
    if (!rec) return true;
    return ["s1", "s2", "s3"].every((k, i) => rec[k] == null || (n["skill" + (i + 1)] ?? 0) >= rec[k]);
}

function bondMeetsMax(n) {
    if (typeof bondMaxFor !== "function") return true;
    const max = bondMaxFor(n);
    if (max == null) return true;
    return (n.bond ?? 0) >= max;
}

function nikkeFullyOptimal(n) {
    if (!n || !n.gear) return false;
    const slots = typeof SLOTS !== "undefined" ? SLOTS : ["Helmet", "Torso", "Arms", "Legs"];
    if (!slots.every((s) => dotStatus(n, s) === "done")) return false;
    return skillsMeetTarget(n) && cubeMeetsPveRec(n) && dollMeetsOverviewRule(n) && bondMeetsMax(n);
}

function attrTotals(nikke) {
    const t = {};
    SLOTS.forEach((s) =>
        nikke.gear[s].lines.forEach((l) => {
            if (!l.stat || !l.val) return;
            const v = parseFloat(l.val);
            if (isNaN(v)) return;
            t[l.stat] = (t[l.stat] || 0) + v;
        }),
    );
    return t;
}

// Minimum total value expected across all 4 gear pieces
// = priority count × per-line minimum
function minTotalVal(nikke, stat) {
    if (!(stat in MIN_VAL)) return null;
    const p = nikke.priorities.find((p) => p.line === stat);
    if (!p) return null;
    return (parseInt(p.count) || 1) * MIN_VAL[stat];
}

function initials(name) {
    return name
        .split(" ")
        .map((w) => w[0])
        .join("")
        .slice(0, 2)
        .toUpperCase();
}

/*
 * Get the efficiency rank of a specific nikke+slot across all nikkes.
 * Returns 0 if the slot is done or has no valid ranking.
 */
function getSlotRank(nikkeId, slot) {
    const rankings = [];
    state.nikkes.forEach((n) => {
        if (!n.priorities.length) return;
        SLOTS.forEach((s) => {
            const v = getVerdict(n, s);
            if (!v || v.cls === "v-keep") return;
            let rocks = 0,
                gainTotal = 0;
            if (v.options) {
                const rec = v.options.find((o) => o.recommended) || v.options[0];
                rocks = rec.rocks;
                const netMatch = rec.gain.match(/net\s+(?:\S+\s+)?([+-]?\d+\.?\d*)%/);
                if (netMatch) gainTotal = parseFloat(netMatch[1]);
                else {
                    const matches = rec.gain.match(/\+(\d+\.?\d*)%/g);
                    if (matches)
                        gainTotal = matches.reduce(
                            (sum, m) => sum + parseFloat(m.replace("+", "").replace("%", "")),
                            0,
                        );
                }
            } else {
                rocks = v.rocks;
                const netMatch = (v.gain || "").match(/net\s+(?:\S+\s+)?([+-]?\d+\.?\d*)%/);
                if (netMatch) gainTotal = parseFloat(netMatch[1]);
                else {
                    const matches = (v.gain || "").match(/\+(\d+\.?\d*)%/g);
                    if (matches)
                        gainTotal = matches.reduce(
                            (sum, m) => sum + parseFloat(m.replace("+", "").replace("%", "")),
                            0,
                        );
                }
            }
            if (rocks <= 0 || gainTotal <= 0) return;
            rankings.push({ nikkeId: n.id, slot: s, efficiency: gainTotal / rocks });
        });
    });
    rankings.sort((a, b) => b.efficiency - a.efficiency);
    const idx = rankings.findIndex((r) => r.nikkeId === nikkeId && r.slot === slot);
    return idx >= 0 ? idx + 1 : 0;
}

/*
 * Total potential damage gain (%) for a nikke, summed across all
 * incomplete gear slots. Uses the same gain-parsing logic as the
 * efficiency ranking. Returns a percentage number (e.g. 7.5 = +7.5%).
 */
function getNikkeTotalGainPct(nikke) {
    if (!nikke || !nikke.priorities || !nikke.priorities.length) return 0;
    let total = 0;
    SLOTS.forEach((s) => {
        const v = getVerdict(nikke, s);
        if (!v || v.cls === "v-keep") return;
        // Use pre-computed DPS-weighted gain if available
        if (v.options) {
            const rec = v.options.find((o) => o.recommended) || v.options[0];
            if (rec && rec.dpsGain > 0) {
                total += rec.dpsGain;
                return;
            }
        } else if (v.dpsGain > 0) {
            total += v.dpsGain;
            return;
        }
        // Fallback: parse gain string (for older verdict shapes)
        let gainStr = "";
        if (v.options) {
            const rec = v.options.find((o) => o.recommended) || v.options[0];
            gainStr = rec ? rec.gain : "";
        } else {
            gainStr = v.gain || "";
        }
        if (!gainStr) return;
        // Parse individual stat gains separated by " or "
        const parts = gainStr.split(/\s+or\s+/);
        let bestWeighted = 0;
        parts.forEach((part) => {
            const m = part.match(/([A-Za-z\s]+?)\s*\+(\d+\.?\d*)%/);
            if (m) {
                const stat = ALL_LINES.find((l) => part.includes(l)) || "";
                const val = parseFloat(m[2]);
                const w = stat ? getStatDmgWeight(stat, nikke.name, nikke) : 1.0;
                bestWeighted = Math.max(bestWeighted, val * w);
            }
        });
        if (bestWeighted > 0) total += bestWeighted;
    });
    return total;
}
