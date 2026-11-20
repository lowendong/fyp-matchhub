from datetime import datetime, timezone
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import and_, or_
from sqlalchemy.orm import Session

from app.db import get_db
from app.models.academic_submission import ACADEMIC_SUBMISSION_TYPES as SUBMISSION_TYPES
from app.models.academic_submission import AcademicProjectEvaluation, AcademicProjectSubmission
from app.models.lecturer_profile import LecturerProfile
from app.models.panel_assignment import PanelAssignment, StudentProjectAllocation
from app.models.student_profile import StudentProfile
from app.models.user import User
from app.routers.auth import get_current_user
from app.schemas.academic_submission import AcademicEvaluationUpsert, AcademicSubmissionUpsert
from app.services.panel_allocation_engine import role_value
from app.services.deadline_policy import activity_state, aware, enforce_activity


router = APIRouter(prefix="/academic-project", tags=["Academic Project Submissions"])
ProjectPhase = Annotated[int, Query(ge=1, le=2)]
RATING_OPTIONS = ("Satisfactory", "Unsatisfactory", "Not Applicable")
OVERALL_RESULTS = RATING_OPTIONS
MONITORING_RUBRIC = [
    {"code": "objectives", "label": "Objectives", "category": "Technical Dimensions"},
    {"code": "problem_statement", "label": "Problem Statement", "category": "Technical Dimensions"},
    {"code": "literature_review", "label": "Literature Review", "category": "Technical Dimensions"},
    {"code": "methodology", "label": "Methodology / technique / approach", "category": "Technical Dimensions"},
    {"code": "requirements", "label": "Requirements (Project / Module)", "category": "Technical Dimensions"},
    {"code": "analysis_design", "label": "Analysis and Design", "category": "Technical Dimensions"},
    {"code": "technical_implementation", "label": "Technical Implementation (Mastery of Tools)", "category": "Technical Dimensions"},
    {"code": "stakeholder_collaboration", "label": "Stakeholders Collaboration Initiative", "category": "Technical Dimensions"},
    {"code": "presentation_skills", "label": "Presentation Skills", "category": "Soft Skills Dimensions"},
]
LEGACY_VIVA_RUBRIC = [
    {"code": "project_content", "label": "Project Content and Completeness", "category": "Project Evaluation"},
    {"code": "technical_knowledge", "label": "Technical Knowledge", "category": "Project Evaluation"},
    {"code": "implementation", "label": "Implementation Quality", "category": "Project Evaluation"},
    {"code": "demonstration", "label": "System Demonstration", "category": "Presentation and Defence"},
    {"code": "presentation_skills", "label": "Presentation Skills", "category": "Presentation and Defence"},
    {"code": "response_to_questions", "label": "Response to Questions", "category": "Presentation and Defence"},
]
RUBRICS = {"monitoring": MONITORING_RUBRIC, "viva": MONITORING_RUBRIC}


def rubric_for_evaluation(submission_type: str, evaluation: AcademicProjectEvaluation | None):
    if submission_type == "viva" and evaluation and evaluation.status == "published":
        saved_codes = set(evaluation.criteria or {})
        current_codes = {criterion["code"] for criterion in MONITORING_RUBRIC}
        if saved_codes - current_codes:
            return LEGACY_VIVA_RUBRIC
    return RUBRICS.get(submission_type, [])


def require_role(user: User, expected_role: str):
    if role_value(user) != expected_role:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Only {expected_role} accounts can access this resource.",
        )


def get_student_allocation(db: Session, student_user_id: int) -> StudentProjectAllocation:
    project = (
        db.query(StudentProjectAllocation)
        .filter(
            StudentProjectAllocation.student_user_id == student_user_id,
            StudentProjectAllocation.is_active.is_(True),
        )
        .first()
    )
    if not project:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="No project has been confirmed yet.",
        )
    return project


