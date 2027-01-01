from datetime import datetime, timedelta, timezone

from app.notify import due

NOW = datetime(2026, 11, 8, 1, 0, tzinfo=timezone.utc)


def test_due_sends_once_inside_the_alarm_window():
    swap = {"kind": "swap", "sid": "1", "backup_sid": "2", "alarm": "2026-11-08T00:55Z", "by": "2026-11-08T01:10Z"}
    late = {"kind": "gtd", "sid": "3", "alarm": "2026-11-08T01:30Z", "by": "2026-11-08T02:00Z"}
    gone = {"kind": "gtd", "sid": "4", "alarm": "2026-11-08T00:00Z", "by": "2026-11-08T00:30Z"}
    out = {"kind": "out", "sid": "5", "alarm": "now", "by": "2026-11-08T02:00Z"}
    got = due([swap, late, gone, out], "2026-11-08", NOW, set())
    assert [w["sid"] for _, w in got] == ["1", "5"]
    assert not due([swap], "2026-11-08", NOW, {k for k, _ in got})


def test_lineup_moves_are_due_before_the_tip_they_must_beat_in_one_message():
    from zoneinfo import ZoneInfo

    from app.notify import move_lines, moves_text
    moves = [{"sid": "1", "name": "Harden", "from": "BN", "to": "PG", "by": "2026-11-08T01:20Z"},
             {"sid": "2", "name": "Sharpe", "from": "BN", "to": "C", "by": "2026-11-08T02:00Z"},
             {"sid": "3", "name": "Dunn", "from": "PG", "to": "BN", "by": None}]
    got = due(move_lines(moves), "2026-11-08", NOW, set())
    assert [m["sid"] for _, m in got] == ["1"]
    text = moves_text([m for _, m in got], [m for m in moves if not m["by"]], ZoneInfo("America/New_York"))
    assert text == "Set your lineup before 8:20 PM:\nHarden: BN → PG\nDunn: PG → BN"
    assert not due(move_lines(moves), "2026-11-08", NOW, {k for k, _ in got})


def test_calls_read_the_same_on_telegram_as_on_the_today_page():
    """Each call kind in the page's words (lockin.calls), as Telegram text; an OUT / GTD line ends with its injury note."""
    from zoneinfo import ZoneInfo

    from app.lockin.calls import words
    from app.notify import body

    tz = ZoneInfo("America/Chicago")

    def msg(w, tag=None, **extra):
        """The message for watch line w."""
        return body({**w, "words": words(w, tag), **extra}, tz)
    assert msg({"kind": "gtd", "name": "Jaime Jaquez Jr.", "slot": "PF", "backup": "Domantas Sabonis"}, "GTD", note="Ankle, day to day") == (
        "Jaime Jaquez Jr. PF is GTD\nAnkle, day to day")
    assert msg({"kind": "out", "name": "A", "slot": "SF", "backup": None}, "Out") == "A SF is OUT\nNobody on the bench tonight fits SF"
    assert msg({"kind": "lock", "name": "Onyeka Okongwu", "slot": "C", "x": 11.9, "wait": 9.0, "win_lock": 0.351, "win_wait": 0.326}) == (
        "Lock Onyeka Okongwu at C for 11.9 FP\n35.1% WP now vs 32.6% WP waiting")
    assert msg({"kind": "lock", "name": "Jaime Jaquez Jr.", "slot": "PF", "x": 11.6, "wait": 9.2, "win_lock": 1.0, "win_wait": 0.998}) == (
        "Lock Jaime Jaquez Jr. at PF for 11.6 FP\n+2.4 FP over the ~9.2 FP still to come")
    won = {"kind": "swap", "name": "A", "slot": "PF", "backup": "B", "est": 6.2, "swap": 10.5, "win_swap": 1.0, "win_keep": 0.999}
    assert msg({**won, "decision": "SWAP", "beat": 0.78, "beat_later": 0.894}) == (
        "Start B for A PF\nA is expected to finish ~6.2 FP, B ~10.5 FP\nB: 78% chance to beat A's ~6.2 FP, 89% with his games still to come")
    assert msg({**won, "decision": "KEEP", "est": 12.0, "beat": 0.3, "beat_later": None}).endswith("\nB: 30% chance to beat A's ~12 FP")
    assert msg({**won, "decision": "SWAP"}) == "Start B for A PF\nA is expected to finish ~6.2 FP, B ~10.5 FP"
    assert msg({**won, "decision": "KEEP", "est": 12.0}) == "Keep A PF over B\nA is expected to finish ~12 FP, B ~10.5 FP"
    pending = {"kind": "swap", "decision": "PENDING", "name": "A", "slot": "PF", "backup": "Domantas Sabonis", "alarm": "2026-12-03T01:55Z",
               "options": [{"name": "Walker Kessler", "slot": "C"}, {"name": "Jaime Jaquez Jr.", "slot": "PF"}]}
    assert msg(pending) == ("Check Domantas Sabonis @ 7:55 PM")
    assert msg({**won, "decision": "PENDING"}) == "Check what A PF scores\nA is on pace for ~6.2 FP, B ~10.5 FP if you swap him in later"
    assert msg({**won, "decision": "SWAP", "final": True, "beat": 0.78}) == (
        "Start B for A PF\nA scored 6.2 FP, B is expected to score ~10.5 FP\nB: 78% chance to beat A's 6.2 FP")
    swap = {"kind": "swap", "decision": "SWAP", "name": "A", "slot": "PF", "backup": "B", "est": 6.2, "swap": 10.5, "win_swap": 0.41, "win_keep": 0.35}
    assert msg(swap) == "Start B for A PF\nA is expected to finish ~6.2 FP, B ~10.5 FP\n41.0% WP swapping vs 35.0% WP keeping"
    assert body({"kind": "status", "text": "B is now Out"}, tz) == "B is now Out"


