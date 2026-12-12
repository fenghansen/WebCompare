import asyncio

import pytest
from starlette.requests import ClientDisconnect

from webcompare import config
from webcompare.auth import create_user
from webcompare.config import Settings
from webcompare.db import Database
from webcompare.files import FileError
from webcompare.host_memory import _linux_cgroup_memory_limit
from webcompare.quota import Quota
from webcompare.storage import Storage
from webcompare.upload import UPLOAD_MAX_BYTES, single_upload_limit, upload_image


def test_cgroup_capacity_includes_ancestors(tmp_path):
    membership = tmp_path / "membership"
    membership.write_text("0::/user.slice/webcompare.service\n")
    mounts = tmp_path / "cgroup"
    parent = mounts / "user.slice"
    service = parent / "webcompare.service"
    service.mkdir(parents=True)
    (mounts / "memory.max").write_text("max\n")
    (service / "memory.max").write_text(str(16 * 1024**3))
    (parent / "memory.high").write_text(str(4 * 1024**3))
    assert _linux_cgroup_memory_limit(membership, mounts) == 4 * 1024**3


def test_large_image_defaults_only_apply_to_capable_campus(monkeypatch):
    monkeypatch.setattr(config, "has_large_image_address_space", lambda: True)
    monkeypatch.setattr(config, "memory_capacity_bytes", lambda: 8 * 1024**3)
    assert Settings(mode="server", profile="intranet").max_pixels == 64_000_000
    assert Settings(mode="server", profile="cloud").max_pixels == 24_000_000
    assert Settings().max_pixels == 24_000_000
    assert Settings(mode="server", profile="intranet", max_pixels=24_000_000).max_pixels == 24_000_000
    monkeypatch.setattr(config, "has_large_image_address_space", lambda: False)
    assert Settings(mode="server", profile="intranet").max_pixels == 24_000_000
    monkeypatch.setattr(config, "has_large_image_address_space", lambda: True)
    monkeypatch.setattr(config, "memory_capacity_bytes", lambda: 8 * 1024**3 - 1)
    assert Settings(mode="server", profile="intranet").max_pixels == 24_000_000


def test_campus_streamed_uploads_account_for_pending_bytes_and_recover_after_disconnect(tmp_path):
    assert single_upload_limit("intranet") is None
    assert single_upload_limit("cloud") == UPLOAD_MAX_BYTES
    settings = Settings(mode="server", profile="intranet", base_url="https://localhost",
                        data_root=tmp_path / "data", data_dir=tmp_path / "state",
                        member_quota_bytes=32, disk_min_free_bytes=0)
    settings.prepare()
    db = Database(settings.data_dir / "webcompare.sqlite3")
    owner = create_user(db, "memberqa", "temporary-test-password", role="member")
    user = {"id": owner, "role": "member", "username": "memberqa"}
    storage = Storage(settings, db)
    storage.ensure_private(owner, user["username"])
    quota = Quota(settings, db, storage)
    header = b"\0\0\0\x18ftypmp42"

    async def send(name, body, content_length=None):
        return await upload_image(body, settings=settings, storage=storage, quota=quota, user=user,
                                  target_dir="private/memberqa", filename=name, media_kind="video",
                                  content_length=content_length)

    async def verify():
        staged = asyncio.Event()
        disconnect = asyncio.Event()

        async def cancelled():
            yield header
            staged.set()
            await disconnect.wait()
            raise ClientDisconnect

        async def normal():
            yield header
            yield bytes(12)

        pending = asyncio.create_task(send("abort.mp4", cancelled(), 24))
        await asyncio.wait_for(staged.wait(), timeout=5)
        assert quota.usage(owner) == 24
        try:
            with pytest.raises(FileError) as error:
                await send("over.mp4", normal(), 24)
            assert (error.value.code, error.value.status) == ("QUOTA_EXCEEDED", 413)
        finally:
            disconnect.set()
        with pytest.raises(ClientDisconnect):
            await pending
        assert quota.usage(owner) == 0

        async def too_long():
            yield header
            yield bytes(21)

        with pytest.raises(FileError) as error:
            await send("chunked-over.mp4", too_long())
        assert (error.value.code, error.value.status) == ("QUOTA_EXCEEDED", 413)
        assert quota.usage(owner) == 0
        assert (await send("success.mp4", normal()))["bytes"] == 24
        assert quota.usage(owner) == 24

    asyncio.run(verify())
    assert db.all("SELECT * FROM quota_reservations") == []
    assert [row["bytes"] for row in db.all("SELECT bytes FROM stored_files")] == [24]
    assert list((settings.data_root / ".staging").iterdir()) == []