def submission_dict(submission: AcademicProjectSubmission | None):
    if submission is None:
        return None
    return {
        "id": submission.id,
        "project_phase": submission.project_phase,
        "submission_type": submission.submission_type,
        "link_url": submission.link_url,
        "created_at": aware(submission.created_at),
        "updated_at": aware(submission.updated_at),
    }


def evaluator_name(db: Session, evaluator_user_id: int) -> str:
    user = db.query(User).filter(User.id == evaluator_user_id).first()
    profile = (
        db.query(LecturerProfile)
        .filter(LecturerProfile.user_id == evaluator_user_id)
        .first()
    )
    if profile and profile.full_name:
        return profile.full_name
    return f"{user.first_name} {user.last_name}".strip() if user else "Unknown lecturer"


def evaluation_dict(db: Session, evaluation: AcademicProjectEvaluation | None):
    if evaluation is None:
        return None
    submission = db.query(AcademicProjectSubmission).filter(
        AcademicProjectSubmission.id == evaluation.submission_id
    ).first()
    rubric = rubric_for_evaluation(submission.submission_type, evaluation) if submission else []
    ratings = evaluation.criteria or {}
    return {
        "id": evaluation.id,
        "submission_id": evaluation.submission_id,
        "evaluator_user_id": evaluation.evaluator_user_id,
        "evaluator_name": evaluator_name(db, evaluation.evaluator_user_id),
        "panel_slot": evaluation.panel_slot,
        "overall_result": evaluation.overall_result,
        "feedback": evaluation.feedback,
        "criteria": [
            {**criterion, "rating": ratings.get(criterion["code"])}
            for criterion in rubric
        ],
        "status": evaluation.status,
        "published_at": evaluation.published_at,
        "updated_at": evaluation.updated_at,
    }


def student_submission_state(db: Session, project: StudentProjectAllocation, project_phase: int = 1):
    submissions = (
        db.query(AcademicProjectSubmission)
        .filter_by(project_allocation_id=project.id, project_phase=project_phase)
        .all()
    )
    by_type = {submission.submission_type: submission for submission in submissions}
    supervisor = db.query(User).filter(User.id == project.supervisor_user_id).first()
    panel_assignment = (
        db.query(PanelAssignment)
        .filter(
            PanelAssignment.project_allocation_id == project.id,
            PanelAssignment.status == "published",
        )
        .first()
    )
    results = {"monitoring": {"panel_1": None, "panel_2": None}, "viva": {"panel_1": None, "panel_2": None}}
    if panel_assignment:
        for submission_type in ("monitoring", "viva"):
            submission = by_type.get(submission_type)
            if not submission:
                continue
            for panel_slot, lecturer_id in (
                (1, panel_assignment.panel_one_user_id),
                (2, panel_assignment.panel_two_user_id),
            ):
                evaluation = (
                    db.query(AcademicProjectEvaluation)
                    .filter(
                        AcademicProjectEvaluation.submission_id == submission.id,
                        AcademicProjectEvaluation.evaluator_user_id == lecturer_id,
                        AcademicProjectEvaluation.status == "published",
                    )
                    .first()
                )
                results[submission_type][f"panel_{panel_slot}"] = evaluation_dict(db, evaluation)

    return {
        "project": {
            "id": project.id,
            "project_title": project.project_title,
            "project_area": project.project_area,
            "supervisor_user_id": project.supervisor_user_id,
            "supervisor_name": (
                f"{supervisor.first_name} {supervisor.last_name}".strip()
                if supervisor
                else None
            ),
        },
        "submissions": {
            submission_type: submission_dict(by_type.get(submission_type))
            for submission_type in SUBMISSION_TYPES
        },
        "results": results,
        "policies": {
            kind: activity_state(db, kind, project.student_user_id, project_phase=project_phase)
            for kind in SUBMISSION_TYPES
        },
    }