def test_prefs_gate_lines_and_a_lock_call_needs_its_wpa():
    from app.notify import NotifyPrefs, wanted

    prefs = NotifyPrefs(lock_min_wpa=5, swap=False).model_dump()
    players = {"1": {"sid": "1", "win_lock": 0.71, "win_wait": 0.64}, "2": {"sid": "2", "win_lock": 0.60, "win_wait": 0.58}}
    assert wanted({"kind": "lock", "sid": "1"}, prefs, players)
    assert not wanted({"kind": "lock", "sid": "2"}, prefs, players)
    assert not wanted({"kind": "lock", "sid": "9"}, prefs, players)
    assert wanted({"kind": "lock", "sid": "9"}, NotifyPrefs().model_dump(), players)
    assert not wanted({"kind": "swap", "sid": "1"}, prefs, players) and wanted({"kind": "gtd", "sid": "1"}, prefs, players)
    assert wanted({"kind": "status", "change": "cleared"}, prefs, players)
    assert not wanted({"kind": "status", "change": "out"}, {**prefs, "out": False}, players)


def test_status_changes_on_your_roster_after_the_first_poll():
    from app.notify import status_lines

    seen = {}
    players = {"1": {"name": "A", "injury_tag": "GTD", "injury_note": "GTD: Knee - Soreness"}, "2": {"name": "B", "injury_tag": None},
               "3": {"name": "C", "injury_tag": "Out"}}
    assert status_lines(seen, players, ["1", "2", "3"]) == []
    players = {"1": {"name": "A", "injury_tag": None}, "2": {"name": "B", "injury_tag": "Out", "injury_note": "Out: Ankle - Sprain"},
               "3": {"name": "C", "injury_tag": "DTD", "injury_note": "DTD"}}
    got = status_lines(seen, players, ["1", "2", "3"])
    assert [(w["change"], w["text"]) for w in got] == [("cleared", "A cleared to play (was GTD)"), ("out", "B is now Out: Ankle - Sprain"),
                                                       ("dtd", "C is now DTD")]
    assert all(w["kind"] == "status" and w["alarm"] == "now" for w in got)
    assert status_lines(seen, players, ["1", "2", "3"]) == []
    assert [k for k, _ in due(got, "2026-11-12", NOW, set())] == ["2026-11-12|status|1|ok", "2026-11-12|status|2|Out", "2026-11-12|status|3|DTD"]


def test_notify_api_reports_the_link_and_saves_the_prefs(tmp_path, fixtures_dir, monkeypatch):
    from fastapi.testclient import TestClient

    from app import notify
    from app.core.services.app_state import AppState
    from app.main import create_app
    from nba_fantasy_shared.providers.fixture_provider import FixturePlatformProvider, FixtureStatsProvider
    from nba_fantasy_shared.storage import JsonStore

    from .conftest import sign_in

    monkeypatch.setattr(notify, "load_env", lambda *a, **k: None)
    monkeypatch.delenv("TELEGRAM_BOT_TOKEN", raising=False)
    monkeypatch.delenv("TELEGRAM_CHAT_ID", raising=False)
    store = JsonStore(tmp_path)
    client = TestClient(create_app(AppState(store, FixtureStatsProvider(fixtures_dir), FixturePlatformProvider(fixtures_dir))))
    assert client.get("/api/notify").status_code == 401
    sign_in(client, "fan@test.local")
    assert client.get("/api/notify").status_code == 403          # alerts are admin-only
    me = sign_in(client)
    r = client.get("/api/notify")
    assert r.status_code == 200 and r.json() == {"configured": False, "prefs": notify.NotifyPrefs().model_dump()}
    r = client.put("/api/notify/prefs", json={"lock": False, "lock_min_wpa": 5})
    assert r.status_code == 200 and r.json()["lock"] is False and r.json()["lock_min_wpa"] == 5 and r.json()["swap"] is True
    accounts = client.app.state.app_state.accounts
    assert client.get("/api/notify").json()["prefs"] == r.json() and notify.read_prefs(accounts, me["id"]) == r.json()
    assert client.put("/api/notify/prefs", json={"lock_min_wpa": 500}).status_code == 422


def test_same_player_same_day_is_one_key_whoever_the_backup_is():
    """OUT / GTD / lock repeat for a new backup is noise; a swap resends only when it turns from a check into SWAP; leagues are separate."""
    from app.notify import key_of

    gtd = {"kind": "gtd", "sid": "1", "backup_sid": "2"}
    assert key_of(gtd, "d") == key_of({**gtd, "backup_sid": "9"}, "d")
    swap = {"kind": "swap", "sid": "1", "backup_sid": "2", "decision": "PENDING"}
    assert key_of(swap, "d") == key_of({**swap, "backup_sid": "9", "decision": "KEEP"}, "d")
    assert key_of(swap, "d") != key_of({**swap, "decision": "SWAP"}, "d")
    assert key_of(gtd, "d", "lg1") != key_of(gtd, "d", "lg2")
    assert not due([{**gtd, "alarm": "now"}], "d", NOW, {"d|gtd|1|2"}, "lg1")   # sent under the old key format earlier today


