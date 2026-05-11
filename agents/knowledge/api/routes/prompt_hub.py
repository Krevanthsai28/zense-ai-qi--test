"""
QI PromptHub API Routes

Endpoints for prompt ratings, usage tracking, and community prompts.
"""

import uuid
import logging
from datetime import datetime
from typing import Optional, List

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select, func, delete
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.dialects.postgresql import insert as pg_insert

from db.database import get_db
from db.models import PromptRating, PromptUsageLog, CommunityPrompt

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/prompt-hub", tags=["PromptHub"])


# ── Pydantic Schemas ─────────────────────────────────────────────────

class RatePromptRequest(BaseModel):
    prompt_id: str
    rating: int = Field(ge=1, le=5)
    user_id: str = "anonymous"
    comment: Optional[str] = None


class RatingResponse(BaseModel):
    prompt_id: str
    avg_rating: float
    total_ratings: int
    user_rating: Optional[int] = None


class LogUsageRequest(BaseModel):
    prompt_id: str
    action: str  # copy, download_md, download_txt, download_json, playground
    user_id: str = "anonymous"
    variables: dict = {}


class PromptStatsResponse(BaseModel):
    prompt_id: str
    usage_count: int
    avg_rating: float
    total_ratings: int


class CommunityPromptCreate(BaseModel):
    title: str
    description: str
    category: str
    tags: List[str] = []
    variables: List[dict] = []
    template: str
    difficulty: str = "intermediate"
    model_hint: Optional[str] = None
    author_id: str = "anonymous"
    author_name: str = "Anonymous"


class CommunityPromptResponse(BaseModel):
    id: str
    title: str
    description: str
    category: str
    tags: List[str]
    variables: List[dict]
    template: str
    difficulty: str
    model_hint: Optional[str]
    author_id: str
    author_name: str
    status: str
    avg_rating: float
    usage_count: int
    created_at: str


# ── Rating Endpoints ─────────────────────────────────────────────────

@router.post("/rate", response_model=RatingResponse)
async def rate_prompt(req: RatePromptRequest, db: AsyncSession = Depends(get_db)):
    """Rate a prompt (upsert: one rating per user per prompt)."""
    stmt = pg_insert(PromptRating).values(
        id=uuid.uuid4(),
        prompt_id=req.prompt_id,
        user_id=req.user_id,
        rating=req.rating,
        comment=req.comment,
        created_at=datetime.utcnow(),
    ).on_conflict_do_update(
        index_elements=["prompt_id", "user_id"],
        set_={"rating": req.rating, "comment": req.comment},
    )
    await db.execute(stmt)
    await db.commit()

    # Return aggregate
    result = await db.execute(
        select(
            func.avg(PromptRating.rating).label("avg"),
            func.count(PromptRating.id).label("cnt"),
        ).where(PromptRating.prompt_id == req.prompt_id)
    )
    row = result.one()
    return RatingResponse(
        prompt_id=req.prompt_id,
        avg_rating=round(float(row.avg or 0), 1),
        total_ratings=int(row.cnt),
        user_rating=req.rating,
    )


@router.get("/ratings", response_model=List[RatingResponse])
async def get_all_ratings(user_id: str = "anonymous", db: AsyncSession = Depends(get_db)):
    """Get aggregate ratings for all rated prompts."""
    # Aggregate ratings
    agg = await db.execute(
        select(
            PromptRating.prompt_id,
            func.avg(PromptRating.rating).label("avg"),
            func.count(PromptRating.id).label("cnt"),
        ).group_by(PromptRating.prompt_id)
    )
    rows = agg.all()

    # Get user's own ratings
    user_ratings_q = await db.execute(
        select(PromptRating.prompt_id, PromptRating.rating)
        .where(PromptRating.user_id == user_id)
    )
    user_map = {r.prompt_id: r.rating for r in user_ratings_q.all()}

    return [
        RatingResponse(
            prompt_id=r.prompt_id,
            avg_rating=round(float(r.avg or 0), 1),
            total_ratings=int(r.cnt),
            user_rating=user_map.get(r.prompt_id),
        )
        for r in rows
    ]


