from __future__ import annotations

import asyncio
import logging
import re
import time
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any

import httpx
from bson import ObjectId
from google.auth.transport.requests import Request as GoogleAuthRequest
from google.oauth2 import service_account
from pymongo import ReturnDocument

logger = logging.getLogger("hy_solution.firestore")

SCOPES = ["https://www.googleapis.com/auth/datastore"]


@dataclass
class InsertOneResult:
    inserted_id: str


@dataclass
class UpdateResult:
    matched_count: int
    modified_count: int


@dataclass
class DeleteResult:
    deleted_count: int


def _encode_value(value: Any) -> dict[str, Any]:
    if value is None:
        return {"nullValue": None}
    if isinstance(value, bool):
        return {"booleanValue": value}
    if isinstance(value, int):
        return {"integerValue": str(value)}
    if isinstance(value, float):
        return {"doubleValue": value}
    if isinstance(value, datetime):
        dt = value if value.tzinfo else value.replace(tzinfo=timezone.utc)
        dt = dt.astimezone(timezone.utc)
        return {"timestampValue": dt.isoformat().replace("+00:00", "Z")}
    if isinstance(value, ObjectId):
        return {"stringValue": str(value)}
    if isinstance(value, list):
        return {"arrayValue": {"values": [_encode_value(item) for item in value]}}
    if isinstance(value, dict):
        return {"mapValue": {"fields": {str(k): _encode_value(v) for k, v in value.items()}}}
    return {"stringValue": str(value)}


def _decode_value(raw: dict[str, Any]) -> Any:
    if "nullValue" in raw:
        return None
    if "booleanValue" in raw:
        return bool(raw["booleanValue"])
    if "integerValue" in raw:
        return int(raw["integerValue"])
    if "doubleValue" in raw:
        return float(raw["doubleValue"])
    if "timestampValue" in raw:
        ts = str(raw["timestampValue"]).replace("Z", "+00:00")
        try:
            return datetime.fromisoformat(ts)
        except ValueError:
            return raw["timestampValue"]
    if "stringValue" in raw:
        return raw["stringValue"]
    if "arrayValue" in raw:
        vals = raw["arrayValue"].get("values", [])
        return [_decode_value(v) for v in vals]
    if "mapValue" in raw:
        fields = raw["mapValue"].get("fields", {})
        return {k: _decode_value(v) for k, v in fields.items()}
    if "referenceValue" in raw:
        return raw["referenceValue"]
    return None


def _decode_doc(raw_doc: dict[str, Any]) -> dict[str, Any]:
    name = str(raw_doc.get("name", ""))
    doc_id = name.rsplit("/", 1)[-1] if "/" in name else name
    fields = raw_doc.get("fields", {})
    out: dict[str, Any] = {"_id": doc_id}
    for k, v in fields.items():
        out[k] = _decode_value(v)
    return out


def _normalize_compare(value: Any) -> Any:
    if isinstance(value, ObjectId):
        return str(value)
    return value


def _get_field(doc: dict[str, Any], key: str) -> Any:
    if "." not in key:
        return doc.get(key)
    cur: Any = doc
    for part in key.split("."):
        if isinstance(cur, dict):
            cur = cur.get(part)
        else:
            return None
    return cur


def _matches_condition(doc_val: Any, cond: Any) -> bool:
    if isinstance(cond, dict):
        for op, target in cond.items():
            if op == "$in":
                targets = [_normalize_compare(t) for t in target]
                if isinstance(doc_val, list):
                    if not any(_normalize_compare(x) in targets for x in doc_val):
                        return False
                elif _normalize_compare(doc_val) not in targets:
                    return False
            elif op == "$ne":
                if _normalize_compare(doc_val) == _normalize_compare(target):
                    return False
            elif op == "$regex":
                flags = re.IGNORECASE if "i" in str(cond.get("$options", "")) else 0
                pattern = re.compile(str(target), flags)
                if isinstance(doc_val, list):
                    if not any(pattern.search(str(item)) for item in doc_val):
                        return False
                elif doc_val is None or not pattern.search(str(doc_val)):
                    return False
            elif op == "$options":
                continue
            elif op == "$gt":
                if doc_val is None or not (doc_val > target):
                    return False
            elif op == "$gte":
                if doc_val is None or not (doc_val >= target):
                    return False
            elif op == "$lt":
                if doc_val is None or not (doc_val < target):
                    return False
            elif op == "$lte":
                if doc_val is None or not (doc_val <= target):
                    return False
        return True
    # Direct equality (handles array membership like MongoDB too)
    target_norm = _normalize_compare(cond)
    if isinstance(doc_val, list) and not isinstance(target_norm, list):
        return any(_normalize_compare(x) == target_norm for x in doc_val)
    return _normalize_compare(doc_val) == target_norm


