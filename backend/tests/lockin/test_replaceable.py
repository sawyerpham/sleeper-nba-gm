from app.lockin.weekplan import Game, PlanPlayer, plan_today, plan_week, replaceable

MON, TUE, THU = "2026-12-07", "2026-12-08", "2026-12-10"


def pp(sid, elig, slot, *days, **kw):
    """A PlanPlayer with one upcoming game on each day."""
    return PlanPlayer(sid=sid, name=sid, eligibility=elig, slot=slot, games=[Game(d, 10, tip=f"{d}T23:30Z") for d in days], **kw)


def test_only_a_teammate_who_plays_that_day_and_gains_a_slot_counts():
    """Replay of 2026-12-07: Coward (SG/SF, DTD) and Okongwu are the only ones playing Tuesday."""
    slots = {"SG": 1, "SF": 1, "C": 1}
    coward = pp("coward", ["SG", "SF"], "SF", TUE, injury="day_to_day")
    okongwu, bailey = pp("okongwu", ["PF", "C"], "C", TUE), pp("bailey", ["SF", "PF"], "BN", THU)
    team = [coward, okongwu, bailey]
    assert not replaceable(coward, team, slots)
    one = pp("one", ["SF"], "BN", TUE)
    assert not replaceable(coward, team + [one], slots)            # both fit: Coward slides to SG
    two = pp("two", ["SG"], "SG", TUE)
    assert replaceable(coward, team + [one, two], slots)           # three for two slots
    two.locked = 20.0
    assert replaceable(coward, team + [one, two], slots)           # SG is taken, SF is contested
    one.injury = "out_short_term"
    assert not replaceable(coward, team + [one, two], slots)
    assert coward.seat is None and not replaceable(pp("done", ["SF"], "SF"), team, slots)


def test_an_out_starter_nobody_replaces_names_no_backup():
    """A center coming in tonight isn't the backup for an OUT small forward."""
    slots = {"SF": 1, "C": 1}
    out = pp("out", ["SF"], "SF", TUE, injury="out_short_term")
    center, later = pp("center", ["C"], "BN", TUE), pp("later", ["SF"], "BN", THU)
    players = [out, center, later]
    plan_week(players, slots)
    line = next(w for w in plan_today(players, slots, TUE).watch if w["kind"] == "out")
    assert line["sid"] == "out" and line["backup_sid"] is None
