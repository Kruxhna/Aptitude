import random
from typing import Dict, List, Optional, Set
from app.db import get_database

try:
    from bson import ObjectId  # type: ignore
except ImportError:  # Host unit test environment without pymongo/motor
    ObjectId = None

RECENT_SEEN_PROTECT = 15


def _normalize_exclude_ids(raw_ids: Optional[List[str]], max_window: int = 100) -> List[str]:
    """Deduplicate exclude IDs while preserving newest-first order."""
    if not raw_ids:
        return []
    seen: Set[str] = set()
    ordered: List[str] = []
    for raw in raw_ids:
        if raw is None:
            continue
        s = str(raw).strip()
        if not s or s in seen:
            continue
        seen.add(s)
        ordered.append(s)
        if len(ordered) >= max_window:
            break
    return ordered


def _to_valid_object_ids(raw_ids: List[str]) -> List[object]:
    """Parse 24-char hex ObjectId strings safely, ignoring malformed entries."""
    if ObjectId is None:
        return []
    return [ObjectId(s) for s in raw_ids if ObjectId.is_valid(s)]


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


def _recycle_oldest_seen(
    docs: List[dict],
    rating: float,
    remaining: int,
    selected_set: Set[str],
    ordered_excludes: List[str],
) -> List[str]:
    """Recycle oldest-seen questions when unseen pool is exhausted."""
    if remaining <= 0 or not docs:
        return []

    chosen: List[str] = []
    local_selected = set(selected_set)

    # First protect the most recent window if larger pools exist
    if len(ordered_excludes) > RECENT_SEEN_PROTECT:
        recent_exclude = local_selected | set(ordered_excludes[:RECENT_SEEN_PROTECT])
        picked_recent = _pick_adaptive(
            docs, rating, remaining, recent_exclude, allow_beyond_max_band=True
        )
        chosen.extend(picked_recent)
        local_selected.update(picked_recent)

    # Pull remaining needed IDs strictly oldest-seen first
    if len(chosen) < remaining and ordered_excludes:
        available_ids = {str(doc["_id"]) for doc in docs}
        for old_id in reversed(ordered_excludes):
            if len(chosen) >= remaining:
                break
            if old_id in available_ids and old_id not in local_selected:
                chosen.append(old_id)
                local_selected.add(old_id)

    # Last resort: pick any remaining doc not yet selected in this sprint
    if len(chosen) < remaining:
        for doc in docs:
            if len(chosen) >= remaining:
                break
            doc_id = str(doc["_id"])
            if doc_id not in local_selected:
                chosen.append(doc_id)
                local_selected.add(doc_id)

    return chosen


