from datetime import datetime, timezone
from io import BytesIO
from pathlib import Path
from uuid import uuid4

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from PIL import Image, ImageOps, UnidentifiedImageError
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from app.db import get_db
from app.models.student_profile import StudentDocument, StudentProfile
from app.models.application import StudentFypRanking, StudentOwnProposal
from app.models.user import User
from app.routers.auth import get_current_user
from app.schemas.auth import UserOut
from app.schemas.student_profile import (
    DocumentExtractResponse,
    StudentDocumentOut,
    StudentProfileOut,
    StudentProfileUpdate,
)
from app.services.deadline_policy import require_open_activity
from app.services.document_ai import extract_student_profile, extract_text_from_file
from app.services.profile_completion import missing_submission_profile_fields
from app.services.upload_storage import discard_upload, store_upload, upload_response

router = APIRouter(prefix="/student", tags=["Student Profile"])

UPLOAD_DIR = Path("uploads/student_documents")
MAX_FILE_SIZE = 10 * 1024 * 1024
ALLOWED_EXTENSIONS = {".pdf", ".docx", ".txt", ".png", ".jpg", ".jpeg"}
BACKEND_DIR = Path(__file__).resolve().parents[2]
PROFILE_PICTURE_DIR = BACKEND_DIR / "uploads" / "profile_pictures"
MAX_PROFILE_PICTURE_SIZE = 5 * 1024 * 1024
ALLOWED_PROFILE_PICTURE_EXTENSIONS = {".png", ".jpg", ".jpeg", ".webp"}


def require_student(user: User):
    if user.role.value != "student":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only student accounts can access student profile.",
        )


def get_or_create_profile(db: Session, user: User) -> StudentProfile:
    profile = db.query(StudentProfile).filter(StudentProfile.user_id == user.id).first()

    if profile:
        profile.email = user.email
        return profile

    profile = StudentProfile(
        user_id=user.id,
        full_name=f"{user.first_name} {user.last_name}",
        email=user.email,
    )

    db.add(profile)
    db.flush()

    return profile


def has_submitted_application(db: Session, user_id: int) -> bool:
    return bool(
        db.query(StudentFypRanking.id).filter(StudentFypRanking.student_id == user_id).first()
        or db.query(StudentOwnProposal.id).filter(StudentOwnProposal.student_id == user_id).first()
    )


def split_full_name(full_name: str | None) -> tuple[str | None, str | None]:
    parts = [part for part in str(full_name or "").strip().split() if part]

    if not parts:
        return None, None

    first_name = parts[0][:80]
    last_name = " ".join(parts[1:])[:80] if len(parts) > 1 else ""

    return first_name, last_name


def sync_user_name_from_profile(user: User, profile: StudentProfile) -> None:
    first_name, last_name = split_full_name(profile.full_name)

    if first_name is None:
        return

    user.first_name = first_name
    user.last_name = last_name or ""


def merge_comma_text(existing_value: str | None, new_value: str | None) -> str | None:
    if not existing_value and not new_value:
        return None

    items = []

    for value in [existing_value, new_value]:
        if not value:
            continue

        parts = [part.strip() for part in value.replace("\n", ",").split(",")]

        for part in parts:
            if part and part.lower() not in [item.lower() for item in items]:
                items.append(part)

    return ", ".join(items) if items else None


def update_profile_from_extraction(profile: StudentProfile, extracted: dict):
    # Normal fields: update only when AI found a real value.
    # If AI returns empty/null, keep the old profile data.
    normal_fields = [
    "full_name",
    "matric_number",
    "cgpa",
]

    for field in normal_fields:
        value = extracted.get(field)

        if value is not None and value != "":
            setattr(profile, field, value)

    # Merge fields: old data + new data should be combined, not deleted.
    merge_fields = [
        "tools_proficiency",
        "technical_skills",
        "completed_courses",
    ]

    for field in merge_fields:
        old_value = getattr(profile, field)
        new_value = extracted.get(field)
        merged_value = merge_comma_text(old_value, new_value)

        if merged_value:
            setattr(profile, field, merged_value)

    # AI summary should be regenerated using all uploaded documents.
    if extracted.get("ai_summary"):
        profile.ai_summary = extracted["ai_summary"]

    if extracted.get("extracted_text_preview"):
        profile.extracted_text_preview = extracted["extracted_text_preview"]

def build_combined_document_text(documents: list[StudentDocument]) -> str:
    parts = []

    for document in documents:
        if not document.extracted_text:
            continue

        parts.append(
            f"""
===== DOCUMENT: {document.original_filename} =====
Document type: {document.document_type}

{document.extracted_text}
"""
        )

    return "\n\n".join(parts).strip()


