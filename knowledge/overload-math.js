// ============================================================
//  OVERLOAD MATH — Tier tables, probabilities, verdict engine
//  Rules checked 2026-12-14; see OL_RULES for provenance and model assumptions.
// ============================================================

// Stats whose values are expressed as percentages
const IS_PCT = new Set([
  'ATK', 'Ele Dmg', 'Charge Spd', 'Charge Dmg',
  'Crit Rate', 'Crit Dmg', 'Hit Rate', 'DEF', 'Max Ammo'
]);

// Prydwen minimum acceptable values per single line
// (based on community guides — lines below this are considered weak rolls)
const MIN_VAL = {
  'Ele Dmg': 19.35,
  'Max Ammo':         52.50,
  'ATK':               9.70,
  'Charge Spd':      4.04,
  'Hit Rate':          9.70,
};

// Exact % values per tier (T1–T15) for each stat
// Source: in-game probability table
const TIER_TABLE = {
  'Ele Dmg': [9.54,10.94,12.34,13.75,15.15,16.55,17.95,19.35,20.75,22.15,23.56,24.96,26.36,27.76,29.16],
  'Hit Rate':         [4.77,5.47,6.18,6.88,7.59,8.29,9.00,9.70,10.40,11.11,11.81,12.52,13.22,13.93,14.63],
  'Max Ammo':         [27.84,31.95,36.06,40.17,44.28,48.39,52.50,56.60,60.71,64.82,68.93,73.04,77.15,81.26,85.37],
  'ATK':              [4.77,5.47,6.18,6.88,7.59,8.29,9.00,9.70,10.40,11.11,11.81,12.52,13.22,13.93,14.63],
  'Charge Dmg':    [4.77,5.47,6.18,6.88,7.59,8.29,9.00,9.70,10.40,11.11,11.81,12.52,13.22,13.93,14.63],
  'Charge Spd':     [1.98,2.28,2.57,2.86,3.16,3.45,3.75,4.04,4.33,4.63,4.92,5.21,5.51,5.80,6.09],
  'Crit Rate':    [2.30,2.64,2.98,3.32,3.66,4.00,4.35,4.69,5.03,5.37,5.71,6.05,6.39,6.73,7.07],
  'Crit Dmg':  [6.64,7.62,8.60,9.58,10.56,11.54,12.52,13.50,14.48,15.46,16.44,17.42,18.40,19.38,20.36],
  'DEF':              [4.77,5.47,6.18,6.88,7.59,8.29,9.00,9.70,10.40,11.11,11.81,12.52,13.22,13.93,14.63],
};

// Probability that a stat roll lands in each tier
// T1–5: 12% each, T6–10: 7% each, T11–15: 1% each
// Index 0 unused; index 1 = T1, index 15 = T15
const TIER_PROB = [0, 12,12,12,12,12, 7,7,7,7,7, 1,1,1,1,1];

// Probability that a stat appears at all on each line
// Line 1 always has a stat; Line 2 = 50% chance; Line 3 = 30% chance
const LINE_APPEAR = [1.0, 0.5, 0.3];
const LINE_CHANCE_LABELS = ['100%', '50%', '30%'];
const LINE_CHANCE_CSS    = ['lc-100', 'lc-50', 'lc-30'];

// Base % chance for each stat to appear on a line (sums to 100)
// For Change Effects, locked effects and types already drawn are removed from the pool
const STAT_BASE_CHANCE = {
  'ATK': 10, 'Ele Dmg': 10, 'Max Ammo': 12,
  'Charge Spd': 12, 'Charge Dmg': 12, 'Crit Rate': 12,
  'Crit Dmg': 10, 'Hit Rate': 12, 'DEF': 10,
};


function getTier(stat, val) {
  const thresholds = TIER_TABLE[normStat(stat)];
  if (!thresholds) return null;
  const v = parseFloat(val);
  if (!Number.isFinite(v) || v < thresholds[0] - 0.005 || v > thresholds[14] + 0.005) return null;
  for (let i = 14; i >= 0; i--) {
    if (v >= thresholds[i] - 0.005) return i + 1; // tier is 1-indexed
  }
  return null;
}

/*
 * Visual badge info for a given tier number.
 */
function tierBadgeInfo(tier) {
  if (!tier) return null;
  if (tier >= 15) return { label: 'T15', cls: 'tb-elite' };
  if (tier >= 12) return { label: `T${tier}`, cls: 'tb-high' };
  if (tier >= 6)  return { label: `T${tier}`,  cls: 'tb-mid'  };
  return { label: `T${tier}`, cls: 'tb-low' };
}

