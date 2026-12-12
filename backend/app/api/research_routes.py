"""Research and project-storage endpoints (SSD v1.1 section 9).

Research runs synchronously and returns the finished job record; the browser
keeps job history, sources, evidence and review state.
"""

from __future__ import annotations

import json
from typing import Any

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field, field_validator

from app.repositories.projects import ProjectRepository
from app.schemas.decision import DecisionInput
from app.schemas.research import ResearchRequest, ResearchResponse
from app.services.research.service import ResearchService

router = APIRouter()

MAX_DOCUMENT_BYTES = 2_000_000


@router.get("/research/status", tags=["research"])
def research_status(request: Request) -> dict:
    svc: ResearchService = request.app.state.research
    return {
        "enabled": svc.enabled,
        "provider": svc.search.name if svc.search else None,
        "model": svc.search.model if svc.search else None,
        "score_drafts_enabled": svc.score_drafts_enabled,
        "max_requests_per_hour": request.app.state.settings.research_max_requests_per_hour,
        "cache_ttl_hours": request.app.state.settings.research_cache_ttl_hours,
    }


@router.post("/research", response_model=ResearchResponse, tags=["research"])
async def run_research(body: ResearchRequest, request: Request) -> ResearchResponse:
    """Search public sources for one alternative and the selected criteria.

    Provider failures return job.status FAILED / RATE_LIMITED with ERROR
    results; a search that finds nothing returns NOT_FOUND. The two are never
    conflated.
    """
    return await request.app.state.research.research(body)


# ---------- project storage (Docker local mode only) ----------


class ProjectDocument(BaseModel):
    document: dict[str, Any]

    @field_validator("document")
    @classmethod
    def _check(cls, doc: dict[str, Any]) -> dict[str, Any]:
        if len(json.dumps(doc, ensure_ascii=False).encode()) > MAX_DOCUMENT_BYTES:
            raise ValueError("project document too large")
        # Validate the decision-relevant part; extra fields (evidence, chat...) are kept as-is.
        DecisionInput.model_validate({k: doc.get(k) for k in ("title", "problem_statement", "criteria", "alternatives", "evaluations") if k in doc})
        return doc


class ProjectCreate(ProjectDocument):
    id: str | None = Field(default=None, max_length=64, pattern=r"^[A-Za-z0-9_-]+$")


def _repo(request: Request) -> ProjectRepository:
    repo = request.app.state.projects
    if repo is None:
        raise HTTPException(
            status_code=503,
            detail={"code": "PERSISTENCE_DISABLED", "message": "此伺服器未啟用專案儲存（公開示範版的資料存在瀏覽器）。"},
        )
    return repo


@router.get("/storage/status", tags=["projects"])
def storage_status(request: Request) -> dict:
    return {"server_storage": request.app.state.projects is not None}


@router.get("/projects", tags=["projects"])
def list_projects(request: Request) -> list[dict]:
    return _repo(request).list()


@router.post("/projects", status_code=201, tags=["projects"])
def create_project(body: ProjectCreate, request: Request) -> dict:
    repo = _repo(request)
    if body.id and repo.get(body.id) is not None:
        raise HTTPException(status_code=409, detail={"code": "EXISTS", "message": "專案已存在，請改用 PUT 更新。"})
    return repo.create(body.document, body.id)


@router.get("/projects/{project_id}", tags=["projects"])
def get_project(project_id: str, request: Request) -> dict:
    found = _repo(request).get(project_id)
    if found is None:
        raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "找不到專案。"})
    return found


@router.put("/projects/{project_id}", tags=["projects"])
def update_project(project_id: str, body: ProjectDocument, request: Request) -> dict:
    updated = _repo(request).update(project_id, body.document)
    if updated is None:
        raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "找不到專案。"})
    return updated


@router.delete("/projects/{project_id}", status_code=204, tags=["projects"])
def delete_project(project_id: str, request: Request) -> None:
    if not _repo(request).delete(project_id):
        raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "找不到專案。"})
