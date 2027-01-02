
import json
import threading

import pytest
from fastapi.testclient import TestClient

from app.core.services.app_state import AppState
from app.core.services.pull_service import save_overrides
from app.main import create_app
from nba_fantasy_shared.models.export import DraftExport
from nba_fantasy_shared.providers.fixture_provider import FixturePlatformProvider, FixtureStatsProvider
from nba_fantasy_shared.storage import JsonStore

from .conftest import sign_in

JOKIC, DONCIC, BUTLER, S_CURRY, SETH, WALKER = 203999, 1629029, 202710, 201939, 203552, 1629022
PROVISIONAL_LEAGUE = "000000000000000000"
NFL_LEAGUE = "289646328504385536"


@pytest.fixture(scope="module")
def env(tmp_path_factory, fixtures_dir):
    """A test client over an AppState backed by fixture providers and a temp store."""
    store = JsonStore(tmp_path_factory.mktemp("api-data"))
    state = AppState(store, FixtureStatsProvider(fixtures_dir), FixturePlatformProvider(fixtures_dir))
    client = TestClient(create_app(state))
    sign_in(client)
    return client, state, store, fixtures_dir


@pytest.fixture(scope="module")
def pulled(env):
    """The env after a fixture data pull has finished."""
    client, state, *_ = env
    r = client.post("/api/data/pull", json={})
    assert r.status_code == 202 and r.json()["state"] in ("running", "done")
    state._pull_thread.join(30)
    status = client.get("/api/data/pull/status").json()
    assert status["state"] == "done", status
    return env


def league(client, league_id="lg1", name="League One"):
    """Create a league through the API and return its JSON."""
    r = client.post("/api/leagues", json={"league_id": league_id, "name": name})
    assert r.status_code == 201, r.text
    return r.json()


def test_health_and_empty_status_before_pull(env):
    """Health and empty status before pull."""
    client, state, *_ = env
    assert client.get("/api/health").json()["ok"] is True
    status = client.get("/api/data/status").json()
    assert status["pull"]["state"] in ("idle", "running", "done")


def test_pull_reports_progress_and_reloads_the_pool(pulled):
    """Pull reports progress and reloads the pool."""
    client, state, *_ = pulled
    status = client.get("/api/data/pull/status").json()
    assert status["state"] == "done" and status["records"] == 23 and status["game_log_players"] == 19
    assert [r["source"] for r in status["reports"]] == ["nba_api", "sleeper", "sleeper", "nba_api"]
    assert status["reconcile_counts"]["name_team"] == 15
    data = client.get("/api/data/status").json()
    assert data["players"] == 23 and data["caches"]["game_logs_hours"] is not None
    assert data["reconcile"]["counts"]["sleeper_only"] == 1
    assert client.get("/api/health").json()["players"] == 23


def test_second_pull_request_while_running_is_rejected(pulled):
    """Second pull request while running is rejected."""
    client, state, *_ = pulled
    gate = threading.Event()
    blocker = threading.Thread(target=gate.wait, daemon=True)
    blocker.start()
    original = state._pull_thread
    state._pull_thread = blocker
    try:
        assert client.post("/api/data/pull", json={}).status_code == 409
    finally:
        gate.set()
        blocker.join()
        state._pull_thread = original


def test_player_search_is_accent_insensitive_and_marks_drafted(pulled):
    """Player search is accent insensitive and marks drafted."""
    client, *_ = pulled
    hits = client.get("/api/players", params={"q": "jok"}).json()
    assert hits[0]["player_id"] == JOKIC and hits[0]["eligibility"] == ["C"] and hits[0]["injury_status"] == "healthy"
    curries = {h["full_name"] for h in client.get("/api/players", params={"q": "curry"}).json()}
    assert curries == {"Stephen Curry", "Seth Curry"}
    assert client.get("/api/players", params={"q": "zzz"}).json() == []
    find = lambda q, **kw: client.get("/api/players", params={"q": q, **kw}).json()
    assert find("jokick")[0]["full_name"] == "Nikola Jokić" and find("jokick")[0]["close"]   # a typo: the closest spelling
    assert find("joker")[0]["full_name"] == "Nikola Jokić" and "close" not in find("jok")[0]   # a nickname; a plain match
    assert find("steph curry")[0]["full_name"] == "Stephen Curry"
    assert find("lakres", everything=True)[0] == {"abbr": "LAL", "close": True} and find("x" * 5000) == []


def test_player_detail_with_valuation_and_history(pulled):
    """Player detail with valuation and history."""
    client, *_ = pulled
    body = client.get(f"/api/players/{JOKIC}").json()
    assert body["record"]["team_abbr"] == "DEN" and body["overrides"]["eligibility_source"] == "sleeper"
    assert body["valuation"]["bonus_counts"]["triple_double"] == 34
    assert len(body["detail"]["season_totals"]) == 11 and body["detail"]["birthdate"] == "1995-02-19"
    no_hist = client.get(f"/api/players/{S_CURRY}", params={"include_history": "false"}).json()
    assert no_hist["detail"] is None and no_hist["valuation"]["games_played"] > 0
    assert client.get("/api/players/1").status_code == 404


def test_create_list_get_delete_league(pulled):
    """Create list get delete league."""
    client, *_ = pulled
    doc = league(client, "tmp", "Temp")
    assert doc["schema_version"] == 1 and len(doc["managers"]) == 12 and doc["draft"]["status"] == "setup"
    assert doc["league"]["roster_season"] == "2026-27" and doc["league"]["budget_per_manager"] == 200
    assert client.post("/api/leagues", json={"league_id": "tmp", "name": "dup"}).status_code == 409
    assert client.post("/api/leagues", json={"league_id": "bad id!", "name": "x"}).status_code == 400
    west = client.post("/api/leagues", json={"league_id": "west", "name": "W", "timezone": "America/Los_Angeles"}).json()
    odd = client.post("/api/leagues", json={"league_id": "odd", "name": "O", "timezone": "Mars/Olympus"}).json()
    assert (west["league"]["timezone"], odd["league"]["timezone"]) == ("America/Los_Angeles", "America/Chicago")   # the browser's zone, if real
    assert {row["league_id"] for row in client.get("/api/leagues").json()} >= {"tmp"}
    assert client.get("/api/leagues/tmp").json()["league"]["name"] == "Temp"
    assert client.delete("/api/leagues/tmp").status_code == 204
    assert client.get("/api/leagues/tmp").status_code == 404
    assert client.get("/api/leagues/tmp/draft").status_code == 404


