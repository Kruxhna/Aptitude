import random
from typing import List, Dict
from app.db import get_database

async def select_questions(skill_ratings: Dict[str, float], question_count: int) -> List[str]:
    """
    Select questions across all skills based on ELO ratings.
    Uses adaptive widening if pool is too small.
    """
    db = get_database()
    questions_col = db.questions
    
    selected_ids = []
    
    skills = ["verbal", "quantitative", "logical", "spatial"]
    
    # Calculate how many questions per skill we want
    base_count = question_count // len(skills)
    remainder = question_count % len(skills)
    
    skill_counts = {skill: base_count for skill in skills}
    # distribute remainder randomly
    for skill in random.sample(skills, remainder):
        skill_counts[skill] += 1
        
    for skill in skills:
        target_count = skill_counts[skill]
        if target_count == 0:
            continue
            
        rating = skill_ratings.get(skill, 1000.0)
        
        # Single query at max_band = 300 to eliminate redundant DB round-trips; filter bands in memory
        cursor = questions_col.find({
            "skill": skill,
            "active": True,
            "difficulty": {"$gte": rating - 300, "$lte": rating + 300}
        }, {"_id": 1, "difficulty": 1})
        docs = await cursor.to_list(length=None)
        
        # In-memory adaptive widening from band 100 up to 300 in steps of 50
        candidates = []
        for band in (100, 150, 200, 250, 300):
            lower = rating - band
            upper = rating + band
            band_candidates = [
                str(doc["_id"]) for doc in docs
                if lower <= doc.get("difficulty", 1000) <= upper and str(doc["_id"]) not in selected_ids
            ]
            if len(band_candidates) >= target_count or band == 300:
                candidates = band_candidates
                break
            
        # Sample randomly from candidates (up to target_count)
        if len(candidates) > target_count:
            chosen = random.sample(candidates, target_count)
        else:
            chosen = candidates
            
        selected_ids.extend(chosen)
        
    random.shuffle(selected_ids)
    return selected_ids
