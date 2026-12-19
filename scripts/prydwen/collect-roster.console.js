/*
 * Prydwen roster collector. Paste into the DevTools console (Chrome) on
 *   https://www.prydwen.gg/nikke/characters
 * Scroll to the bottom first so lazy-loaded cards render, and clear any
 * filters so the full roster is shown.
 *
 * It downloads prydwen-roster-raw.json. Save that file to
 *   scripts/prydwen/prydwen-roster-raw.json
 *
 * It records raw facts only (link, text, image alt/src, data attributes).
 * Interpretation happens in the diff script, so a markup change on Prydwen
 * doesn't silently produce wrong data.
 */
(() => {
    const seen = new Map();
    for (const a of document.querySelectorAll('a[href*="/nikke/characters/"]')) {
        const href = a.getAttribute("href");
        const slug = href.split("/nikke/characters/")[1]?.split(/[/?#]/)[0];
        if (!slug) continue;

        // Prydwen cards are usually the link itself or its nearest card-like ancestor.
        const card = a.closest('[class*="card"], [class*="avatar"], li, article') || a;
        const root = card.contains(a) ? card : a;

        const imgs = [...root.querySelectorAll("img")].map((i) => ({
            alt: i.getAttribute("alt") || "",
            src: i.currentSrc || i.getAttribute("src") || i.getAttribute("data-src") || "",
        }));
        const record = {
            slug,
            href,
            text: (root.innerText || "").trim().replace(/\s+/g, " "),
            classes: root.className && root.className.toString(),
            imgs,
            data: { ...root.dataset },
        };
        // Keep the richest record if a slug appears more than once.
        const prev = seen.get(slug);
        if (!prev || JSON.stringify(record).length > JSON.stringify(prev).length) {
            seen.set(slug, record);
        }
    }

    const out = {
        collectedAt: new Date().toISOString(),
        pageUrl: location.href,
        count: seen.size,
        entries: [...seen.values()],
    };
    console.log(`Collected ${out.count} characters. First entry:`, out.entries[0]);

    const blob = new Blob([JSON.stringify(out, null, 2)], { type: "application/json" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = "prydwen-roster-raw.json";
    document.body.appendChild(link);
    link.click();
    link.remove();
})();