const STAT_ALIASES = {
  'Elemental Damage': 'Ele Dmg',
  'Elemental Dmg': 'Ele Dmg',
  'Critical Damage': 'Crit Dmg',
  'Critical Dmg': 'Crit Dmg',
  'Critical Rate': 'Crit Rate',
  'Charge Speed': 'Charge Spd',
  'Charge Damage': 'Charge Dmg',
};
const STAT_ALIASES_REV = {
  'Ele Dmg': 'Elemental Damage',
  'Crit Dmg': 'Critical Damage',
  'Charge Dmg': 'Charge Damage',
};
function normStat(s) {
  // Normalize to the short form used in ALL_LINES
  if (typeof s !== 'string') return s;
  const name = s.trim();
  return Object.hasOwn(STAT_ALIASES, name) ? STAT_ALIASES[name] : name;
}

function classifyLine(stat, nikke) {
  if (!stat) return null;
  const normalized = normStat(stat);
  if (ALWAYS_TRASH.has(normalized)) return 'trash';
  const p = nikke.priorities.find(p => normStat(p.line) === normalized);
  if (!p) return 'unset';
  return p.tier.toLowerCase(); // 'essential', 'ideal', 'passable'
}

function getTargetTier(stat, nikke) {
  const normalized = normStat(stat);
  const p = nikke.priorities.find(p => normStat(p.line) === normalized);
  return p ? parseInt(p.targetTier) || 11 : 11;
}

function isAtTarget(stat, val, nikke) {
  const tier = getTier(stat, val);
  if (!tier) return false;
  return tier >= getTargetTier(stat, nikke);
}

function isAboveMinVal(stat, val) {
  stat = normStat(stat);
  if (!(stat in MIN_VAL)) return true;
  const v = parseFloat(val);
  if (isNaN(v)) return false;
  return v >= MIN_VAL[stat];
}

function isGoodLine(cls) {
  return cls === 'essential' || cls === 'ideal';
}

// Format a list of stat names for prose: "ATK", "ATK or Ele Dmg",
// "ATK, Crit Dmg or Ele Dmg". Used in the plain-English reroll steps.
function statsOrLabel(names) {
  const arr = [...new Set((names || []).filter(Boolean))];
  if (!arr.length) return 'a good stat';
  if (arr.length === 1) return arr[0];
  if (arr.length === 2) return `${arr[0]} or ${arr[1]}`;
  return `${arr.slice(0, -1).join(', ')} or ${arr[arr.length - 1]}`;
}




// Game inputs and modeling assumptions are separate from the recommendation policy.
// Publisher: https://game.naver.com/lounge/NIKKE_The_Goddess_of_Victory/board/detail/8189601
// Publisher (Taiwan): https://nikke.hotcool.tw/News_detail-223
// In-game Probability Info transcription: https://cheonjang.com/nikke/overload
// Undisclosed implementation details modeled here: independent row appearance,
// reweight remaining types after exclusions, independent tiers, redraw the duplicate tier.
const OL_RULES = Object.freeze({
  checked: '2026-12-14',
  patch: '2026-09-17',
  initialTier: 11,
  initialModules: 1,
  rollModules: Object.freeze([1, 2, 3]),
  permanentLockFees: Object.freeze([2, 3]),
  oneRollLockKeys: Object.freeze([20, 30]),
  exactSlotRepeat: false,
});
const OL_EPS = 1e-9;
const OL_STATS = Object.keys(STAT_BASE_CHANCE);
const OL_POS = new Map(OL_STATS.map((s,i) => [s,i]));
const OL_CACHE = new WeakMap();

function olTierDistribution(previousTier) {
  const exclude = Number.isInteger(previousTier) && previousTier >= 1 && previousTier <= 15 ? previousTier : 0;
  const total = 100 - TIER_PROB[exclude];
  return TIER_PROB.map((weight, i) => i === exclude ? 0 : weight / total);
}

// Old calls without a previous tier still return the raw table probability.
function probHitTargetTier(targetTier, previousTier) {
  const t = Number(targetTier);
  if (!Number.isInteger(t) || t < 1 || t > 15) return 0;
  return olTierDistribution(Number(previousTier)).slice(t).reduce((a,b) => a+b,0);
}

function expectedValAtTarget(stat, targetTier, previousTier) {
  const table = TIER_TABLE[normStat(stat)];
  const odds = olTierDistribution(Number(previousTier));
  let sum = 0, p = 0;
  if (!table || !Number.isInteger(+targetTier) || targetTier < 1 || targetTier > 15) return 0;
  for (let t = +targetTier; t <= 15; t++) {
    sum += odds[t] * table[t - 1];
    p += odds[t];
  }
  return p ? sum / p : 0;
}