def test_out_message_covers_the_status_push_and_the_lineup_move():
    """One injury = one message: the OUT line replaces 'is now Out' and the move lines for the starter and his backup."""
    from app.notify import covered_sids, quiet_status

    out = {"kind": "out", "sid": "1", "backup_sid": "2", "name": "A", "text": "A is OUT tonight: bench him and start B at SF now."}
    gtd = {"kind": "gtd", "sid": "3", "backup_sid": "4", "name": "C", "text": "C is questionable: check."}
    status = [{"kind": "status", "change": "out", "sid": "1"}, {"kind": "status", "change": "out", "sid": "5"},
              {"kind": "status", "change": "dtd", "sid": "3"}, {"kind": "status", "change": "cleared", "sid": "1"}]
    assert [(x["change"], x["sid"]) for x in quiet_status(status, [out, gtd])] == [("out", "5"), ("cleared", "1")]
    assert covered_sids([out, gtd], "d", "lg", set()) == set()
    assert covered_sids([out, gtd], "d", "lg", {"lg|d|out|1|"}) == {"1", "2"}


def test_one_injury_is_one_message_through_the_watcher(monkeypatch):
    """Replay of 11-21: a starter goes Out. The OUT line, the 'is now Out' push and the lineup moves used to be three messages."""
    from types import SimpleNamespace

    from app import notify
    from app.core.api import deps
    from app.lockin import service

    out = {"kind": "out", "sid": "1", "name": "A", "backup": "B", "backup_sid": "2", "alarm": "now", "by": "2099-01-01T00:00Z",
           "text": "A is OUT tonight: bench him and start B at SF now."}
    moves = [{"sid": "1", "name": "A", "from": "SF", "to": "BN", "by": "2099-01-01T00:00Z"},
             {"sid": "2", "name": "B", "from": "BN", "to": "SF", "by": "2099-01-01T00:00Z"}]
    plan = {"players": [{"sid": "1"}], "today": {"date": "2026-11-21", "watch": [out], "moves": moves}}
    tag = {"v": None}
    view = {"today": "2026-11-21", "tz": "America/New_York", "week": 1, "players": {"1": {"name": "A", "injury_tag": None}}}
    monkeypatch.setattr(deps, "_session", lambda *a: None)
    monkeypatch.setattr(service, "week_view", lambda *a, **k: {**view, "players": {"1": {"name": "A", "injury_tag": tag["v"]}}})
    monkeypatch.setattr(service, "team_plan", lambda *a, **k: plan)
    monkeypatch.setattr(service, "http_fetch", lambda *a, **k: None)
    monkeypatch.setattr(notify, "read_prefs", lambda accounts, uid: notify.NotifyPrefs().model_dump())
    msgs = []
    monkeypatch.setattr(notify, "send", lambda text, chat, accounts=None: chat == 7 and (msgs.append(text) or True))
    state = SimpleNamespace(store=None, platform=None, leagues=SimpleNamespace(list_ids=lambda: ["lg", "unlinked"]), accounts=linked_owner())
    sent, tags = set(), {}
    notify.watch_once(state, sent, tags)      # first poll: records the tag, sends the OUT line, covers the moves
    tag["v"] = "Out"
    notify.watch_once(state, sent, tags)      # the tag flips to Out: no second message
    assert msgs == ["A is OUT tonight: bench him and start B at SF now."]
    notify.watch_once(state, sent, tags)
    assert len(msgs) == 1


def test_lineup_moves_wait_until_the_locks_settle(monkeypatch, tmp_path):
    """Replay of 12-12: a poll planned from locks made halfway sent a move the last lock ruled out. Moves wait until no lock
    changed on Sleeper for LOCKS_SETTLE, then go out if they still stand."""
    import os
    import time
    from types import SimpleNamespace

    from app import notify
    from app.core.api import deps
    from app.lockin import service
    from nba_fantasy_shared.storage.json_store import JsonStore

    moves = [{"sid": "1", "name": "James Harden", "from": "BN", "to": "PG", "by": "2099-01-01T00:00Z"}]
    plan = {"players": [{"sid": "1"}], "today": {"date": "2026-12-12", "watch": [], "moves": moves}}
    view = {"today": "2026-12-12", "tz": "America/Chicago", "week": 8, "players": {"1": {"name": "James Harden"}}}
    monkeypatch.setattr(deps, "_session", lambda *a: SimpleNamespace(league=SimpleNamespace(sleeper_league_id="L1")))
    monkeypatch.setattr(service, "week_view", lambda *a, **k: view)
    monkeypatch.setattr(service, "team_plan", lambda *a, **k: plan)
    monkeypatch.setattr(service, "http_fetch", lambda *a, **k: None)
    monkeypatch.setattr(service, "espn_injuries", lambda *a: {})
    monkeypatch.setattr(notify, "read_prefs", lambda accounts, uid: {**notify.NotifyPrefs().model_dump(), "moves_lead": 60 * 24 * 365 * 100})
    msgs = []
    monkeypatch.setattr(notify, "send", lambda text, chat, accounts=None: msgs.append(text) or True)
    store = JsonStore(tmp_path)
    state = SimpleNamespace(store=store, platform=None, leagues=SimpleNamespace(list_ids=lambda: ["lg"]), accounts=linked_owner())
    service.read_picks(lambda *a: {"data": {"matchup_legs_raw": [{"roster_id": 1, "starters_games": {"2": "g"}}]}}, "L1", 8)   # a new lock
    notify.watch_once(state, sent := set(), {})
    assert not msgs and not sent
    old = time.time() - notify.LOCKS_SETTLE.total_seconds() - 1
    os.utime(service.DATA_STORE.path(service._last_good_rel(service.picks_url("L1", 8))), (old, old))
    notify.watch_once(state, sent, {})
    assert len(msgs) == 1 and "James Harden: BN → PG" in msgs[0]


