from __future__ import annotations

import copy
import json
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Callable
from unittest.mock import AsyncMock, patch

import httpx
import pytest
import pytest_asyncio
from bson import ObjectId
from mongomock_motor import AsyncMongoMockClient

from app.core.config import get_settings
from app.core.rate_limit import rate_limiter
from app.core.security import hash_password, utc_now
from app.db.bootstrap import bootstrap_system_defaults
from app.db.firestore_adapter import (
    FirestoreAuthClient,
    FirestoreDatabase,
    _decode_value,
    _encode_value,
)
from app.db.mongo import set_database_override
from app.db.utils import supports_transactions
from app.main import create_app


class _InMemoryFirestoreStub:
    """In-process Cloud Firestore REST v1 stub simulating MVCC snapshots, read-set/predicate conflicts, and commit preconditions.

    NOTE: This validates the adapter's REST v1 wire protocol and retry/abort logic only; it does NOT replace
    verification against the real Firebase Firestore Emulator or a staging Cloud Firestore database.
    """

    def __init__(self, project_id: str = "test-proj", database_id: str = "(default)") -> None:
        self.db_path = f"projects/{project_id}/databases/{database_id}"
        self.base_prefix = f"/v1/{self.db_path}"
        self._version = 0
        self._docs: dict[tuple[str, str], dict[str, Any]] = {}
        self._update_time: dict[tuple[str, str], str] = {}
        self._change_log: list[tuple[int, str, str, dict[str, Any] | None]] = []
        self._txs: dict[str, dict[str, Any]] = {}
        self.before_commit_hooks: list[Callable[[str, list[dict[str, Any]]], None]] = []
        self.before_patch_hooks: list[Callable[[str, str, str | None], None]] = []
        self.aborted_commits = 0
        self.rollbacks = 0
        self.patch_conflicts = 0

    def _next_version(self) -> tuple[int, str]:
        self._version += 1
        ts = datetime(2026, 1, 1, tzinfo=timezone.utc) + timedelta(microseconds=self._version * 1000)
        return self._version, ts.isoformat().replace("+00:00", "Z")

    def _full_name(self, col: str, doc_id: str) -> str:
        return f"{self.db_path}/documents/{col}/{doc_id}"

    def _parse_full_name(self, name: str) -> tuple[str, str]:
        marker = f"{self.db_path}/documents/"
        rel = name[len(marker):] if name.startswith(marker) else name.split("/documents/", 1)[-1]
        col, doc_id = rel.split("/", 1)
        return col, doc_id

    def _raw_doc(self, col: str, doc_id: str, fields: dict[str, Any], update_time: str) -> dict[str, Any]:
        return {
            "name": self._full_name(col, doc_id),
            "fields": copy.deepcopy(fields),
            "updateTime": update_time,
        }

    def put_direct(self, col: str, doc_id: str, doc: dict[str, Any]) -> str:
        fields = {k: _encode_value(v) for k, v in doc.items() if k != "_id"}
        ver, ut = self._next_version()
        self._docs[(col, doc_id)] = fields
        self._update_time[(col, doc_id)] = ut
        self._change_log.append((ver, col, doc_id, copy.deepcopy(fields)))
        return ut

    def seed_patch_fields(self, col: str, doc_id: str, updates: dict[str, Any]) -> str:
        existing = copy.deepcopy(self._docs[(col, doc_id)])
        for k, v in updates.items():
            existing[k] = _encode_value(v)
        ver, ut = self._next_version()
        self._docs[(col, doc_id)] = existing
        self._update_time[(col, doc_id)] = ut
        self._change_log.append((ver, col, doc_id, copy.deepcopy(existing)))
        return ut

    def _matches_predicate(self, fields: dict[str, Any] | None, field: str | None, value: Any) -> bool:
        if field is None:
            return True
        if fields is None or field not in fields:
            return False
        return _decode_value(fields[field]) == value

    def _source_for_tx(self, tx_id: str | None) -> tuple[dict[tuple[str, str], dict[str, Any]], dict[tuple[str, str], str]]:
        if tx_id and tx_id in self._txs:
            tx = self._txs[tx_id]
            return tx["snapshot_docs"], tx["snapshot_ut"]
        return self._docs, self._update_time

    def _error(self, status_code: int, status_name: str, message: str) -> httpx.Response:
        return httpx.Response(status_code, json={"error": {"code": status_code, "status": status_name, "message": message}})

    def _check_precondition(self, col: str, doc_id: str, precond: dict[str, Any] | None) -> str | None:
        if not precond:
            return None
        exists = (col, doc_id) in self._docs
        if precond.get("exists") is False and exists:
            return f"Document {col}/{doc_id} already exists"
        if precond.get("exists") is True and not exists:
            return f"Document {col}/{doc_id} does not exist"
        if "updateTime" in precond:
            if not exists or self._update_time.get((col, doc_id)) != precond["updateTime"]:
                return f"updateTime mismatch for {col}/{doc_id}"
        return None

    async def handle(self, request: httpx.Request) -> httpx.Response:
        path = request.url.path
        if not path.startswith(self.base_prefix):
            return self._error(404, "NOT_FOUND", f"Unexpected path {path}")
        rel = path[len(self.base_prefix):]
        method = request.method.upper()
        body = json.loads(request.content.decode("utf-8")) if request.content else {}

        if method == "POST" and rel == "/documents:beginTransaction":
            tx_id = f"tx-{uuid.uuid4().hex}"
            self._txs[tx_id] = {
                "begin_version": self._version,
                "snapshot_docs": copy.deepcopy(self._docs),
                "snapshot_ut": copy.deepcopy(self._update_time),
                "read_docs": {},
                "read_queries": [],
            }
            return httpx.Response(200, json={"transaction": tx_id})

        if method == "POST" and rel == "/documents:rollback":
            tx_id = body.get("transaction")
            self._txs.pop(tx_id, None)
            self.rollbacks += 1
            return httpx.Response(200, json={})

        if method == "POST" and rel == "/documents:runQuery":
            tx_id = body.get("transaction")
            sq = body["structuredQuery"]
            col = sq["from"][0]["collectionId"]
            ff = sq.get("where", {}).get("fieldFilter")
            field = ff["field"]["fieldPath"] if ff else None
            val = _decode_value(ff["value"]) if ff else None
            if tx_id and tx_id in self._txs:
                self._txs[tx_id]["read_queries"].append((col, field, val))
            docs_src, ut_src = self._source_for_tx(tx_id)
            out = []
            for (c, did), fields in docs_src.items():
                if c == col and self._matches_predicate(fields, field, val):
                    out.append({"document": self._raw_doc(c, did, fields, ut_src[(c, did)])})
            return httpx.Response(200, json=out)

        if method == "POST" and rel == "/documents:commit":
            tx_id = body.get("transaction")
            writes = body.get("writes", [])

            if tx_id:
                if tx_id not in self._txs:
                    return self._error(400, "INVALID_ARGUMENT", "Unknown transaction")
                if self.before_commit_hooks:
                    hook = self.before_commit_hooks.pop(0)
                    hook(tx_id, writes)
                tx = self._txs[tx_id]
                # Check point-read conflicts
                for key, seen_ut in tx["read_docs"].items():
                    if self._update_time.get(key) != seen_ut:
                        self.aborted_commits += 1
                        return self._error(409, "ABORTED", f"Concurrent write to read doc {key}")
                # Check query/predicate conflicts (including newly inserted docs!)
                for col, field, val in tx["read_queries"]:
                    for ver, c, did, after_fields in self._change_log:
                        if ver > tx["begin_version"] and c == col:
                            prev_fields = tx["snapshot_docs"].get((c, did))
                            if self._matches_predicate(after_fields, field, val) or self._matches_predicate(prev_fields, field, val):
                                self.aborted_commits += 1
                                return self._error(409, "ABORTED", f"Concurrent write matched query on {col}.{field}=={val}")

            # Check all write preconditions before applying any write
            for w in writes:
                if "update" in w:
                    col, did = self._parse_full_name(w["update"]["name"])
                    err = self._check_precondition(col, did, w.get("currentDocument"))
                    if err:
                        self.aborted_commits += 1
                        return self._error(409, "FAILED_PRECONDITION", err)
                elif "delete" in w:
                    col, did = self._parse_full_name(w["delete"])
                    err = self._check_precondition(col, did, w.get("currentDocument"))
                    if err:
                        self.aborted_commits += 1
                        return self._error(409, "FAILED_PRECONDITION", err)

            # Atomically apply writes
            ver, ut = self._next_version()
            for w in writes:
                if "transform" in w:
                    col, did = self._parse_full_name(w["transform"]["document"])
                    fields = copy.deepcopy(self._docs.get((col, did), {}))
                    for ft in w["transform"].get("fieldTransforms", []):
                        if "increment" in ft:
                            fp = ft["fieldPath"]
                            cur = _decode_value(fields[fp]) if fp in fields else 0
                            delta = _decode_value(ft["increment"])
                            fields[fp] = _encode_value(int(cur) + int(delta))
                    self._docs[(col, did)] = fields
                    self._update_time[(col, did)] = ut
                    self._change_log.append((ver, col, did, copy.deepcopy(fields)))
                elif "update" in w:
                    col, did = self._parse_full_name(w["update"]["name"])
                    fields = copy.deepcopy(w["update"].get("fields", {}))
                    self._docs[(col, did)] = fields
                    self._update_time[(col, did)] = ut
                    self._change_log.append((ver, col, did, copy.deepcopy(fields)))
                elif "delete" in w:
                    col, did = self._parse_full_name(w["delete"])
                    self._docs.pop((col, did), None)
                    self._update_time.pop((col, did), None)
                    self._change_log.append((ver, col, did, None))

            if tx_id:
                self._txs.pop(tx_id, None)
            return httpx.Response(200, json={"commitTime": ut})

        # Collection / document REST paths
        if rel.startswith("/documents/"):
            parts = rel[len("/documents/"):].split("/")
            col = parts[0]
            if len(parts) == 1:
                if method == "GET":
                    tx_id = request.url.params.get("transaction")
                    if tx_id and tx_id in self._txs:
                        self._txs[tx_id]["read_queries"].append((col, None, None))
                    docs_src, ut_src = self._source_for_tx(tx_id)
                    docs = [
                        self._raw_doc(c, did, fields, ut_src[(c, did)])
                        for (c, did), fields in docs_src.items()
                        if c == col
                    ]
                    return httpx.Response(200, json={"documents": docs})
                if method == "POST":
                    doc_id = request.url.params.get("documentId") or str(ObjectId())
                    if (col, doc_id) in self._docs:
                        return self._error(409, "ALREADY_EXISTS", f"{col}/{doc_id} already exists")
                    fields = copy.deepcopy(body.get("fields", {}))
                    ver, ut = self._next_version()
                    self._docs[(col, doc_id)] = fields
                    self._update_time[(col, doc_id)] = ut
                    self._change_log.append((ver, col, doc_id, copy.deepcopy(fields)))
                    return httpx.Response(200, json=self._raw_doc(col, doc_id, fields, ut))

            elif len(parts) == 2:
                doc_id = parts[1]
                if method == "GET":
                    tx_id = request.url.params.get("transaction")
                    if tx_id and tx_id in self._txs:
                        self._txs[tx_id]["read_docs"][(col, doc_id)] = self._txs[tx_id]["snapshot_ut"].get((col, doc_id))
                    docs_src, ut_src = self._source_for_tx(tx_id)
                    if (col, doc_id) not in docs_src:
                        return self._error(404, "NOT_FOUND", f"{col}/{doc_id} not found")
                    return httpx.Response(200, json=self._raw_doc(col, doc_id, docs_src[(col, doc_id)], ut_src[(col, doc_id)]))
                if method == "PATCH":
                    expected_ut = request.url.params.get("currentDocument.updateTime")
                    if self.before_patch_hooks:
                        hook = self.before_patch_hooks.pop(0)
                        hook(col, doc_id, expected_ut)
                    if expected_ut is not None:
                        cur_ut = self._update_time.get((col, doc_id))
                        if cur_ut != expected_ut:
                            self.patch_conflicts += 1
                            return self._error(409, "FAILED_PRECONDITION", f"updateTime mismatch for {col}/{doc_id}")
                    fields = copy.deepcopy(body.get("fields", {}))
                    ver, ut = self._next_version()
                    self._docs[(col, doc_id)] = fields
                    self._update_time[(col, doc_id)] = ut
                    self._change_log.append((ver, col, doc_id, copy.deepcopy(fields)))
                    return httpx.Response(200, json=self._raw_doc(col, doc_id, fields, ut))
                if method == "DELETE":
                    if (col, doc_id) not in self._docs:
                        return self._error(404, "NOT_FOUND", f"{col}/{doc_id} not found")
                    self._docs.pop((col, doc_id), None)
                    self._update_time.pop((col, doc_id), None)
                    ver, _ = self._next_version()
                    self._change_log.append((ver, col, doc_id, None))
                    return httpx.Response(200, json={})

        return self._error(404, "NOT_FOUND", f"Unhandled {method} {rel}")