function expectedValAnyTier(stat) { return expectedValAtTarget(stat, 1); }
function rocksPerRoll(lockedCount) { return OL_RULES.rollModules[lockedCount]; }

function olFormatPct(p) {
  if (p > 0 && p < .0001) return 'under 0.01%';
  return (100*p).toFixed(2).replace(/\.?0+$/, '') + '%';
}

function olBudgetOdds(p, per, fees, budget, initial = false) {
  const amount = Number(budget);
  if (!Number.isFinite(amount) || !Number.isFinite(p) || p <= 0 || p > 1 || per <= 0 || fees < 0) return 0;
  const trials = Math.max(0, Math.floor((amount - fees) / per));
  return !trials ? 0 : initial || p === 1 ? p : -Math.expm1(trials*Math.log1p(-p));
}

function olReadPiece(raw) {
  const used = new Set();
  const lines = [], problems = [];
  for (let i = 0; i < 3; i++) {
    const l = raw?.[i] || {};
    const stat = normStat(l.stat);
    if (!stat) {
      if (l.locked || (l.val !== '' && l.val != null && Number(l.val)!==0)) problems.push('line ' + (i+1));
      lines.push({id:-1, stat:'', tier:0, locked:false});
      continue;
    }
    const id = OL_POS.get(stat);
    const tier = getTier(stat, l.val);
    if (id === undefined || used.has(stat) || !tier ||
        Math.abs(parseFloat(l.val) - TIER_TABLE[stat][tier-1]) >= .005) {
      problems.push('line ' + (i+1));
    }
    used.add(stat);
    lines.push({id:id ?? -1, stat, tier:tier || 0, locked:Boolean(l.locked)});
  }
  if (used.size && lines[0].id < 0) problems.push('line 1 must be populated');
  if (lines.filter(l => l.locked).length > 2) problems.push('at most two locks');
  return {lines, problems};
}

// Enumerate ordered, weighted offers. Callbacks receive temporary arrays; do not retain them.
function olEachOffer(lines, locks, action, visit) {
  const oneTime = action === 'initial';
  const reset = action === 'reset';
  const fixed = new Set(locks);
  const ids = [-1,-1,-1], tiers = [0,0,0];
  const weights = OL_STATS.map(s => STAT_BASE_CHANCE[s]);
  const dist = Array.from({length:16}, (_, i) => olTierDistribution(i));
  const reserved = locks.reduce((mask,i) => mask | (1 << lines[i].id),0);
  function walk(i, used, remaining, mass) {
    if (i === 3) { visit(ids, tiers, mass); return; }
    const old = lines[i];
    if (fixed.has(i)) {
      ids[i] = old.id; tiers[i] = old.tier;
      walk(i+1, used, remaining, mass);
      return;
    }
    function draw(id, nextMask, nextRemaining, prob) {
      ids[i] = id;
      if (oneTime) {
        tiers[i] = OL_RULES.initialTier;
        walk(i+1, nextMask, nextRemaining, prob);
        return;
      }
      const t = dist[id === old.id ? old.tier : 0];
      for (let j=1; j<=15; j++) if (t[j]) {
        tiers[i] = j;
        walk(i+1, nextMask, nextRemaining, prob*t[j]);
      }
    }
    if (reset) {
      if (old.id >= 0) draw(old.id,used,remaining,mass);
      else { ids[i]=-1; tiers[i]=0; walk(i+1,used,remaining,mass); }
      return;
    }
    const appear = LINE_APPEAR[i];
    if (appear < 1) {
      ids[i]=-1; tiers[i]=0;
      walk(i+1,used,remaining,mass*(1-appear));
    }
    for (let id=0; id<weights.length; id++) if (!(used & (1<<id))) {
      const w=weights[id];
      draw(id, used | (1 << id), remaining-w, mass*appear*w/remaining);
    }
  }
  walk(0,reserved,100-locks.reduce((n,i) => n+weights[lines[i].id],0),1);
}

function olPriorityList(nikke, elementalActive) {
  const out = new Map();
  for (const p of nikke.priorities || []) {
    const stat = normStat(p?.line);
    const rank = {essential:2,ideal:1}[String(p?.tier).toLowerCase()];
    if (!OL_POS.has(stat) || (rank !== 1 && rank !== 2) || stat === 'DEF' ||
        (stat === 'Ele Dmg' && !elementalActive)) continue;
    const id = OL_POS.get(stat);
    const n = Math.max(1, Math.min(4, parseInt(p.count,10)||1));
    const t = Math.max(1, Math.min(15, parseInt(p.targetTier,10)||11));
    const old = out.get(id);
    if (old) {
      old.count=Math.max(old.count,n); old.tier=Math.max(old.tier,t); old.rank=Math.max(old.rank,rank);
    } else out.set(id,{id,stat,count:n,tier:t,rank});
  }
  return out;
}