def test_time_zone_goes_on_every_league_and_waivers_stay_put(pulled):
    """POST /leagues/timezone moves each league's zone, not when its waivers run; a settings form opened before can't undo it."""
    client, *_ = pulled
    for lid in ("tz-a", "tz-b"):
        league(client, lid, lid)
    form = client.get("/api/leagues/tz-a/settings").json()
    assert {"tz-a", "tz-b"} <= set(client.post("/api/leagues/timezone", json={"timezone": "Asia/Manila"}).json()["changed"])
    assert client.post("/api/leagues/timezone", json={"timezone": "Asia/Manila"}).json() == {"changed": []}
    assert client.post("/api/leagues/timezone", json={"timezone": "Mars/Olympus"}).status_code == 400
    client.post("/api/leagues/timezone", json={"timezone": "Europe/London"})
    saved = client.put("/api/leagues/tz-a/settings", json={**form, "waiver_hour": 3}).json()
    assert (saved["timezone"], saved["waiver_timezone"], saved["waiver_hour"]) == ("Europe/London", "America/Chicago", 3)


def test_settings_put_recomputes_valuations_and_validates(pulled):
    """Settings put recomputes valuations and validates."""
    client, state, *_ = pulled
    league(client, "lg-settings", "Settings")
    before = client.get(f"/api/players/{JOKIC}", params={"league_id": "lg-settings", "include_history": "false"}).json()["valuation"]["avg_fpts"]
    settings = client.get("/api/leagues/lg-settings/settings").json()
    settings["scoring"]["base"]["pts"] = 1.0
    settings["ranking"]["min_games_full_confidence"] = 10
    settings["keeper"]["max_per_manager"] = 2
    r = client.put("/api/leagues/lg-settings/settings", json=settings)
    assert r.status_code == 200 and r.json()["scoring"]["base"]["pts"] == 1.0 and r.json()["keeper"]["max_per_manager"] == 2
    after = client.get(f"/api/players/{JOKIC}", params={"league_id": "lg-settings", "include_history": "false"}).json()["valuation"]["avg_fpts"]
    assert after > before
    assert client.get("/api/leagues/lg-settings").json()["league"]["scoring"]["base"]["pts"] == 1.0
    settings["budget_per_manager"] = 10
    assert client.put("/api/leagues/lg-settings/settings", json=settings).status_code in (400, 422)
    settings["budget_per_manager"] = 200
    settings["league_id"] = "other"
    assert client.put("/api/leagues/lg-settings/settings", json=settings).status_code == 400


def test_managers_endpoints(pulled):
    """Managers endpoints."""
    client, *_ = pulled
    league(client, "lg-managers", "Managers")
    r = client.patch("/api/leagues/lg-managers/managers/m2", json={"name": "Early Eddie", "behavior": {"spend_pace": "early", "aggression": 1.2}})
    assert r.status_code == 200 and r.json()["behavior"]["spend_pace"] == "early"
    r = client.patch("/api/leagues/lg-managers/managers/m3", json={"is_user": True})
    managers = client.get("/api/leagues/lg-managers/managers").json()
    assert [m["manager_id"] for m in managers if m["is_user"]] == ["m3"]
    assert client.patch("/api/leagues/lg-managers/managers/m99", json={"name": "x"}).status_code == 404
    two = [{"manager_id": "a", "name": "A", "is_user": True, "budget_total": 200}, {"manager_id": "b", "name": "B", "budget_total": 200}]
    r = client.put("/api/leagues/lg-managers/managers", json=two)
    assert r.status_code == 200 and len(r.json()) == 2
    assert client.get("/api/leagues/lg-managers/draft").json()["nomination_order"] == ["a", "b"]
    assert client.get("/api/leagues/lg-managers/settings").json()["num_managers"] == 2
    assert client.put("/api/leagues/lg-managers/managers", json=[two[1]]).status_code == 400


def test_keeper_evaluate_endpoint(pulled):
    """Keeper evaluate endpoint."""
    client, *_ = pulled
    league(client, "lg-keep", "Keeper check")
    r = client.post("/api/leagues/lg-keep/keepers/evaluate", json={"candidates": [
        {"manager_id": "m1", "player_id": JOKIC, "last_price": 17},
        {"manager_id": "m1", "player_id": WALKER, "last_price": 17, "keeper_price": 3},
    ]})
    assert r.status_code == 200, r.text
    jokic, walker = r.json()
    assert jokic["keeper_price"] == 20 and jokic["verdict"] == "good" and jokic["full_name"] == "Nikola Jokić"
    assert walker["keeper_price"] == 3 and walker["computed_price"] == 20 and walker["verdict"] in ("bad", "even")
    assert client.post("/api/leagues/lg-keep/keepers/evaluate", json={"candidates": [{"manager_id": "m1", "player_id": 1, "last_price": 5}]}).status_code == 400
    settings = client.get("/api/leagues/lg-keep/settings").json()
    assert settings["keeper"]["escalation"] == {"enabled": True, "step_dollars": 5, "increase_per_step": 1, "round_up": False}
    settings["keeper"]["escalation"]["increase_per_step"] = 2
    assert client.put("/api/leagues/lg-keep/settings", json=settings).status_code == 200
    r = client.post("/api/leagues/lg-keep/keepers/evaluate", json={"candidates": [{"manager_id": "m1", "player_id": JOKIC, "last_price": 17}]})
    assert r.json()[0]["keeper_price"] == 23


