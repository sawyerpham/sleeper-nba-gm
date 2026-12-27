from types import SimpleNamespace

from app import warm


def test_warm_covers_premium_owners_only_and_refetches_news_early(monkeypatch):
    """A round warms only a premium owner's league, asking for news younger than the page would accept."""
    ttls, done = [], []
    monkeypatch.setattr(warm, "http_fetch", lambda platform, background: lambda url, ttl: ttls.append(ttl))
    monkeypatch.setattr(warm, "_session", lambda state, lid: SimpleNamespace(players={}, lid=lid))
    monkeypatch.setattr(warm, "read_watch", lambda store, lid: [])
    monkeypatch.setattr(warm, "week_view", lambda session, fetch, extra: done.append(session.lid))
    monkeypatch.setattr(warm, "season_news", lambda view, fetch, sids: (fetch("news", warm.NEWS_TTL), fetch("other", 5)))
    monkeypatch.setattr(warm, "sleeper_injuries", lambda fetch: {})
    monkeypatch.setattr(warm, "season_starters", lambda fetch: {})
    monkeypatch.setattr(warm, "waivers", lambda session, fetch, view: {})
    accounts = SimpleNamespace(owner={"a": 1, "b": 2}.get, user=lambda i: {"telegram": i == 1} if i else None)
    warm.warm_once(SimpleNamespace(platform=None, store=None, accounts=accounts, leagues=SimpleNamespace(list_ids=lambda: ["a", "b", "c"])))
    assert done == ["a"] and ttls == [warm.EVERY_S - 60, 5]