// Compare the *whole offer* to the current piece. Count and sum are separate.
// Sum uses the total across gear, as on the app's Attribute Totals panel.
// No ranked target may regress after capping count/sum at its own target.
// A weighted score uses the app's editable weights: it is not real raid DPS.
function olContext(nikke, slot) {
  if (!Array.isArray(nikke?.gear?.[slot]?.lines)) return null;
  const elemental = typeof state === 'undefined' || state.elementalBoss !== false;
  const goals = olPriorityList(nikke, elemental);
  const {lines,problems} = olReadPiece(nikke.gear[slot].lines);
  const original = Array(OL_STATS.length).fill(0);
  for (const l of lines) if (l.id >= 0) original[l.id]=l.tier;
  const elsewhere = OL_STATS.map(() => []);
  for (const [piece,g] of Object.entries(nikke.gear)) if (piece !== String(slot)) {
    const other = olReadPiece(g?.lines);
    if (other.problems.length) problems.push('another piece has incomplete or invalid lines');
    for (const l of other.lines) if (l.id >= 0 && l.tier) elsewhere[l.id].push(TIER_TABLE[l.stat][l.tier-1]);
  }
  const weightsOwner={name:nikke.name,weapon:nikke.weapon}; // For ammo, get undiminished base weight.
  const fallback={'ATK':1,'Ele Dmg':1,'Crit Rate':.5,'Crit Dmg':.35,'Hit Rate':.2,'Charge Dmg':0,'Charge Spd':0,'Max Ammo':.25,'DEF':0};
  const configured = typeof getAmmoDiminish === 'function' ? getAmmoDiminish() : [];
  const ammo = Array.isArray(configured) && configured.length &&
    configured.every(v => Number.isFinite(+v) && +v >= 0) ? configured : [1,.15,.05];
  // Rank ammo lines by size so replacing 1 large line with 1 small line never
  // increases the proxy merely due to which piece is being priced.
  const ammoScore = values => values.slice().sort((a,b)=>b-a)
    .reduce((a,x,i) => a+x*Number(ammo[Math.min(i,ammo.length-1)]),0);
  const dp = [], pp = [], bad = [];
  const unfinished = [];
  for (let id=0;id<OL_STATS.length;id++) {
    const stat=OL_STATS[id], table=[0,...TIER_TABLE[stat]], fixed=elsewhere[id], old=table[original[id]];
    let weight=typeof getStatDmgWeight==='function' ? +getStatDmgWeight(stat,nikke.name,weightsOwner) : fallback[stat];
    if (!Number.isFinite(weight)) weight=0;
    if (!elemental && stat==='Ele Dmg') weight=0;
    const valScore = v => stat === 'Max Ammo' ? ammoScore(v ? [...fixed,v] : fixed) : v;
    const before=valScore(old);
    dp[id]=table.map(v => weight*(valScore(v)-before));
    const g=goals.get(id);
    if (!g) { pp[id]=table.map(()=>0); bad[id]=table.map(()=>false); continue; }
    const n=fixed.length, sum=fixed.reduce((a,b)=>a+b,0);
    const target=g.count*table[g.tier];
    const cappedN=v=>Math.min(g.count,n+Number(v>0));
    const cappedSum=v=>Math.min(target,sum+v);
    const n0=cappedN(old), s0=cappedSum(old);
    if (n0 < g.count || s0 < target-OL_EPS) unfinished.push(g.stat);
    bad[id]=table.map(v=>cappedN(v)<n0 || cappedSum(v)<s0-OL_EPS);
    pp[id]=table.map(v=>g.rank*((cappedN(v)-n0)/g.count+(cappedSum(v)-s0)/target)/2);
  }
  const dp0=dp.reduce((n,v)=>n+v[0],0);
  const pp0=pp.reduce((n,v)=>n+v[0],0);
  const bad0=bad.reduce((n,v)=>n+Number(v[0]),0);
  function compute(ids,tiers,out) {
    let damage=dp0, progress=pp0, lost=bad0;
    for (let i=0;i<3;i++) {
      const id=ids[i], t=tiers[i];
      if (id < 0) continue;
      damage+=dp[id][t]-dp[id][0];
      progress+=pp[id][t]-pp[id][0];
      lost+=Number(bad[id][t])-Number(bad[id][0]);
    }
    out.damageGain=Math.abs(damage)<OL_EPS?0:damage;
    out.progressGain=Math.abs(progress)<OL_EPS?0:progress;
    out.regressed=lost>0;
    out.accept=!lost && damage>=-OL_EPS && progress>OL_EPS;
    return out;
  }
  return {lines,problems,goals,unfinished,dp,pp,bad,compute};
}