def _make_firestore_db(stub: _InMemoryFirestoreStub) -> FirestoreDatabase:
    client = object.__new__(FirestoreAuthClient)
    client.project_id = "test-proj"
    client.database_id = "(default)"
    client.db_path = stub.db_path
    client.base_url = f"https://firestore.googleapis.com{stub.base_prefix}"
    client._http = httpx.AsyncClient(transport=httpx.MockTransport(stub.handle))

    async def _fake_token() -> str:
        return "fake-oauth-token"

    client.get_token = _fake_token  # type: ignore[method-assign]
    return FirestoreDatabase(client)


@pytest_asyncio.fixture
async def fs_ctx(monkeypatch, tmp_path):
    monkeypatch.setenv("DATABASE_BACKEND", "firestore")
    monkeypatch.setenv("PRIVATE_UPLOAD_DIR", str(tmp_path / "private_uploads"))
    monkeypatch.setenv("PUBLIC_UPLOAD_DIR", str(tmp_path / "public_uploads"))
    get_settings.cache_clear()
    rate_limiter.reset()

    stub = _InMemoryFirestoreStub()
    fs_db = _make_firestore_db(stub)
    set_database_override(fs_db)
    await bootstrap_system_defaults(fs_db)

    app = create_app()
    transport = httpx.ASGITransport(app=app)
    try:
        async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as client:
            yield client, fs_db, stub
    finally:
        await fs_db.close()
        set_database_override(None)
        get_settings.cache_clear()


