"""
GATE Aptitude Trainer — Adaptive Engine

FastAPI service that handles ELO-based adaptive difficulty calculations.
Receives performance data from the Node.js API and returns optimal
question selections and updated ratings.
"""

from fastapi import FastAPI
from pydantic import BaseModel, Field
from typing import Optional
from contextlib import asynccontextmanager
from app.db import connect_to_mongo, close_mongo_connection
from app.question_selector import select_questions
from app.elo import update_ratings


# --- Pydantic Models ---

class SkillRatings(BaseModel):
    """Per-skill ELO ratings for a user."""
    verbal: float = Field(default=1000, description="Verbal reasoning ELO")
    quantitative: float = Field(default=1000, description="Quantitative aptitude ELO")
    logical: float = Field(default=1000, description="Logical reasoning ELO")
    spatial: float = Field(default=1000, description="Spatial reasoning ELO")


class NextQuestionRequest(BaseModel):
    """Request to calculate next question set for a user."""
    userId: str
    skillRatings: SkillRatings
    questionCount: int = Field(default=10, ge=1, le=30)
    skillFilter: Optional[str] = None
    skill_filter: Optional[str] = None
    conceptId: Optional[str] = None
    concept_id: Optional[str] = None
    topic: Optional[str] = None
    exclude_question_ids: Optional[list[str]] = Field(default_factory=list)
    seenQuestionIds: Optional[list[str]] = None


class ResponseItem(BaseModel):
    """Single question response from a quiz session."""
    questionId: str
    skill: str
    questionDifficulty: float = Field(default=1000.0)
    answer: Optional[str | int | float] = None
    correct: bool
    timeMs: int = Field(ge=0)
    parTimeSeconds: Optional[float] = Field(default=None, ge=1.0, le=300.0)


class UpdateRatingRequest(BaseModel):
    """Request to update user ratings after a quiz session."""
    userId: str
    currentRatings: SkillRatings
    responses: list[ResponseItem]
    sessionsCompleted: int = Field(default=0)
    kFactorOverride: Optional[float] = Field(
        default=None,
        description="Override the dynamic K-factor. Set to 16 for Learn mode sessions.",
        ge=1.0,
        le=64.0,
    )


# --- FastAPI App ---

@asynccontextmanager
async def lifespan(app: FastAPI):
    await connect_to_mongo()
    yield
    await close_mongo_connection()

app = FastAPI(
    title="GATE Aptitude Engine",
    description="Adaptive difficulty engine for GATE Aptitude Trainer",
    version="0.1.0",
    lifespan=lifespan,
)


@app.get("/health")
async def health_check():
    """Health check endpoint for Docker Compose."""
    return {"status": "ok", "service": "engine"}


@app.post("/calculate-next")
async def calculate_next(request: NextQuestionRequest):
    """
    Calculate the next set of questions for a user based on their skill ratings.
    Uses ELO-based selection from MongoDB.
    """
    ratings_dict = request.skillRatings.model_dump()
    skill_filter = (request.skillFilter or request.skill_filter or "").strip().lower() or None
    concept_id = (request.conceptId or request.concept_id or "").strip() or None
    topic = (request.topic or "").strip() or None
    exclude_ids = request.exclude_question_ids or request.seenQuestionIds or []

    question_ids = await select_questions(
        ratings_dict,
        request.questionCount,
        skill_filter=skill_filter,
        concept_id=concept_id,
        topic=topic,
        exclude_ids=exclude_ids,
    )
    
    return {
        "questionIds": question_ids,
        "message": "Questions selected successfully",
        "requestedCount": request.questionCount,
        "returnedCount": len(question_ids)
    }


@app.post("/update-rating")
async def update_rating(request: UpdateRatingRequest):
    """
    Update user ratings after completing a quiz session.
    """
    current_ratings_dict = request.currentRatings.model_dump()
    responses_list = [resp.model_dump() for resp in request.responses]
    
    new_ratings = update_ratings(
        current_ratings=current_ratings_dict,
        responses=responses_list,
        sessions_completed=request.sessionsCompleted,
        k_factor_override=request.kFactorOverride,
    )
    
    # Calculate XP with speed bonus aligned to each question's issued parTimeSeconds.
    DEFAULT_PAR_TIME_MS = 30000.0
    xp_earned = 0
    for resp in responses_list:
        if resp.get('correct'):
            par_sec = resp.get('parTimeSeconds')
            par_time_ms = float(par_sec) * 1000.0 if par_sec and par_sec > 0 else DEFAULT_PAR_TIME_MS
            time_ms = resp.get('timeMs', par_time_ms)
            multiplier = 1.0
            if time_ms < par_time_ms:
                multiplier += max(0.0, (par_time_ms - time_ms) / par_time_ms) * 0.5
            xp_earned += int(10 * multiplier + 0.5)
    
    return {
        "newRatings": new_ratings,
        "xpEarned": xp_earned,
        "message": "Ratings updated successfully",
    }
