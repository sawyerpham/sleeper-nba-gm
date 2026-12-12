
from app.core.services.sleeper_changelog import noticed_entries, transaction_entries
from app.core.services.sleeper_league import details_rel


def test_details_cache_does_not_share_a_file_with_the_providers_raw_league_cache():
    """Details cache does not share a file with the providers raw league cache."""
    assert details_rel("123") != "cache/sleeper_league_123.json"


def season(owners, keepers=None, roster_positions=("PG", "BN"), max_keepers=1, start_time=None):
    """A Sleeper season document with the given owners, keepers and roster settings."""
    users = [{"user_id": u, "display_name": u.upper()} for u in owners.values() if u]
    rosters = [{"roster_id": rid, "owner_id": u, "keepers": (keepers or {}).get(rid)} for rid, u in owners.items()]
    return {"league": {"league_id": "L", "name": "lg", "roster_positions": list(roster_positions),
                       "settings": {"max_keepers": max_keepers}, "scoring_settings": {"pts": 1}},
            "users": users, "rosters": rosters, "draft": {"status": "pre_draft", "start_time": start_time}}


def test_noticed_entries_cover_members_keepers_rules_and_draft_time():
    """Noticed entries cover members keepers rules and draft time."""
    old = season({1: "a", 2: "b"})
    new = season({1: "a", 2: "c"}, keepers={1: ["99"]}, roster_positions=("PG", "PG", "BN"), max_keepers=3, start_time=1_800_000_000_000)
    texts = {(e["who"], e["kind"], e["text"]) for e in noticed_entries(old, new, lambda s: f"P{s}", "t0", "t1")}
    assert ("C", "member", "took over B's team") in texts
    assert ("A", "keeper", "set keeper P99") in texts
    assert any(k == "rules" and t.startswith("roster changed") for _, k, t in texts)
    assert (None, "rules", "keeper limit: 1 → 3") in texts
    assert any(k == "draft" and "scheduled" in t for _, k, t in texts)
    assert noticed_entries(old, old, str, "t0", "t1") == []


def test_transactions_name_the_manager_and_skip_failed_waivers():
    """Transactions name the manager and skip failed waivers."""
    s = season({1: "a", 2: "b"})
    txs = [
        {"transaction_id": "1", "status": "complete", "type": "waiver", "roster_ids": [1], "adds": {"7": 1}, "drops": {"8": 1},
         "settings": {"waiver_bid": 20}, "status_updated": 1_800_000_000_000},
        {"transaction_id": "2", "status": "failed", "type": "waiver", "roster_ids": [2], "adds": {"9": 2}},
        {"transaction_id": "3", "status": "complete", "type": "trade", "roster_ids": [1, 2], "adds": {"7": 2, "5": 1},
         "draft_picks": [], "created": 1_800_000_000_000},
    ]
    out = {e["id"]: e for e in transaction_entries(txs, s, lambda p: f"P{p}")}
    assert out["tx-1"]["who"] == "A" and out["tx-1"]["text"] == "added P7 and dropped P8 (waiver, $20 FAAB)"
    assert "tx-2" not in out
    assert out["tx-3"]["text"] == "Trade: A gets P5; B gets P7"


def test_mock_draft_picks_are_matched_by_seat():
    """Mock draft picks are matched by seat."""
    from types import SimpleNamespace

    from app.core.services.sleeper_league import sync_picks

    me = SimpleNamespace(manager_id="m4", name="me", sleeper_user_id="u4", sleeper_roster_id=4)
    other = SimpleNamespace(manager_id="m6", name="six", sleeper_user_id="u6x", sleeper_roster_id=6)
    luka = SimpleNamespace(player_id=10, sleeper_id="1970", full_name="Luka")
    ant = SimpleNamespace(player_id=11, sleeper_id="2133", full_name="Ant")
    recorded = []
    engine = SimpleNamespace(drafted_ids=lambda: set(), pick=lambda pid, mid, price, slot: recorded.append((pid, mid, price)))
    engine.budget = lambda mid: SimpleNamespace(remaining=100)
    session = SimpleNamespace(players={10: luka, 11: ant}, managers=[me, other], league=SimpleNamespace(min_bid=1),
                              draft=SimpleNamespace(status="live"), engine=engine, invalidate=lambda: None,
                              recommend=lambda pid, mid: SimpleNamespace(fair_value=40.0))
    draft = {"status": "drafting", "draft_order": {"u4": 4}, "slot_to_roster_id": {"4": 4, "6": 6}}
    picks = [{"pick_no": 1, "player_id": "1970", "picked_by": "", "roster_id": None, "draft_slot": 4, "metadata": {"amount": "58"}},
             {"pick_no": 2, "player_id": "2133", "picked_by": "", "roster_id": None, "draft_slot": 6, "metadata": {"amount": "27"}}]
    platform = SimpleNamespace(get_json=lambda path: picks if path.endswith("/picks") else draft)
    out = sync_picks(platform, session, "D")
    assert out["errors"] == [] and recorded == [(10, "m4", 58), (11, "m6", 27)]

    session.players[12] = SimpleNamespace(player_id=12, sleeper_id="1380", full_name="Giannis", team_abbr="MIA")
    draft["metadata"] = {"nominated_player_id": "1380", "highest_offer": "39", "offering_slot": "6", "offering_user_id": "",
                         "nominating_slot": "4", "timer_end_at": "2026-10-14T11:44:09Z"}
    live = sync_picks(platform, session, "D")["live"]
    assert live["player_id"] == 12 and live["high_bid"] == 39 and live["leader"] == "six" and live["nominated_by"] == "me"