async def _seed_user(db: FirestoreDatabase, email: str, role: str, password: str = "PassWord123!", name: str | None = None) -> dict[str, Any]:
    doc = {
        "full_name": name or f"User {role}",
        "email": email,
        "password_hash": hash_password(password),
        "role": role,
        "phone": "9876543210",
        "company_name": "HY Solution Test",
        "address": "",
        "gstin": "",
        "is_active": True,
        "email_verified": True,
        "token_version": 0,
        "created_at": utc_now(),
        "updated_at": utc_now(),
    }
    res = await db.users.insert_one(doc)
    doc["_id"] = res.inserted_id
    return doc


async def _login(client: httpx.AsyncClient, email: str, password: str = "PassWord123!") -> dict[str, str]:
    r = await client.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def test_supports_transactions_avoids_motor_getattr_trap():
    mock_client = AsyncMongoMockClient()
    mock_db = mock_client["tx_check"]
    try:
        # Motor/mongomock dynamically synthesize a Collection on unknown attribute access.
        assert hasattr(mock_db, "run_in_transaction")
        assert supports_transactions(mock_db) is False
    finally:
        mock_client.close()

    stub = _InMemoryFirestoreStub()
    fs_db = _make_firestore_db(stub)
    assert supports_transactions(fs_db) is True


