export function scoreLeague(league) {
    if (!league.lockSnapshot) {
        throw new Error('Cannot score league: lockSnapshot is missing');
    }
    if (!league.finalSnapshot) {
        throw new Error('Cannot score league: finalSnapshot is missing');
    }
    const lockPrices = league.lockSnapshot.prices;
    const finalPrices = league.finalSnapshot.prices;
    const teamScores = league.teams.map((team) => {
        const teamPicks = league.picks.filter((pick) => pick.teamId === team.id);
        const pickScores = teamPicks.map((pick) => {
            const lockPrice = lockPrices[pick.symbol];
            if (lockPrice === undefined || !Number.isFinite(lockPrice) || lockPrice <= 0) {
                throw new Error(`Missing or invalid lock price for symbol '${pick.symbol}'`);
            }
            const finalPrice = finalPrices[pick.symbol];
            if (finalPrice === undefined || !Number.isFinite(finalPrice) || finalPrice < 0) {
                throw new Error(`Missing or invalid final price for symbol '${pick.symbol}'`);
            }
            const returnPct = ((finalPrice - lockPrice) / lockPrice) * 100;
            return {
                symbol: pick.symbol,
                lockPrice,
                finalPrice,
                returnPct,
            };
        });
        const totalReturnPct = pickScores.length === 0
            ? 0
            : pickScores.reduce((sum, p) => sum + p.returnPct, 0) / pickScores.length;
        return {
            teamId: team.id,
            totalReturnPct,
            picks: pickScores,
        };
    });
    teamScores.sort((a, b) => b.totalReturnPct - a.totalReturnPct);
    return teamScores;
}