def _matches_filter(doc: dict[str, Any], query: dict[str, Any] | None) -> bool:
    if not query:
        return True
    for k, v in query.items():
        if k == "$or":
            if not any(_matches_filter(doc, sub) for sub in v):
                return False
        elif k == "$and":
            if not all(_matches_filter(doc, sub) for sub in v):
                return False
        else:
            if not _matches_condition(_get_field(doc, k), v):
                return False
    return True


def _apply_projection(doc: dict[str, Any], projection: dict[str, int] | None) -> dict[str, Any]:
    if not projection:
        return dict(doc)
    includes = {k for k, v in projection.items() if v}
    excludes = {k for k, v in projection.items() if not v}
    if includes:
        res = {"_id": doc["_id"]}
        for k in includes:
            if k in doc:
                res[k] = doc[k]
        return res
    return {k: v for k, v in doc.items() if k not in excludes}


def _apply_update_ops(doc: dict[str, Any], update: dict[str, Any]) -> dict[str, Any]:
    updated = dict(doc)
    if "$set" in update:
        for k, v in update["$set"].items():
            updated[k] = v
    if "$inc" in update:
        for k, v in update["$inc"].items():
            cur = updated.get(k, 0)
            updated[k] = (cur or 0) + v
    if "$push" in update:
        for k, v in update["$push"].items():
            arr = list(updated.get(k) or [])
            arr.append(v)
            updated[k] = arr
    return updated


def _sort_key_value(val: Any) -> tuple[int, Any]:
    if val is None:
        return (1, "")
    if isinstance(val, datetime):
        dt = val if val.tzinfo else val.replace(tzinfo=timezone.utc)
        return (0, dt.timestamp())
    if isinstance(val, bool):
        return (0, int(val))
    if isinstance(val, (int, float)):
        return (0, val)
    return (0, str(val).lower())


class FirestoreAuthClient:
    """Async REST client for Cloud Firestore v1 using pure-Python OAuth2 (zero gRPC/DLL dependency)."""

    def __init__(self, *, project_id: str, database_id: str = "(default)", credentials_file: str | None = None, credentials_info: dict[str, Any] | None = None) -> None:
        self.project_id = project_id
        self.database_id = database_id
        self.db_path = f"projects/{project_id}/databases/{database_id}"
        self.base_url = f"https://firestore.googleapis.com/v1/{self.db_path}"
        if credentials_info:
            self._creds = service_account.Credentials.from_service_account_info(credentials_info, scopes=SCOPES)
        elif credentials_file:
            self._creds = service_account.Credentials.from_service_account_file(credentials_file, scopes=SCOPES)
        else:
            raise RuntimeError("Firebase service account credentials are required for Firestore REST backend.")
        self._token_lock = asyncio.Lock()
        self._http = httpx.AsyncClient(
            timeout=httpx.Timeout(20.0, connect=10.0),
            limits=httpx.Limits(max_keepalive_connections=10, max_connections=25, keepalive_expiry=15.0),
        )

    async def get_token(self) -> str:
        async with self._token_lock:
            now = time.time()
            expiry = self._creds.expiry.replace(tzinfo=timezone.utc).timestamp() if self._creds.expiry else 0
            if not self._creds.token or (expiry - now) < 120:
                last_err: Exception | None = None
                for attempt in range(3):
                    try:
                        await asyncio.to_thread(self._creds.refresh, GoogleAuthRequest())
                        last_err = None
                        break
                    except Exception as exc:
                        last_err = exc
                        if attempt < 2:
                            await asyncio.sleep(0.3 * (attempt + 1))
                if last_err is not None:
                    raise last_err
            return str(self._creds.token)

    async def request(self, method: str, path: str, **kwargs: Any) -> httpx.Response:
        url = path if path.startswith("https://") else f"{self.base_url}{path}"
        base_headers = dict(kwargs.pop("headers", {}) or {})
        is_idempotent_read = method.upper() == "GET" or path.endswith(":runQuery")
        attempts = 3 if is_idempotent_read else 1
        last_exc: Exception | None = None
        for attempt in range(attempts):
            token = await self.get_token()
            headers = {**base_headers, "Authorization": f"Bearer {token}"}
            try:
                return await self._http.request(method, url, headers=headers, **kwargs)
            except (httpx.RemoteProtocolError, httpx.ConnectError, httpx.ConnectTimeout, httpx.ReadTimeout) as exc:
                last_exc = exc
                if attempt + 1 < attempts:
                    logger.warning("Retrying Firestore %s %s (attempt %d/%d): %s", method, path, attempt + 1, attempts, type(exc).__name__)
                    await asyncio.sleep(0.25 * (attempt + 1))
                    continue
                raise
        raise last_exc or RuntimeError("Firestore request failed")

    async def close(self) -> None:
        await self._http.aclose()