@pytest.mark.asyncio
async def test_firestore_delete_quotation_vs_concurrent_payment_commit(fs_ctx):
    client, db, stub = fs_ctx
    await _seed_user(db, "mgr@hysolutions.co.in", "manager")
    cust = await _seed_user(db, "cust@example.com", "customer")
    mgr_h = await _login(client, "mgr@hysolutions.co.in")

    qid = str(ObjectId())
    stub.put_direct(
        "quotations",
        qid,
        {
            "quote_number": "QT-2026-9001",
            "customer_id": str(cust["_id"]),
            "customer_email": cust["email"],
            "title": "Race Quote",
            "status": "approved",
            "total_amount": 10000.0,
            "paid_amount": 0.0,
            "advance_amount": 5000.0,
            "currency": "INR",
            "is_deleted": False,
            "created_at": utc_now(),
            "updated_at": utc_now(),
        },
    )

    def _inject_payment(_tx_id: str, _writes: list[dict[str, Any]]) -> None:
        stub.put_direct(
            "payments",
            str(ObjectId()),
            {
                "quotation_id": qid,
                "customer_id": str(cust["_id"]),
                "amount": 5000.0,
                "status": "pending",
                "created_at": utc_now(),
            },
        )

    stub.before_commit_hooks.append(_inject_payment)

    r = await client.delete(f"/api/v1/quotations/{qid}?reason=cleanup", headers=mgr_h)
    assert r.status_code == 409, r.text
    assert "payment" in r.json()["error"]["message"].lower()
    assert stub.aborted_commits == 1
    assert stub.rollbacks >= 1
    quote = await db.quotations.find_one({"_id": qid})
    assert quote is not None and quote["is_deleted"] is False


