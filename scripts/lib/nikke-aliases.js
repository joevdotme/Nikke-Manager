// Game catalog and extension short names mapped onto the database names.
// Keep this in sync with NAME_OVERRIDES and ID_OVERRIDES in js/scraper-import.js.
const NAME_ALIASES = {
    asuka: "Asuka Shikinami Langley",
    "asuka: wille": "Asuka Shikinami Langley: Wille",
    "rei (tentative name)": "Rei Ayanami (Tentative Name)",
    eve: "Eve",
    mari: "Mari Makinami Illustrious",
    chisato: "Chisato Nishikigi",
    takina: "Takina Inoue",
    ada: "Ada Wong",
    jill: "Jill Valentine",
    claire: "Claire Redfield",
    misato: "Misato Katsuragi",
    "little mermaid": "Siren",
    yukiko: "Yukiko Amagi",
    "queen (makoto)": "Queen (Makoto Niijima)",
};

const ID_ALIASES = {
    513: "Siren",
    831: "Rei Ayanami",
    870: "Queen (Makoto Niijima)",
    871: "Yukiko Amagi",
};

function canonicalNikkeName(name, resourceId) {
    if (resourceId != null && ID_ALIASES[resourceId]) return ID_ALIASES[resourceId];
    const alias = NAME_ALIASES[String(name || "").toLowerCase()];
    return alias || name;
}

module.exports = { NAME_ALIASES, ID_ALIASES, canonicalNikkeName };