@router.get("/student/submissions")
def get_student_submissions(
    project_phase: ProjectPhase = 1,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    require_role(current_user, "student")
    project = get_student_allocation(db, current_user.id)
    return student_submission_state(db, project, project_phase)


@router.put("/student/submissions/{submission_type}")
def upsert_student_submission(
    submission_type: str,
    payload: AcademicSubmissionUpsert,
    project_phase: ProjectPhase = 1,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    require_role(current_user, "student")
    if submission_type not in SUBMISSION_TYPES:
        raise HTTPException(status_code=404, detail="Submission type not found.")
    enforce_activity(db, submission_type, current_user.id, project_phase=project_phase)

    project = get_student_allocation(db, current_user.id)
    submission = (
        db.query(AcademicProjectSubmission)
        .filter_by(project_allocation_id=project.id, project_phase=project_phase, submission_type=submission_type)
        .first()
    )
    if submission is None:
        submission = AcademicProjectSubmission(
            project_allocation_id=project.id,
            project_phase=project_phase,
            submission_type=submission_type,
            link_url=payload.link_url,
            submitted_by_user_id=current_user.id,
        )
        db.add(submission)
    else:
        submission.link_url = payload.link_url
        submission.submitted_by_user_id = current_user.id

    db.commit()
    db.refresh(submission)
    return student_submission_state(db, project, project_phase)


def authorized_panel_submission(
    db: Session,
    submission_id: int,
    lecturer_user_id: int,
):
    submission = db.query(AcademicProjectSubmission).filter(
        AcademicProjectSubmission.id == submission_id
    ).first()
    if not submission:
        raise HTTPException(status_code=404, detail="Submission not found.")
    if submission.submission_type not in RUBRICS:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Final reports are reviewed by the supervisor and do not use panel evaluations.",
        )
    project = db.query(StudentProjectAllocation).filter(
        StudentProjectAllocation.id == submission.project_allocation_id,
        StudentProjectAllocation.is_active.is_(True),
    ).first()
    assignment = db.query(PanelAssignment).filter(
        PanelAssignment.project_allocation_id == submission.project_allocation_id,
        PanelAssignment.status == "published",
    ).first()
    if not project or not assignment or project.supervisor_user_id == lecturer_user_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only a published panel member for this project can evaluate the submission.",
        )
    if assignment.panel_one_user_id == lecturer_user_id:
        return submission, 1
    if assignment.panel_two_user_id == lecturer_user_id:
        return submission, 2
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Only a published panel member for this project can evaluate the submission.",
    )


def normalized_evaluation_payload(
    payload: AcademicEvaluationUpsert,
    submission_type: str,
    require_complete: bool,
):
    rubric = RUBRICS[submission_type]
    valid_codes = {item["code"] for item in rubric}
    unknown_codes = set(payload.criteria) - valid_codes
    if unknown_codes:
        raise HTTPException(status_code=400, detail="The evaluation contains an unknown criterion.")
    criteria = {}
    for code, rating in payload.criteria.items():
        normalized_rating = str(rating or "").strip()
        if normalized_rating and normalized_rating not in RATING_OPTIONS:
            raise HTTPException(status_code=400, detail=f"Invalid rating for {code}.")
        if normalized_rating:
            criteria[code] = normalized_rating
    if payload.overall_result and payload.overall_result not in OVERALL_RESULTS:
        raise HTTPException(status_code=400, detail="Invalid overall result.")
    if require_complete:
        missing = valid_codes - set(criteria)
        if not payload.overall_result or missing:
            raise HTTPException(
                status_code=409,
                detail="Complete every rubric rating and select an overall result before publishing.",
            )
    return criteria


