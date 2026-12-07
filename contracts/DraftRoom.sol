// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title DraftRoom — on-chain draft room for the DraftStocks fantasy league.
/// @notice Snake draft over stock symbols, portfolio lock, and price-snapshot
/// posting. This is a game/simulation registry only: the contract holds no
/// funds, moves no assets, and offers no trading to anyone. League scoring is
/// computed client-side from the posted snapshots (no keeper dependency).
contract DraftRoom {
    enum Status {
        Forming,
        Drafting,
        AwaitingLock,
        Locked,
        Settled
    }

    struct Team {
        address owner;
        string name;
    }

    struct Pick {
        uint256 overall; // 1-based across the whole draft
        uint256 round; // 1-based
        uint256 teamIndex;
        bytes32 symbol;
    }

    struct League {
        string name;
        address commissioner;
        uint256 rosterSize;
        uint256 maxTeams;
        Status status;
        Team[] teams;
        Pick[] picks;
        uint256 lockTakenAt;
        uint256 finalTakenAt;
    }

    uint256 public constant MAX_ROSTER_SIZE = 10;
    uint256 public constant MAX_TEAMS_CAP = 12;

    League[] private _leagues;
    // leagueId => owner => teamIndex + 1 (0 = not joined)
    mapping(uint256 => mapping(address => uint256)) private _teamIndexPlusOne;
    // leagueId => symbol => already drafted in this league
    mapping(uint256 => mapping(bytes32 => bool)) private _symbolTaken;
    // leagueId => symbol => price scaled by 1e8 (Chainlink NAV decimals)
    mapping(uint256 => mapping(bytes32 => uint256)) private _lockPrices;
    mapping(uint256 => mapping(bytes32 => uint256)) private _finalPrices;

    event LeagueCreated(uint256 indexed leagueId, address indexed commissioner, string name);
    event TeamJoined(uint256 indexed leagueId, uint256 teamIndex, address indexed owner, string name);
    event DraftStarted(uint256 indexed leagueId, uint256 teamCount);
    event PickMade(uint256 indexed leagueId, uint256 overall, uint256 teamIndex, bytes32 symbol);
    event LockSnapshotPosted(uint256 indexed leagueId, uint256 takenAt, uint256 symbolCount);
    event FinalSnapshotPosted(uint256 indexed leagueId, uint256 takenAt, uint256 symbolCount);

    function leagueCount() external view returns (uint256) {
        return _leagues.length;
    }

    function createLeague(
        string calldata name,
        uint256 rosterSize,
        uint256 maxTeams
    ) external returns (uint256 leagueId) {
        require(rosterSize >= 1 && rosterSize <= MAX_ROSTER_SIZE, "rosterSize out of range");
        require(maxTeams >= 2 && maxTeams <= MAX_TEAMS_CAP, "maxTeams out of range");
        leagueId = _leagues.length;
        League storage lg = _leagues.push();
        lg.name = name;
        lg.commissioner = msg.sender;
        lg.rosterSize = rosterSize;
        lg.maxTeams = maxTeams;
        lg.status = Status.Forming;
        emit LeagueCreated(leagueId, msg.sender, name);
    }

    function joinLeague(uint256 leagueId, string calldata teamName) external returns (uint256 teamIndex) {
        League storage lg = _league(leagueId);
        require(lg.status == Status.Forming, "league not forming");
        require(lg.teams.length < lg.maxTeams, "league full");
        require(_teamIndexPlusOne[leagueId][msg.sender] == 0, "already joined");
        teamIndex = lg.teams.length;
        lg.teams.push(Team({owner: msg.sender, name: teamName}));
        _teamIndexPlusOne[leagueId][msg.sender] = teamIndex + 1;
        emit TeamJoined(leagueId, teamIndex, msg.sender, teamName);
    }

    function startDraft(uint256 leagueId) external {
        League storage lg = _league(leagueId);
        require(msg.sender == lg.commissioner, "only commissioner");
        require(lg.status == Status.Forming, "league not forming");
        require(lg.teams.length >= 2, "need at least 2 teams");
        lg.status = Status.Drafting;
        emit DraftStarted(leagueId, lg.teams.length);
    }

    /// @notice Team index whose turn it is to pick, plus the 1-based round.
    /// Returns teamIndex = type(uint256).max when the league is not drafting.
    function currentTurn(uint256 leagueId) external view returns (uint256 teamIndex, uint256 round) {
        League storage lg = _league(leagueId);
        if (lg.status != Status.Drafting) {
            return (type(uint256).max, 0);
        }
        uint256 teamCount = lg.teams.length;
        uint256 pickNo = lg.picks.length; // 0-based index of the next pick
        round = pickNo / teamCount + 1;
        uint256 pos = pickNo % teamCount;
        // Snake: odd rounds go forward, even rounds reverse.
        teamIndex = (round % 2 == 1) ? pos : teamCount - 1 - pos;
    }

    function pick(uint256 leagueId, bytes32 symbol) external {
        League storage lg = _league(leagueId);
        require(lg.status == Status.Drafting, "league not drafting");
        require(symbol != bytes32(0), "empty symbol");
        uint256 joined = _teamIndexPlusOne[leagueId][msg.sender];
        require(joined != 0, "not a team owner");
        (uint256 turnTeam, uint256 round) = this.currentTurn(leagueId);
        require(joined - 1 == turnTeam, "not your turn");
        require(!_symbolTaken[leagueId][symbol], "symbol already drafted");
        _symbolTaken[leagueId][symbol] = true;
        uint256 overall = lg.picks.length + 1;
        lg.picks.push(Pick({overall: overall, round: round, teamIndex: turnTeam, symbol: symbol}));
        emit PickMade(leagueId, overall, turnTeam, symbol);
        if (lg.picks.length == lg.teams.length * lg.rosterSize) {
            lg.status = Status.AwaitingLock;
        }
    }

    function postLockSnapshot(
        uint256 leagueId,
        bytes32[] calldata symbols,
        uint256[] calldata pricesE8
    ) external {
        League storage lg = _league(leagueId);
        require(msg.sender == lg.commissioner, "only commissioner");
        require(lg.status == Status.AwaitingLock, "league not awaiting lock");
        _postSnapshot(lg, symbols, pricesE8, _lockPrices[leagueId]);
        lg.lockTakenAt = block.timestamp;
        lg.status = Status.Locked;
        emit LockSnapshotPosted(leagueId, lg.lockTakenAt, symbols.length);
    }

    function postFinalSnapshot(
        uint256 leagueId,
        bytes32[] calldata symbols,
        uint256[] calldata pricesE8
    ) external {
        League storage lg = _league(leagueId);
        require(msg.sender == lg.commissioner, "only commissioner");
        require(lg.status == Status.Locked, "league not locked");
        _postSnapshot(lg, symbols, pricesE8, _finalPrices[leagueId]);
        lg.finalTakenAt = block.timestamp;
        lg.status = Status.Settled;
        emit FinalSnapshotPosted(leagueId, lg.finalTakenAt, symbols.length);
    }

    /// A snapshot must price every drafted symbol exactly once, with a
    /// positive price — the client-side scorer rejects incomplete snapshots,
    /// so the contract enforces completeness at posting time.
    function _postSnapshot(
        League storage lg,
        bytes32[] calldata symbols,
        uint256[] calldata pricesE8,
        mapping(bytes32 => uint256) storage out
    ) private {
        require(symbols.length == pricesE8.length, "length mismatch");
        require(symbols.length == lg.picks.length, "must price every drafted symbol");
        for (uint256 i = 0; i < symbols.length; i++) {
            require(pricesE8[i] > 0, "price must be positive");
            require(out[symbols[i]] == 0, "duplicate symbol in snapshot");
            out[symbols[i]] = pricesE8[i];
        }
        for (uint256 i = 0; i < lg.picks.length; i++) {
            require(out[lg.picks[i].symbol] != 0, "drafted symbol missing from snapshot");
        }
    }

    // ---- Views (browser reads; no backend needed) ----

    function getLeague(uint256 leagueId)
        external
        view
        returns (
            string memory name,
            address commissioner,
            uint256 rosterSize,
            uint256 maxTeams,
            Status status,
            uint256 teamCount,
            uint256 pickCount,
            uint256 lockTakenAt,
            uint256 finalTakenAt
        )
    {
        League storage lg = _league(leagueId);
        return (
            lg.name,
            lg.commissioner,
            lg.rosterSize,
            lg.maxTeams,
            lg.status,
            lg.teams.length,
            lg.picks.length,
            lg.lockTakenAt,
            lg.finalTakenAt
        );
    }

    function getTeams(uint256 leagueId) external view returns (address[] memory owners, string[] memory names) {
        League storage lg = _league(leagueId);
        owners = new address[](lg.teams.length);
        names = new string[](lg.teams.length);
        for (uint256 i = 0; i < lg.teams.length; i++) {
            owners[i] = lg.teams[i].owner;
            names[i] = lg.teams[i].name;
        }
    }

    function getPicks(uint256 leagueId)
        external
        view
        returns (uint256[] memory teamIndexes, bytes32[] memory symbols, uint256[] memory rounds)
    {
        League storage lg = _league(leagueId);
        teamIndexes = new uint256[](lg.picks.length);
        symbols = new bytes32[](lg.picks.length);
        rounds = new uint256[](lg.picks.length);
        for (uint256 i = 0; i < lg.picks.length; i++) {
            teamIndexes[i] = lg.picks[i].teamIndex;
            symbols[i] = lg.picks[i].symbol;
            rounds[i] = lg.picks[i].round;
        }
    }

    function lockPrice(uint256 leagueId, bytes32 symbol) external view returns (uint256) {
        return _lockPrices[leagueId][symbol];
    }

    function finalPrice(uint256 leagueId, bytes32 symbol) external view returns (uint256) {
        return _finalPrices[leagueId][symbol];
    }

    /// Batch snapshot read for the leaderboard: one call prices a whole board.
    function snapshotPrices(uint256 leagueId, bool isFinal, bytes32[] calldata symbols)
        external
        view
        returns (uint256[] memory pricesE8)
    {
        pricesE8 = new uint256[](symbols.length);
        for (uint256 i = 0; i < symbols.length; i++) {
            pricesE8[i] = isFinal ? _finalPrices[leagueId][symbols[i]] : _lockPrices[leagueId][symbols[i]];
        }
    }

    function _league(uint256 leagueId) private view returns (League storage) {
        require(leagueId < _leagues.length, "no such league");
        return _leagues[leagueId];
    }
}
