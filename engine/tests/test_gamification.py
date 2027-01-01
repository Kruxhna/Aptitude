import sys
from unittest.mock import MagicMock

# Mock app.db to prevent motor import requirement during unit tests
sys.modules['app.db'] = MagicMock()

import pytest
from app.main import update_rating, UpdateRatingRequest, SkillRatings, ResponseItem
from app.elo import compute_k_factor


def test_k_factor_reaches_20_after_10_sessions():
    assert compute_k_factor(0) == 40
    assert compute_k_factor(10) == 20
    assert compute_k_factor(25) == 20


@pytest.mark.anyio
async def test_xp_speed_bonus():
    request = UpdateRatingRequest(
        userId="test_user",
        currentRatings=SkillRatings(),
        responses=[
            ResponseItem(
                questionId="q1",
                skill="verbal",
                questionDifficulty=1000.0,
                answer="A",
                correct=True,
                timeMs=15000  # Half of 30s -> should give 1.25x multiplier -> 13 XP
            ),
            ResponseItem(
                questionId="q2",
                skill="verbal",
                questionDifficulty=1000.0,
                answer="B",
                correct=False,
                timeMs=5000  # Incorrect -> 0 XP
            )
        ]
    )
    res = await update_rating(request)
    assert res["xpEarned"] == 13


@pytest.mark.anyio
async def test_timeout_none_answer_accepted():
    request = UpdateRatingRequest(
        userId="test_user",
        currentRatings=SkillRatings(),
        responses=[
            ResponseItem(
                questionId="q1",
                skill="quantitative",
                questionDifficulty=1000.0,
                answer=None,
                correct=False,
                timeMs=30000,
            ),
            ResponseItem(
                questionId="q2",
                skill="quantitative",
                questionDifficulty=1000.0,
                answer="SKIPPED",
                correct=False,
                timeMs=2000,
            ),
        ],
    )
    res = await update_rating(request)
    assert res["xpEarned"] == 0
    assert res["newRatings"]["quantitative"] < 1000