def test_two_copies_of_one_sleeper_league_alert_once(monkeypatch):
    """Replay of 11-22: an owner had "tobedecided" and a re-imported "sleeper-1" on the same Sleeper league, and every
    alert arrived twice. Only the sleeper-<id> copy is watched; a different Sleeper league of the same owner still is."""
    from types import SimpleNamespace

    from app import notify
    from app.core.api import deps
    from app.lockin import service

    sleeper = {"tobedecided": "1", "sleeper-1": "1", "other": "2"}
    polled = []

    def session(state, lid):
        """A session whose league points at its Sleeper league."""
        polled.append(lid)
        return SimpleNamespace(league=SimpleNamespace(sleeper_league_id=sleeper[lid]))

    monkeypatch.setattr(deps, "_session", session)
    monkeypatch.setattr(service, "week_view", lambda *a, **k: {"today": "2026-11-22", "tz": "UTC", "week": 1, "players": {}})
    monkeypatch.setattr(service, "team_plan", lambda *a, **k: {"players": [], "today": {}})
    monkeypatch.setattr(service, "http_fetch", lambda *a, **k: None)
    monkeypatch.setattr(service, "espn_injuries", lambda *a: {})
    acc = linked_owner()
    uid = acc.owner("lg")
    for lid in sleeper:
        acc.own(lid, uid)
    state = SimpleNamespace(store=None, platform=None, leagues=SimpleNamespace(list_ids=lambda: ["tobedecided", "sleeper-1", "other"]), accounts=acc)
    notify.watch_once(state, set(), {})
    assert polled == ["sleeper-1", "tobedecided", "other"]   # tobedecided is looked at, then dropped as a duplicate
    watched = []
    monkeypatch.setattr(service, "week_view", lambda s, *a, **k: watched.append(s.league.sleeper_league_id) or {"today": "2026-11-22", "tz": "UTC", "week": 1, "players": {}})
    notify.watch_once(state, set(), {})
    assert watched == ["1", "2"]


def _row(back, what="Right knee", comment=""):
    """An ESPN injury row as espn_injuries returns it."""
    from datetime import date
    return {"back": date.fromisoformat(back), "what": what, "comment": comment}


def test_injury_phrase_gives_a_rough_estimate_and_espns_note_never_days_out():
    from datetime import date

    from app.notify import injury_phrase

    today = date(2026, 11, 21)
    assert injury_phrase(_row("2026-12-14"), today) == "Right knee: rough return estimate Dec 14"
    # a next-day date is a placeholder, and so is any date on a day-to-day (GTD) row: no estimate, just ESPN's note
    assert injury_phrase(_row("2026-11-22", comment="Questionable for Monday."), today) == "Right knee\nQuestionable for Monday."
    assert injury_phrase({**_row("2026-12-14"), "fantasy": "GTD"}, today) == "Right knee"
    assert injury_phrase(_row("2026-11-21", what=""), today) == ""


def test_injury_news_fires_on_a_new_injury_or_a_shift_not_on_drift_or_the_first_poll():
    from datetime import date

    from app.notify import injury_news, normalize_name

    players = {"1": {"name": "Jaren Jackson Jr."}}
    seen, today = {}, date(2026, 11, 21)
    key = normalize_name("Jaren Jackson Jr.")
    mk = lambda back, c="": {key: _row(back, comment=c)} if back else {}
    assert injury_news(seen, players, ["1"], mk("2026-11-25"), today) == []                       # first poll: record
    assert injury_news(seen, players, ["1"], mk("2026-11-26"), today) == []                       # 1-day drift: quiet
    got = injury_news(seen, players, ["1"], mk("2026-12-14", "Torn MCL, 6-to-8 weeks."), today)  # diagnosis: shift
    assert [g["text"] for g in got] == ["Jaren Jackson Jr. injury update: Right knee: rough return estimate Dec 14\nTorn MCL, 6-to-8 weeks."]
    assert injury_news(seen, players, ["1"], mk("2026-12-14"), today) == []                       # unchanged: quiet
    assert injury_news(seen, players, ["1"], mk(None), today) == [] and seen["1"] is None          # healed: record
    assert len(injury_news(seen, players, ["1"], mk("2026-12-01"), today)) == 1                   # a new injury later: news