def test_keeper_history_put_validates_max_per_manager(pulled):
    """Keeper history put validates max per manager."""
    client, *_ = pulled
    league(client, "lg-keepers", "Keepers")
    rec = {"season": "2025-26", "manager_id": "m1", "player_id": JOKIC, "player_name": "Nikola Jokić", "cost": {"type": "auction", "amount": 55}}
    assert client.put("/api/leagues/lg-keepers/keepers/history", json={"records": [rec, {**rec, "player_id": DONCIC}]}).status_code == 400
    r = client.put("/api/leagues/lg-keepers/keepers/history", json={"records": [rec, {**rec, "manager_id": "m2", "player_id": DONCIC}]})
    assert r.status_code == 200 and len(r.json()["records"]) == 2
    assert len(client.get("/api/leagues/lg-keepers/keepers/history").json()["records"]) == 2
    assert len(client.get("/api/leagues/lg-keepers").json()["keepers"]["history"]) == 2


def test_sleeper_preview_and_apply(pulled):
    """Sleeper preview and apply."""
    client, state, *_ = pulled
    league(client, "lg-sleeper", "Sleeper Test")
    r = client.post("/api/leagues/lg-sleeper/sleeper/preview", json={"sleeper_league_id": PROVISIONAL_LEAGUE})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["scoring_map"]["provisional"] is False and body["scoring_map"]["unknown_keys"] == []
    assert [d["field"] for d in body["diffs"]] == ["name"]
    r = client.post("/api/leagues/lg-sleeper/sleeper/apply", json={"sleeper_league_id": PROVISIONAL_LEAGUE, "apply": ["name", "scoring", "roster_slots", "keepers"]})
    assert r.status_code == 200
    assert r.json()["name"] == "Provisional NBA league fixture" and r.json()["scoring"]["source"] == "sleeper"
    assert r.json()["sleeper_league_id"] == PROVISIONAL_LEAGUE and r.json()["keeper"]["max_per_manager"] == 1
    assert client.post("/api/leagues/lg-sleeper/sleeper/preview", json={"sleeper_league_id": NFL_LEAGUE}).status_code == 400
    assert client.post("/api/leagues/lg-sleeper/sleeper/preview", json={"sleeper_league_id": "1"}).status_code == 404

    state.get_session("lg-sleeper").league.name = "Old name"
    assert client.post("/api/leagues/lg-sleeper/season/sync").json()["renamed"] == "Provisional NBA league fixture"
    assert client.get("/api/leagues/lg-sleeper").json()["league"]["name"] == "Provisional NBA league fixture"
    assert client.post("/api/leagues/lg-sleeper/season/sync").json()["renamed"] is None