// Optional exact keep/reject check for a proposed result. Doesn't mutate gear.
function olEvaluateOffer(nikke, slot, proposedLines) {
  const ctx=olContext(nikke,slot);
  if (!ctx || ctx.problems.length || !Array.isArray(proposedLines)) return null;
  const proposed=olReadPiece(proposedLines);
  if (proposed.problems.length || proposed.lines[0].id < 0) return null;
  return ctx.compute(proposed.lines.map(l=>l.id),proposed.lines.map(l=>l.tier), {});
}

function olPlanStats(ctx, locks, action) {
  // Fast path: no possible progress given the action/locks. Upper bound only.
  const fixed=new Set(locks);
  const lockedIds=new Set(locks.map(i=>ctx.lines[i].id));
  const free = [0,1,2].filter(i=>!fixed.has(i));
  const possible=[...ctx.goals.values()].some(g=>{
    if (lockedIds.has(g.id)) return false;
    if (action==='reset' && !free.some(i=>ctx.lines[i].id===g.id)) return false;
    const top=action==='initial' ? OL_RULES.initialTier : 15;
    return ctx.pp[g.id].slice(0,top+1).some(x=>x>OL_EPS);
  });
  if (!possible) return null;
  let p=0, weightDamage=0, weightProgress=0;
  const gainMass=Array(OL_STATS.length).fill(0);
  const weights=OL_STATS.map(s=>STAT_BASE_CHANCE[s]);
  const req=ctx.bad.reduce((mask,x,id)=>x[0]?mask|(1<<id):mask,0);
  const dp0=ctx.dp.reduce((n,v)=>n+v[0],0);
  const pp0=ctx.pp.reduce((n,v)=>n+v[0],0);
  const odds=Array.from({length:16},(_,i)=>olTierDistribution(i));
  const blank=[{m:1,d:0,p:0,g:0}];
  const rows=ctx.lines.map((old,i)=>OL_STATS.map((_,id)=>{
    const attempts = fixed.has(i) ? id===old.id?[[old.tier,1]]:[]
      : action==='initial' ? [[OL_RULES.initialTier,1]]
      : odds[id===old.id?old.tier:0].slice(1).map((q,j)=>[j+1,q]);
    const grouped=new Map();
    for (const [t,m] of attempts) if (m && !ctx.bad[id][t]) {
      const d=ctx.dp[id][t]-ctx.dp[id][0], p=ctx.pp[id][t]-ctx.pp[id][0];
      const k=d+':'+p;
      const oldGroup=grouped.get(k);
      if (oldGroup) oldGroup.m+=m;
      else grouped.set(k,{m,d,p,g:ctx.pp[id][t]>OL_EPS?1<<id:0});
    }
    return [...grouped.values()];
  }));
  const pattern=[blank,blank,blank];
  function tiers(mass) {
    for (const a of pattern[0]) for (const b of pattern[1]) {
      const dp=dp0+a.d+b.d, pp=pp0+a.p+b.p, ab=mass*a.m*b.m;
      for (const c of pattern[2]) {
        const d=dp+c.d, g=pp+c.p;
        if (d < -OL_EPS || g <= OL_EPS) continue;
        const m=ab*c.m;
        p+=m; weightDamage+=m*Math.max(0,d); weightProgress+=m*g;
        let hit=a.g|b.g|c.g;
        while (hit) {
          const bit=hit&-hit;
          gainMass[31-Math.clz32(bit)]+=m;
          hit^=bit;
        }
      }
    }
  }
  const reserve=locks.reduce((m,i)=>m|(1<<ctx.lines[i].id),0);
  function types(i,used,seen,remain,mass) {
    if (i===3) { if ((seen&req)===req) tiers(mass); return; }
    const old=ctx.lines[i].id;
    if (fixed.has(i) || action==='reset') {
      pattern[i]=old<0?blank:rows[i][old];
      if (pattern[i].length) types(i+1,used,old<0?seen:seen|(1<<old),remain,mass);
      return;
    }
    const appear=LINE_APPEAR[i];
    if (appear<1) { pattern[i]=blank; types(i+1,used,seen,remain,mass*(1-appear)); }
    for (let id=0;id<OL_STATS.length;id++) {
      const bit=1<<id, w=weights[id];
      if (!(used&bit) && rows[i][id].length) {
        pattern[i]=rows[i][id];
        types(i+1,used|bit,seen|bit,remain-w,mass*appear*w/remain);
      }
    }
  }
  types(0,reserve,0,100-locks.reduce((n,i)=>n+weights[ctx.lines[i].id],0),1);
  if (!(p>0)) return null;
  return {p:Math.min(1,p),damage:weightDamage/p,progress:weightProgress/p,
    stats:gainMass.map((v,i)=>({v,stat:OL_STATS[i]})).filter(g=>g.v>0).sort((a,b)=>b.v-a.v).map(g=>g.stat)};
}

