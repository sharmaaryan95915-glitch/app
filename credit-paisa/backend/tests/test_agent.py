"""Saathi: the rules engine end to end, and the Claude tool loop with a fake client."""

import json
from types import SimpleNamespace

import pytest

from app.services import agent

from .conftest import guest


async def turn(client, h, **body):
    r = await client.post("/api/v1/agent/turn", headers=h, json=body)
    assert r.status_code == 200, r.text
    return r.json()


async def test_rules_engine_english_with_taps(client):
    agent.set_claude_client(None)
    h = await guest(client, device="device-agent-en", lang="en")
    r = await turn(client, h, event="start", channel="chat", language="en")
    conv = r["conversation"]["id"]
    assert "Saathi" in r["reply"]["text"] and r["reply"]["ask_field"] == "loan_purpose"
    assert {"field": "loan_purpose", "value": "education"} in r["reply"]["quick_replies"]
    r = await turn(client, h, conversation_id=conv, selected={"field": "loan_purpose", "value": "education"}, input_mode="text")
    assert r["application"]["data"]["loan_purpose"] == "education" and r["reply"]["ask_field"] == "loan_amount"
    assert {"field": "loan_amount", "value": 200000} in r["reply"]["quick_replies"]
    r = await turn(client, h, conversation_id=conv, text="I need one lakh fifty thousand", input_mode="text")
    assert r["application"]["data"]["loan_amount"] == 150000
    r = await turn(client, h, conversation_id=conv, text="what is my otp", input_mode="text")
    assert "never share" in r["reply"]["text"].lower()
    r = await turn(client, h, conversation_id=conv, text="I want to talk to a human", input_mode="text")
    assert r["reply"]["card"]["type"] == "ticket" and r["conversation"]["status"] == "escalated"


class FakeBlock:
    def __init__(self, **d):
        self.d = d

    def to_dict(self):
        return dict(self.d)


class FakeClaude:
    """Plays back scripted responses and records every request."""

    def __init__(self, script):
        self.script = list(script)
        self.calls = []
        self.beta = SimpleNamespace(messages=SimpleNamespace(create=self.create))

    async def create(self, **kwargs):
        self.calls.append(json.loads(json.dumps(kwargs, default=str)))
        stop, blocks = self.script.pop(0)
        return SimpleNamespace(stop_reason=stop, content=[FakeBlock(**b) for b in blocks])


async def test_claude_tool_loop_and_append_only_history(client):
    fake = FakeClaude([
        ("tool_use", [{"type": "thinking", "thinking": "", "signature": "sig1"},
                      {"type": "tool_use", "id": "tu_1", "name": "save_details",
                       "input": {"updates": [{"field": "loan_purpose", "value": "agriculture"},
                                             {"field": "loan_amount", "value": "75000"}]}}]),
        ("end_turn", [{"type": "text", "text": "ठीक है, ₹75,000 खेती के लिए। आपका पूरा नाम क्या है?"}]),
        ("end_turn", [{"type": "text", "text": "धन्यवाद! आपकी उम्र कितनी है?"}]),
    ])
    agent.set_claude_client(fake)
    try:
        h = await guest(client, device="device-claude-1", lang="hi")
        r = await turn(client, h, text="खेती के लिए 75 हज़ार चाहिए", language="hi")
        assert r["reply"]["engine"] == "claude" and "पूरा नाम" in r["reply"]["text"]
        assert r["application"]["data"]["loan_amount"] == 75000
        assert r["reply"]["ask_field"] == "full_name"
        first, second = fake.calls[0], fake.calls[1]
        # request shape
        assert first["model"] == "claude-opus-5-5" and first["fallbacks"] == "default"
        assert "server-side-fallback-2026-07-01" in first["betas"]
        assert first["thinking"]["type"] == "adaptive" and first["output_config"] == {"effort": "low"}
        assert all(tool["strict"] is True for tool in first["tools"])
        assert "<customer_said" in first["messages"][-1]["content"][0]["text"]
        # tool result went back with the same id, thinking block replayed unchanged
        assert second["messages"][-2]["content"][0] == {"type": "thinking", "thinking": "", "signature": "sig1"}
        assert second["messages"][-1]["content"][0]["tool_use_id"] == "tu_1"
        r2 = await turn(client, h, conversation_id=r["conversation"]["id"], text="रामलाल यादव", language="hi")
        third = fake.calls[2]
        # history is append-only: the earlier request is an exact prefix of the next one
        assert third["system"] == first["system"] and third["tools"] == first["tools"]
        assert third["messages"][: len(second["messages"])] == second["messages"]
        assert len(third["messages"]) == len(second["messages"]) + 2  # + Saathi's reply + the new customer turn
        assert r2["reply"]["text"].startswith("धन्यवाद")
    finally:
        agent.set_claude_client(None)


async def test_claude_refusal_falls_back_to_rules(client):
    fake = FakeClaude([("refusal", [])])
    agent.set_claude_client(fake)
    try:
        h = await guest(client, device="device-claude-2", lang="hi")
        r = await turn(client, h, event="start", language="hi")
        assert r["reply"]["engine"] == "rules" and "साथी" in r["reply"]["text"]
    finally:
        agent.set_claude_client(None)


def test_fallback_boundary_sanitizing():
    blocks = [
        {"type": "thinking", "thinking": "", "signature": "x"},
        {"type": "text", "text": "partial"},
        {"type": "tool_use", "id": "t1", "name": "find_offers", "input": {}},
        {"type": "fallback", "from": {"model": "a"}, "to": {"model": "b"}},
        {"type": "thinking", "thinking": "", "signature": "y"},
        {"type": "text", "text": "final"},
    ]
    out = agent.sanitize_fallback_content(blocks)
    assert [b["type"] for b in out] == ["text", "fallback", "thinking", "text"]
    assert agent.sanitize_fallback_content(blocks[:2]) == blocks[:2]


@pytest.mark.parametrize("tool", agent.TOOLS)
def test_tool_schemas_are_strict_compatible(tool):
    def walk(schema):
        if schema.get("type") == "object":
            assert schema.get("additionalProperties") is False
            assert set(schema.get("required", [])) == set(schema.get("properties", {}))
            for sub in schema.get("properties", {}).values():
                walk(sub)
        if schema.get("type") == "array":
            walk(schema["items"])
        for banned in ("minimum", "maximum", "minLength", "maxLength"):
            assert banned not in schema
    walk(tool["input_schema"])


async def test_tapped_amount_and_yes_no_chips(client):
    agent.set_claude_client(None)
    h = await guest(client, device="device-agent-chips", lang="en")
    r = await turn(client, h, event="start", channel="voice", language="en")
    conv = r["conversation"]["id"]
    r = await turn(client, h, conversation_id=conv, selected={"field": "loan_purpose", "value": "business"}, input_mode="text")
    r = await turn(client, h, conversation_id=conv, selected={"field": "loan_amount", "value": 100000}, input_mode="text")
    assert r["application"]["data"]["loan_amount"] == 100000 and r["reply"]["ask_field"] == "full_name"
    assert r["reply"]["quick_replies"] == []
    assert agent._enum_replies("has_defaults") == [
        {"field": "has_defaults", "value": True}, {"field": "has_defaults", "value": False}]