def test_an_injured_starter_gets_one_message_with_the_injury_and_days(monkeypatch):
    """Through the watcher: Jackson goes Out with an ESPN row -> the OUT line carries the injury; no status or news duplicate."""
    from types import SimpleNamespace

    from app import notify
    from app.core.api import deps
    from app.lockin import service

    out = {"kind": "out", "sid": "1", "name": "Jaren Jackson Jr.", "backup": "B", "backup_sid": "2", "alarm": "now", "by": "2099-01-01T00:00Z",
           "text": "Jaren Jackson Jr. is OUT tonight: bench him and start B at C now."}
    plan = {"players": [{"sid": "1"}], "today": {"date": "2026-11-21", "watch": [out], "moves": []}}
    tag = {"v": None}
    rows = {"on": False}
    monkeypatch.setattr(deps, "_session", lambda *a: None)
    monkeypatch.setattr(service, "week_view", lambda *a, **k: {"today": "2026-11-21", "tz": "America/New_York", "week": 1,
                                                               "players": {"1": {"name": "Jaren Jackson Jr.", "injury_tag": tag["v"]}}})
    monkeypatch.setattr(service, "team_plan", lambda *a, **k: plan)
    monkeypatch.setattr(service, "http_fetch", lambda *a, **k: None)
    monkeypatch.setattr(service, "espn_injuries", lambda f: {notify.normalize_name("Jaren Jackson Jr."): _row("2026-12-14")} if rows["on"] else {})
    monkeypatch.setattr(notify, "read_prefs", lambda accounts, uid: notify.NotifyPrefs().model_dump())
    msgs = []
    monkeypatch.setattr(notify, "send", lambda text, chat, accounts=None: chat == 7 and (msgs.append(text) or True))
    state = SimpleNamespace(store=None, platform=None, leagues=SimpleNamespace(list_ids=lambda: ["lg", "unlinked"]), accounts=linked_owner())
    sent, tags = set(), {}
    plan["today"]["watch"] = []
    notify.watch_once(state, sent, tags)                       # healthy baseline
    plan["today"]["watch"], tag["v"], rows["on"] = [out], "Out", True
    notify.watch_once(state, sent, tags)
    assert msgs == ["Jaren Jackson Jr. is OUT tonight: bench him and start B at C now.\nRight knee: rough return estimate Dec 14"]
    notify.watch_once(state, sent, tags)
    assert len(msgs) == 1


def test_notes_about_a_game_already_played_are_left_out():
    from datetime import date

    from app.notify import about_past_game, current_notes, next_game, normalize_name

    today = date(2027, 1, 1)
    games = [{"date": "2026-12-31", "opp": "NOP", "home": False, "tip": "2027-01-01T01:00Z", "state": "post"},
             {"date": "2027-01-02", "opp": "CHI", "home": True, "tip": "2027-01-03T01:00Z", "state": "pre"}]
    past = lambda text, at, g=games: about_past_game(text, at, g, today)
    assert past("Kessler (illness) is listed as out for Thursday's game versus New Orleans.", "2026-12-31T23:10Z")
    assert past("Ruled out Thursday with illness; do not start him.", "2026-12-31T23:12:00+00:00")
    assert past("Won't play tonight.", "2026-12-31T23:10Z")
    assert not past("Listed as out for Saturday's game.", "2026-12-31T23:10Z")
    assert not past("Left Thursday's game with a facial injury.", "2027-01-01T02:10Z")
    assert not past("Torn MCL, re-evaluated in six weeks.", "2026-12-20T23:10Z")
    assert not past("Out for Thursday's game.", "")
    assert about_past_game("Out for Thursday's game.", "2026-12-31T23:10Z", [], today)
    players = {"1": {"name": "Walker Kessler", "games": games}}
    key = normalize_name("Walker Kessler")
    espn = {key: {**_row("2027-01-02", "Illness", "Out for Thursday's game."), "reported": "2026-12-31T23:10Z"}}
    assert current_notes(players, ["1"], espn, today)[key]["comment"] == "" and espn[key]["comment"]
    assert next_game(players["1"], today) == "Next game: Saturday vs the Bulls"
    assert next_game(players["1"], date(2027, 1, 2)) == "Next game: today vs the Bulls"
    assert next_game({"games": games[:1]}, today) == ""