def prepare_profile_picture(file_bytes: bytes) -> tuple[Image.Image, str, str]:
    try:
        with Image.open(BytesIO(file_bytes)) as source_image:
            source_image.seek(0)
            image = ImageOps.exif_transpose(source_image).copy()
    except (UnidentifiedImageError, OSError, ValueError, Image.DecompressionBombError) as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="The selected file is not a valid profile picture.",
        ) from exc

    image.thumbnail((1200, 1200), Image.Resampling.LANCZOS)
    has_transparency = image.mode in {"RGBA", "LA"} or (
        image.mode == "P" and "transparency" in image.info
    )

    if has_transparency:
        return image.convert("RGBA"), ".png", "PNG"
    return image.convert("RGB"), ".jpg", "JPEG"


def replace_profile_picture(file_bytes: bytes, db: Session, user: User, directory: Path) -> UserOut:
    image, extension, image_format = prepare_profile_picture(file_bytes)
    output = BytesIO()
    options = {"optimize": True, "quality": 88} if image_format == "JPEG" else {"optimize": True}
    image.save(output, format=image_format, **options)
    path = directory.resolve() / f"user_{user.id}" / f"{uuid4().hex}{extension}"
    reference = store_upload(path, "profile_pictures", output.getvalue(),
                             content_type="image/png" if extension == ".png" else "image/jpeg")
    previous = user.profile_picture_path
    user.profile_picture_path = reference
    user.profile_picture_updated_at = datetime.now(timezone.utc)
    try:
        db.commit()
    except Exception:
        db.rollback()
        discard_upload(reference, "profile_pictures", directory)
        raise
    discard_upload(previous, "profile_pictures", directory)
    db.refresh(user)
    return UserOut.model_validate(user)


def clear_profile_picture(db: Session, user: User, directory: Path) -> UserOut:
    previous = user.profile_picture_path
    user.profile_picture_path = None
    user.profile_picture_updated_at = datetime.now(timezone.utc)
    db.commit()
    discard_upload(previous, "profile_pictures", directory)
    db.refresh(user)
    return UserOut.model_validate(user)


@router.post("/me/profile-picture", response_model=UserOut)
async def upload_my_profile_picture(
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_student(current_user)

    original_filename = Path(file.filename or "").name
    extension = Path(original_filename).suffix.lower()
    if extension not in ALLOWED_PROFILE_PICTURE_EXTENSIONS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Please upload a PNG, JPG, JPEG, or WEBP image.",
        )

    file_bytes = await file.read(MAX_PROFILE_PICTURE_SIZE + 1)
    if not file_bytes:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Please choose an image.")
    if len(file_bytes) > MAX_PROFILE_PICTURE_SIZE:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Profile picture size cannot exceed 5 MB.",
        )

    return await run_in_threadpool(replace_profile_picture, file_bytes, db, current_user, PROFILE_PICTURE_DIR)