def test_a_kept_pickup_costs_his_faab_bid_and_a_free_agent_add_the_minimum():
    """A keeper who wasn't bought at last year's auction: the escalation rule on his winning FAAB bid; a free-agent
    add has no bid, so it escalates from nothing (the minimum). A later pickup replaces an auction price; a trade doesn't."""
    from types import SimpleNamespace

    from app.core.services.sleeper_league import current_keepers, pickup_prices
    from nba_fantasy_shared.models.league import KeeperEscalation, Manager

    tx = lambda kind, sid, when, bid=None, status="complete": {
        "type": kind, "status": status, "status_updated": when, "adds": {sid: 1}, "settings": {"waiver_bid": bid} if bid is not None else None}
    pickups = pickup_prices([tx("waiver", "10", 1, 3), tx("waiver", "10", 5, 12), tx("free_agent", "11", 2),
                             tx("waiver", "12", 3, 40, status="failed"), tx("trade", "13", 4), tx("waiver", "14", 6, 7)])
    assert pickups == {"10": 12, "11": 0, "14": 7}

    prev = {"draft": {"type": "auction", "status": "complete"}, "pickups": pickups,
            "picks": [{"player_id": "13", "metadata": {"amount": "20"}}, {"player_id": "14", "metadata": {"amount": "30"}}]}
    now = {"rosters": [{"roster_id": 1, "owner_id": "u", "keepers": ["10", "11", "13", "14", "15"]}]}
    players = {i: SimpleNamespace(player_id=i, sleeper_id=str(i), full_name=f"P{i}") for i in range(10, 16)}
    kept = current_keepers({"seasons": [now, prev]}, [Manager(manager_id="m1", name="Me", sleeper_roster_id=1)], players, KeeperEscalation())
    cost = {k["player_id"]: (k["last_price"], k["cost"]) for k in kept}
    assert cost[10] == (12, 14)
    assert cost[11] == (0, 1)
    assert cost[13] == (20, 24)
    assert cost[14] == (7, 8)
    assert cost[15] == (None, None)


def test_top3_share_is_of_what_he_spent_at_the_auction_not_of_the_budget():
    """A manager who spent $150 of $200 at auction (the rest went on keepers): 100 on his top three is 67 %, not 50 %."""
    from app.core.services.sleeper_league import tendencies

    pick = lambda uid, amount: {"picked_by": uid, "metadata": {"amount": str(amount), "first_name": "P", "last_name": str(amount)}}
    season_doc = {"league": {"season": "2025"}, "draft": {"type": "auction", "status": "complete", "settings": {"budget": 200}},
                  "picks": [pick("a", x) for x in (40, 30, 20, 30, 30)] + [pick("b", x) for x in (50, 50, 50, 25, 25)]}
    t = tendencies({"seasons": [season_doc]})
    assert t["a"]["top3_share"] == 0.67 and t["b"]["top3_share"] == 0.75