function olRulesForPlan(locks, stored) {
  const kept=locks.filter(i=>stored.includes(i)).length;
  const created=locks.filter(i=>!stored.includes(i));
  const fees = OL_RULES.permanentLockFees.slice(kept, locks.length).reduce((x,y)=>x+y,0);
  const keys = OL_RULES.oneRollLockKeys.slice(kept, locks.length).reduce((x,y)=>x+y,0);
  return {fees,keys,created,removed:stored.filter(i=>!locks.includes(i)),
    per:rocksPerRoll(locks.length)};
}

// "line 1", "lines 1 and 2" (indices are zero-based, display is one-based).
function olLineNumbers(indices) {
  const n = indices.map(i => i + 1);
  return (n.length === 1 ? 'line ' : 'lines ') + (n.length > 1 ? n.slice(0, -1).join(', ') + ' and ' : '') + n[n.length - 1];
}

function olMakePlan(ctx, locks, stored, action, stats, budget) {
  const initial=action==='initial';
  const {fees,keys,created,removed,per}=olRulesForPlan(locks,stored);
  const expected=initial ? OL_RULES.initialModules : fees+per/stats.p;
  const damage=stats.damage*(initial?stats.p:1), progress=stats.progress*(initial?stats.p:1);
  const efficiency=damage/expected, progressEfficiency=progress/expected;
  const checkedBudget=Number.isFinite(budget) && budget>=0 ? Math.floor(budget) : null;
  const oddsAt=b=>olBudgetOdds(stats.p,per,fees,b,initial);
  const budgetProbability=checkedBudget===null?null:oddsAt(checkedBudget);
  // E[min(geometric wait, affordable attempts)] = P(hit within cap)/p.
  const budgetMeanSpent=budgetProbability===null?null:budgetProbability>0
    ? (initial?1:fees+per*budgetProbability/stats.p) : 0;
  const rankEfficiency=budgetMeanSpent===null?efficiency:budgetMeanSpent>0
    ? stats.damage*budgetProbability/budgetMeanSpent:0;
  const rankProgress=budgetMeanSpent===null?progressEfficiency:budgetMeanSpent>0
    ? stats.progress*budgetProbability/budgetMeanSpent:0;
  const budgetOdds=Object.fromEntries([10,15,30].map(b=>[b,oddsAt(b)]));
  const list=i=>i.map(j=>'line '+(j+1)+' ('+ctx.lines[j].stat+')').join(' and ');
  const base=initial?'First Overload':action==='reset'?'Reroll Values':'Change Effects';
  const title=[removed.length?'Unlock '+olLineNumbers(removed):'',created.length?'Lock '+olLineNumbers(created):'',base].filter(Boolean).join(' + ');
  const steps=[];
  if (removed.length) steps.push('Unlock '+list(removed)+'. Re-locking later would cost modules again.');
  if (created.length) steps.push('Add permanent locks to '+list(created)+'. '+fees+' extra modules are charged when you first roll.');
  if (initial) {
    steps.push('On matching manufacturer T9 +5 gear, Overload once for 1 module. Each occupied line starts at T11. First Overload is not rejectable.');
    steps.push(olFormatPct(stats.p)+' to progress on '+statsOrLabel(stats.stats)+' on conversion; reassess after seeing the result.');
  } else {
    steps.push(base+'. Targets that can improve: '+statsOrLabel(stats.stats)+'.');
    steps.push('Keep the new roll only if it moves at least one target closer, moves no target farther away, and doesn’t lower the full piece’s weighted score. Count and total value are tracked separately across all four pieces. Excess above a target is not protected.');
    steps.push(olFormatPct(stats.p)+' per try · '+per+' modules per try · '+expected.toFixed(1)+' modules on average'+(fees?' including locks':'')+'.');
    if (checkedBudget !== null) steps.push(olFormatPct(oddsAt(checkedBudget))+' within '+checkedBudget+' modules, including lock fees.');
    else steps.push('Budget odds: '+olFormatPct(budgetOdds[10])+' within 10 · '+olFormatPct(budgetOdds[15])+' within 15 · '+olFormatPct(budgetOdds[30])+' within 30 modules.');
    if (keys) steps.push('If using temporary keys instead: '+keys+' keys for these new locks on this attempt only, plus '+per+' modules. Not included in the permanent-lock forecast.');
  }
  steps.push('Whole-offer score: '+efficiency.toFixed(3)+' weighted points per module. Damage uses your editable stat weights, so treat it as an estimate.');
  // Short version shown by default; the full list above stays under "Show odds".
  const short=[];
  if (removed.length) short.push('Unlock '+olLineNumbers(removed)+'.');
  if (created.length) short.push('Lock '+olLineNumbers(created)+(fees?' (+'+fees+' modules first roll).':'.'));
  if (initial) short.push('Overload once (1 module). '+olFormatPct(stats.p)+' to progress on '+statsOrLabel(stats.stats)+'.');
  else {
    short.push(base+' for '+statsOrLabel(stats.stats)+'. Keep only if a target improves and nothing gets worse.');
    short.push(olFormatPct(stats.p)+' per try · '+per+' modules per try · ~'+expected.toFixed(0)+' modules.');
  }
  const evalSteps=[...steps,'Compare line counts and summed displayed values across the four pieces, each capped at its configured target. Recalculate after every accepted offer.'];
  return {
    title,action:title,actionType:action,rocks:Math.round(expected),
    // dpsGain is the weighted damage gain (stat % change x editable weight) if the offer is
    // accepted, net of any line it overwrites. Teams Dmg/Eff and rankings read it.
    // For First Overload it is already scaled by the odds of progressing.
    gain:damage>0?'net +'+damage.toFixed(2)+'%':'',dpsGain:damage,weightedGain:damage,weightedGainPerModule:efficiency,progressEfficiency,
    conditionalWeightedGain:stats.damage,conditionalProgress:stats.progress,rankEfficiency,rankProgress,
    probability:stats.p,expectedModules:expected,modulesPerAttempt:per,firstLockModules:fees,
    firstAttemptModules:per+fees,temporaryKeysForOneAttempt:keys,
    lockSlots:locks.slice(),targetStats:stats.stats, targetRank:Math.max(...stats.stats.map(s=>ctx.goals.get(OL_POS.get(s)).rank)),
    budgetOdds,budgetProbability,budgetMeanSpent,
    recommended:false,simpleSteps:short,steps:evalSteps,
  };
}

