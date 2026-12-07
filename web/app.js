/**
 * DraftStocks web app — static, no backend.
 *
 * - Live prices: the repo's own provider layer (compiled from src/ to web/lib)
 *   reading Chainlink NAV feeds on Base mainnet, fixture fallback.
 * - Demo league: the repo's DraftEngine + scoring running locally.
 * - On-chain league: DraftRoomReader (web/chain-client.js) reading a DraftRoom
 *   league from Base Sepolia via raw eth_call, scored by the same scoreLeague.
 */
import { createPriceProvider, snapshotPrices } from './lib/prices/index.js';
import { STOCK_UNIVERSE } from './lib/universe.js';
import { DraftEngine } from './lib/draft/engine.js';
import { FixturePriceProvider } from './lib/prices/fixture.js';
import { scoreLeague } from './lib/draft/scoring.js';
import { DraftRoomReader } from './chain-client.js';

const BASE_MAINNET_RPC = 'https://mainnet.base.org';
const $ = (id) => document.getElementById(id);
const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmtPct = (n) => `${n >= 0 ? '+' : ''}${n.toFixed(2)}%`;

// ---------- live prices ----------
async function loadPrices() {
  const box = $('prices');
  box.innerHTML = '<p class="muted">Loading…</p>';
  const provider = createPriceProvider(BASE_MAINNET_RPC);
  const rows = [];
  for (const { symbol, name } of STOCK_UNIVERSE) {
    try {
      const q = await provider.getQuote(symbol);
      rows.push(
        `<tr><td><strong>${symbol}</strong></td><td>${esc(name)}</td>` +
          `<td class="num">$${q.priceUsd.toFixed(2)}</td>` +
          `<td><span class="tag ${q.source === 'chainlink' ? 'chainlink' : ''}">${esc(q.source)}</span></td>` +
          `<td class="num muted">${new Date(q.updatedAt * 1000).toISOString().slice(0, 16).replace('T', ' ')}Z</td></tr>`,
      );
    } catch (err) {
      rows.push(
        `<tr><td><strong>${symbol}</strong></td><td>${esc(name)}</td><td class="num err" colspan="3">${esc(err.message)}</td></tr>`,
      );
    }
  }
  box.innerHTML =
    '<table><tr><th>Symbol</th><th>Name</th><th class="num">Price</th><th>Source</th><th class="num">Updated</th></tr>' +
    rows.join('') +
    '</table>';
}
$('refresh-prices').addEventListener('click', loadPrices);
loadPrices().catch((err) => {
  $('prices').innerHTML = `<p class="err">${esc(err.message)}</p>`;
});

// ---------- demo league ----------
function hashScore(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967295;
}

async function runDemo() {
  const btn = $('run-demo');
  btn.disabled = true;
  try {
    const DAY = 86400;
    const LOCK_AT = DAY * 20000;
    const prices = new FixturePriceProvider();
    const engine = new DraftEngine();
    const league = engine.createLeague({ id: 'demo', name: 'DraftStocks Demo League', rosterSize: 3 });
    ['Bull Rush', 'Bear Necessities', 'Dividend Royalty', 'Momentum Surfers', 'Value Vault', 'Index Rebels'].forEach(
      (name, i) => engine.addTeam(league, { id: `T${i}`, name, owner: `demo-${i}` }),
    );
    engine.startDraft(league);
    const symbols = STOCK_UNIVERSE.map((s) => s.symbol);
    let turn = engine.currentPick(league);
    while (turn) {
      const taken = new Set(league.picks.map((p) => p.symbol));
      const available = symbols.filter((s) => !taken.has(s));
      const pick = available
        .map((s) => ({ s, score: hashScore(`${turn.teamId}:${s}`) }))
        .sort((a, b) => b.score - a.score)[0].s;
      engine.makePick(league, turn.teamId, pick);
      turn = engine.currentPick(league);
    }
    const drafted = league.picks.map((p) => p.symbol);
    engine.applyLockSnapshot(league, await snapshotPrices(prices, drafted, LOCK_AT));
    engine.settle(league, await snapshotPrices(prices, drafted, LOCK_AT + 7 * DAY));
    renderLeague($('demo'), league, 'Demo leaderboard — 7 simulated days after lock');
  } finally {
    btn.disabled = false;
  }
}
$('run-demo').addEventListener('click', runDemo);