@router.delete("/me/profile-picture", response_model=UserOut)
def delete_my_profile_picture(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_student(current_user)

    return clear_profile_picture(db, current_user, PROFILE_PICTURE_DIR)


@router.get("/me/profile", response_model=StudentProfileOut)
def get_my_student_profile(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_student(current_user)

    profile = get_or_create_profile(db, current_user)

    db.commit()
    db.refresh(profile)

    return profile


@router.put("/me/profile", response_model=StudentProfileOut)
def update_my_student_profile(
    payload: StudentProfileUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_student(current_user)
    require_open_activity(db, "student_profile", current_user.id)

    profile = get_or_create_profile(db, current_user)

    update_data = payload.model_dump(exclude_unset=True)

    for field, value in update_data.items():
        setattr(profile, field, value)

    if has_submitted_application(db, current_user.id):
        missing = missing_submission_profile_fields(profile)
        if missing:
            db.rollback()
            raise HTTPException(
                status_code=400,
                detail="Keep your submitted application profile complete: " + ", ".join(missing) + ".",
            )

    sync_user_name_from_profile(current_user, profile)

    db.commit()
    db.refresh(profile)

    return profile


@router.get("/me/documents", response_model=list[StudentDocumentOut])
def list_my_documents(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_student(current_user)

    documents = (
        db.query(StudentDocument)
        .filter(StudentDocument.student_user_id == current_user.id)
        .order_by(StudentDocument.uploaded_at.desc())
        .all()
    )

    return documents


@router.post("/me/documents/extract", response_model=DocumentExtractResponse)
async def upload_document_and_extract_profile(
    document_type: str = Form("cv"),
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_student(current_user)
    require_open_activity(db, "student_profile", current_user.id)

    if not file.filename:
        raise HTTPException(status_code=400, detail="Please upload a file.")

    original_filename = Path(file.filename).name
    file_extension = Path(original_filename).suffix.lower()

    if file_extension not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail="Unsupported file format. Please upload PDF, DOCX, TXT, PNG, JPG, or JPEG only.",
        )

    file_bytes = await file.read(MAX_FILE_SIZE + 1)

    if len(file_bytes) > MAX_FILE_SIZE:
        raise HTTPException(
            status_code=400,
            detail="File size cannot exceed 10 MB.",
        )

    stored_filename = f"{uuid4().hex}_{original_filename.replace(' ', '_')}"
    file_path = UPLOAD_DIR / f"user_{current_user.id}" / stored_filename

    try:
        extracted_text = extract_text_from_file(original_filename, file_bytes)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    document = StudentDocument(
       student_user_id=current_user.id,
       document_type=document_type,
       original_filename=original_filename,
       stored_filename=stored_filename,
       file_path="",
       content_type=file.content_type,
       size_bytes=len(file_bytes),
       extracted_text=extracted_text,
    )

    db.add(document)
    db.flush()

    all_documents = (
       db.query(StudentDocument)
       .filter(StudentDocument.student_user_id == current_user.id)
       .order_by(StudentDocument.uploaded_at.asc())
       .all()
    )

    combined_text = build_combined_document_text(all_documents)

    if combined_text:
       extracted_fields = extract_student_profile(combined_text)
    else:
       extracted_fields = extract_student_profile(extracted_text)

    profile = get_or_create_profile(db, current_user)
    update_profile_from_extraction(profile, extracted_fields)

    reference = await run_in_threadpool(
        store_upload, file_path, "student_documents", file_bytes, content_type=file.content_type,
    )
    document.file_path = reference
    try:
        db.commit()
    except Exception:
        db.rollback()
        await run_in_threadpool(discard_upload, reference, "student_documents", UPLOAD_DIR)
        raise
    db.refresh(document)
    db.refresh(profile)

    return DocumentExtractResponse(
        message="Document uploaded successfully. Student profile has been auto-filled using AI extraction.",
        document=document,
        profile=profile,
        extracted_fields=extracted_fields,
    )

def reset_profile_ai_fields(profile: StudentProfile, user: User):
    profile.full_name = f"{user.first_name} {user.last_name}"
    profile.email = user.email

    profile.matric_number = None
    profile.cgpa = None
    profile.tools_proficiency = None
    profile.technical_skills = None
    profile.completed_courses = None
    profile.ai_summary = None
    profile.extracted_text_preview = None


@router.delete("/me/documents/{document_id}")
def delete_my_document(
    document_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_student(current_user)
    require_open_activity(db, "student_profile", current_user.id)

    document = (
        db.query(StudentDocument)
        .filter(
            StudentDocument.id == document_id,
            StudentDocument.student_user_id == current_user.id,
        )
        .first()
    )

    if not document:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Document not found.",
        )

    reference = document.file_path
    db.delete(document)
    db.flush()

    profile = get_or_create_profile(db, current_user)

    if has_submitted_application(db, current_user.id):
        # An application has already been scored from these profile fields.
        # Removing an uploaded document must not erase its scoring inputs.
        profile.ai_summary = None
        profile.extracted_text_preview = None
        db.commit()
        discard_upload(reference, "student_documents", UPLOAD_DIR)
        db.refresh(profile)
        return {
            "message": "Document deleted successfully. Submitted profile information was preserved.",
            "profile": profile,
        }

    # Clear old AI-filled data first when no application depends on the profile.
    reset_profile_ai_fields(profile, current_user)

    # Get remaining uploaded documents after deletion
    remaining_documents = (
        db.query(StudentDocument)
        .filter(StudentDocument.student_user_id == current_user.id)
        .order_by(StudentDocument.uploaded_at.asc())
        .all()
    )

    combined_text = build_combined_document_text(remaining_documents)

    # If still have files, regenerate profile from remaining files only
    if combined_text:
        extracted_fields = extract_student_profile(combined_text)
        update_profile_from_extraction(profile, extracted_fields)

    db.commit()
    discard_upload(reference, "student_documents", UPLOAD_DIR)
    db.refresh(profile)

    return {
        "message": "Document deleted successfully. Student profile has been recalculated using remaining documents.",
        "profile": profile,
    }

@router.get("/me/documents/{document_id}/view")
def view_my_document(
    document_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_student(current_user)

    document = (
        db.query(StudentDocument)
        .filter(
            StudentDocument.id == document_id,
            StudentDocument.student_user_id == current_user.id,
        )
        .first()
    )

    if not document:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Document not found.",
        )

    return upload_response(
        document.file_path, "student_documents",
        media_type=document.content_type or "application/octet-stream",
        filename=document.original_filename,
    )