function olSortPlans(a,b) {
  return b.rankEfficiency-a.rankEfficiency ||
    b.rankProgress-a.rankProgress ||
    a.expectedModules-b.expectedModules || a.firstAttemptModules-b.firstAttemptModules;
}

function olComputeVerdict(nikke,slot,budget) {
  const ctx=olContext(nikke,slot);
  if (!ctx) return null;
  const keep=(message,label='Keep')=>({label,action:label,cls:'v-keep',rocks:0,
    gain:'',dpsGain:0,simpleSteps:[message],steps:[message]});
  const fresh=ctx.lines.every(l=>l.id<0);
  if (ctx.problems.length) return keep('Finish entering exact in-game values and locks across the gear before rolling.', 'Check gear inputs');
  if (!ctx.goals.size) return fresh?null:keep('No active Essential or Ideal build targets.');
  if (!ctx.unfinished.length) return keep('All active count and total targets are already met.');
  if (fresh) {
    const gear=nikke.gear[slot];
    if (Number(gear.tier)>=10) return keep('This piece is marked Overloaded but no effects are entered. Enter the current effects; line 1 cannot be empty.', 'Enter Overload effects');
    if (Number(gear.tier)>0&&(Number(gear.tier)<9 || (Number(gear.tier)===9&&gear.lv!=null&&Number(gear.lv)<5))) {
      return keep('Matching manufacturer T9 +5 gear is required before spending a module.', 'Not ready to Overload');
    }
    if (Number.isFinite(budget) && budget<OL_RULES.initialModules) return keep('First Overload costs 1 module.', 'Save modules');
    const once=olPlanStats(ctx,[],'initial');
    if (!once) return keep('No active target can make progress on this piece.');
    return {...olMakePlan(ctx,[],[],'initial',once,budget),label:'First Overload',cls:'v-ok',recommended:true};
  }

  const stored=ctx.lines.flatMap((l,i)=>l.locked?[i]:[]);
  const locksPossible=ctx.lines.flatMap((l,i)=>l.id>=0&&
    (l.locked || ctx.goals.has(l.id) || ctx.dp[l.id][l.tier]>ctx.dp[l.id][0]+OL_EPS)?[i]:[]);
  const options=[];
  for (const action of ['change','reset']) {
    for (let mask=0;mask<(1<<locksPossible.length);mask++) {
      const locks=locksPossible.filter((_,i)=>mask&(1<<i));
      if (locks.length>2) continue;
      // Do not remove a deliberate permanent lock for Change Effects. A
      // value reroll can remove one only to improve that existing target.
      if (stored.some(i=>!locks.includes(i) &&
          (action!=='reset' || !ctx.pp[ctx.lines[i].id].some(x=>x>OL_EPS)))) continue;
      const stats=olPlanStats(ctx,locks,action);
      if (stats) options.push(olMakePlan(ctx,locks,stored,action,stats,budget));
    }
  }
  if (!options.length) return keep('No next roll on this piece improves an unmet goal without giving up protected progress.');
  const affordable=options.filter(p=>!Number.isFinite(budget)||p.firstAttemptModules<=budget);
  if (!affordable.length) return keep('No eligible first attempt fits this module budget.', 'Save modules');
  affordable.sort(olSortPlans);
  const first=affordable[0];
  first.recommended=true;
  // Show useful alternatives rather than every permutation. Keep one per
  // action and one no-new-lock alternative if present; rank by the same metric.
  const alternatives=[first];
  const add=opt=>{if(opt && !alternatives.includes(opt)) alternatives.push(opt);};
  add(affordable.find(p=>p.actionType!==first.actionType));
  add(affordable.find(p=>p!==first && p.firstLockModules===0 && p.lockSlots.length>=stored.length));
  alternatives.sort(olSortPlans);
  const label=first.actionType==='reset'?'Improve values':'Improve effects';
  const result={...first,label,cls:ctx.lines.some(l=>ctx.goals.has(l.id))?'v-ok':'v-reroll'};
  return alternatives.length>1?{...result,options:alternatives}:result;
}