@pytest.mark.asyncio
async def test_firestore_create_payment_order_vs_concurrent_quote_delete(fs_ctx):
    client, db, stub = fs_ctx
    cust = await _seed_user(db, "cust2@example.com", "customer")
    cust_h = await _login(client, "cust2@example.com")

    qid = str(ObjectId())
    stub.put_direct(
        "quotations",
        qid,
        {
            "quote_number": "QT-2026-9002",
            "customer_id": str(cust["_id"]),
            "customer_email": cust["email"],
            "title": "Pay Race Quote",
            "status": "approved",
            "total_amount": 10000.0,
            "paid_amount": 0.0,
            "advance_amount": 5000.0,
            "currency": "INR",
            "is_deleted": False,
            "created_at": utc_now(),
            "updated_at": utc_now(),
        },
    )

    def _inject_quote_delete(_tx_id: str, _writes: list[dict[str, Any]]) -> None:
        stub.seed_patch_fields("quotations", qid, {"is_deleted": True, "updated_at": utc_now()})

    stub.before_commit_hooks.append(_inject_quote_delete)

    with patch(
        "app.routers.payments.CashfreeClient.create_order",
        new=AsyncMock(return_value={"cf_order_id": "cf_123", "payment_session_id": "sess_123"}),
    ):
        r = await client.post(
            "/api/v1/payments/orders",
            headers=cust_h,
            json={"quotation_id": qid, "payment_type": "advance"},
        )

    assert r.status_code == 409, r.text
    assert stub.aborted_commits == 1
    assert stub.rollbacks >= 1
    assert await db.payments.count_documents({"quotation_id": qid}) == 0
    audits = await db.audit_logs.find({"action": "payment.order_aborted_conflict"}).to_list(length=10)
    assert len(audits) == 1


@pytest.mark.asyncio
async def test_firestore_create_project_vs_concurrent_quote_delete(fs_ctx):
    client, db, stub = fs_ctx
    await _seed_user(db, "mgr2@hysolutions.co.in", "manager")
    cust = await _seed_user(db, "cust3@example.com", "customer")
    mgr_h = await _login(client, "mgr2@hysolutions.co.in")

    qid = str(ObjectId())
    stub.put_direct(
        "quotations",
        qid,
        {
            "quote_number": "QT-2026-9003",
            "customer_id": str(cust["_id"]),
            "customer_email": cust["email"],
            "title": "Project Race Quote",
            "status": "approved",
            "total_amount": 10000.0,
            "paid_amount": 0.0,
            "currency": "INR",
            "is_deleted": False,
            "created_at": utc_now(),
            "updated_at": utc_now(),
        },
    )

    def _inject_quote_delete(_tx_id: str, _writes: list[dict[str, Any]]) -> None:
        stub.seed_patch_fields("quotations", qid, {"is_deleted": True, "updated_at": utc_now()})

    stub.before_commit_hooks.append(_inject_quote_delete)

    r = await client.post(
        "/api/v1/projects",
        headers=mgr_h,
        json={
            "title": "Should Abort",
            "customer_id": str(cust["_id"]),
            "quotation_id": qid,
            "description": "Concurrent delete test",
            "budget_amount": 10000,
        },
    )
    assert r.status_code == 409, r.text
    assert stub.aborted_commits == 1
    assert stub.rollbacks >= 1
    assert await db.projects.count_documents({"quotation_id": qid}) == 0
    audits = await db.audit_logs.find({"action": "project.create_aborted_conflict"}).to_list(length=10)
    assert len(audits) == 1


