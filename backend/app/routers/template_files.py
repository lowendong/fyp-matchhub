from pathlib import Path
from uuid import uuid4

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from app.db import get_db
from app.models.template_file import TemplateFile
from app.models.user import User
from app.routers.auth import get_current_user
from app.schemas.template_file import TemplateFileOut


router = APIRouter(prefix="/template-files", tags=["Template Files"])

BACKEND_DIR = Path(__file__).resolve().parents[2]
UPLOAD_DIR = BACKEND_DIR / "uploads" / "coordinator_files"
MAX_FILE_SIZE = 25 * 1024 * 1024
ALLOWED_EXTENSIONS = {
    ".pdf",
    ".doc",
    ".docx",
    ".ppt",
    ".pptx",
    ".xls",
    ".xlsx",
    ".txt",
    ".zip",
}
ALLOWED_VISIBILITIES = {
    "Students",
    "Lecturers",
    "Students & Lecturers",
}


def get_role_value(user: User) -> str:
    return user.role.value if hasattr(user.role, "value") else str(user.role)


def require_coordinator(user: User) -> None:
    if get_role_value(user) != "coordinator":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only FYP coordinator accounts can upload template files.",
        )


def require_template_access(user: User) -> None:
    if get_role_value(user) not in {"student", "lecturer", "coordinator"}:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only students, lecturers, and FYP coordinators can access template files.",
        )


def can_access_template_file(user: User, template_file: TemplateFile) -> bool:
    role = get_role_value(user)
    if role == "coordinator":
        return True
    if role == "student":
        return template_file.visibility in {"Students", "Students & Lecturers"}
    if role == "lecturer":
        return template_file.visibility in {"Lecturers", "Students & Lecturers"}
    return False


def get_template_file_or_404(db: Session, file_id: int) -> TemplateFile:
    template_file = db.query(TemplateFile).filter(TemplateFile.id == file_id).first()

    if not template_file:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Template file not found.",
        )

    return template_file


@router.get("", response_model=list[TemplateFileOut])
def list_template_files(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_template_access(current_user)

    query = db.query(TemplateFile)
    role = get_role_value(current_user)

    if role == "student":
        query = query.filter(TemplateFile.visibility.in_(["Students", "Students & Lecturers"]))
    elif role == "lecturer":
        query = query.filter(TemplateFile.visibility.in_(["Lecturers", "Students & Lecturers"]))

    return query.order_by(TemplateFile.uploaded_at.desc(), TemplateFile.id.desc()).all()


@router.post("", response_model=TemplateFileOut, status_code=status.HTTP_201_CREATED)
async def upload_template_file(
    title: str = Form(...),
    visibility: str = Form(...),
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_coordinator(current_user)

    clean_title = title.strip()
    if not clean_title:
        raise HTTPException(status_code=400, detail="Please enter a file title.")
    if len(clean_title) > 255:
        raise HTTPException(status_code=400, detail="File title cannot exceed 255 characters.")
    if visibility not in ALLOWED_VISIBILITIES:
        raise HTTPException(
            status_code=400,
            detail="Visible to must be Students, Lecturers, or Students & Lecturers.",
        )
    if not file.filename:
        raise HTTPException(status_code=400, detail="Please choose a file to upload.")

    original_filename = Path(file.filename).name
    extension = Path(original_filename).suffix.lower()

    if extension not in ALLOWED_EXTENSIONS:
        allowed = ", ".join(sorted(item.removeprefix(".").upper() for item in ALLOWED_EXTENSIONS))
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported file format. Allowed formats: {allowed}.",
        )

    file_bytes = await file.read()
    if not file_bytes:
        raise HTTPException(status_code=400, detail="The selected file is empty.")
    if len(file_bytes) > MAX_FILE_SIZE:
        raise HTTPException(status_code=400, detail="File size cannot exceed 25 MB.")

    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    stored_filename = f"{uuid4().hex}{extension}"
    file_path = UPLOAD_DIR / stored_filename
    file_path.write_bytes(file_bytes)

    template_file = TemplateFile(
        title=clean_title,
        original_filename=original_filename,
        stored_filename=stored_filename,
        file_path=str(file_path),
        content_type=file.content_type,
        size_bytes=len(file_bytes),
        visibility=visibility,
        uploaded_by_user_id=current_user.id,
    )

    try:
        db.add(template_file)
        db.commit()
        db.refresh(template_file)
    except Exception:
        db.rollback()
        if file_path.exists():
            file_path.unlink()
        raise

    return template_file


def build_file_response(template_file: TemplateFile, disposition: str) -> FileResponse:
    file_path = Path(template_file.file_path)

    if not file_path.is_file():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="The uploaded file no longer exists on the server.",
        )

    return FileResponse(
        path=file_path,
        media_type=template_file.content_type or "application/octet-stream",
        filename=template_file.original_filename,
        content_disposition_type=disposition,
    )


@router.get("/{file_id}/view")
def view_template_file(
    file_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_template_access(current_user)
    template_file = get_template_file_or_404(db, file_id)

    if not can_access_template_file(current_user, template_file):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have permission to view this file.",
        )

    return build_file_response(template_file, "inline")


@router.get("/{file_id}/download")
def download_template_file(
    file_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    require_template_access(current_user)
    template_file = get_template_file_or_404(db, file_id)

    if not can_access_template_file(current_user, template_file):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have permission to download this file.",
        )

    return build_file_response(template_file, "attachment")