class FirestoreCursor:
    def __init__(self, collection: FirestoreCollection, query: dict[str, Any] | None, projection: dict[str, int] | None = None) -> None:
        self._col = collection
        self._query = query or {}
        self._projection = projection
        self._sorts: list[tuple[str, int]] = []
        self._skip = 0
        self._limit: int | None = None

    def sort(self, key_or_list: str | list[tuple[str, int]], direction: int = 1) -> FirestoreCursor:
        if isinstance(key_or_list, list):
            self._sorts.extend(key_or_list)
        else:
            self._sorts.append((key_or_list, direction))
        return self

    def skip(self, n: int) -> FirestoreCursor:
        self._skip = max(0, int(n))
        return self

    def limit(self, n: int) -> FirestoreCursor:
        self._limit = max(0, int(n))
        return self

    async def to_list(self, length: int | None = None) -> list[dict[str, Any]]:
        docs = await self._col._fetch_matching(self._query)
        # Apply multi-key sort stably in reverse priority order
        for key, direction in reversed(self._sorts):
            docs.sort(key=lambda d, k=key: _sort_key_value(_get_field(d, k)), reverse=(direction < 0))
        if self._skip:
            docs = docs[self._skip :]
        cap = self._limit
        if length is not None and (cap is None or length < cap):
            cap = length
        if cap is not None:
            docs = docs[:cap]
        return [_apply_projection(d, self._projection) for d in docs]


