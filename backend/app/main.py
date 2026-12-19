import asyncio
import logging
from contextlib import asynccontextmanager, suppress

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware


from app.core.config import get_settings
from app.db import Base, SessionLocal, engine

# Import models so SQLAlchemy can create tables
from app.models.user import User
from app.models.student_profile import StudentProfile, StudentDocument
from app.models.template_file import TemplateFile
from app.models.announcement import Announcement
from app.models.deadline_event import DeadlineEvent
from app.models.message import ChatMessage, Conversation, ConversationParticipant, MessageAttachment
from app.models.panel_assignment import (
    PanelAllocationRun,
    PanelAssignment,
    PanelAssignmentRevision,
    PanelConflict,
    PanelLecturerSetting,
    StudentProjectAllocation,
)
from app.models.academic_submission import AcademicProjectEvaluation, AcademicProjectSubmission
from app.models.collaborator_tracking import ProjectCollaboratorAssignment

from app.routers.auth import router as auth_router
from app.routers.student_profile import router as student_profile_router

from app.seed import seed_default_deadlines, seed_demo_users
from app.routers.fyp_titles import router as fyp_titles_router

from app.models.lecturer_profile import LecturerProfile
from app.routers.lecturer_profile import router as lecturer_profile_router
from app.routers.coordinator_profile import router as coordinator_profile_router
from app.routers.collaborator_profile import router as collaborator_profile_router

from app.routers.suitability import router as suitability_router
from app.routers.application import router as application_router

from app.routers.allocation import router as allocation_router
from app.routers.template_files import router as template_files_router
from app.routers.announcements import router as announcements_router
from app.routers.deadlines import router as deadlines_router
from app.routers.messages import router as messages_router
from app.routers.panels import router as panels_router
from app.routers.academic_submissions import router as academic_submissions_router
from app.routers.collaborator_progress import router as collaborator_progress_router
from app.routers.collaborator_requests import router as collaborator_requests_router
from app.services.collaborator_tracking import sync_collaborator_assignments
from app.models.topic_review import TopicReviewGuard
from app.routers.topic_review import router as topic_review_router
from app.services.topic_review_schema import ensure_topic_status_schema
from app.services.student_profile_schema import ensure_student_experience_schema, ensure_user_profile_picture_schema
from app.services.suitability_engine import warm_local_suitability_model
from app.services.application_schema import ensure_ranking_review_schema
from app.services.academic_submission_schema import ensure_academic_submission_phase_schema
from app.services.project_allocation_schema import ensure_project_allocation_history_schema
from app.services.deadline_schema import ensure_deadline_policy_schema
from app.services.deadline_policy import finalize_expired_applications
from app.services.auth_limits import delete_expired_auth_limits
from app.routers.chatbot import router as chatbot_router

settings = get_settings()
settings.validate_deployment()

Base.metadata.create_all(bind=engine)
ensure_deadline_policy_schema(engine)
ensure_ranking_review_schema(engine)
ensure_project_allocation_history_schema(engine)
ensure_academic_submission_phase_schema(engine)
ensure_student_experience_schema(engine)
ensure_user_profile_picture_schema(engine)
ensure_topic_status_schema(engine)

with SessionLocal() as db:
    if db.get(TopicReviewGuard, 1) is None:
        db.add(TopicReviewGuard(id=1, revision=0))
    if settings.environment == "development":
        seed_demo_users(db)
    seed_default_deadlines(db)
    sync_collaborator_assignments(db)
    db.commit()

def sweep_application_deadlines():
    with SessionLocal() as db:
        finalize_expired_applications(db)
        db.commit()
        delete_expired_auth_limits(db)
        db.commit()


@asynccontextmanager
async def lifespan(_app):
    # Reads also finalize synchronously, so results are current even between
    # sweeps. The background task handles deadlines when nobody visits the UI.
    async def sweep_periodically():
        while True:
            await asyncio.sleep(30)
            try:
                await asyncio.to_thread(sweep_application_deadlines)
            except Exception:
                logging.getLogger(__name__).exception("Application decision deadline sweep failed")

    await asyncio.to_thread(sweep_application_deadlines)
    tasks = []
    if not settings.small_host_mode:
        tasks.extend([
            asyncio.create_task(sweep_periodically()),
            asyncio.create_task(asyncio.to_thread(warm_local_suitability_model)),
        ])
    try:
        yield
    finally:
        for task in tasks:
            task.cancel()
        for task in tasks:
            with suppress(asyncio.CancelledError):
                await task


app = FastAPI(title=settings.app_name, lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[settings.frontend_origin] if settings.environment == "production" else [
        settings.frontend_origin, "http://localhost:5173", "http://127.0.0.1:5173",
    ],
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth_router, prefix="/api")
app.include_router(student_profile_router, prefix="/api")
app.include_router(fyp_titles_router, prefix="/api")
app.include_router(lecturer_profile_router, prefix="/api")
app.include_router(coordinator_profile_router, prefix="/api")
app.include_router(collaborator_profile_router, prefix="/api")
app.include_router(suitability_router, prefix="/api")
app.include_router(application_router, prefix="/api")
app.include_router(allocation_router, prefix="/api")
app.include_router(template_files_router, prefix="/api")
app.include_router(announcements_router, prefix="/api")
app.include_router(deadlines_router, prefix="/api")
app.include_router(messages_router, prefix="/api")
app.include_router(panels_router, prefix="/api")
app.include_router(academic_submissions_router, prefix="/api")
app.include_router(collaborator_progress_router, prefix="/api")
app.include_router(collaborator_requests_router, prefix="/api")
app.include_router(topic_review_router, prefix="/api")
app.include_router(chatbot_router, prefix="/api")

@app.get("/")
def root():
    return {"message": "FYP Allocation Backend is running"}


@app.get("/health")
def health_check():
    return {"status": "ok"}