@pytest.mark.asyncio
async def test_firestore_delete_project_vs_concurrent_invoice(fs_ctx):
    client, db, stub = fs_ctx
    await _seed_user(db, "mgr3@hysolutions.co.in", "manager")
    cust = await _seed_user(db, "cust4@example.com", "customer")
    mgr_h = await _login(client, "mgr3@hysolutions.co.in")

    pid = str(ObjectId())
    stub.put_direct(
        "projects",
        pid,
        {
            "project_code": "PRJ-2026-9001",
            "title": "Invoice Race Project",
            "customer_id": str(cust["_id"]),
            "status": "planning",
            "paid_amount": 0.0,
            "is_deleted": False,
            "created_at": utc_now(),
            "updated_at": utc_now(),
        },
    )

    def _inject_invoice(_tx_id: str, _writes: list[dict[str, Any]]) -> None:
        stub.put_direct(
            "invoices",
            str(ObjectId()),
            {"project_id": pid, "customer_id": str(cust["_id"]), "total_amount": 2500.0, "created_at": utc_now()},
        )

    stub.before_commit_hooks.append(_inject_invoice)

    r = await client.delete(f"/api/v1/projects/{pid}?reason=obsolete", headers=mgr_h)
    assert r.status_code == 409, r.text
    assert "invoice" in r.json()["error"]["message"].lower()
    assert stub.aborted_commits == 1
    assert stub.rollbacks >= 1
    proj = await db.projects.find_one({"_id": pid})
    assert proj is not None and proj["is_deleted"] is False


@pytest.mark.asyncio
async def test_firestore_delete_milestone_vs_concurrent_payment(fs_ctx):
    client, db, stub = fs_ctx
    await _seed_user(db, "mgr4@hysolutions.co.in", "manager")
    cust = await _seed_user(db, "cust5@example.com", "customer")
    mgr_h = await _login(client, "mgr4@hysolutions.co.in")

    pid = str(ObjectId())
    mid = str(ObjectId())
    stub.put_direct(
        "projects",
        pid,
        {
            "project_code": "PRJ-2026-9002",
            "title": "MS Race Project",
            "customer_id": str(cust["_id"]),
            "status": "active",
            "paid_amount": 0.0,
            "is_deleted": False,
            "created_at": utc_now(),
            "updated_at": utc_now(),
        },
    )
    stub.put_direct(
        "milestones",
        mid,
        {
            "project_id": pid,
            "customer_id": str(cust["_id"]),
            "title": "Phase 1",
            "amount": 3000.0,
            "payment_status": "unpaid",
            "status": "pending",
            "is_deleted": False,
            "created_at": utc_now(),
            "updated_at": utc_now(),
        },
    )

    def _inject_ms_payment(_tx_id: str, _writes: list[dict[str, Any]]) -> None:
        stub.put_direct(
            "payments",
            str(ObjectId()),
            {"milestone_id": mid, "project_id": pid, "amount": 3000.0, "status": "pending", "created_at": utc_now()},
        )

    stub.before_commit_hooks.append(_inject_ms_payment)

    r = await client.delete(f"/api/v1/milestones/{mid}?reason=drop", headers=mgr_h)
    assert r.status_code == 409, r.text
    assert "payment" in r.json()["error"]["message"].lower()
    assert stub.aborted_commits == 1
    assert stub.rollbacks >= 1
    ms = await db.milestones.find_one({"_id": mid})
    assert ms is not None and ms["is_deleted"] is False


@pytest.mark.asyncio
async def test_firestore_update_one_optimistic_concurrency_preserves_disjoint_fields():
    stub = _InMemoryFirestoreStub()
    db = _make_firestore_db(stub)
    try:
        did = str(ObjectId())
        stub.put_direct("projects", did, {"title": "Initial", "notes": "v0"})

        def _concurrent_notes_write(col: str, target_id: str, _expected_ut: str | None) -> None:
            assert col == "projects" and target_id == did
            stub.seed_patch_fields("projects", did, {"notes": "concurrent-edit"})

        stub.before_patch_hooks.append(_concurrent_notes_write)

        res = await db.projects.update_one({"_id": did}, {"$set": {"title": "Renamed"}})
        assert res.matched_count == 1
        assert res.modified_count == 1
        assert stub.patch_conflicts == 1

        final_doc = await db.projects.find_one({"_id": did})
        assert final_doc is not None
        assert final_doc["title"] == "Renamed"
        assert final_doc["notes"] == "concurrent-edit"
    finally:
        await db.close()