def test_full_draft_flow_over_the_api(pulled):
    """Full draft flow over the api."""
    client, state, *_ = pulled
    league(client, "lg-draft", "Draft")
    top = client.get("/api/leagues/lg-draft/rankings", params={"limit": 3}).json()
    assert top[0]["player_id"] == JOKIC and top[0]["rank"] == 1 and top[0]["rosterable"]

    r = client.post("/api/leagues/lg-draft/draft/pick", json={"player_id": JOKIC, "manager_id": "m1", "price": 10})
    assert r.status_code == 400 and "not live" in r.json()["detail"]
    r = client.post("/api/leagues/lg-draft/draft/start", json={"keepers": [{"manager_id": "m3", "player_id": DONCIC, "cost": 50}]})
    assert r.status_code == 200
    view = r.json()
    assert view["status"] == "live" and view["next_nominator"] == "m1" and view["picks"][0]["is_keeper"] is True
    m3 = next(m for m in view["managers"] if m["manager_id"] == "m3")
    assert m3["budget"]["remaining"] == 150 and m3["budget"]["open_mandatory"] == 14 and m3["open_slots"]["PG"] == 0

    r = client.post("/api/leagues/lg-draft/draft/nominate", json={"player_id": JOKIC, "manager_id": "m2"})
    assert r.status_code == 400 and "Manager 1's turn" in r.json()["detail"]
    r = client.post("/api/leagues/lg-draft/draft/nominate", json={"player_id": JOKIC})
    assert r.json()["current_nomination"]["nominated_by"] == "m1"

    rec = client.get(f"/api/leagues/lg-draft/recommend/{JOKIC}").json()
    assert rec["can_bid"] and rec["my_max_bid"] == 186 and 1 <= rec["recommended_max"] <= 186 and rec["rationale"]
    assert client.get("/api/leagues/lg-draft/recommend/1").status_code == 400
    guide = client.get("/api/leagues/lg-draft/spending", params={"player_id": JOKIC}).json()
    assert guide["name"] and guide["me"]["remaining"] == 200 and guide["me"]["open_mandatory"] == 15 and guide["room_open_mandatory"] == 179
    assert guide["money_rank"] == 1 and guide["inflation"] > 0 and len(guide["advice"]) >= 3 and len(guide["plan"]) == 7
    assert guide["focus"]["player_id"] == JOKIC and 1 <= guide["focus"]["suggested"] <= 186
    assert guide["focus"]["verdict"] in {"buy", "star", "pricey"} and guide["focus"]["text"]
    assert guide["targets"] and all(1 <= t["suggested"] <= 186 for t in guide["targets"])
    assert client.get("/api/leagues/lg-draft/spending", params={"manager_id": "m3"}).json()["me"]["remaining"] == 150

    r = client.post("/api/leagues/lg-draft/draft/pick", json={"player_id": JOKIC, "manager_id": "m1", "price": 187})
    assert r.status_code == 400 and "exceeds the cap" in r.json()["detail"]
    r = client.post("/api/leagues/lg-draft/draft/pick", json={"player_id": JOKIC, "manager_id": "m1", "price": rec["recommended_max"]})
    assert r.status_code == 200 and r.json()["picks"][-1]["nominated_by"] == "m1" and r.json()["next_nominator"] == "m2"
    assert all(row["player_id"] != JOKIC for row in client.get("/api/leagues/lg-draft/rankings").json())
    assert client.post("/api/leagues/lg-draft/draft/undo").json()["next_nominator"] == "m1"
    assert client.get("/api/leagues/lg-draft/rankings", params={"limit": 1}).json()[0]["player_id"] == JOKIC
    r = client.post("/api/leagues/lg-draft/draft/pick", json={"player_id": JOKIC, "manager_id": "m1", "price": 70, "slot": "UTIL"})
    assert r.json()["picks"][-1]["slot"] == "UTIL"
    r = client.patch("/api/leagues/lg-draft/draft/picks/2", json={"slot": "C"})
    assert r.json()["picks"][-1]["slot"] == "C"
    r = client.post("/api/leagues/lg-draft/draft/pick", json={"player_id": BUTLER, "manager_id": "m2", "price": 12})
    assert r.json()["next_nominator"] == "m3" and r.json()["progress"] == pytest.approx(2 / 179, abs=1e-4)

    walker = next(row for row in client.get("/api/leagues/lg-draft/rankings").json() if row["player_id"] == WALKER)
    assert walker["stack_if_added"] == 2
    hits = client.get("/api/players", params={"q": "jok", "league_id": "lg-draft"}).json()
    assert hits[0]["drafted_by"] == "m1"
    everyone = client.get("/api/leagues/lg-draft/rankings", params={"include_unrosterable": "true"}).json()
    assert len(everyone) == 23 - 3
    r = client.put("/api/leagues/lg-draft/draft/nomination-order", json={"order": ["m12"] + [f"m{i}" for i in range(1, 12)]})
    assert r.status_code == 200 and r.json()["nomination_order"][0] == "m12"
    assert r.json()["next_nominator"] == "m3"
    assert client.put("/api/leagues/lg-draft/draft/nomination-order", json={"order": ["m1"]}).status_code == 400
    r = client.put("/api/leagues/lg-draft/draft/next-nominator", json={"manager_id": "m8"})
    assert r.status_code == 200 and r.json()["next_nominator"] == "m8"
    assert client.put("/api/leagues/lg-draft/draft/next-nominator", json={"manager_id": "m99"}).status_code == 400

    fresh = AppState(state.store, state.stats, state.platform)
    s2 = fresh.get_session("lg-draft")
    assert len(s2.draft.picks) == 3 and s2.engine.budget("m1").remaining == 130 and s2.draft.status == "live"
    assert client.post("/api/leagues/lg-draft/draft/complete").json()["status"] == "complete"
    assert client.post("/api/leagues/lg-draft/draft/pick", json={"player_id": SETH, "manager_id": "m4", "price": 1}).status_code == 400


def test_picks_can_be_moved_between_managers_edited_and_removed(pulled):
    """Fixing 'who drafted whom' after the fact: PATCH / DELETE a recorded pick; keeper history follows."""
    client, state, *_ = pulled
    league(client, "lg-edit", "Pick edits")
    assert client.post("/api/leagues/lg-edit/draft/start", json={"keepers": [{"manager_id": "m3", "player_id": DONCIC, "cost": 50}]}).status_code == 200
    assert client.post("/api/leagues/lg-edit/draft/pick", json={"player_id": JOKIC, "manager_id": "m1", "price": 70}).status_code == 200
    assert client.post("/api/leagues/lg-edit/draft/pick", json={"player_id": BUTLER, "manager_id": "m2", "price": 12}).status_code == 200

    r = client.patch("/api/leagues/lg-edit/draft/picks/2", json={"manager_id": "m2", "price": 65})
    assert r.status_code == 200
    pick = next(p for p in r.json()["picks"] if p["pick_number"] == 2)
    budgets = {m["manager_id"]: m["budget"]["remaining"] for m in r.json()["managers"]}
    assert pick["manager_id"] == "m2" and pick["price"] == 65 and pick["slot"] == "C"
    assert budgets["m1"] == 200 and budgets["m2"] == 200 - 12 - 65
    assert client.patch("/api/leagues/lg-edit/draft/picks/2", json={"price": 500}).status_code == 400
    assert client.patch("/api/leagues/lg-edit/draft/picks/42", json={"price": 5}).status_code == 400

    r = client.patch("/api/leagues/lg-edit/draft/picks/1", json={"manager_id": "m4"})
    assert r.status_code == 200 and next(p for p in r.json()["picks"] if p["pick_number"] == 1)["manager_id"] == "m4"
    rows = [k for k in state.get_session("lg-edit").keeper_history.records if k.season == "2026-27"]
    assert [(k.manager_id, k.player_id, k.cost.amount) for k in rows] == [("m4", DONCIC, 50)]

    r = client.delete("/api/leagues/lg-edit/draft/picks/3")
    assert r.status_code == 200 and [p["pick_number"] for p in r.json()["picks"]] == [1, 2]
    assert any(row["player_id"] == BUTLER for row in client.get("/api/leagues/lg-edit/rankings").json())
    assert client.delete("/api/leagues/lg-edit/draft/picks/3").status_code == 400
    fresh = AppState(state.store, state.stats, state.platform)
    assert len(fresh.get_session("lg-edit").draft.picks) == 2