// Optional third argument for an explicit spend cap; the existing two-arg
// renderer continues to work and shows standard example budgets.
function getVerdict(nikke,slot,options) {
  if (!nikke || typeof nikke!=='object') return null;
  const supplied=typeof options==='number'?options:options?.budget;
  const budget=supplied!=null && supplied!=='' && Number.isFinite(+supplied) ? Math.max(0,Math.floor(+supplied)) : undefined;
  const settings=typeof state==='undefined'?{}:state;
  const key=JSON.stringify([nikke.name,nikke.weapon,nikke.priorities,nikke.gear,
    settings.elementalBoss,settings.customWeights,budget]);
  let entry=OL_CACHE.get(nikke);
  if (!entry || entry.key!==key) {
    entry={key,verdicts:new Map()};
    OL_CACHE.set(nikke,entry);
  }
  const read = s => {
    if (!entry.verdicts.has(s)) entry.verdicts.set(s,olComputeVerdict(nikke,s,budget));
    return entry.verdicts.get(s);
  };
  const v=read(slot);
  if (!v || v.cls==='v-keep') return v;
  if (!entry.bestReady) {
    entry.bestReady=Object.keys(nikke.gear||{}).flatMap(s=>{
      const g=nikke.gear[s];
      if (!g?.lines?.some(l=>l?.stat) && !(+g?.tier===9 && +g?.lv===5)) return [];
      const verdict=read(s);
      return verdict && verdict.cls!=='v-keep' ? [{...verdict,slot:s}] : [];
    }).sort(olSortPlans);
  }
  const best=entry.bestReady[0];
  if (entry.bestReady.length<2 || !entry.bestReady.some(p=>p.slot===slot)) return v;
  const safe=String(best.slot).replace(/[^A-Za-z0-9 _-]/g,'');
  const tip=best.slot===slot?'Best modeled next roll among this Nikke’s entered or ready pieces.'
    : 'Compare '+safe+' first: it has a better modeled score per module on this Nikke.';
  const extend=p=>({...p,simpleSteps:[...p.simpleSteps,tip],steps:[...p.steps,tip]});
  const out=extend(v);
  return v.options?{...out,options:v.options.map(p=>p.recommended?extend(p):p)}:out;
}

// Optional compare across pieces without confusing those estimates with a
// global multi-step budget optimizer. Re-run after any accepted offer.
function olComparePieces(nikke, budget) {
  return Object.keys(nikke?.gear||{}).flatMap(slot=>{
    const verdict=getVerdict(nikke,slot,{budget});
    return verdict && verdict.cls!=='v-keep'?[{...verdict,slot}]:[];
  }).sort(olSortPlans);
}
