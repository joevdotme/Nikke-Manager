// ============================================================
//  STATE & PERSISTENCE
// ============================================================

let state = {
    nikkes: [],
    selGear: null,
    selPrio: null,
    elementalBoss: true,
    rankSort: "efficiency",
    rankSortAsc: false,
    skillTarget: "rec",
    gearElementFilter: "",
    gearManufacturerFilter: "",
    gearWeaponFilter: "",
    gearShowOptimal: "include",
    gearShowNoRec: "include",
    gearShowNeedsOl: "include",
    gearShowNeedsT9L5: "include",
    gearShowTreasure: "include",
    gearSidebarSort: "power",
    gearSidebarSortDir: "desc",
    // Teams tab
    teamRaids: [],
    selTeamRaid: null,
    teamRaidView: "teams",
    teamRaidGap: null,
    // Custom line priorities for Nikkes not currently owned, keyed by name.
    // Restored automatically if the Nikke is re-acquired.
    savedPriorities: {},
    // When true, reload and import replace saved overload priorities with the
    // current database build, including the treasure record when that doll is equipped.
    // Turning the setting on does not rewrite the roster until the next reload or import.
    // Custom lists that differ from the database are kept and flagged for review.
    autoLoadDbPriorities: false,
    // Nikke id -> database priority signature the user chose to keep instead of reloading.
    priorityConflictAck: {},
};