def test_settings_managers_keepers_and_scoring_are_editable_mid_draft(pulled):
    """SPEC Definition of Done: league settings editable both at setup and mid-draft."""
    client, state, *_ = pulled
    league(client, "lg-mid", "Mid-draft edits")
    assert client.post("/api/leagues/lg-mid/draft/start", json={"keepers": []}).status_code == 200
    assert client.post("/api/leagues/lg-mid/draft/pick", json={"player_id": JOKIC, "manager_id": "m2", "price": 60}).status_code == 200
    before = client.get("/api/leagues/lg-mid/rankings", params={"limit": 1}).json()[0]

    settings = client.get("/api/leagues/lg-mid/settings").json()
    settings["scoring"]["base"]["ast"] = 3.0
    settings["scoring"]["bonuses"][1]["threshold"] = 30
    settings["ranking"]["weight_ceiling"] = 0.0
    assert client.put("/api/leagues/lg-mid/settings", json=settings).status_code == 200
    after = client.get("/api/leagues/lg-mid/rankings", params={"limit": 1}).json()[0]
    assert after["avg_fpts"] != before["avg_fpts"] or after["player_id"] != before["player_id"]
    assert client.get("/api/leagues/lg-mid/draft").json()["status"] == "live"

    settings = client.get("/api/leagues/lg-mid/settings").json()
    settings["roster_slots"] = [s for s in settings["roster_slots"] if s["slot"] != "BN"] + [{"slot": "BN", "count": 6}]
    settings["budget_per_manager"] = 250
    assert client.put("/api/leagues/lg-mid/settings", json=settings).status_code == 200
    view = client.get("/api/leagues/lg-mid/draft").json()
    m2 = next(m for m in view["managers"] if m["manager_id"] == "m2")
    assert m2["budget"]["open_mandatory"] == 12 and m2["open_slots"]["BN"] == 6
    r = client.patch("/api/leagues/lg-mid/managers/m2", json={"budget_total": 250, "name": "Renamed"})
    assert r.status_code == 200
    m2 = next(m for m in client.get("/api/leagues/lg-mid/draft").json()["managers"] if m["manager_id"] == "m2")
    assert m2["budget"]["remaining"] == 190 and m2["name"] == "Renamed"

    order = [f"m{i}" for i in range(12, 0, -1)]
    assert client.put("/api/leagues/lg-mid/draft/nomination-order", json={"order": order}).json()["nomination_order"] == order
    rec = {"season": "2025-26", "manager_id": "m4", "player_id": DONCIC, "player_name": "Luka Dončić", "cost": {"type": "auction", "amount": 61}}
    assert client.put("/api/leagues/lg-mid/keepers/history", json={"records": [rec]}).status_code == 200
    assert client.get("/api/leagues/lg-mid").json()["keepers"]["history"][0]["cost"]["amount"] == 61
    assert client.get("/api/leagues/lg-mid/draft").json()["status"] == "live"


def _comparable(doc: DraftExport) -> dict:
    """A league document as a dict without its generation time, for equality checks."""
    return doc.model_dump(mode="json", exclude={"generated_at"})


def test_gate_export_round_trips_with_no_data_loss(pulled):
    """Gate export round trips with no data loss."""
    client, state, store, _ = pulled
    league(client, "lg-export", "Export League")
    state.overrides[S_CURRY].notes = "watch minutes"
    save_overrides(store, state.overrides)
    r = client.post("/api/leagues/lg-export/draft/start", json={"keepers": [{"manager_id": "m3", "player_id": DONCIC, "cost": 50}]})
    assert r.status_code == 200
    for pid, mgr, price in [(JOKIC, "m1", 70), (BUTLER, "m2", 12), (S_CURRY, "m1", 25), (WALKER, "m4", 1)]:
        assert client.post("/api/leagues/lg-export/draft/pick", json={"player_id": pid, "manager_id": mgr, "price": price}).status_code == 200

    r = client.post("/api/leagues/lg-export/export")
    assert r.status_code == 200
    body = r.json()
    on_disk = json.loads(store.path(body["relative_path"]).read_text(encoding="utf-8"))
    assert on_disk == body["document"]

    exported = DraftExport.model_validate(on_disk)
    assert exported.schema_version == 1 and exported.generated_by == "draft-advisor"
    session = state.get_session("lg-export")
    assert _comparable(exported) == _comparable(session.to_export())
    assert _comparable(DraftExport.model_validate_json(exported.model_dump_json())) == _comparable(exported)

    assert set(exported.players) == {str(p) for p in (DONCIC, JOKIC, BUTLER, S_CURRY, WALKER)}
    curry = exported.players[str(S_CURRY)]
    assert curry.overrides.notes == "watch minutes" and curry.overrides.injury_source == "sleeper"
    assert exported.players[str(JOKIC)].valuation.bonus_counts["triple_double"] == 34
    assert exported.players[str(WALKER)].valuation.games_played == 0 and exported.players[str(WALKER)].record.match_method == "static_list"
    assert [k.player_id for k in exported.keepers.current] == [DONCIC]
    assert exported.keepers.history[0].player_id == DONCIC and exported.keepers.history[0].season == "2026-27"
    assert [p.player_id for p in exported.draft.picks] == [DONCIC, JOKIC, BUTLER, S_CURRY, WALKER]
    assert exported.league.mandatory_slot_count() == 15

    assert _comparable(DraftExport.model_validate(store.read_json("leagues/lg-export.json"))) == _comparable(exported)
    fresh = AppState(store, state.stats, state.platform)
    restored = fresh.get_session("lg-export")
    assert _comparable(restored.to_export()) == _comparable(exported)
    assert restored.engine.budget("m1").remaining == 105 and restored.engine.next_nominator() == "m5"
    assert restored.rankings()[0].player_id not in {JOKIC, DONCIC}
    from app.core.engine.session import DraftSession
    lonely = DraftSession.from_export(exported, {}, {}, {})
    assert {p.player_id for p in lonely.draft.picks} <= set(lonely.players)
    assert lonely.engine.budget("m3").remaining == 150


