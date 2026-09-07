from pydantic import BaseModel, Field


class PanelAssignmentUpdate(BaseModel):
    panel_one_user_id: int = Field(..., gt=0)
    panel_two_user_id: int = Field(..., gt=0)


class PanelGenerateRequest(BaseModel):
    random_seed: int | None = Field(default=None, ge=1, le=2_147_483_647)


class PanelValidationUpdate(PanelAssignmentUpdate):
    assignment_id: int = Field(..., gt=0)


class PanelValidateRequest(BaseModel):
    assignments: list[PanelValidationUpdate] = Field(default_factory=list)


class PanelLecturerSettingUpdate(BaseModel):
    is_available: bool | None = None
    max_panel_load: int | None = Field(default=None, ge=0, le=500)


class PanelConflictCreate(BaseModel):
    project_allocation_id: int = Field(..., gt=0)
    lecturer_user_id: int = Field(..., gt=0)
    reason: str | None = Field(default=None, max_length=500)
