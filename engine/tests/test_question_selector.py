import sys
from unittest.mock import MagicMock

# Prevent motor import requirement when running unit tests outside Docker
sys.modules.setdefault("app.db", MagicMock())

import pytest
import app.question_selector as question_selector
from app.main import NextQuestionRequest, SkillRatings


class FakeCursor:
    def __init__(self, docs):
        self._docs = docs

    async def to_list(self, length=None):
        return list(self._docs)


class FakeQuestionsCollection:
    def __init__(self, docs):
        self._docs = docs

    def find(self, query, projection=None):
        matched = []
        for doc in self._docs:
            if "active" in query and doc.get("active") != query["active"]:
                continue
            if "skill" in query and doc.get("skill") != query["skill"]:
                continue
            if "difficulty" in query and isinstance(query["difficulty"], dict):
                diff = doc.get("difficulty", 1000)
                gte = query["difficulty"].get("$gte", float("-inf"))
                lte = query["difficulty"].get("$lte", float("inf"))
                if not (gte <= diff <= lte):
                    continue
            if "$or" in query:
                or_ok = False
                for clause in query["$or"]:
                    for field, cond in clause.items():
                        vals = cond.get("$in", []) if isinstance(cond, dict) else [cond]
                        if doc.get(field) in vals:
                            or_ok = True
                if not or_ok:
                    continue
            matched.append({"_id": doc["_id"], "difficulty": doc.get("difficulty", 1000)})
        return FakeCursor(matched)


class FakeDB:
    def __init__(self, docs):
        self.questions = FakeQuestionsCollection(docs)


def test_next_question_request_accepts_camel_and_snake_filters():
    camel = NextQuestionRequest(
        userId="u1",
        skillRatings=SkillRatings(),
        questionCount=5,
        skillFilter="verbal",
        conceptId="Vocabulary & Synonyms",
        topic="Vocabulary & Synonyms",
    )
    assert camel.skillFilter == "verbal"
    assert camel.conceptId == "Vocabulary & Synonyms"

    snake = NextQuestionRequest(
        userId="u1",
        skillRatings=SkillRatings(),
        questionCount=5,
        skill_filter="quantitative",
        concept_id="Algebra & Ratios",
    )
    assert snake.skill_filter == "quantitative"
    assert snake.concept_id == "Algebra & Ratios"


@pytest.mark.anyio
async def test_select_questions_exact_topic_priority(monkeypatch):
    docs = [
        {"_id": "v_exact_1", "skill": "verbal", "conceptId": "Vocabulary & Synonyms", "active": True, "difficulty": 1000},
        {"_id": "v_exact_2", "skill": "verbal", "topic": "Vocabulary & Synonyms", "active": True, "difficulty": 1020},
        {"_id": "v_exact_3", "skill": "verbal", "conceptId": "Vocabulary & Synonyms", "active": True, "difficulty": 980},
        {"_id": "v_other_1", "skill": "verbal", "conceptId": "Grammar & Error Spotting", "active": True, "difficulty": 1000},
        {"_id": "q_1", "skill": "quantitative", "topic": "Algebra & Ratios", "active": True, "difficulty": 1000},
    ]
    monkeypatch.setattr(question_selector, "get_database", lambda: FakeDB(docs))

    selected = await question_selector.select_questions(
        {"verbal": 1000, "quantitative": 1000, "logical": 1000, "spatial": 1000},
        question_count=3,
        skill_filter="verbal",
        concept_id="Vocabulary & Synonyms",
        topic="Vocabulary & Synonyms",
    )

    assert len(selected) == 3
    assert set(selected) == {"v_exact_1", "v_exact_2", "v_exact_3"}