def keeper_seasons(pairs, pickups=None):
    """Two auction seasons of one league: each (last price, kept price) is a player bought, then kept, by owner "a"."""
    def auction(year, picks):
        """A finished auction season with the given picks."""
        return {"league": {"league_id": year, "season": year}, "rosters": [{"roster_id": 3, "owner_id": "a"}],
                "draft": {"type": "auction", "status": "complete"}, "picks": picks}

    pick = lambda i, amount, kept: {"player_id": str(i), "roster_id": 3, "is_keeper": kept, "metadata": {"amount": str(amount)}}
    return {"seasons": [auction("2026", [pick(i, kept, True) for i, (_, kept) in enumerate(pairs)] + [pick(99, 5, None)]),
                        {**auction("2025", [pick(i, last, None) for i, (last, _) in enumerate(pairs)]), "pickups": pickups or {}}]}


# (last season's auction price, the price he was kept for) of every keeper in a real league, 2026-12-12.
REAL_KEEPERS = [(75, 90), (58, 70), (54, 65), (38, 46), (26, 32), (22, 27), (22, 27), (17, 21), (16, 20), (15, 18), (11, 14), (9, 11),
                (8, 10), (6, 8), (6, 8), (5, 6), (5, 6), (2, 3), (2, 3), (1, 2), (1, 2), (1, 2), (1, 2), (1, 2), (1, 2)]


def test_the_keeper_price_rule_is_worked_out_from_real_prices():
    """One rule must price every keeper: the real league's is +$1 per $5 rounded up. Flat, unchanged and full-step
    rules are found too; a player re-bought after the auction doesn't count; unclear or too little evidence is None."""
    from app.core.services.sleeper_league import infer_escalation
    from nba_fantasy_shared.models.league import KeeperEscalation

    rule = infer_escalation(keeper_seasons(REAL_KEEPERS))
    assert (rule.step_dollars, rule.increase_per_step, rule.round_up) == (5, 1, True)
    lasts = [60, 41, 33, 17, 9, 4]
    for want in (KeeperEscalation(), KeeperEscalation(enabled=False), KeeperEscalation(step_dollars=1000, increase_per_step=5, round_up=True)):
        got = infer_escalation(keeper_seasons([(x, want.price(x)) for x in lasts]))
        assert got and [got.price(x) for x in range(1, 101)] == [want.price(x) for x in range(1, 101)]
    assert infer_escalation(keeper_seasons([*REAL_KEEPERS, (30, 1)])) is None
    assert infer_escalation(keeper_seasons([*REAL_KEEPERS, (30, 1)], pickups={str(len(REAL_KEEPERS)): 0})) == rule
    assert infer_escalation(keeper_seasons([(1, 2)] * 8)) is None        # $1 per $5, or +$1 for everyone?
    assert infer_escalation(keeper_seasons(REAL_KEEPERS[:4])) is None
    assert infer_escalation({"seasons": keeper_seasons(REAL_KEEPERS)["seasons"][:1]}) is None and infer_escalation(None) is None


def test_keepers_and_prices_come_from_sleeper_over_typed_ones():
    """A sync replaces a season's typed keeper rows with Sleeper's, keeps seasons Sleeper doesn't show, and sets the
    price rule only while it is still the default."""
    from types import SimpleNamespace

    from app.core.api.leagues import _learn_keepers
    from nba_fantasy_shared.models.draft import KeeperCost, KeeperHistory, KeeperRecord
    from nba_fantasy_shared.models.league import KeeperEscalation, KeeperSettings, Manager

    typed = lambda season, pid, amount: KeeperRecord(season=season, manager_id="m3", player_id=pid, player_name=f"P{pid}",
                                                     cost=KeeperCost(type="auction", amount=amount))
    players = {1000 + i: SimpleNamespace(player_id=1000 + i, sleeper_id=str(i), full_name=f"P{1000 + i}") for i in range(len(REAL_KEEPERS))}
    session = SimpleNamespace(sleeper_details=keeper_seasons(REAL_KEEPERS), players=players, invalidate=lambda: None,
                              managers=[Manager(manager_id="m3", name="A", sleeper_user_id="a", sleeper_roster_id=3)],
                              league=SimpleNamespace(keeper=KeeperSettings()),
                              keeper_history=KeeperHistory(records=[typed("2024-25", 5, 9), typed("2026-27", 1001, 69)]))
    assert len(_learn_keepers(session)) == 2
    rows = session.keeper_history.records
    assert rows[0] == typed("2024-25", 5, 9) and len(rows) == 1 + len(REAL_KEEPERS)
    assert [r.cost.amount for r in rows if r.player_id == 1001] == [70]
    assert session.league.keeper.escalation.round_up and _learn_keepers(session) == []
    session.league.keeper.escalation = mine = KeeperEscalation(step_dollars=10)
    assert _learn_keepers(session) == [] and session.league.keeper.escalation == mine