def test_team_card_ranks_are_this_seasons(pulled, monkeypatch):
    """Record, overall and fantasy ranks come from this season's team table, not last season's standings or projections."""
    from app.core.api import players

    client, *_ = pulled
    league(client, "lg-now", "Now League")
    row = lambda w, lo, fp: {"wins": w, "losses": lo, "diff": 1.0, "fp": fp}  # noqa: E731
    monkeypatch.setattr(players, "season_teams", lambda *_: {"SAS": row(20, 6, 74.2), "DEN": row(19, 5, 72.2), "UTA": row(3, 20, 75.0)})
    team = client.get(f"/api/players/{JOKIC}?league_id=lg-now&include_history=false").json()["team"]
    assert (team["record"], team["overall_rank"], team["fp_rank"], team["fpg"], team["teams"]) == ("19-5", 1, 3, 72.2, 3)
    assert not team["fp_projected"]
    monkeypatch.setattr(players, "season_teams", lambda *_: None)   # Sleeper doesn't answer: no record beats last season's
    team = client.get(f"/api/players/{JOKIC}?league_id=lg-now&include_history=false").json()["team"]
    assert team["record"] is None and team["overall_rank"] is None and team["fp_projected"]


def test_player_detail_has_his_team_with_teammates_and_ranks(pulled):
    """Player detail has his team with teammates and ranks."""
    client, *_ = pulled
    league(client, "lg-team", "Team League")
    team = client.get(f"/api/players/{JOKIC}?league_id=lg-team&include_history=false").json()["team"]
    assert team["abbr"] == "DEN" and team["logo"].endswith("/den.png")
    assert 1 <= team["fp_rank"] <= team["teams"] and team["fp_projected"]
    role = team["role"]
    assert role["star"] and role["rank"] == 1 and role["label"].startswith("Clear #1") or role["label"] == "#1 option (shared)"
    assert 0 < role["share"] < 1 and role["vs"]["fpg"] <= role["fpg"]
    assert any(m["is_self"] for m in team["teammates"])
    starters = [m for m in team["teammates"] if m["starter"]]
    assert team["teammates"][:len(starters)] == starters
    order = ["PG", "SG", "SF", "PF", "C"]
    assert [order.index(m["depth"]) for m in starters] == sorted(order.index(m["depth"]) for m in starters)


def test_teammates_list_starters_by_games_started_over_the_depth_chart(pulled, monkeypatch):
    """A hurt starter Sleeper dropped down the chart is listed with the starters, the backup in his spot with the rest."""
    from app.core.api import players

    client, *_ = pulled
    league(client, "lg-five", "Five League")
    rec = client.app.state.app_state.get_session("lg-five").players[JOKIC]
    rec.fantasy = rec.fantasy.model_copy(update={"depth_chart_position": "C", "depth_chart_order": 8})
    me = lambda: next(m for m in client.get(f"/api/players/{JOKIC}?league_id=lg-five&include_history=false").json()["team"]["teammates"] if m["is_self"])
    assert (me()["starter"], me()["depth"]) == (False, "C8")
    monkeypatch.setattr(players, "live_starters", lambda state, abbr: {rec.sleeper_id})
    assert (me()["starter"], me()["depth"]) == (True, "C")
    rec.fantasy = rec.fantasy.model_copy(update={"depth_chart_order": 1})
    monkeypatch.setattr(players, "live_starters", lambda state, abbr: set())
    assert (me()["starter"], me()["depth"]) == (False, "C")


def test_depth_grid_puts_a_hurt_starter_first_at_his_spot(pulled):
    """Sleeper drops a starter who is out for long to the bottom of the chart (past the five shown); he still leads his spot."""
    from app.core.api.players import depth_grid

    client, *_ = pulled
    league(client, "lg-grid", "Grid League")
    session = client.app.state.app_state.get_session("lg-grid")
    pids = [p for p, r in session.players.items() if r.fantasy and r.sleeper_id][:7]
    for order, pid in enumerate(pids, 1):
        session.players[pid].fantasy = session.players[pid].fantasy.model_copy(update={"depth_chart_position": "PF", "depth_chart_order": order})
    grid = lambda five: [c["player_id"] for c in depth_grid(session, [(10.0, p) for p in pids], five=five)["PF"]]
    assert grid(None) == pids[:5]
    assert grid({session.players[pids[6]].sleeper_id}) == [pids[6], *pids[:4]]


def test_depth_grid_gives_each_starter_his_own_spot(pulled):
    from app.core.api.players import depth_grid

    client, *_ = pulled
    league(client, "lg-spots", "Spots League")
    session = client.app.state.app_state.get_session("lg-spots")
    chart = [(["PG", "SG"], None, None), (["SF", "SG"], "SG", 1), (["PG", "SF", "SG"], "SF", 1), (["C", "PF", "SF"], "C", 5), (["C"], "C", 1), (["C", "PF"], "PF", 1)]
    pids = [p for p, r in session.players.items() if r.fantasy and r.sleeper_id][:6]
    for pid, (eligible, pos, order) in zip(pids, chart):
        session.players[pid].fantasy = session.players[pid].fantasy.model_copy(
            update={"fantasy_positions": eligible, "depth_chart_position": pos, "depth_chart_order": order})
    five = {session.players[p].sleeper_id for p in pids[:5]}
    grid = {pos: [c["player_id"] for c in cells] for pos, cells in depth_grid(session, [(10.0, p) for p in pids], five=five).items()}
    assert grid == {"PG": [pids[0]], "SG": [pids[1]], "SF": [pids[2]], "PF": [pids[3], pids[5]], "C": [pids[4]]}


