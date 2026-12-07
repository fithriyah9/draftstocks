export function snakeTeamIndex(overallZeroBased, teamCount) {
    if (!Number.isInteger(teamCount) || teamCount < 1) {
        throw new Error(`teamCount must be a positive integer, got ${teamCount}`);
    }
    if (!Number.isInteger(overallZeroBased) || overallZeroBased < 0) {
        throw new Error(`overallZeroBased must be a non-negative integer, got ${overallZeroBased}`);
    }
    const round = Math.floor(overallZeroBased / teamCount);
    const pos = overallZeroBased % teamCount;
    return round % 2 === 0 ? pos : teamCount - 1 - pos;
}
export function draftOrder(teamCount, rosterSize) {
    if (!Number.isInteger(teamCount) || teamCount < 1) {
        throw new Error(`teamCount must be a positive integer, got ${teamCount}`);
    }
    if (!Number.isInteger(rosterSize) || rosterSize < 0) {
        throw new Error(`rosterSize must be a non-negative integer, got ${rosterSize}`);
    }
    const totalPicks = teamCount * rosterSize;
    const order = [];
    for (let i = 0; i < totalPicks; i++) {
        order.push(snakeTeamIndex(i, teamCount));
    }
    return order;
}