async def select_questions(
    skill_ratings: Dict[str, float],
    question_count: int,
    skill_filter: Optional[str] = None,
    concept_id: Optional[str] = None,
    topic: Optional[str] = None,
    exclude_ids: Optional[List[str]] = None,
) -> List[str]:
    """
    Select questions using ELO adaptation and 5-tier graceful exhaustion:
      1. Exact (skill, conceptId/topic) + ELO band, excluding all seen IDs
      2. Exact (skill, conceptId/topic) across any ELO, excluding all seen IDs
      3. Same skill fallback, excluding all seen IDs
      4. Recycle oldest-seen IDs first (protecting most recent seen window)
      5. Last resort: exclude only current-sprint selections
    """
    db = get_database()
    questions_col = db.questions

    ordered_excludes = _normalize_exclude_ids(exclude_ids, max_window=100)
    full_exclude_set = set(ordered_excludes)
    nin_object_ids = _to_valid_object_ids(ordered_excludes)

    def _query_filter(base: dict) -> dict:
        if nin_object_ids:
            return {**base, "_id": {"$nin": nin_object_ids}}
        return base

    normalized_skill = skill_filter.strip().lower() if skill_filter else None
    if normalized_skill:
        rating = skill_ratings.get(normalized_skill, 1000.0)
        selected_ids: List[str] = []
        selected_set: Set[str] = set()
        topic_values = list(dict.fromkeys(v for v in (concept_id, topic) if v))

        # Tier 1 & Tier 2: Exact skill + conceptId/topic (ELO band first, then full topic)
        tier1_docs: List[dict] = []
        if topic_values:
            tier1_base = {
                "skill": normalized_skill,
                "active": True,
                "$or": [
                    {"conceptId": {"$in": topic_values}},
                    {"topic": {"$in": topic_values}},
                ],
            }
            tier1_cursor = questions_col.find(_query_filter(tier1_base), {"_id": 1, "difficulty": 1})
            tier1_docs = await tier1_cursor.to_list(length=None)
            chosen_t1 = _pick_adaptive(
                tier1_docs,
                rating,
                question_count,
                selected_set | full_exclude_set,
                allow_beyond_max_band=True,
            )
            random.shuffle(chosen_t1)
            selected_ids.extend(chosen_t1)
            selected_set.update(chosen_t1)

        # Tier 3: Same-skill unseen fallback
        if len(selected_ids) < question_count:
            remaining = question_count - len(selected_ids)
            tier2_base = {"skill": normalized_skill, "active": True}
            tier2_cursor = questions_col.find(_query_filter(tier2_base), {"_id": 1, "difficulty": 1})
            tier2_docs = await tier2_cursor.to_list(length=None)
            chosen_t2 = _pick_adaptive(
                tier2_docs,
                rating,
                remaining,
                selected_set | full_exclude_set,
                allow_beyond_max_band=True,
            )
            random.shuffle(chosen_t2)
            selected_ids.extend(chosen_t2)
            selected_set.update(chosen_t2)

        # Tier 4 & Tier 5: Recycle oldest-seen IDs if unseen pool for this topic/skill ran dry
        # Skip extra DB queries if no valid exclude IDs could have matched DB docs
        has_effective_excludes = bool(full_exclude_set) and (bool(nin_object_ids) or ObjectId is None)
        if len(selected_ids) < question_count and has_effective_excludes:
            if topic_values:
                full_t1_cursor = questions_col.find(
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
                full_t1_docs = await full_t1_cursor.to_list(length=None)
                recycled_t1 = _recycle_oldest_seen(
                    full_t1_docs,
                    rating,
                    question_count - len(selected_ids),
                    selected_set,
                    ordered_excludes,
                )
                selected_ids.extend(recycled_t1)
                selected_set.update(recycled_t1)

            if len(selected_ids) < question_count:
                full_t2_cursor = questions_col.find(
                    {"skill": normalized_skill, "active": True},
                    {"_id": 1, "difficulty": 1},
                )
                full_t2_docs = await full_t2_cursor.to_list(length=None)
                recycled_t2 = _recycle_oldest_seen(
                    full_t2_docs,
                    rating,
                    question_count - len(selected_ids),
                    selected_set,
                    ordered_excludes,
                )
                selected_ids.extend(recycled_t2)
                selected_set.update(recycled_t2)

        if selected_ids:
            return selected_ids

    # General multi-skill balanced sprint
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
            _query_filter({"skill": skill, "active": True}),
            {"_id": 1, "difficulty": 1},
        )
        docs = await cursor.to_list(length=None)
        chosen = _pick_adaptive(
            docs,
            rating,
            target_count,
            selected_set | full_exclude_set,
            allow_beyond_max_band=True,
        )
        if len(chosen) < target_count and full_exclude_set and (bool(nin_object_ids) or ObjectId is None):
            all_skill_cursor = questions_col.find(
                {"skill": skill, "active": True},
                {"_id": 1, "difficulty": 1},
            )
            all_skill_docs = await all_skill_cursor.to_list(length=None)
            recycled = _recycle_oldest_seen(
                all_skill_docs,
                rating,
                target_count - len(chosen),
                selected_set | set(chosen),
                ordered_excludes,
            )
            chosen.extend(recycled)

        selected_ids.extend(chosen)
        selected_set.update(chosen)

    random.shuffle(selected_ids)
    return selected_ids