def test_player_detail_works_for_a_player_with_no_projection(pulled):
    """A deep-bench player with no projection or valuation (not in his team's roster list) still gets his Team block; it used to 500."""
    client, *_ = pulled
    league(client, "lg-nobody", "Nobody League")
    session = client.app.state.app_state.get_session("lg-nobody")
    pid = next(p for p, r in session.players.items() if r.team_abbr and p != JOKIC)
    session.players[pid].projection = None
    session.valuations.pop(pid, None)
    r = client.get(f"/api/players/{pid}?league_id=lg-nobody&include_history=false")
    assert r.status_code == 200, r.text
    assert any(m["is_self"] and m["fpg"] == 0 for m in r.json()["team"]["teammates"])


def test_nba_teams_and_room_strength(pulled):
    """Nba teams and room strength."""
    client, *_ = pulled
    league(client, "lg-nba", "NBA League")
    teams = client.get("/api/leagues/lg-nba/nba-teams").json()
    assert teams and all(t["talent_fpg"] > 0 and t["proj_wins"] is None for t in teams)
    room = client.get("/api/leagues/lg-nba/room").json()
    assert len(room) == 12 and all(m["win_score"] > 0 and m["per_slot"] > 0 for m in room)


def test_sleeper_apply_takes_the_drafts_auction_budget(pulled, monkeypatch):
    """The Sleeper draft's auction budget shows in the preview and applies to the league and, in setup, every manager."""
    from app.core.api import leagues as api_leagues

    client, state, *_ = pulled
    league(client, "lg-budget", "Budget")
    monkeypatch.setattr(api_leagues, "_draft_budget", lambda state, lg: 300)
    diffs = client.post("/api/leagues/lg-budget/sleeper/preview", json={"sleeper_league_id": PROVISIONAL_LEAGUE}).json()["diffs"]
    assert {"field": "budget_per_manager", "current": 200, "sleeper": 300} in diffs
    r = client.post("/api/leagues/lg-budget/sleeper/apply", json={"sleeper_league_id": PROVISIONAL_LEAGUE, "apply": ["budget"]})
    assert r.json()["budget_per_manager"] == 300
    assert {m.budget_total for m in state.get_session("lg-budget").managers} == {300}


def test_draft_budget_reads_auction_drafts_only():
    """An auction draft's settings.budget; a snake draft or no draft gives None."""
    from types import SimpleNamespace

    from app.core.api.leagues import _draft_budget

    def state(draft):
        """A state whose Sleeper provider answers /draft/<id> with `draft`."""
        return SimpleNamespace(platform=SimpleNamespace(get_json=lambda path: draft))

    lg = SimpleNamespace(draft_id="1411463084496703489")
    assert _draft_budget(state({"type": "auction", "settings": {"budget": 200}}), lg) == 200
    assert _draft_budget(state({"type": "snake", "settings": {"rounds": 13}}), lg) is None
    assert _draft_budget(state(None), SimpleNamespace(draft_id=None)) is None


def test_sleeper_waiver_days_decode_from_two_known_leagues():
    """daily_waivers_days, read against two leagues whose run days their managers confirmed (2026-11-30): 5802 = Mon +
    Tue and 10917 = Sat + Sun, hour 0 = midnight Pacific = 2 AM Central; another zone shifts hour and day; off = None."""
    from datetime import date
    from zoneinfo import ZoneInfo

    from app.core.api.leagues import sleeper_waiver_schedule

    ct, day = ZoneInfo("America/Chicago"), date(2026, 11, 30)
    daily = {"daily_waivers": 1, "daily_waivers_hour": 0}
    assert sleeper_waiver_schedule({**daily, "daily_waivers_days": 5802}, ct, day) == ([0, 1], 2)
    assert sleeper_waiver_schedule({**daily, "daily_waivers_days": 10917}, ct, day) == ([5, 6], 2)
    assert sleeper_waiver_schedule({**daily, "daily_waivers_days": 5802}, ZoneInfo("Pacific/Honolulu"), day) == ([0, 6], 22)
    assert sleeper_waiver_schedule({**daily, "daily_waivers": 0, "daily_waivers_days": 5802}, ct, day) is None


def test_leagues_from_an_older_import_are_upgraded_once(pulled, monkeypatch):
    """A Sleeper-linked league imported before the current SLEEPER_IMPORT_VERSION gets the Sleeper-derived settings
    re-applied once at startup (here its waiver schedule); an up-to-date or unlinked league is left alone."""
    from app.core.api import leagues as api_leagues

    client, state, *_ = pulled
    league(client, "lg-old", "Old import")
    league(client, "lg-free", "Not on Sleeper")
    client.post("/api/leagues/lg-old/sleeper/apply", json={"sleeper_league_id": PROVISIONAL_LEAGUE, "apply": ["scoring"]})
    assert state.get_session("lg-old").league.sleeper_import_version == 0
    real = state.platform.fetch_league
    monkeypatch.setattr(state.platform, "fetch_league", lambda sid: real(sid).model_copy(update={"settings": {
        **real(sid).settings, "daily_waivers": 1, "daily_waivers_days": 5802, "daily_waivers_hour": 0}}), raising=False)
    monkeypatch.setattr(api_leagues, "_draft_budget", lambda state, lg: None)
    done = api_leagues.upgrade_leagues(state)
    lg = state.get_session("lg-old").league
    assert "lg-old" in done and "lg-free" not in done and lg.sleeper_import_version == api_leagues.SLEEPER_IMPORT_VERSION
    assert (lg.waiver_days, lg.waiver_hour) == ([0, 1], 2) and any(c.startswith("waivers:") for c in done["lg-old"])
    assert api_leagues.upgrade_leagues(state) == {}


