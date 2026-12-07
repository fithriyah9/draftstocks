import { isKnownSymbol } from '../universe.js';
import { snakeTeamIndex } from './snake.js';
export class DraftEngine {
    createLeague(opts) {
        if (!opts.id || opts.id.trim().length === 0) {
            throw new Error('League id must be a non-empty string');
        }
        if (!opts.name || opts.name.trim().length === 0) {
            throw new Error('League name must be a non-empty string');
        }
        if (!Number.isInteger(opts.rosterSize) || opts.rosterSize < 1) {
            throw new Error(`rosterSize must be an integer >= 1, got ${opts.rosterSize}`);
        }
        const maxTeams = opts.maxTeams ?? 12;
        if (!Number.isInteger(maxTeams) || maxTeams < 2) {
            throw new Error(`maxTeams must be an integer >= 2, got ${maxTeams}`);
        }
        return {
            id: opts.id,
            name: opts.name,
            status: 'forming',
            rosterSize: opts.rosterSize,
            maxTeams,
            teams: [],
            picks: [],
        };
    }
    addTeam(league, team) {
        if (league.status !== 'forming') {
            throw new Error(`Cannot add team while league status is '${league.status}' (must be 'forming')`);
        }
        if (!team.id || team.id.trim().length === 0) {
            throw new Error('Team id must be a non-empty string');
        }
        if (league.teams.some((existing) => existing.id === team.id)) {
            throw new Error(`Duplicate team id '${team.id}' in league '${league.id}'`);
        }
        if (league.teams.length >= league.maxTeams) {
            throw new Error(`League '${league.id}' is full (maxTeams = ${league.maxTeams})`);
        }
        league.teams.push(team);
        return league;
    }
    startDraft(league) {
        if (league.status !== 'forming') {
            throw new Error(`Cannot start draft while league status is '${league.status}' (must be 'forming')`);
        }
        if (league.teams.length < 2) {
            throw new Error('At least 2 teams are required to start a draft');
        }
        league.status = 'drafting';
        return league;
    }
    currentPick(league) {
        if (league.status !== 'drafting' || league.teams.length === 0) {
            return null;
        }
        const totalPicks = league.teams.length * league.rosterSize;
        const pickIndex = league.picks.length;
        if (pickIndex >= totalPicks) {
            return null;
        }
        const teamIndex = snakeTeamIndex(pickIndex, league.teams.length);
        const team = league.teams[teamIndex];
        const overall = pickIndex + 1;
        const round = Math.floor(pickIndex / league.teams.length) + 1;
        return {
            overall,
            round,
            teamId: team.id,
        };
    }
    makePick(league, teamId, symbol) {
        if (league.status !== 'drafting') {
            throw new Error(`Cannot make pick while league status is '${league.status}' (must be 'drafting')`);
        }
        const nextPick = this.currentPick(league);
        if (!nextPick) {
            throw new Error('No picks remaining in draft');
        }
        if (nextPick.teamId !== teamId) {
            throw new Error(`Not team '${teamId}' turn to pick (expected '${nextPick.teamId}' at overall pick ${nextPick.overall})`);
        }
        if (!isKnownSymbol(symbol)) {
            throw new Error(`Unknown stock symbol '${symbol}'`);
        }
        if (league.picks.some((pick) => pick.symbol === symbol)) {
            throw new Error(`Symbol '${symbol}' has already been drafted in this league`);
        }
        league.picks.push({
            overall: nextPick.overall,
            round: nextPick.round,
            teamId,
            symbol,
        });
        if (league.picks.length === league.teams.length * league.rosterSize) {
            league.status = 'awaitingLock';
        }
        return league;
    }
    applyLockSnapshot(league, snapshot) {
        if (league.status !== 'awaitingLock') {
            throw new Error(`Cannot apply lock snapshot while league status is '${league.status}' (must be 'awaitingLock')`);
        }
        for (const pick of league.picks) {
            const price = snapshot.prices[pick.symbol];
            if (price === undefined) {
                throw new Error(`Lock snapshot missing price for picked symbol '${pick.symbol}'`);
            }
            if (!Number.isFinite(price) || price <= 0) {
                throw new Error(`Lock snapshot has invalid price for symbol '${pick.symbol}': ${price}`);
            }
        }
        league.lockSnapshot = snapshot;
        league.status = 'locked';
        return league;
    }
    settle(league, finalSnapshot) {
        if (league.status !== 'locked') {
            throw new Error(`Cannot settle league while status is '${league.status}' (must be 'locked')`);
        }
        for (const pick of league.picks) {
            const price = finalSnapshot.prices[pick.symbol];
            if (price === undefined) {
                throw new Error(`Final snapshot missing price for picked symbol '${pick.symbol}'`);
            }
            if (!Number.isFinite(price) || price < 0) {
                throw new Error(`Final snapshot has invalid price for symbol '${pick.symbol}': ${price}`);
            }
        }
        league.finalSnapshot = finalSnapshot;
        league.status = 'settled';
        return league;
    }
}