# ── Usage Tracking ───────────────────────────────────────────────────

@router.post("/usage")
async def log_usage(req: LogUsageRequest, db: AsyncSession = Depends(get_db)):
    """Log a prompt usage event."""
    log = PromptUsageLog(
        prompt_id=req.prompt_id,
        action=req.action,
        user_id=req.user_id,
        variables=req.variables,
    )
    db.add(log)
    await db.commit()
    return {"ok": True}


@router.get("/stats", response_model=List[PromptStatsResponse])
async def get_prompt_stats(db: AsyncSession = Depends(get_db)):
    """Get usage stats for all prompts."""
    # Usage counts
    usage_q = await db.execute(
        select(
            PromptUsageLog.prompt_id,
            func.count(PromptUsageLog.id).label("cnt"),
        ).group_by(PromptUsageLog.prompt_id)
    )
    usage_map = {r.prompt_id: int(r.cnt) for r in usage_q.all()}

    # Ratings
    rating_q = await db.execute(
        select(
            PromptRating.prompt_id,
            func.avg(PromptRating.rating).label("avg"),
            func.count(PromptRating.id).label("cnt"),
        ).group_by(PromptRating.prompt_id)
    )
    rating_map = {r.prompt_id: (round(float(r.avg or 0), 1), int(r.cnt)) for r in rating_q.all()}

    # Merge
    all_ids = set(usage_map.keys()) | set(rating_map.keys())
    return [
        PromptStatsResponse(
            prompt_id=pid,
            usage_count=usage_map.get(pid, 0),
            avg_rating=rating_map.get(pid, (0.0, 0))[0],
            total_ratings=rating_map.get(pid, (0.0, 0))[1],
        )
        for pid in all_ids
    ]


# ── Community Prompts ────────────────────────────────────────────────

@router.post("/community", response_model=CommunityPromptResponse)
async def create_community_prompt(req: CommunityPromptCreate, db: AsyncSession = Depends(get_db)):
    """Submit a community prompt (pending moderation)."""
    prompt = CommunityPrompt(
        title=req.title,
        description=req.description,
        category=req.category,
        tags=req.tags,
        variables=req.variables,
        template=req.template,
        difficulty=req.difficulty,
        model_hint=req.model_hint,
        author_id=req.author_id,
        author_name=req.author_name,
        status="approved",  # auto-approve for demo
    )
    db.add(prompt)
    await db.commit()
    await db.refresh(prompt)
    return _to_response(prompt)


@router.get("/community", response_model=List[CommunityPromptResponse])
async def list_community_prompts(
    status: str = "approved",
    category: Optional[str] = None,
    db: AsyncSession = Depends(get_db),
):
    """List community prompts (default: approved only)."""
    q = select(CommunityPrompt).where(CommunityPrompt.status == status)
    if category:
        q = q.where(CommunityPrompt.category == category)
    q = q.order_by(CommunityPrompt.created_at.desc())
    result = await db.execute(q)
    return [_to_response(p) for p in result.scalars().all()]


@router.delete("/community/{prompt_id}")
async def delete_community_prompt(prompt_id: str, db: AsyncSession = Depends(get_db)):
    """Delete a community prompt."""
    await db.execute(
        delete(CommunityPrompt).where(CommunityPrompt.id == uuid.UUID(prompt_id))
    )
    await db.commit()
    return {"ok": True}


def _to_response(p: CommunityPrompt) -> CommunityPromptResponse:
    return CommunityPromptResponse(
        id=str(p.id),
        title=p.title,
        description=p.description,
        category=p.category,
        tags=p.tags or [],
        variables=p.variables or [],
        template=p.template,
        difficulty=p.difficulty,
        model_hint=p.model_hint,
        author_id=p.author_id,
        author_name=p.author_name,
        status=p.status,
        avg_rating=p.avg_rating or 0.0,
        usage_count=p.usage_count or 0,
        created_at=p.created_at.isoformat() if p.created_at else "",
    )