@pytest.mark.anyio
async def test_select_questions_falls_back_within_same_skill_without_leaking_other_skills(monkeypatch):
    docs = [
        {"_id": "v_exact_1", "skill": "verbal", "conceptId": "Vocabulary & Synonyms", "active": True, "difficulty": 1000},
        {"_id": "v_other_1", "skill": "verbal", "conceptId": "Reading Comprehension", "active": True, "difficulty": 1000},
        {"_id": "v_other_2", "skill": "verbal", "topic": "Grammar & Error Spotting", "active": True, "difficulty": 1020},
        {"_id": "q_1", "skill": "quantitative", "topic": "Algebra & Ratios", "active": True, "difficulty": 1000},
        {"_id": "s_1", "skill": "spatial", "topic": "2D Rotations & Mirrors", "active": True, "difficulty": 1000},
    ]
    monkeypatch.setattr(question_selector, "get_database", lambda: FakeDB(docs))

    selected = await question_selector.select_questions(
        {"verbal": 1000, "quantitative": 1000, "logical": 1000, "spatial": 1000},
        question_count=3,
        skill_filter="verbal",
        concept_id="Vocabulary & Synonyms",
        topic="Vocabulary & Synonyms",
    )

    assert len(selected) == 3
    assert selected[0] == "v_exact_1"
    assert set(selected) == {"v_exact_1", "v_other_1", "v_other_2"}


def test_next_question_request_accepts_exclude_ids_and_seen_alias():
    req_snake = NextQuestionRequest(
        userId="u1",
        skillRatings=SkillRatings(),
        exclude_question_ids=["665000000000000000000001", "not-an-oid"],
    )
    assert req_snake.exclude_question_ids == ["665000000000000000000001", "not-an-oid"]

    req_camel = NextQuestionRequest(
        userId="u1",
        skillRatings=SkillRatings(),
        seenQuestionIds=["665000000000000000000002"],
    )
    assert req_camel.seenQuestionIds == ["665000000000000000000002"]


@pytest.mark.anyio
async def test_select_questions_excludes_seen_and_ignores_malformed_ids(monkeypatch):
    oid_seen_1 = "665000000000000000000001"
    oid_seen_2 = "665000000000000000000002"
    oid_fresh_1 = "665000000000000000000003"
    oid_fresh_2 = "665000000000000000000004"
    docs = [
        {"_id": oid_seen_1, "skill": "quantitative", "conceptId": "algebra-ratios", "active": True, "difficulty": 1000},
        {"_id": oid_seen_2, "skill": "quantitative", "conceptId": "algebra-ratios", "active": True, "difficulty": 1020},
        {"_id": oid_fresh_1, "skill": "quantitative", "conceptId": "algebra-ratios", "active": True, "difficulty": 990},
        {"_id": oid_fresh_2, "skill": "quantitative", "conceptId": "algebra-ratios", "active": True, "difficulty": 1010},
    ]
    monkeypatch.setattr(question_selector, "get_database", lambda: FakeDB(docs))

    selected = await question_selector.select_questions(
        {"verbal": 1000, "quantitative": 1000, "logical": 1000, "spatial": 1000},
        question_count=2,
        skill_filter="quantitative",
        concept_id="algebra-ratios",
        exclude_ids=[oid_seen_1, oid_seen_2, "malformed-id-123", ""],
    )

    assert len(selected) == 2
    assert set(selected) == {oid_fresh_1, oid_fresh_2}


@pytest.mark.anyio
async def test_select_questions_gracefully_recycles_oldest_seen_when_pool_exhausted(monkeypatch):
    # Newest-first exclude_ids list: q6 is most recently seen, q1 is oldest seen
    oids = [f"66500000000000000000000{i}" for i in range(1, 7)]
    docs = [
        {
            "_id": oid,
            "skill": "logical",
            "conceptId": "deductive-syllogisms",
            "active": True,
            "difficulty": 1000,
        }
        for oid in oids
    ]
    monkeypatch.setattr(question_selector, "get_database", lambda: FakeDB(docs))

    newest_first = list(reversed(oids))  # [q6, q5, q4, q3, q2, q1]
    selected = await question_selector.select_questions(
        {"verbal": 1000, "quantitative": 1000, "logical": 1000, "spatial": 1000},
        question_count=5,
        skill_filter="logical",
        concept_id="deductive-syllogisms",
        exclude_ids=newest_first,
    )

    assert len(selected) == 5
    # Must recycle oldest 5 seen questions first and keep the most recent one (q6) out
    assert oids[5] not in selected
    assert set(selected) == set(oids[:5])