// ---------- shared league rendering ----------
function renderLeague(box, league, boardTitle) {
  const teamName = (id) => league.teams.find((t) => t.id === id)?.name ?? id;
  const byRound = new Map();
  for (const p of league.picks) {
    if (!byRound.has(p.round)) byRound.set(p.round, []);
    byRound.get(p.round).push(p);
  }
  let html = `<p>Status: <span class="status">${esc(league.status)}</span> · ${league.teams.length} teams · roster ${league.rosterSize}</p>`;
  html += '<h3>Draft board</h3>';
  for (const [round, picks] of [...byRound.entries()].sort((a, b) => a[0] - b[0])) {
    html += `<p class="small"><strong>Round ${round}:</strong> ` +
      picks.map((p) => `${esc(teamName(p.teamId))} → <strong>${esc(p.symbol)}</strong>`).join(' · ') +
      '</p>';
  }
  if (league.lockSnapshot && league.finalSnapshot) {
    const board = scoreLeague(league);
    html += `<h3>${esc(boardTitle ?? 'Leaderboard')}</h3><ol class="board">`;
    for (const t of board) {
      const detail = t.picks
        .map((p) => `${p.symbol} <span class="${p.returnPct >= 0 ? 'pos' : 'neg'}">${fmtPct(p.returnPct)}</span>`)
        .join(' · ');
      html += `<li><strong>${esc(teamName(t.teamId))}</strong> — <span class="${t.totalReturnPct >= 0 ? 'pos' : 'neg'}">${fmtPct(t.totalReturnPct)}</span><br><span class="small muted">${detail}</span></li>`;
    }
    html += '</ol>';
  } else if (league.lockSnapshot) {
    html += '<p class="small muted">Portfolios locked; waiting for the final snapshot to settle.</p>';
  }
  box.innerHTML = html;
}

// ---------- on-chain league ----------
async function loadOnchain() {
  const box = $('onchain');
  const contract = $('in-contract').value.trim();
  const rpc = $('in-rpc').value.trim();
  const leagueId = Number($('in-league').value);
  if (!/^0x[0-9a-fA-F]{40}$/.test(contract)) {
    box.innerHTML = '<p class="err">Enter a valid DraftRoom contract address (0x…40 hex).</p>';
    return;
  }
  box.innerHTML = '<p class="muted">Reading chain…</p>';
  try {
    const reader = new DraftRoomReader(rpc, contract);
    const league = await reader.leagueFromChain(leagueId);
    let extra = '';
    if (league.status === 'drafting') {
      const turn = await reader.currentTurn(leagueId);
      if (turn.teamIndex !== null) {
        extra = `<p class="small">On the clock: <strong>${esc(league.teams[turn.teamIndex]?.name ?? turn.teamIndex)}</strong> (round ${turn.round})</p>`;
      }
    }
    renderLeague(box, league, 'Leaderboard — settled on-chain');
    box.innerHTML = `<p><strong>${esc(league.name)}</strong></p>` + extra + box.innerHTML;
  } catch (err) {
    box.innerHTML = `<p class="err">${esc(err.message)}</p>`;
  }
}
$('load-league').addEventListener('click', loadOnchain);

const params = new URLSearchParams(location.search);
if (params.get('contract')) {
  $('in-contract').value = params.get('contract');
  if (params.get('league')) $('in-league').value = params.get('league');
  if (params.get('rpc')) $('in-rpc').value = params.get('rpc');
  loadOnchain();
}