def test_find_sleeper_leagues_by_username(pulled, monkeypatch):
    """A Sleeper username lists that user's NBA leagues this season (name, id, size); an unknown user is a 404; a
    malformed name never reaches Sleeper (422); odd league ids from Sleeper are dropped; it is rate limited."""
    client, state, *_ = pulled
    asked = []
    monkeypatch.setattr(state.platform, "fetch_user_id", lambda name: asked.append(name) or ("77" if name == "fan" else None), raising=False)
    monkeypatch.setattr(state.platform, "fetch_user_leagues", lambda uid, season: [
        {"league_id": "1411463084496703488", "name": "decided ", "status": "in_season", "total_rosters": 12},
        {"league_id": "../admin", "name": "x"}], raising=False)
    r = client.get("/api/leagues/sleeper/find", params={"username": "fan"})
    assert r.json() == {"user_id": "77", "leagues": [{"league_id": "1411463084496703488", "name": "decided ", "status": "in_season", "teams": 12}]}
    assert client.get("/api/leagues/sleeper/find", params={"username": "nobody"}).status_code == 404
    assert client.get("/api/leagues/sleeper/find", params={"username": "../user/1"}).status_code == 422 and "../user/1" not in asked
    codes = [client.get("/api/leagues/sleeper/find", params={"username": "fan"}).status_code for _ in range(20)]
    assert codes[-1] == 429


def test_who_you_are_is_known_before_a_league_is_saved(pulled, monkeypatch):
    """A name is matched to a roster by username, display name or co-ownership; a wrong one is a 404 (a friend's typo
    once left him as the league's first manager); the manager saved with the league stays you through the first sync."""
    from fastapi.testclient import TestClient

    from app.core.services.sleeper_league import managers_from_sleeper
    from nba_fantasy_shared.models.league import Manager

    from .conftest import sign_in

    _, state, *_ = pulled
    client = TestClient(pulled[0].app)   # its own lookup quota
    sign_in(client, "member@test.local")
    users = [{"user_id": "1", "display_name": "aaron27"}, {"user_id": "5", "display_name": "JoshHanson0"}, {"user_id": "9", "display_name": "Watcher"}]
    rosters = [{"roster_id": 1, "owner_id": "1", "co_owners": ["8"]}, {"roster_id": 5, "owner_id": "5", "co_owners": None}, {"roster_id": 6, "owner_id": None}]
    monkeypatch.setattr(state.platform, "get_json", lambda path: users if path.endswith("users") else rosters, raising=False)
    monkeypatch.setattr(state.platform, "fetch_user_id", lambda name: {"josh_login": "5", "helper": "8", "watcher": "9"}.get(name), raising=False)
    ask = lambda name: client.get("/api/leagues/sleeper/member", params={"league": "1411463084496703488", "name": name})  # noqa: E731
    josh = {"user_id": "5", "roster_id": 5, "name": "JoshHanson0"}
    assert ask("josh_login").json() == ask("joshhanson0").json() == josh and ask("helper").json()["roster_id"] == 1
    assert [ask(n).status_code for n in ("joshhansen0", "watcher", "../1")] == [404] * 3
    assert client.get("/api/leagues/sleeper/member", params={"league": "../x", "name": "a"}).status_code == 422
    first = [Manager(manager_id="m1", name="JoshHanson0", is_user=True, sleeper_user_id="5", sleeper_roster_id=5), Manager(manager_id="m2", name="Manager 2")]
    synced = managers_from_sleeper({"seasons": [{"users": users, "rosters": rosters}]}, first)
    assert [m.name for m in synced if m.is_user] == ["JoshHanson0"]


def test_sleeper_username_cannot_walk_the_sleeper_url(pulled, monkeypatch):
    """Security review 2026-11-30: "." / ".." are refused before reaching Sleeper (requests turns /v1/user/.. into /v1/),
    and an odd Sleeper reply (not a user object, or a non-numeric id) is treated as no such user."""
    from fastapi.testclient import TestClient

    from nba_fantasy_shared.providers.sleeper_provider import SleeperProvider

    from .conftest import sign_in

    client, *_ = pulled
    fresh = TestClient(client.app)   # its own lookup quota (other tests spend the shared client's)
    sign_in(fresh, "walker@test.local")
    for bad in (".", "..", "...", ".hidden"):
        assert fresh.get("/api/leagues/sleeper/find", params={"username": bad}).status_code == 422, bad
    p = SleeperProvider.__new__(SleeperProvider)
    for reply in ([{"user_id": "1"}], {"user_id": "../league/1"}, {"user_id": None}, "<html>"):
        p._get_json = lambda path, label, r=reply: r
        assert p.fetch_user_id("fan") is None, reply
    p._get_json = lambda path, label: {"user_id": "836054888193556480"}
    assert p.fetch_user_id("fan") == "836054888193556480"


def test_the_pool_follows_sleepers_daily_list(pulled):
    """Trades and signings since the last data pull come from the Sleeper list already on disk, with no call."""
    from datetime import datetime, timezone

    client, *_ = pulled
    state = client.app.state.app_state
    jokic = state.players[JOKIC]
    entry = lambda name, team, **kw: {"full_name": name, "first_name": name.split()[0], "last_name": name.split()[-1], "team": team, "active": True, "status": "ACT", "fantasy_positions": ["C"], **kw}
    payload = {jokic.sleeper_id: entry("Nikola Jokić", "LAL", player_id=jokic.sleeper_id, fantasy_positions=["C", "PF"]), "9001": entry("New Signing", "ORL", player_id="9001"),
               "9002": entry("Known Vet", None, player_id="9002", status="FA", years_exp=9, search_rank=300), "9003": entry("Old Nobody", None, status="FA", years_exp=9, search_rank=900)}
    state.platform.cached_players = lambda: (payload, datetime(2026, 12, 7, tzinfo=timezone.utc))
    state.sync_sleeper_players()
    assert state.players[JOKIC].team_abbr == "LAL" and state.overrides[JOKIC].eligibility == ["PF", "C"] and state.players[-9001].team_abbr == "ORL"
    assert -9002 in state.players and -9003 not in state.players and state.overrides[-9001].eligibility == ["C"]
    assert client.get("/api/players/-9001").json()["record"]["full_name"] == "New Signing"
