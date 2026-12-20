from __future__ import annotations

from datetime import datetime, timezone

from bson import ObjectId

from app.db.firestore_adapter import (
    _apply_update_ops,
    _decode_doc,
    _decode_value,
    _encode_value,
    _matches_filter,
    _sort_key_value,
)


def test_firestore_value_roundtrip():
    now = datetime(2026, 12, 20, 12, 0, 0, tzinfo=timezone.utc)
    oid = ObjectId()
    sample = {
        "none_val": None,
        "bool_val": True,
        "int_val": 42,
        "float_val": 19.5,
        "str_val": "HY Solution",
        "dt_val": now,
        "oid_val": oid,
        "list_val": [1, "two", {"nested": False}],
        "dict_val": {"a": 10},
    }
    encoded = {k: _encode_value(v) for k, v in sample.items()}
    decoded = _decode_doc({"name": "projects/p/databases/(default)/documents/items/abc123", "fields": encoded})
    assert decoded["_id"] == "abc123"
    assert decoded["none_val"] is None
    assert decoded["bool_val"] is True
    assert isinstance(decoded["int_val"], int) and decoded["int_val"] == 42
    assert isinstance(decoded["float_val"], float) and decoded["float_val"] == 19.5
    assert decoded["str_val"] == "HY Solution"
    assert decoded["dt_val"] == now
    assert decoded["oid_val"] == str(oid)
    assert decoded["list_val"] == [1, "two", {"nested": False}]
    assert decoded["dict_val"] == {"a": 10}


def test_firestore_filter_and_update_ops():
    doc = {
        "_id": "doc1",
        "title": "Custom SaaS Portal",
        "status": "in_progress",
        "tags": ["react", "fastapi"],
        "count": 2,
        "messages": [{"text": "hello"}],
    }
    assert _matches_filter(doc, {"status": "in_progress"})
    assert _matches_filter(doc, {"status": {"$in": ["planning", "in_progress"]}})
    assert _matches_filter(doc, {"status": {"$ne": "closed"}})
    assert _matches_filter(doc, {"tags": "fastapi"})
    assert _matches_filter(doc, {"$or": [{"title": {"$regex": "saas", "$options": "i"}}]})
    assert not _matches_filter(doc, {"status": "completed"})

    updated = _apply_update_ops(doc, {"$set": {"status": "completed"}, "$inc": {"count": 3}, "$push": {"messages": {"text": "done"}}})
    assert updated["status"] == "completed"
    assert updated["count"] == 5
    assert len(updated["messages"]) == 2
    assert _sort_key_value(None) > _sort_key_value("a")