def test_kessler_upgraded_on_friday_gets_no_thursday_note(monkeypatch):
    from types import SimpleNamespace

    from app import ai, notify
    from app.core.api import deps
    from app.lockin import service

    tag = {"v": "Out"}
    games = [{"date": "2026-12-31", "opp": "NOP", "home": False, "tip": "2027-01-01T01:00Z", "state": "post"},
             {"date": "2027-01-02", "opp": "CHI", "home": True, "tip": "2027-01-03T01:00Z", "state": "pre"}]
    view = lambda *a, **k: {"today": "2027-01-01", "tz": "UTC", "week": 11, "players": {
        "1": {"name": "Walker Kessler", "injury_tag": tag["v"], "injury_note": f"{tag['v']}: Illness", "games": games}}}
    row = {notify.normalize_name("Walker Kessler"): {**_row("2027-01-02", "Illness", "Kessler is out for Thursday's game."), "reported": "2026-12-31T23:10Z"}}
    fact = {"sid": "1", "takeaway": "Ruled out Thursday with illness; do not start him.", "published": "2026-12-31T23:12:00+00:00"}
    monkeypatch.setattr(ai, "facts", lambda store: {"a": fact})
    monkeypatch.setattr(ai, "adjust", lambda v, store: v)
    real = ai.latest_takeaways
    monkeypatch.setattr(ai, "latest_takeaways", lambda store, sids, since, outdated: real(store, sids, since.replace(year=2026, month=12, day=30), outdated))
    monkeypatch.setattr(deps, "_session", lambda *a: SimpleNamespace(league=SimpleNamespace(sleeper_league_id="L1")))
    monkeypatch.setattr(service, "week_view", view)
    monkeypatch.setattr(service, "team_plan", lambda *a, **k: {"players": [{"sid": "1"}], "today": {"date": "2027-01-01", "watch": [], "moves": []}})
    monkeypatch.setattr(service, "http_fetch", lambda *a, **k: None)
    monkeypatch.setattr(service, "espn_injuries", lambda f: row)
    msgs = []
    monkeypatch.setattr(notify, "send", lambda text, chat, accounts=None: msgs.append(text) or True)
    state = SimpleNamespace(store=None, platform=None, leagues=SimpleNamespace(list_ids=lambda: ["lg"]), accounts=linked_owner())
    sent, tags = set(), {}
    notify.watch_once(state, sent, tags)
    tag["v"] = "DTD"
    notify.watch_once(state, sent, tags)
    assert msgs == ["Walker Kessler is now DTD: Illness\nNext game: Saturday vs the Bulls"]


def test_season_ending_is_a_return_after_the_regular_season_or_espn_saying_so():
    from datetime import date

    from app.notify import season_ending

    today = date(2026, 11, 21)
    assert season_ending(_row("2027-07-01"), today) and season_ending(_row("2027-04-15"), today)
    assert not season_ending(_row("2027-04-02"), today) and not season_ending(_row("2026-12-14"), today) and not season_ending(None, today)
    assert season_ending(_row("2026-12-14", comment="Ruled out for the rest of the season."), today)
    assert season_ending(_row("2027-07-01"), date(2027, 2, 1)) and not season_ending(_row("2027-03-01"), date(2027, 2, 1))


def test_the_message_that_reports_a_season_ending_injury_says_sorry_once(monkeypatch):
    """Through the watcher: a starter tears an ACL (ESPN back in July) -> one message with the sorry line; a daily OUT line later has none."""
    from types import SimpleNamespace

    from app import notify
    from app.core.api import deps
    from app.lockin import service

    out = {"kind": "out", "sid": "1", "name": "Jaren Jackson Jr.", "backup": "B", "backup_sid": "2", "alarm": "now", "by": "2099-01-01T00:00Z",
           "text": "Jaren Jackson Jr. is OUT tonight: bench him and start B at C now."}
    plan = {"players": [{"sid": "1"}], "today": {"date": "2026-11-21", "watch": [], "moves": []}}
    tag, day = {"v": None}, {"d": "2026-11-21"}
    row = {notify.normalize_name("Jaren Jackson Jr."): _row("2027-07-01")}
    monkeypatch.setattr(deps, "_session", lambda *a: None)
    monkeypatch.setattr(service, "week_view", lambda *a, **k: {"today": day["d"], "tz": "America/New_York", "week": 1,
                                                               "players": {"1": {"name": "Jaren Jackson Jr.", "injury_tag": tag["v"]}}})
    monkeypatch.setattr(service, "team_plan", lambda *a, **k: plan)
    monkeypatch.setattr(service, "http_fetch", lambda *a, **k: None)
    monkeypatch.setattr(service, "espn_injuries", lambda f: row if tag["v"] else {})
    monkeypatch.setattr(notify, "read_prefs", lambda accounts, uid: notify.NotifyPrefs().model_dump())
    msgs = []
    monkeypatch.setattr(notify, "send", lambda text, chat, accounts=None: chat == 7 and (msgs.append(text) or True))
    state = SimpleNamespace(store=None, platform=None, leagues=SimpleNamespace(list_ids=lambda: ["lg", "unlinked"]), accounts=linked_owner())
    sent, tags = set(), {}
    notify.watch_once(state, sent, tags)                       # baseline
    tag["v"], plan["today"]["watch"] = "Out", [out]
    notify.watch_once(state, sent, tags)
    assert len(msgs) == 1 and msgs[0].endswith("Sorry about Jaren Jackson Jr., this looks like a season-ending injury. Hope the recovery goes well.")
    day["d"], plan["today"]["date"] = "2026-11-22", "2026-11-22"
    notify.watch_once(state, sent, tags)                       # next day's routine OUT reminder: no sorry
    assert len(msgs) == 2 and "Sorry" not in msgs[1]


def linked_owner():
    """Accounts where league "lg" belongs to the owner, whose Telegram chat 7 is linked, and "unlinked" to a plain user
    (no Telegram on that account type, so that league is skipped even with chat 8 linked)."""
    from app.accounts import Accounts

    from .conftest import ADMIN

    acc = Accounts(":memory:")
    uid, other = (acc.verify_login(acc.request_login(e, None))[1]["id"] for e in (ADMIN, "b@test.local"))
    acc.consume_link(acc.link_token(uid), 7, "Sam")
    acc.consume_link(acc.link_token(other), 8, "Bo")          # a plain user's chat: never sent to
    acc.own("lg", uid)
    acc.own("unlinked", other)
    return acc


