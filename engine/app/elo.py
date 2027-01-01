from typing import Dict, Any, List

TIME_BUDGETS_SEC = {
    'verbal': 45.0,
    'quantitative': 60.0,
    'logical': 90.0,
    'spatial': 60.0,
}

def expected_score(user_rating: float, question_difficulty: float) -> float:
    """Calculate the expected score (probability of getting it right)."""
    return 1.0 / (1.0 + 10.0 ** ((question_difficulty - user_rating) / 400.0))

def calculate_speed_factor(
    time_ms: int,
    skill: str,
    is_correct: bool,
    par_time_sec: float | None = None,
) -> float:
    """Calculate the speed multiplier for correct answers using the issued par time."""
    if not is_correct:
        return 1.0

    budget_sec = float(par_time_sec) if par_time_sec and par_time_sec > 0 else TIME_BUDGETS_SEC.get(skill, 60.0)
    time_sec = time_ms / 1000.0
    remaining = max(0.0, budget_sec - time_sec)
    mapped_factor = 0.5 + (remaining / budget_sec)
    return min(1.5, max(0.5, mapped_factor))

def compute_k_factor(sessions_completed: int) -> float:
    """Linear decay of K factor from 40 to 20 over 10 sessions."""
    return float(max(20.0, 40.0 - (2.0 * sessions_completed)))

def calculate_rating_change(
    user_rating: float,
    question_difficulty: float,
    is_correct: bool,
    time_ms: int,
    skill: str,
    sessions_completed: int,
    k_factor_override: float | None = None,
    par_time_sec: float | None = None,
) -> float:
    """Calculate the complete ELO delta.

    Args:
        k_factor_override: If provided, skips compute_k_factor() and uses this
            value directly. Used by Learn mode (K=16) to halve ELO impact.
    """
    expected = expected_score(user_rating, question_difficulty)
    actual = 1.0 if is_correct else 0.0
    k_factor = k_factor_override if k_factor_override is not None else compute_k_factor(sessions_completed)
    speed_mult = calculate_speed_factor(time_ms, skill, is_correct, par_time_sec=par_time_sec)

    # Standard delta
    delta = k_factor * (actual - expected)

    # Apply speed multiplier only on gains (correct answers)
    if is_correct and delta > 0:
        delta *= speed_mult

    return delta

def update_ratings(
    current_ratings: Dict[str, float],
    responses: List[Dict[str, Any]],
    sessions_completed: int,
    k_factor_override: float | None = None,
) -> Dict[str, float]:
    """Batch update ELO ratings across multiple responses.

    Args:
        k_factor_override: If provided, all responses use this K instead of
            the dynamic value. Set to 16 for Learn mode sessions.
    """
    new_ratings = current_ratings.copy()

    for resp in responses:
        skill = resp.get('skill')
        if not skill or skill not in new_ratings:
            continue

        is_correct = resp.get('correct', False)
        time_ms = resp.get('timeMs', 0)
        q_diff = resp.get('questionDifficulty', 1000.0)

        delta = calculate_rating_change(
            user_rating=new_ratings[skill],
            question_difficulty=q_diff,
            is_correct=is_correct,
            time_ms=time_ms,
            skill=skill,
            sessions_completed=sessions_completed,
            k_factor_override=k_factor_override,
            par_time_sec=resp.get('parTimeSeconds'),
        )

        new_ratings[skill] += delta

    return new_ratings
