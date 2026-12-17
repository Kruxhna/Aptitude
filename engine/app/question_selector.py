import random
from typing import Dict, List, Optional, Set
from app.db import get_database


def _pick_adaptive(
    docs: List[dict],
    rating: float,
    target_count: int,
    exclude_ids: Set[str],
    allow_beyond_max_band: bool = False,
) -> List[str]:
    """Select up to target_count IDs from docs, widening ELO band from 100 to 300."""
    if target_count <= 0 or not docs:
        return []

    candidates: List[str] = []
    for band in (100, 150, 200, 250, 300):
        lower = rating - band
        upper = rating + band
        band_candidates = [
            str(doc["_id"])
            for doc in docs
            if lower <= doc.get("difficulty", 1000) <= upper
            and str(doc["_id"]) not in exclude_ids
        ]
        if len(band_candidates) >= target_count or band == 300:
            candidates = band_candidates
            break

    if allow_beyond_max_band and len(candidates) < target_count:
        seen = set(candidates) | exclude_ids
        extra = [str(doc["_id"]) for doc in docs if str(doc["_id"]) not in seen]
        candidates.extend(extra)

    if len(candidates) > target_count:
        return random.sample(candidates, target_count)
    return candidates


async def select_questions(
    skill_ratings: Dict[str, float],
    question_count: int,
    skill_filter: Optional[str] = None,
    concept_id: Optional[str] = None,
    topic: Optional[str] = None,
) -> List[str]:
    """
    Select questions based on ELO ratings, optionally scoped to a skill and topic/conceptId.
    Uses Tier 1 (exact topic) -> Tier 2 (same skill) -> Tier 3 (general fallback if empty).
    """
    db = get_database()
    questions_col = db.questions

    normalized_skill = skill_filter.strip().lower() if skill_filter else None
    if normalized_skill:
        rating = skill_ratings.get(normalized_skill, 1000.0)
        selected_ids: List[str] = []
        selected_set: Set[str] = set()

        # Tier 1: Exact skill + conceptId/topic match
        topic_values = list(dict.fromkeys(v for v in (concept_id, topic) if v))
        if topic_values:
            tier1_cursor = questions_col.find(
                {
                    "skill": normalized_skill,
                    "active": True,
                    "$or": [
                        {"conceptId": {"$in": topic_values}},
                        {"topic": {"$in": topic_values}},
                    ],
                },
                {"_id": 1, "difficulty": 1},
            )
            tier1_docs = await tier1_cursor.to_list(length=None)
            chosen_t1 = _pick_adaptive(
                tier1_docs, rating, question_count, selected_set, allow_beyond_max_band=True
            )
            random.shuffle(chosen_t1)
            selected_ids.extend(chosen_t1)
            selected_set.update(chosen_t1)

        # Tier 2: Same-skill graceful fallback (keeps exact-topic selections first)
        if len(selected_ids) < question_count:
            remaining = question_count - len(selected_ids)
            tier2_cursor = questions_col.find(
                {"skill": normalized_skill, "active": True},
                {"_id": 1, "difficulty": 1},
            )
            tier2_docs = await tier2_cursor.to_list(length=None)
            chosen_t2 = _pick_adaptive(
                tier2_docs, rating, remaining, selected_set, allow_beyond_max_band=True
            )
            random.shuffle(chosen_t2)
            selected_ids.extend(chosen_t2)
            selected_set.update(chosen_t2)

        # Only return empty -> Tier 3 multi-skill fallback if ZERO matching-skill questions exist
        if selected_ids:
            return selected_ids

    selected_ids = []
    selected_set = set()
    skills = ["verbal", "quantitative", "logical", "spatial"]

    base_count = question_count // len(skills)
    remainder = question_count % len(skills)
    skill_counts = {skill: base_count for skill in skills}
    for skill in random.sample(skills, remainder):
        skill_counts[skill] += 1

    for skill in skills:
        target_count = skill_counts[skill]
        if target_count == 0:
            continue

        rating = skill_ratings.get(skill, 1000.0)
        cursor = questions_col.find(
            {
                "skill": skill,
                "active": True,
                "difficulty": {"$gte": rating - 300, "$lte": rating + 300},
            },
            {"_id": 1, "difficulty": 1},
        )
        docs = await cursor.to_list(length=None)
        chosen = _pick_adaptive(docs, rating, target_count, selected_set)
        selected_ids.extend(chosen)
        selected_set.update(chosen)

    random.shuffle(selected_ids)
    return selected_ids