def test_sleeper_budget_keeps_room_for_page_loads():
    """Background calls stop at their cap while page loads still go through, and both wait out the window instead of failing."""
    from nba_fantasy_shared.providers.sleeper_limit import SleeperLimiter

    t, slept = [0.0], []
    lim = SleeperLimiter(cap=5, background_cap=3, window_s=60, clock=lambda: t[0], sleep=lambda s: (slept.append(s), t.__setitem__(0, t[0] + s)))
    for _ in range(3):
        lim.acquire(background=True)
    assert not slept and lim.used() == 3
    lim.acquire(), lim.acquire()
    assert not slept and lim.used() == 5
    lim.acquire(background=True)            # 5 used, background cap 3: waits until 3 calls have aged out
    assert slept and t[0] >= 60 and lim.used() <= 3


def test_live_data_is_fast_when_quiet_and_slows_to_stay_under_the_cap():
    """Alone: 5 s. 400 live URLs re-read as often as allowed settle under the cap with no call waiting. A busy CPU or a
    429 slows it too."""
    from nba_fantasy_shared.providers.sleeper_limit import SleeperLimiter

    t, load = [0.0], [0.0]
    lim = SleeperLimiter(cap=800, clock=lambda: t[0], sleep=lambda s: t.__setitem__(0, t[0] + s), load=lambda: load[0])
    assert lim.live_ttl() == 5
    read = [-99.0] * 400
    for _ in range(600):
        t[0] += 1
        for i, at in enumerate(read):
            if t[0] - at >= lim.live_ttl():
                lim.acquire()
                read[i] = t[0]
    assert lim.waited == 0 and 10 < lim.live_ttl() <= 90
    t[0] += 61
    load[0] = 0.5
    assert lim.live_ttl() == 10
    load[0] = 3.0
    assert lim.live_ttl() == 90
    load[0] = 0.0
    lim.refused()
    assert lim.live_ttl() == 90


def test_watcher_polls_every_minute_only_near_games(monkeypatch):
    """With no game live or within 2 h, a league is polled once per QUIET_S; a live game makes every round poll."""
    from types import SimpleNamespace

    from app import notify
    from app.lockin import service

    calls, live = [], {"on": False}

    def session(state, lid):
        """Record the poll and stop there (the plan itself is covered elsewhere)."""
        calls.append(lid)
        raise ValueError("stop")

    monkeypatch.setattr(service, "http_fetch", lambda *a, **k: None)
    monkeypatch.setattr(service, "espn_day", lambda f, d, today: {"BOS": {"state": "in" if live["on"] else "pre", "tip": "2099-01-01T00:00Z"}})
    monkeypatch.setattr("app.core.api.deps._session", session)
    state = SimpleNamespace(store=None, platform=None, leagues=SimpleNamespace(list_ids=lambda: ["lg", "unlinked"]), accounts=linked_owner())
    last: dict = {}
    for _ in range(3):
        notify.watch_once(state, set(), {}, last)
    assert calls == ["lg"]                  # quiet: first round only; the unlinked league never
    live["on"] = True
    notify.watch_once(state, set(), {}, last)
    notify.watch_once(state, set(), {}, last)
    assert calls == ["lg", "lg", "lg"]


def test_alerts_go_out_at_the_users_lead_time():
    """Lock / swap / GTD alarms move to the user's minutes before the tip, lineup moves too; 'now' lines don't move."""
    from app.notify import NotifyPrefs, move_lines, retime

    prefs = {**NotifyPrefs().model_dump(), "lock_lead": 60, "swap_lead": 10, "dtd_lead": 45, "moves_lead": 20}
    tip = "2026-11-21T00:30:00+00:00"
    assert retime({"kind": "lock", "by": tip, "alarm": "2026-11-21T00:00:00+00:00"}, prefs)["alarm"] == "2026-11-20T23:30:00+00:00"
    assert retime({"kind": "swap", "by": tip, "alarm": "x"}, prefs)["alarm"] == "2026-11-21T00:20:00+00:00"
    check = retime({"kind": "swap", "by": tip, "alarm": "x", "words": {"title": ["Check ", {"name": "A"}, " @ ", {"time": "x"}], "line": None, "sub": []}}, prefs)
    assert check["words"]["title"] == ["Check ", {"name": "A"}, " @ ", {"time": check["alarm"]}]
    assert retime({"kind": "gtd", "by": tip, "alarm": "x"}, prefs)["alarm"] == "2026-11-20T23:45:00+00:00"
    assert retime({"kind": "out", "by": tip, "alarm": "now"}, prefs)["alarm"] == "now"
    assert retime({"kind": "status", "alarm": "now"}, prefs)["alarm"] == "now"
    assert move_lines([{"sid": "1", "to": "SG", "by": tip}], prefs["moves_lead"])[0]["alarm"] == "2026-11-21T00:10:00+00:00"
    d = NotifyPrefs().model_dump()
    assert (d["lock_lead"], d["swap_lead"], d["dtd_lead"], d["moves_lead"]) == (30, 5, 30, 30)


