from app.worker import celery_app, ping


def test_celery_runs_eagerly_in_tests():
    assert celery_app.conf.task_always_eager is True


def test_ping_task_runs():
    assert ping.delay().get(timeout=1) == "pong"


def test_worker_settings():
    conf = celery_app.conf
    assert conf.task_acks_late is True
    assert conf.task_reject_on_worker_lost is True
    assert conf.task_serializer == "json"
    assert conf.beat_schedule == {}