def save_evaluation_record(
    db: Session,
    submission_id: int,
    payload: AcademicEvaluationUpsert,
    lecturer: User,
    publish: bool,
):
    submission, panel_slot = authorized_panel_submission(db, submission_id, lecturer.id)
    criteria = normalized_evaluation_payload(payload, submission.submission_type, publish)
    evaluation = db.query(AcademicProjectEvaluation).filter(
        AcademicProjectEvaluation.submission_id == submission.id,
        AcademicProjectEvaluation.evaluator_user_id == lecturer.id,
    ).first()
    if evaluation and evaluation.status == "published":
        raise HTTPException(status_code=409, detail="This result has already been published.")
    if not evaluation:
        evaluation = AcademicProjectEvaluation(
            submission_id=submission.id,
            evaluator_user_id=lecturer.id,
            panel_slot=panel_slot,
            criteria={},
        )
        db.add(evaluation)
    evaluation.panel_slot = panel_slot
    evaluation.overall_result = payload.overall_result
    evaluation.feedback = payload.feedback
    evaluation.criteria = criteria
    evaluation.status = "published" if publish else "draft"
    evaluation.published_at = datetime.now(timezone.utc) if publish else None
    db.commit()
    db.refresh(evaluation)
    return {"evaluation": evaluation_dict(db, evaluation)}


@router.get("/lecturer/submissions")
def get_lecturer_submissions(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    require_role(current_user, "lecturer")

    rows = (
        db.query(
            AcademicProjectSubmission,
            StudentProjectAllocation,
            PanelAssignment,
            User,
            StudentProfile,
        )
        .join(
            StudentProjectAllocation,
            StudentProjectAllocation.id == AcademicProjectSubmission.project_allocation_id,
        )
        .join(User, User.id == StudentProjectAllocation.student_user_id)
        .outerjoin(StudentProfile, StudentProfile.user_id == User.id)
        .outerjoin(
            PanelAssignment,
            PanelAssignment.project_allocation_id == StudentProjectAllocation.id,
        )
        .filter(StudentProjectAllocation.is_active.is_(True))
        .filter(
            or_(
                StudentProjectAllocation.supervisor_user_id == current_user.id,
                and_(
                    AcademicProjectSubmission.submission_type.in_(tuple(RUBRICS)),
                    PanelAssignment.status == "published",
                    or_(
                        PanelAssignment.panel_one_user_id == current_user.id,
                        PanelAssignment.panel_two_user_id == current_user.id,
                    ),
                ),
            )
        )
        .order_by(AcademicProjectSubmission.updated_at.desc())
        .all()
    )

    submissions = []
    for submission, project, assignment, student, profile in rows:
        is_supervisor = project.supervisor_user_id == current_user.id
        if is_supervisor:
            relationship = "Supervisor"
        elif assignment.panel_one_user_id == current_user.id:
            relationship = "Panel 1"
        else:
            relationship = "Panel 2"

        can_evaluate = not is_supervisor and submission.submission_type in RUBRICS
        evaluation = None
        if can_evaluate:
            evaluation = db.query(AcademicProjectEvaluation).filter(
                AcademicProjectEvaluation.submission_id == submission.id,
                AcademicProjectEvaluation.evaluator_user_id == current_user.id,
            ).first()

        submissions.append(
            {
                **submission_dict(submission),
                "project_allocation_id": project.id,
                "student_user_id": student.id,
                "student_name": (
                    profile.full_name
                    if profile and profile.full_name
                    else f"{student.first_name} {student.last_name}".strip()
                ),
                "matric_number": profile.matric_number if profile else None,
                "project_title": project.project_title,
                "project_area": project.project_area,
                "relationship": relationship,
                "can_evaluate": can_evaluate,
                "rubric": rubric_for_evaluation(submission.submission_type, evaluation) if can_evaluate else [],
                "rating_options": RATING_OPTIONS,
                "overall_result_options": OVERALL_RESULTS,
                "evaluation": evaluation_dict(db, evaluation),
            }
        )

    return {"submissions": submissions}


@router.put("/lecturer/submissions/{submission_id}/evaluation")
def save_lecturer_evaluation_draft(
    submission_id: int,
    payload: AcademicEvaluationUpsert,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    require_role(current_user, "lecturer")
    return save_evaluation_record(db, submission_id, payload, current_user, publish=False)


@router.post("/lecturer/submissions/{submission_id}/evaluation/publish")
def publish_lecturer_evaluation(
    submission_id: int,
    payload: AcademicEvaluationUpsert,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    require_role(current_user, "lecturer")
    return save_evaluation_record(db, submission_id, payload, current_user, publish=True)