class FirestoreCollection:
    def __init__(self, client: FirestoreAuthClient, name: str) -> None:
        self._client = client
        self.name = name

    def _doc_path(self, doc_id: str) -> str:
        return f"/documents/{self.name}/{doc_id}"

    async def create_index(self, *args: Any, **kwargs: Any) -> None:
        # Firestore Standard Edition auto-indexes single fields; composite indexes live in firestore.indexes.json.
        return None

    async def _get_by_id(self, doc_id: str) -> dict[str, Any] | None:
        resp = await self._client.request("GET", self._doc_path(str(doc_id)))
        if resp.status_code == 404:
            return None
        resp.raise_for_status()
        return _decode_doc(resp.json())

    async def _fetch_all(self) -> list[dict[str, Any]]:
        results: list[dict[str, Any]] = []
        page_token: str | None = None
        while True:
            params: dict[str, Any] = {"pageSize": 300}
            if page_token:
                params["pageToken"] = page_token
            resp = await self._client.request("GET", f"/documents/{self.name}", params=params)
            if resp.status_code == 404:
                return []
            resp.raise_for_status()
            data = resp.json()
            for raw in data.get("documents", []):
                results.append(_decode_doc(raw))
            page_token = data.get("nextPageToken")
            if not page_token:
                break
        return results

    async def _run_single_eq_query(self, field: str, value: Any) -> list[dict[str, Any]]:
        payload = {
            "structuredQuery": {
                "from": [{"collectionId": self.name}],
                "where": {
                    "fieldFilter": {
                        "field": {"fieldPath": field},
                        "op": "EQUAL",
                        "value": _encode_value(value),
                    }
                },
            }
        }
        resp = await self._client.request("POST", "/documents:runQuery", json=payload)
        resp.raise_for_status()
        rows = resp.json()
        return [_decode_doc(row["document"]) for row in rows if "document" in row]

    async def _fetch_matching(self, query: dict[str, Any] | None) -> list[dict[str, Any]]:
        if not query:
            return await self._fetch_all()
        if "_id" in query and len(query) == 1 and not isinstance(query["_id"], dict):
            doc = await self._get_by_id(str(query["_id"]))
            return [doc] if doc else []
        if "_id" in query and isinstance(query["_id"], dict) and "$in" in query["_id"] and len(query) == 1:
            ids = [str(x) for x in query["_id"]["$in"]]
            docs = await asyncio.gather(*(self._get_by_id(i) for i in ids))
            return [d for d in docs if d is not None]

        # Push simple single-field equality filter directly to Firestore (no composite index needed)
        simple_eq = [
            (k, v)
            for k, v in query.items()
            if not k.startswith("$") and "." not in k and k != "_id" and not isinstance(v, (dict, list))
        ]
        if simple_eq:
            eq_field, eq_val = simple_eq[0]
            candidates = await self._run_single_eq_query(eq_field, eq_val)
            return [d for d in candidates if _matches_filter(d, query)]

        all_docs = await self._fetch_all()
        return [d for d in all_docs if _matches_filter(d, query)]

    async def _write_doc(self, doc_id: str, doc: dict[str, Any]) -> None:
        fields = {k: _encode_value(v) for k, v in doc.items() if k != "_id"}
        resp = await self._client.request("PATCH", self._doc_path(str(doc_id)), json={"fields": fields})
        resp.raise_for_status()

    async def find_one(self, query: dict[str, Any] | None = None, projection: dict[str, int] | None = None) -> dict[str, Any] | None:
        matches = await self._fetch_matching(query)
        if not matches:
            return None
        return _apply_projection(matches[0], projection)

    def find(self, query: dict[str, Any] | None = None, projection: dict[str, int] | None = None) -> FirestoreCursor:
        return FirestoreCursor(self, query, projection)

    async def insert_one(self, document: dict[str, Any]) -> InsertOneResult:
        doc = dict(document)
        doc_id = str(doc.pop("_id", None) or ObjectId())
        fields = {k: _encode_value(v) for k, v in doc.items()}
        resp = await self._client.request(
            "POST",
            f"/documents/{self.name}",
            params={"documentId": doc_id},
            json={"fields": fields},
        )
        resp.raise_for_status()
        return InsertOneResult(inserted_id=doc_id)

    async def update_one(self, query: dict[str, Any], update: dict[str, Any], upsert: bool = False) -> UpdateResult:
        existing = await self.find_one(query)
        if not existing:
            if not upsert:
                return UpdateResult(matched_count=0, modified_count=0)
            base = {k: v for k, v in query.items() if not k.startswith("$") and not isinstance(v, dict)}
            doc_id = str(base.pop("_id", None) or ObjectId())
            new_doc = _apply_update_ops(base, update)
            await self._write_doc(doc_id, new_doc)
            return UpdateResult(matched_count=0, modified_count=1)
        doc_id = str(existing["_id"])
        updated = _apply_update_ops(existing, update)
        await self._write_doc(doc_id, updated)
        return UpdateResult(matched_count=1, modified_count=1)

    async def update_many(self, query: dict[str, Any], update: dict[str, Any]) -> UpdateResult:
        matches = await self._fetch_matching(query)
        for doc in matches:
            updated = _apply_update_ops(doc, update)
            await self._write_doc(str(doc["_id"]), updated)
        return UpdateResult(matched_count=len(matches), modified_count=len(matches))

    async def delete_one(self, query: dict[str, Any]) -> DeleteResult:
        existing = await self.find_one(query)
        if not existing:
            return DeleteResult(deleted_count=0)
        resp = await self._client.request("DELETE", self._doc_path(str(existing["_id"])))
        if resp.status_code == 404:
            return DeleteResult(deleted_count=0)
        resp.raise_for_status()
        return DeleteResult(deleted_count=1)

    async def count_documents(self, query: dict[str, Any] | None = None) -> int:
        matches = await self._fetch_matching(query)
        return len(matches)

    async def find_one_and_update(
        self,
        query: dict[str, Any],
        update: dict[str, Any],
        upsert: bool = False,
        return_document: Any = ReturnDocument.AFTER,
    ) -> dict[str, Any] | None:
        # Use atomic Firestore server-side increment transform for sequence counters
        if "_id" in query and len(query) == 1 and set(update.keys()) == {"$inc"}:
            doc_id = str(query["_id"])
            full_name = f"{self._client.db_path}/documents/{self.name}/{doc_id}"
            transforms = [
                {"fieldPath": field, "increment": {"integerValue": str(int(delta))}}
                for field, delta in update["$inc"].items()
            ]
            commit_body = {"writes": [{"transform": {"document": full_name, "fieldTransforms": transforms}}]}
            resp = await self._client.request("POST", "/documents:commit", json=commit_body)
            resp.raise_for_status()
            if return_document == ReturnDocument.AFTER:
                return await self._get_by_id(doc_id)
            return None

        before = await self.find_one(query)
        await self.update_one(query, update, upsert=upsert)
        if return_document == ReturnDocument.AFTER:
            return await self.find_one(query)
        return before


class FirestoreDatabase:
    """Async Motor-like database facade backed directly by Cloud Firestore REST API v1."""

    def __init__(self, client: FirestoreAuthClient) -> None:
        self._client = client
        self._collections: dict[str, FirestoreCollection] = {}

    def __getitem__(self, name: str) -> FirestoreCollection:
        if name not in self._collections:
            self._collections[name] = FirestoreCollection(self._client, name)
        return self._collections[name]

    def __getattr__(self, name: str) -> FirestoreCollection:
        if name.startswith("_"):
            raise AttributeError(name)
        return self[name]

    async def command(self, name: str) -> dict[str, Any]:
        if name == "ping":
            resp = await self._client.request("GET", "/documents/roles", params={"pageSize": 1})
            resp.raise_for_status()
            return {"ok": 1}
        raise NotImplementedError(f"Unsupported command: {name}")

    async def close(self) -> None:
        await self._client.close()