def test_league_activity_reads_like_sleepers_chat_and_starts_quiet():
    """The first look records what's there; then waiver claims come as one message, a free agent move and a new team name
    as their own, each sent once."""
    from app.notify import league_activity

    tx = lambda i, kind, adds=None, drops=None, bid=None: {"transaction_id": str(i), "type": kind, "status": "complete", "status_updated": i,
                                                           "roster_ids": [1], "adds": adds, "drops": drops, "settings": {"waiver_bid": bid} if bid else {}}
    data = {"users": [{"user_id": "u1", "display_name": "ryank4308", "metadata": {"team_name": "Old"}}],
            "rosters": [{"roster_id": 1, "owner_id": "u1"}], "transactions/7": [tx(1, "waiver", {"10": 1}, None, 6)], "transactions/8": []}
    fetch = lambda url, ttl: data[url.split("/league/s/")[1]]
    players = {"10": {"name": "Jusuf Nurkić", "pos": ["C"], "team": "UTA"}, "11": {"name": "Tre Jones", "pos": ["PG", "SG"], "team": "CHI"}}
    sent = set()
    assert league_activity(fetch, "s", 7, players, lambda p: f"P{p}", sent, "lg") == []
    data["transactions/7"] += [tx(2, "waiver", {"11": 1}, {"12": 1}, 4), tx(3, "free_agent", None, {"10": 1})]
    data["users"][0]["metadata"]["team_name"] = "The chosen one"
    got = league_activity(fetch, "s", 7, players, lambda p: f"P{p}", sent, "lg")
    assert [t for _, t in got] == ["1 new waiver claim processed\n\nryank4308:\n+ Tre Jones PG/SG · CHI\n- P12\n$4",
                                   "ryank4308 made a free agent move:\n- Jusuf Nurkić C · UTA", "ryank4308 updated their team name: The chosen one"]
    sent.update(k for keys, _ in got for k in keys)
    assert league_activity(fetch, "s", 7, players, lambda p: f"P{p}", sent, "lg") == []


def test_a_player_nobody_can_replace_gets_no_dtd_push_advice_or_swap(monkeypatch):
    """Replay of 2026-12-07 (Coward, DTD, the only one for his slot on Tuesday): no DTD text; Out is one text without
    advice, and neither the OUT line without a backup nor the benching move follows it. With a backup all of it is back."""
    from types import SimpleNamespace

    from app import ai, notify
    from app.core.api import deps
    from app.lockin import service

    me = {"sid": "1", "replaceable": False}
    plan = {"players": [me], "today": {"date": "2026-12-08", "watch": [], "moves": []}}
    tag = {"v": None}
    monkeypatch.setattr(deps, "_session", lambda *a: None)
    monkeypatch.setattr(service, "week_view", lambda *a, **k: {"today": "2026-12-08", "tz": "UTC", "week": 8, "players": {"1": {"name": "Coward", "injury_tag": tag["v"]}}})
    monkeypatch.setattr(service, "team_plan", lambda *a, **k: plan)
    monkeypatch.setattr(service, "http_fetch", lambda *a, **k: None)
    monkeypatch.setattr(notify, "read_prefs", lambda accounts, uid: {**notify.NotifyPrefs().model_dump(), "moves_lead": 240})
    monkeypatch.setattr(ai, "latest_takeaways", lambda *a: {"1": "Wait for confirmation before starting him."})
    msgs = []
    monkeypatch.setattr(notify, "send", lambda text, chat, accounts=None: msgs.append(text) or True)
    state = SimpleNamespace(store=None, platform=None, leagues=SimpleNamespace(list_ids=lambda: ["lg"]), accounts=linked_owner())

    def poll(value):
        """One poll after the tag became `value`; the messages it sent."""
        tag["v"] = value
        msgs.clear()
        notify.watch_once(state, sent, tags)
        return list(msgs)

    sent, tags = set(), {}
    assert poll(None) == [] and poll("DTD") == []
    tip = (datetime.now(timezone.utc) + timedelta(hours=1)).isoformat()
    plan["today"]["watch"] = [{"kind": "out", "sid": "1", "name": "Coward", "backup_sid": None, "alarm": "now", "by": tip, "text": "Coward is OUT"}]
    plan["today"]["moves"] = [{"sid": "1", "name": "Coward", "from": "SF", "to": "BN", "by": tip}]
    assert poll("Out") == ["Coward is now Out"]
    assert poll("Out") == []

    me["replaceable"], plan["today"], sent, tags = True, {"date": "2026-12-08", "watch": [], "moves": []}, set(), {}
    assert poll(None) == [] and poll("DTD") == ["Coward is now DTD\nWait for confirmation before starting him."]


def test_plan_is_reused_until_the_week_changes():
    from app.lockin.api import cached_plan

    calls = []
    def plan(view):
        return cached_plan(("cache-test", None), view, lambda: calls.append(1) or {"n": len(calls)})
    assert plan({"week": 1, "now": "a"}) == plan({"week": 1, "now": "b"}) == {"n": 1}   # the clock alone changes nothing
    assert plan({"week": 1, "now": "b", "x": 2}) == {"n": 2}
