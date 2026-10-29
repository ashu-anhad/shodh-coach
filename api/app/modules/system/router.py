from fastapi import APIRouter, Depends
from redis import Redis
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.errors import ErrorResponse
from app.core.redis import get_redis
from app.modules.system import service
from app.modules.system.schemas import HealthOut

router = APIRouter(tags=["system"])


@router.get("/health", response_model=HealthOut, responses={503: {"model": ErrorResponse}})
def health(db: Session = Depends(get_db), redis: Redis = Depends(get_redis)) -> HealthOut:
    service.check_health(db, redis)
    return HealthOut(status="ok")
